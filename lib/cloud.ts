"use client";

/**
 * Cloud sync of Firecave settings and plugins with Firebase (Auth + Firestore). Desktop app only.
 *
 * One Firestore document per user, users/{uid}, holding a snapshot of this device's portable setup:
 * a few app settings, the view preferences, the theme, and the plugin list. Secrets never leave the computer:
 * plugin env values are blanked, and the remote-control token, API provider keys and the default folder are never read.
 *
 * Sign-in happens in the system browser (electron/oauth.ts); the returned token is handed to Firebase here.
 */

import { useSyncExternalStore } from "react";
import type { FirebaseApp } from "firebase/app";
import type { Auth, User } from "firebase/auth";
import type { DocumentReference, Firestore, Unsubscribe } from "firebase/firestore";
import type { LocalClawApi, Plugin } from "@/shared/types";
import { getApi } from "@/lib/transport";
import { emitCloudApplied, onLocalChange } from "@/lib/cloud-events";

export type CloudStatus = "off" | "signed-out" | "signing-in" | "syncing" | "synced" | "error";

export interface CloudUser {
  uid: string;
  name: string | null;
  email: string | null;
  photoURL: string | null;
  provider: "google" | "github";
}

export interface CloudState {
  /** Firebase env vars present (NEXT_PUBLIC_FIREBASE_*) */
  configured: boolean;
  /** Running in the desktop app (sign-in needs the Electron bridge) */
  desktop: boolean;
  /** Which sign-in buttons can work, from env vars */
  providers: { google: boolean; github: boolean };
  user: CloudUser | null;
  status: CloudStatus;
  /** ms timestamp of the last successful push/pull */
  lastSynced: number | null;
  error: string | null;
  /** While a GitHub device-flow sign-in waits: the code the user types on github.com */
  githubCode: { userCode: string; verificationUri: string } | null;
}

// ---- configuration (referenced literally so Next inlines them at build time) ----

const FIREBASE = {
  apiKey: process.env.NEXT_PUBLIC_FIREBASE_API_KEY ?? "",
  authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN ?? "",
  projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID ?? "",
  appId: process.env.NEXT_PUBLIC_FIREBASE_APP_ID ?? "",
};
const GOOGLE_CLIENT_ID = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "";
/** Google "Desktop app" client: its secret is not confidential (Google documents it as embeddable). */
const GOOGLE_CLIENT_SECRET = process.env.NEXT_PUBLIC_GOOGLE_CLIENT_SECRET ?? "";
const GITHUB_CLIENT_ID = process.env.NEXT_PUBLIC_GITHUB_CLIENT_ID ?? "";

const CONFIGURED = !!(FIREBASE.apiKey && FIREBASE.authDomain && FIREBASE.projectId && FIREBASE.appId);

/** App settings that travel between computers. defaultDir is a path on this machine; remote and API-key settings are secrets. */
const SYNC_SETTINGS = ["permissionMode", "defaultModel", "providersEnabled"] as const;
const PREF_PREFIX = "firecave.settings.";
const THEME_KEY = "localclaw.theme";
const DEVICE_KEY = "firecave.deviceId";
const PUSH_DELAY = 800;

interface CloudDoc {
  v: 1;
  deviceId: string;
  settings: Record<string, string>;
  prefs: Record<string, string>;
  theme?: string;
  plugins: Plugin[];
  pluginsIsolate: boolean;
}

// ---- state store ----

const SERVER_STATE: CloudState = {
  configured: false,
  desktop: false,
  providers: { google: false, github: false },
  user: null,
  status: "off",
  lastSynced: null,
  error: null,
  githubCode: null,
};

let state: CloudState | null = null;
const listeners = new Set<() => void>();

function current(): CloudState {
  if (state) return state;
  if (typeof window === "undefined") return SERVER_STATE;
  const desktop = !!getApi()?.authGoogle;
  state = {
    configured: CONFIGURED,
    desktop,
    providers: { google: !!(GOOGLE_CLIENT_ID && GOOGLE_CLIENT_SECRET), github: !!GITHUB_CLIENT_ID },
    user: null,
    status: CONFIGURED && desktop ? "signed-out" : "off",
    lastSynced: null,
    error: null,
    githubCode: null,
  };
  return state;
}

