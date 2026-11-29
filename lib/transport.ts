"use client";

import type { LocalClawApi, RunMessage, SyncMessage } from "@/shared/types";
import { uid } from "@/lib/utils";
import { emitLocalChange } from "@/lib/cloud-events";

const TOKEN_KEY = "localclaw.remote.token";
const SESSION_KEY = "localclaw.remote.session";

/** True when this page was served by the desktop app's remote server (no Electron preload). */
export function isRemote(): boolean {
  return typeof window !== "undefined" && !window.localclaw && document.cookie.split("; ").includes("lc_remote=1");
}

function readKey(key: string): string {
  try {
    return localStorage.getItem(key) ?? "";
  } catch {
    return "";
  }
}

function writeKey(key: string, v: string): void {
  try {
    if (v) localStorage.setItem(key, v);
    else localStorage.removeItem(key);
  } catch {
    /* storage unavailable */
  }
}

export const getToken = (): string => readKey(TOKEN_KEY);
export const setToken = (t: string): void => writeKey(TOKEN_KEY, t);

/** Google-verified session issued by POST /api/auth/google (only when the desktop requires Google sign-in). */
export const getSession = (): string => readKey(SESSION_KEY);
export const setSession = (s: string): void => writeKey(SESSION_KEY, s);

/**
 * Auth headers for every /api call: the bearer token (LAN only; internet access has none), plus the Google
 * session once there is one.
 */
function authHeaders(token = getToken()): Record<string, string> {
  const h: Record<string, string> = {};
  if (token) h.Authorization = `Bearer ${token}`;
  const s = getSession();
  if (s) h["X-Firecave-Session"] = s;
  return h;
}

export type PingResult =
  | {
      ok: true;
      /** false when the desktop is reachable over the internet: Google sign-in only, no access token */
      tokenRequired: boolean;
      /** the desktop requires Google sign-in */
      google: boolean;
      /** this device can use the app (token accepted where required, and Google verified where required) */
      verified: boolean;
    }
  | { ok: false; error: string; /** the token itself was rejected */ badToken?: boolean };

/** Check a token (may be empty) and any stored Google session against the server. */
export async function pingServer(token: string): Promise<PingResult> {
  try {
    const r = await fetch("/api/ping", { headers: authHeaders(token) });
    if (r.status === 429) return { ok: false, error: "Too many attempts. Wait a few minutes and try again." };
    if (r.status === 401) return { ok: false, error: "That access token is not valid.", badToken: true };
    if (!r.ok) return { ok: false, error: `The desktop app answered with an error (${r.status}).` };
    const j = (await r.json().catch(() => ({}))) as { google?: boolean; verified?: boolean; tokenRequired?: boolean };
    const tokenRequired = j.tokenRequired !== false;
    // Without a token where one is required, the server tells us nothing else yet.
    if (tokenRequired && !token) return { ok: true, tokenRequired, google: false, verified: false };
    const google = !!j.google || !tokenRequired;
    const verified = !google || !!j.verified;
    if (google && !verified) setSession("");
    return { ok: true, tokenRequired, google, verified };
  } catch {
    return { ok: false, error: "Cannot reach the desktop app." };
  }
}

/**
 * Check a token against the server. Returns an error message, or null when the device can use the app right away.
 * A device that still has to sign in with Google gets "google_required" (RemoteLogin picks up from there).
 */
export async function verifyToken(token: string): Promise<string | null> {
  const p = await pingServer(token);
  if (!p.ok) return p.error;
  return p.verified ? null : "google_required";
}

export type GoogleAuthResult = { ok: true; email: string } | { ok: false; error: "not_allowed" | "bad_token" | "failed"; message: string };

/** Trade a Firebase Google ID token for a remote session. Stores the session on success. */
export async function signInWithGoogleToken(token: string, idToken: string): Promise<GoogleAuthResult> {
  try {
    const r = await fetch("/api/auth/google", {
      method: "POST",
      headers: { ...(token ? { Authorization: `Bearer ${token}` } : {}), "Content-Type": "application/json" },
      body: JSON.stringify({ idToken }),
    });
    const j = (await r.json().catch(() => ({}))) as { session?: string; email?: string; error?: string; message?: string };
    if (r.ok && j.session) {
      setSession(j.session);
      return { ok: true, email: j.email ?? "" };
    }
    if (r.status === 401) return { ok: false, error: "bad_token", message: "That access token is no longer valid." };
    if (r.status === 403 && j.error === "not_allowed") return { ok: false, error: "not_allowed", message: j.message ?? "" };
    if (r.status === 429) return { ok: false, error: "failed", message: "Too many attempts. Wait a few minutes and try again." };
    return { ok: false, error: "failed", message: j.message ?? j.error ?? `Google sign-in failed (${r.status}).` };
  } catch {
    return { ok: false, error: "failed", message: "Cannot reach the desktop app." };
  }
}

/** The server dropped this device's Google session (expired, revoked, or newly required): back to the login screen. */
function googleRequired(): never {
  setSession("");
  location.reload();
  throw new Error("Google sign-in required");
}

async function rpc<T>(channel: string, args: unknown[]): Promise<T> {
  const r = await fetch(`/api/rpc/${channel}`, {
    method: "POST",
    headers: { ...authHeaders(), "Content-Type": "application/json" },
    body: JSON.stringify(args),
  });
  if (r.status === 401) {
    setToken("");
    setSession("");
    location.reload();
  }
  const j = (await r.json()) as { ok: boolean; result?: T; error?: string };
  if (r.status === 403 && j.error === "google_required") googleRequired();
  if (!j.ok) throw new Error(j.error ?? "Request failed");
  return j.result as T;
}