function set(patch: Partial<CloudState>) {
  state = { ...current(), ...patch };
  listeners.forEach((l) => l());
}

function subscribe(cb: () => void): () => void {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

export function useCloud(): CloudState {
  return useSyncExternalStore(subscribe, current, () => SERVER_STATE);
}

// ---- Firebase (loaded lazily, browser only) ----

interface Fb {
  app: FirebaseApp;
  auth: Auth;
  db: Firestore;
  authMod: typeof import("firebase/auth");
  fs: typeof import("firebase/firestore");
}

let fbPromise: Promise<Fb> | null = null;

function firebase(): Promise<Fb> {
  return (fbPromise ??= (async () => {
    const [{ initializeApp, getApps }, authMod, fs] = await Promise.all([import("firebase/app"), import("firebase/auth"), import("firebase/firestore")]);
    const app = getApps()[0] ?? initializeApp(FIREBASE);
    // No popup/redirect resolver: the page runs on app://firecave or localhost, and sign-in happens in the system browser.
    const auth = authMod.initializeAuth(app, { persistence: [authMod.indexedDBLocalPersistence, authMod.browserLocalPersistence] });
    const db = fs.getFirestore(app);
    return { app, auth, db, authMod, fs };
  })().catch((e) => {
    fbPromise = null; // allow a retry (e.g. the chunk failed to load)
    throw e;
  }));
}

// ---- helpers ----

function deviceId(): string {
  try {
    let id = localStorage.getItem(DEVICE_KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(DEVICE_KEY, id);
    }
    return id;
  } catch {
    return (memDeviceId ??= crypto.randomUUID());
  }
}
let memDeviceId: string | undefined;

/** Error text for people: strips Electron's IPC wrapper and maps Firebase codes. */
function message(e: unknown): string {
  const code = (e as { code?: string })?.code ?? "";
  const raw = e instanceof Error ? e.message : String(e ?? "");
  const text = raw.replace(/^Error invoking remote method '[^']+': (?:Error: )?/, "");
  switch (code) {
    case "auth/account-exists-with-different-credential":
      return "This email already uses Google sign-in. Sign in with Google instead.";
    case "auth/credential-already-in-use":
      return "This account is already linked to another Firecave user.";
    case "auth/network-request-failed":
    case "unavailable":
      return "Cannot reach Firebase. Check your internet connection.";
    case "auth/operation-not-allowed":
      return "This sign-in method is not enabled in the Firebase console (Authentication > Sign-in method).";
    case "auth/invalid-credential":
      return "Firebase rejected the sign-in. Check that the OAuth client in .env.local is the one set up in the Firebase console.";
    case "auth/invalid-api-key":
    case "auth/api-key-not-valid.-please-pass-a-valid-api-key.":
      return "The Firebase API key is not valid. Check .env.local.";
    case "auth/user-disabled":
      return "This account has been disabled.";
    case "auth/too-many-requests":
      return "Too many attempts. Wait a few minutes and try again.";
    case "permission-denied":
      return "Firestore refused access. Check the security rules allow users to read and write users/{their uid}.";
    case "resource-exhausted":
      return "Cloud sync quota exceeded. Try again later.";
  }
  return text || "Something went wrong.";
}

const isCancel = (e: unknown) => /cancell?ed/i.test(e instanceof Error ? e.message : String(e ?? ""));

/** Firestore rejects undefined; drop it everywhere (also inside arrays' objects). */
function clean<T>(v: T): T {
  if (Array.isArray(v)) return v.filter((x) => x !== undefined).map(clean) as T;
  if (v && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const [k, x] of Object.entries(v)) if (x !== undefined) out[k] = clean(x);
    return out as T;
  }
  return v;
}

/** Stable JSON (sorted keys) for comparing plugins and payloads. */
function stable(v: unknown): string {
  if (Array.isArray(v)) return `[${v.map(stable).join(",")}]`;
  if (v && typeof v === "object") {
    return `{${Object.keys(v)
      .filter((k) => (v as Record<string, unknown>)[k] !== undefined)
      .sort()
      .map((k) => `${JSON.stringify(k)}:${stable((v as Record<string, unknown>)[k])}`)
      .join(",")}}`;
  }
  return JSON.stringify(v);
}

/** The plugin as it may be stored in the cloud: every env value blanked, keys kept. */
function scrub(p: Plugin): Plugin {
  const out: Plugin = { ...p };
  if (p.env) out.env = Object.fromEntries(Object.keys(p.env).map((k) => [k, ""]));
  return clean(out);
}

function validPlugin(p: unknown): p is Plugin {
  const x = p as Plugin;
  return !!x && typeof x === "object" && typeof x.id === "string" && typeof x.name === "string" && (x.kind === "stdio" || x.kind === "http" || x.kind === "folder");
}

function toUser(u: User): CloudUser {
  const github = u.providerData.some((p) => p.providerId === "github.com");
  const info = u.providerData[0];
  return {
    uid: u.uid,
    name: u.displayName ?? info?.displayName ?? null,
    email: u.email ?? info?.email ?? null,
    photoURL: u.photoURL ?? info?.photoURL ?? null,
    provider: github ? "github" : "google",
  };
}

// ---- sync session ----

interface Session {
  uid: string;
  ref: DocumentReference;
  /** Initial pull+push finished; local changes are pushed from now on */
  ready: boolean;
  unsub: Unsubscribe | null;
  /** Cloud plugins this computer could not install (e.g. folder missing): kept in pushes so other computers keep them */
  parked: Map<string, Plugin>;
  lastPushed: string | null;
  /** Plugin ids the cloud copy is known to hold. Only these may be deleted when the cloud drops them, so a plugin added here a moment ago survives. */
  cloudIds: Set<string>;
}

let started = false;
let session: Session | null = null;
/** Cloud data is being written into this device: the resulting local-change events must not push back. */
let applying = false;
let pushTimer: ReturnType<typeof setTimeout> | undefined;
/** Serializes pulls/applies/pushes so they never interleave. */
let queue: Promise<unknown> = Promise.resolve();
/** Bumped by every sign-in attempt and by cancel, so a stale attempt can't overwrite newer state. */
let signInGen = 0;

function enqueue<T>(job: () => Promise<T>): Promise<T> {
  const run = queue.then(job, job);
  queue = run.catch(() => {});
  return run;
}

function desktopApi(): LocalClawApi {
  const api = getApi();
  if (!api?.authGoogle || !api.pluginsList) throw new Error("Cloud sync works in the Firecave desktop app only.");
  return api;
}

async function collect(s: Session): Promise<Omit<CloudDoc, "deviceId" | "v">> {
  const api = desktopApi();
  const [all, ps] = await Promise.all([api.settingsGet(), api.pluginsList!()]);
  const settings: Record<string, string> = {};
  for (const k of SYNC_SETTINGS) if (typeof all[k] === "string") settings[k] = all[k];
  const prefs: Record<string, string> = {};
  let theme: string | undefined;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k?.startsWith(PREF_PREFIX)) prefs[k.slice(PREF_PREFIX.length)] = localStorage.getItem(k) ?? "";
    }
    theme = localStorage.getItem(THEME_KEY) ?? undefined;
  } catch {
    /* storage unavailable */
  }
  const plugins = ps.plugins.map(scrub);
  const have = new Set(plugins.map((p) => p.id));
  for (const p of s.parked.values()) if (!have.has(p.id)) plugins.push(scrub(p));
  return clean({ settings, prefs, theme, plugins, pluginsIsolate: !!ps.isolate });
}

async function push(s: Session, force = false): Promise<void> {
  const { fs } = await firebase();
  const data = await collect(s);
  const key = stable(data);
  if (!force && key === s.lastPushed) return;
  if (session !== s) return;
  set({ status: "syncing" });
  await fs.setDoc(s.ref, { v: 1, deviceId: deviceId(), updatedAt: fs.serverTimestamp(), ...data });
  s.lastPushed = key;
  s.cloudIds = new Set(data.plugins.map((p) => p.id));
  if (session === s) set({ status: "synced", lastSynced: Date.now() });
}

/**
 * Write cloud data into this device.
 * merge: cloud wins for values it has; plugins are a union (local-only plugins stay).
 * replace: cloud is authoritative; local plugins and prefs it doesn't have are removed.
 * Returns how many cloud plugins could not be installed here.
 */