const CLIENT_ID = uid();

function makeRemoteApi(): LocalClawApi {
  const runListeners = new Set<(m: RunMessage) => void>();
  const syncListeners = new Set<(m: SyncMessage) => void>();
  let streaming = false;

  const emitSync = (m: SyncMessage) => syncListeners.forEach((cb) => cb(m));
  const wanted = () => runListeners.size + syncListeners.size > 0;

  // One long-lived event stream (SSE over fetch so the token stays in a header).
  // Reconnects with backoff; after every reconnect the app is told to re-sync, so nothing is missed.
  async function pump() {
    if (streaming) return;
    streaming = true;
    let delay = 500;
    let first = true;
    while (wanted()) {
      const ctl = new AbortController();
      let watchdog: ReturnType<typeof setTimeout> | undefined;
      const arm = () => {
        clearTimeout(watchdog);
        watchdog = setTimeout(() => ctl.abort(), 50_000); // server heartbeats every 20s
      };
      try {
        arm();
        const r = await fetch("/api/events", { headers: authHeaders(), signal: ctl.signal });
        if (r.status === 403) {
          const j = (await r.json().catch(() => ({}))) as { error?: string };
          if (j.error === "google_required") googleRequired();
        }
        if (!r.ok || !r.body) throw new Error(String(r.status));
        delay = 500;
        if (!first) emitSync({ kind: "resync" });
        first = false;
        const reader = r.body.getReader();
        const decoder = new TextDecoder();
        let buf = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          arm();
          buf += decoder.decode(value, { stream: true });
          let i: number;
          while ((i = buf.indexOf("\n\n")) >= 0) {
            const chunk = buf.slice(0, i);
            buf = buf.slice(i + 2);
            const line = chunk.split("\n").find((l) => l.startsWith("data: "));
            if (!line) continue;
            try {
              const msg = JSON.parse(line.slice(6)) as RunMessage | SyncMessage;
              if ("runId" in msg) runListeners.forEach((cb) => cb(msg));
              else emitSync(msg);
            } catch {
              /* ignore malformed frame */
            }
          }
        }
      } catch {
        /* reconnect below */
      } finally {
        clearTimeout(watchdog);
      }
      await new Promise((res) => setTimeout(res, delay));
      delay = Math.min(delay * 2, 8000);
    }
    streaming = false;
  }

  // Phones suspend background tabs: catch up as soon as the page is visible again.
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") emitSync({ kind: "resync" });
    });
  }

  return {
    clientId: CLIENT_ID,
    getStatus: () => rpc("claude:status", []),
    providersStatus: () => rpc("providers:status", []),
    selectFolder: () => rpc("dialog:folder", []),
    startRun: (o) => rpc("claude:start", [o]),
    cancelRun: (id) => rpc("claude:cancel", [id]),
    dbList: () => rpc("db:list", []),
    dbSave: (c) => rpc("db:save", [c, CLIENT_ID]),
    dbDelete: (id) => rpc("db:delete", [id, CLIENT_ID]),
    busyList: () => rpc("claude:busy", []),
    settingsGet: () => rpc("settings:get", []),
    settingsSet: (k, v) => rpc("settings:set", [k, v]),
    fsList: (root, rel) => rpc("fs:list", [root, rel]),
    fsRead: (root, rel) => rpc("fs:read", [root, rel]),
    onRunMessage: (cb) => {
      runListeners.add(cb);
      void pump();
      return () => {
        runListeners.delete(cb);
      };
    },
    onSync: (cb) => {
      syncListeners.add(cb);
      void pump();
      return () => {
        syncListeners.delete(cb);
      };
    },
  };
}

let remoteApi: LocalClawApi | undefined;
let desktopApi: { raw: LocalClawApi; api: LocalClawApi } | undefined;

/** Run the original call, then tell the cloud-sync engine that synced data changed on this device. */
function notifying<A extends unknown[], R>(fn: ((...a: A) => Promise<R>) | undefined): ((...a: A) => Promise<R>) | undefined {
  if (!fn) return undefined;
  return async (...a: A) => {
    const r = await fn(...a);
    emitLocalChange();
    return r;
  };
}

/** The Electron bridge, with change notifications on the calls that edit synced data. contextBridge objects are plain and spreadable. */
function wrapDesktop(raw: LocalClawApi): LocalClawApi {
  return {
    ...raw,
    settingsSet: notifying(raw.settingsSet)!,
    pluginsSave: notifying(raw.pluginsSave),
    pluginsDelete: notifying(raw.pluginsDelete),
    pluginsIsolate: notifying(raw.pluginsIsolate),
  };
}

/** The API for this page: Electron IPC on the desktop, HTTP when opened from another device. */
export function getApi(): LocalClawApi | undefined {
  if (typeof window === "undefined") return undefined;
  if (window.localclaw) {
    if (desktopApi?.raw !== window.localclaw) desktopApi = { raw: window.localclaw, api: wrapDesktop(window.localclaw) };
    return desktopApi.api;
  }
  if (isRemote()) return (remoteApi ??= makeRemoteApi());
  return undefined;
}