async function apply(s: Session, raw: Record<string, unknown>, mode: "merge" | "replace"): Promise<number> {
  const api = desktopApi();
  let skipped = 0;
  applying = true;
  try {
    // App settings
    const remoteSettings = (raw.settings ?? {}) as Record<string, unknown>;
    const local = await api.settingsGet();
    for (const k of SYNC_SETTINGS) {
      const v = remoteSettings[k];
      if (typeof v === "string" && v !== (local[k] ?? "")) await api.settingsSet(k, v);
    }

    // View preferences and theme (this browser's localStorage)
    try {
      const prefs = (raw.prefs ?? {}) as Record<string, unknown>;
      for (const [k, v] of Object.entries(prefs)) if (typeof v === "string") localStorage.setItem(PREF_PREFIX + k, v);
      if (mode === "replace") {
        const drop: string[] = [];
        for (let i = 0; i < localStorage.length; i++) {
          const k = localStorage.key(i);
          if (k?.startsWith(PREF_PREFIX) && typeof prefs[k.slice(PREF_PREFIX.length)] !== "string") drop.push(k);
        }
        drop.forEach((k) => localStorage.removeItem(k));
      }
      if (raw.theme === "dark" || raw.theme === "light") localStorage.setItem(THEME_KEY, raw.theme);
    } catch {
      /* storage unavailable */
    }

    // Plugins
    const localPlugins = await api.pluginsList!();
    if (typeof raw.pluginsIsolate === "boolean" && raw.pluginsIsolate !== localPlugins.isolate) await api.pluginsIsolate!(raw.pluginsIsolate);
    const mine = new Map(localPlugins.plugins.map((p) => [p.id, p]));
    const cloud = (Array.isArray(raw.plugins) ? raw.plugins : []).filter(validPlugin);
    const parked = new Map<string, Plugin>();
    for (const cp of cloud) {
      const have = mine.get(cp.id);
      const next: Plugin = { ...cp };
      if (cp.env) {
        // Keys come from the cloud; values only ever from this computer.
        next.env = Object.fromEntries(Object.keys(cp.env).map((k) => [k, have?.env?.[k] ?? ""]));
      }
      if (have && stable(clean(next)) === stable(have)) continue;
      try {
        await api.pluginsSave!(clean(next));
      } catch {
        skipped++;
        parked.set(cp.id, scrub(cp));
      }
    }
    if (mode === "replace") {
      const keep = new Set(cloud.map((p) => p.id));
      for (const p of localPlugins.plugins) if (!keep.has(p.id) && s.cloudIds.has(p.id)) await api.pluginsDelete!(p.id).catch(() => {});
    }
    s.parked = parked;
    s.cloudIds = new Set(cloud.map((p) => p.id));
  } finally {
    emitCloudApplied();
    applying = false;
  }
  return skipped;
}

const skippedNote = (n: number) => (n ? `${n} plugin${n === 1 ? "" : "s"} from the cloud could not be added on this computer (for example a folder that doesn't exist here). They stay in your cloud copy.` : null);

/** Pull (merge) then push. Used at sign-in and by syncNow. */
async function fullSync(s: Session): Promise<void> {
  const { fs } = await firebase();
  set({ status: "syncing", error: null });
  const snap = await fs.getDoc(s.ref);
  if (session !== s) return;
  let note: string | null = null;
  if (snap.exists()) note = skippedNote(await apply(s, snap.data(), "merge"));
  if (session !== s) return;
  await push(s, true);
  set({ status: "synced", lastSynced: Date.now(), error: note });
}

async function startSession(user: User): Promise<void> {
  const { db, fs } = await firebase();
  const s: Session = { uid: user.uid, ref: fs.doc(db, "users", user.uid), ready: false, unsub: null, parked: new Map(), lastPushed: null, cloudIds: new Set() };
  session = s;
  set({ user: toUser(user), githubCode: null, status: "syncing", error: null });
  try {
    await enqueue(() => fullSync(s));
  } catch (e) {
    if (session === s) set({ status: "error", error: message(e) });
  }
  if (session !== s) return;
  s.ready = true;
  s.unsub = fs.onSnapshot(
    s.ref,
    (snap) => {
      if (snap.metadata.hasPendingWrites || !snap.exists()) return;
      const data = snap.data();
      if (data.deviceId === deviceId()) return;
      void enqueue(async () => {
        if (session !== s) return;
        set({ status: "syncing" });
        const n = await apply(s, data, "replace");
        // The cloud copy changed under us: a local change still waiting to be pushed must go out in full.
        s.lastPushed = null;
        if (session === s) set({ status: "synced", lastSynced: Date.now(), error: skippedNote(n) });
      }).catch((e) => {
        if (session === s) set({ status: "error", error: message(e) });
      });
    },
    (e) => {
      if (session === s) set({ status: "error", error: message(e) });
    },
  );
}

function stopSession() {
  clearTimeout(pushTimer);
  session?.unsub?.();
  session = null;
}

function schedulePush() {
  const s = session;
  if (applying || !s?.ready) return;
  clearTimeout(pushTimer);
  pushTimer = setTimeout(() => {
    void enqueue(() => (session === s ? push(s) : Promise.resolve())).catch((e) => {
      if (session === s) set({ status: "error", error: message(e) });
    });
  }, PUSH_DELAY);
}

// ---- public API ----

/** Call once at app start (desktop). Restores the Firebase session and starts syncing. Safe to call repeatedly. */
export function startCloudSync(): void {
  if (started || typeof window === "undefined") return;
  const st = current();
  if (!st.configured || !st.desktop) return;
  started = true;
  onLocalChange(schedulePush);
  void firebase()
    .then(({ auth, authMod }) => {
      authMod.onAuthStateChanged(auth, (user) => {
        if (user) {
          if (session?.uid === user.uid) return;
          stopSession();
          void startSession(user);
        } else {
          stopSession();
          // An attempt in progress keeps its "signing-in" state.
          if (current().status !== "signing-in") set({ user: null, status: "signed-out", githubCode: null });
          else set({ user: null });
        }
      });
    })
    .catch((e) => set({ status: "error", error: message(e) }));
}

async function signInWith(run: (api: LocalClawApi, gen: number) => Promise<import("firebase/auth").AuthCredential | null>): Promise<void> {
  startCloudSync();
  const gen = ++signInGen;
  set({ status: "signing-in", error: null, githubCode: null });
  try {
    const api = desktopApi();
    const { auth, authMod } = await firebase();
    const cred = await run(api, gen);
    if (!cred || gen !== signInGen) return;
    await authMod.signInWithCredential(auth, cred);
    // onAuthStateChanged takes it from here (status → syncing → synced).
  } catch (e) {
    if (gen !== signInGen) return;
    set({ status: current().user ? "synced" : "signed-out", githubCode: null, error: isCancel(e) ? null : message(e) });
  }
}

export async function signInGoogle(): Promise<void> {
  await signInWith(async (api) => {
    const { authMod } = await firebase();
    const { idToken } = await api.authGoogle!({ clientId: GOOGLE_CLIENT_ID, clientSecret: GOOGLE_CLIENT_SECRET });
    return authMod.GoogleAuthProvider.credential(idToken);
  });
}

export async function signInGithub(): Promise<void> {
  await signInWith(async (api, gen) => {
    const { authMod } = await firebase();
    const start = await api.authGithubStart!({ clientId: GITHUB_CLIENT_ID });
    if (gen !== signInGen) return null;
    set({ githubCode: { userCode: start.userCode, verificationUri: start.verificationUri } });
    const { accessToken } = await api.authGithubWait!({ clientId: GITHUB_CLIENT_ID, deviceCode: start.deviceCode, interval: start.interval });
    if (gen !== signInGen) return null;
    set({ githubCode: null });
    return authMod.GithubAuthProvider.credential(accessToken);
  });
}

export async function cancelCloudSignIn(): Promise<void> {
  signInGen++;
  set({ status: current().user ? "synced" : "signed-out", githubCode: null, error: null });
  try {
    await getApi()?.authCancel?.();
  } catch {
    /* nothing was waiting */
  }
}

export async function signOutCloud(): Promise<void> {
  signInGen++;
  stopSession();
  // Local settings and plugins stay on this computer.
  set({ user: null, status: current().configured && current().desktop ? "signed-out" : "off", githubCode: null, error: null, lastSynced: null });
  if (!fbPromise) return;
  const { auth, authMod } = await firebase();
  await authMod.signOut(auth);
}

/** Push this device's data now (and pull if the cloud is newer). */
export async function syncNow(): Promise<void> {
  const s = session;
  if (!s) return;
  clearTimeout(pushTimer);
  try {
    await enqueue(() => fullSync(s));
  } catch (e) {
    if (session === s) set({ status: "error", error: message(e) });
  }
}
