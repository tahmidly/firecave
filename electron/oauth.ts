/**
 * Desktop sign-in for cloud sync. Runs in the main process and always uses the user's real browser:
 * Google refuses sign-in inside embedded app windows, and this way Firecave never sees a password.
 *
 *  - Google: OAuth 2.0 for installed apps (loopback redirect on 127.0.0.1 + PKCE). Returns an ID token.
 *  - GitHub: OAuth device flow (user types a short code on github.com). Needs no client secret. Returns an access token.
 *
 * The renderer turns these tokens into a Firebase session with signInWithCredential. Nothing here is stored or logged.
 */
import { shell } from "electron";
import http from "node:http";
import crypto from "node:crypto";
import type { AddressInfo } from "node:net";

const TIMEOUT_MS = 5 * 60_000;
const REQUEST_TIMEOUT_MS = 30_000;
const b64url = (b: Buffer) => b.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/**
 * Only one sign-in runs at a time. Starting a new one, or cancelSignIn(), aborts the one in progress.
 * Each flow owns its controller and only clears the slot if it still holds it, so a finished old flow can
 * never wipe out the cancel handle of a newer one.
 */
let current: AbortController | null = null;

function begin(): AbortController {
  current?.abort(new Error("Sign-in cancelled."));
  const ac = new AbortController();
  current = ac;
  return ac;
}

function end(ac: AbortController): void {
  if (current === ac) current = null;
}

/** Cancels whatever sign-in is waiting (browser tab left open, device code not entered, request in flight). */
export function cancelSignIn(): void {
  current?.abort(new Error("Sign-in cancelled."));
  current = null;
}

const cancelledError = (signal: AbortSignal) => (signal.reason instanceof Error ? signal.reason : new Error("Sign-in cancelled."));

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) return reject(cancelledError(signal));
    const onAbort = () => {
      clearTimeout(t);
      reject(cancelledError(signal));
    };
    const t = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/** POST a form and parse the JSON reply. Aborts on cancel and after REQUEST_TIMEOUT_MS. Never includes tokens in errors. */
async function postForm(url: string, body: Record<string, string>, signal: AbortSignal): Promise<{ ok: boolean; status: number; json: Record<string, unknown> }> {
  const host = new URL(url).host;
  let r: Response;
  try {
    r = await fetch(url, {
      method: "POST",
      headers: { Accept: "application/json", "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(body),
      signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
    });
  } catch {
    if (signal.aborted) throw cancelledError(signal);
    throw new Error(`Could not reach ${host}. Check your internet connection and try again.`);
  }
  let json: Record<string, unknown>;
  try {
    json = (await r.json()) as Record<string, unknown>;
  } catch {
    if (signal.aborted) throw cancelledError(signal);
    throw new Error(`${host} sent an unexpected response (HTTP ${r.status}). Try again.`);
  }
  return { ok: r.ok, status: r.status, json: json && typeof json === "object" ? json : {} };
}

const str = (v: unknown) => (typeof v === "string" ? v : undefined);

async function openInBrowser(url: string): Promise<void> {
  try {
    await shell.openExternal(url);
  } catch {
    throw new Error("Could not open your web browser. Set a default browser and try again.");
  }
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const PAGE = (title: string, body: string) =>
  `<!doctype html><meta charset="utf-8"><title>${esc(title)}</title><style>body{font:14px/1.5 system-ui,sans-serif;background:#fafafa;color:#171717;display:grid;place-items:center;height:100vh;margin:0}@media(prefers-color-scheme:dark){body{background:#080808;color:#ededed}}div{text-align:center}h1{font-size:16px;font-weight:600;margin:0 0 4px}p{margin:0;opacity:.7}</style><div><h1>${esc(title)}</h1><p>${esc(body)}</p></div>`;

function checkId(v: unknown, what: string): string {
  const s = String(v ?? "").trim();
  if (!s || s.length > 256 || !/^[\w.\-]+$/.test(s)) throw new Error(`${what} is missing or invalid. Check .env.local.`);
  return s;
}

/** Google sign-in through the system browser. Resolves with an ID token for Firebase. */
export async function signInWithGoogle(cfg: { clientId: string; clientSecret: string }): Promise<{ idToken: string }> {
  const clientId = checkId(cfg?.clientId, "Google client ID");
  // Google treats Desktop clients as public: the secret is not confidential and PKCE is what protects the code.
  // Google's docs mark it optional, but its token endpoint has long answered "client_secret is missing" for
  // Desktop clients without it, so it is sent. It ends up in the app bundle either way; that is expected.
  const clientSecret = checkId(cfg?.clientSecret, "Google client secret");
  const ac = begin();
  const { signal } = ac;

  const verifier = b64url(crypto.randomBytes(32));
  const challenge = b64url(crypto.createHash("sha256").update(verifier).digest());
  const state = b64url(crypto.randomBytes(16));

  const server = http.createServer();
  // Never keep the browser's connection around after the redirect page has been served.
  server.keepAliveTimeout = 1000;
  try {
    await new Promise<void>((res, rej) => {
      server.once("error", rej);
      server.listen(0, "127.0.0.1", () => res());
    });
    if (signal.aborted) throw cancelledError(signal);
    const redirectUri = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;

    const code = await new Promise<string>((resolve, reject) => {
      let settled = false;
      const settle = (fn: () => void) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal.removeEventListener("abort", onAbort);
        fn();
      };
      const timer = setTimeout(() => settle(() => reject(new Error("Sign-in timed out. Try again."))), TIMEOUT_MS);
      const onAbort = () => settle(() => reject(cancelledError(signal)));
      signal.addEventListener("abort", onAbort, { once: true });

      server.on("request", (req, res) => {
        const finish = (ok: boolean, msg: string) => {
          res.writeHead(ok ? 200 : 400, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", Connection: "close" });
          res.end(PAGE(ok ? "Signed in to Firecave" : "Sign-in failed", msg));
        };
        if (req.method !== "GET") {
          res.writeHead(405, { Connection: "close" }).end();
          return;
        }
        const url = new URL(req.url ?? "/", redirectUri);
        if (url.pathname !== "/") {
          res.writeHead(404, { Connection: "close" }).end();
          return;
        }
        if (settled) return finish(false, "This sign-in has already finished. You can close this tab.");
        // Anything without our state (stale tab, another local program poking the port) is ignored, not fatal.
        if (url.searchParams.get("state") !== state) return finish(false, "This sign-in link is not valid. Start again from Firecave.");
        const err = url.searchParams.get("error");
        if (err) {
          finish(false, "You can close this tab and try again in Firecave.");
          return settle(() => reject(new Error(err === "access_denied" ? "Sign-in cancelled." : `Google sign-in failed (${err.slice(0, 80)}).`)));
        }
        const c = url.searchParams.get("code");
        if (!c) {
          finish(false, "No authorization code was returned. Try again in Firecave.");
          return settle(() => reject(new Error("Google did not return an authorization code.")));
        }
        finish(true, "You can close this tab and go back to Firecave.");
        settle(() => resolve(c));
      });

      const auth = new URL("https://accounts.google.com/o/oauth2/v2/auth");
      auth.search = new URLSearchParams({
        client_id: clientId,
        redirect_uri: redirectUri,
        response_type: "code",
        scope: "openid email profile",
        code_challenge: challenge,
        code_challenge_method: "S256",
        state,
        prompt: "select_account",
      }).toString();
      openInBrowser(auth.toString()).catch((e: Error) => settle(() => reject(e)));
    });

    const { ok, json } = await postForm(
      "https://oauth2.googleapis.com/token",
      { code, client_id: clientId, client_secret: clientSecret, redirect_uri: redirectUri, grant_type: "authorization_code", code_verifier: verifier },
      signal,
    );
    const idToken = str(json.id_token);
    if (!ok || !idToken) {
      const e = str(json.error);
      const d = str(json.error_description);
      if (e === "invalid_client") throw new Error("Google rejected the client ID or secret. Use a Desktop app OAuth client and check .env.local.");
      throw new Error(d || e ? `Google sign-in failed: ${(d || e)!.slice(0, 200)}` : "Google did not return an ID token.");
    }
    return { idToken };
  } finally {
    end(ac);
    // Stop listening now; give the last page a moment to flush, then drop any socket the browser kept open.
    server.close();
    setTimeout(() => server.closeAllConnections(), 2000).unref();
  }
}

/** Step 1 of GitHub device flow: get a code for the user to type on github.com. Opens the page too. */
export async function githubStart(cfg: { clientId: string }): Promise<{ userCode: string; verificationUri: string; deviceCode: string; interval: number; expiresIn: number }> {
  const clientId = checkId(cfg?.clientId, "GitHub client ID");
  const ac = begin();
  try {
    const { ok, json } = await postForm("https://github.com/login/device/code", { client_id: clientId, scope: "read:user user:email" }, ac.signal);
    const deviceCode = str(json.device_code);
    const userCode = str(json.user_code);
    if (!ok || !deviceCode || !userCode) {
      const e = str(json.error);
      if (e === "device_flow_disabled") throw new Error("Device flow is turned off for this GitHub OAuth app. Tick \"Enable Device Flow\" in the app's settings on GitHub.");
      if (e === "incorrect_client_credentials" || e === "Not Found" || (!e && !ok)) throw new Error("GitHub did not accept the client ID. Check NEXT_PUBLIC_GITHUB_CLIENT_ID in .env.local.");
      throw new Error(str(json.error_description) || e || "GitHub did not return a device code.");
    }
    const vu = str(json.verification_uri);
    const verificationUri = vu?.startsWith("https://github.com/") ? vu : "https://github.com/login/device";
    await openInBrowser(verificationUri).catch(() => {
      /* the code and link are shown in Firecave too; the user can open it by hand */
    });
    const interval = Number(json.interval);
    const expiresIn = Number(json.expires_in);
    return {
      userCode,
      verificationUri,
      deviceCode,
      interval: Number.isFinite(interval) && interval > 0 ? interval : 5,
      expiresIn: Number.isFinite(expiresIn) && expiresIn > 0 ? expiresIn : 900,
    };
  } finally {
    end(ac);
  }
}

/** Step 2 of GitHub device flow: wait until the user approves, then return the access token. */
export async function githubWait(cfg: { clientId: string; deviceCode: string; interval: number }): Promise<{ accessToken: string }> {
  const clientId = checkId(cfg?.clientId, "GitHub client ID");
  const deviceCode = String(cfg?.deviceCode ?? "");
  if (!/^[\w-]{10,200}$/.test(deviceCode)) throw new Error("Invalid device code.");
  // GitHub's interval is the minimum; never poll faster than 5s, never slower than 60s.
  let interval = Math.min(Math.max(Number(cfg?.interval) || 5, 5), 60);
  const ac = begin();
  const { signal } = ac;
  // Device codes live 15 minutes by default; expired_token ends the loop earlier if GitHub says so.
  const deadline = Date.now() + 15 * 60_000 + 30_000;
  try {
    while (Date.now() < deadline) {
      await sleep(interval * 1000, signal);
      let res: Awaited<ReturnType<typeof postForm>>;
      try {
        res = await postForm(
          "https://github.com/login/oauth/access_token",
          { client_id: clientId, device_code: deviceCode, grant_type: "urn:ietf:params:oauth:grant-type:device_code" },
          signal,
        );
      } catch (e) {
        if (signal.aborted) throw e;
        // A dropped request (Wi-Fi blip) should not end the sign-in; back off and keep polling.
        interval = Math.min(interval + 5, 60);
        continue;
      }
      const j = res.json;
      const token = str(j.access_token);
      if (token) return { accessToken: token };
      const err = str(j.error);
      if (err === "authorization_pending") continue;
      if (err === "slow_down") {
        const next = Number(j.interval);
        interval = Math.min(Number.isFinite(next) && next > interval ? next : interval + 5, 60);
        continue;
      }
      if (err === "access_denied") throw new Error("Sign-in cancelled.");
      if (err === "expired_token" || err === "token_expired") throw new Error("The code expired. Try again.");
      if (err === "device_flow_disabled") throw new Error("Device flow is turned off for this GitHub OAuth app. Tick \"Enable Device Flow\" in the app's settings on GitHub.");
      if (err === "incorrect_device_code") throw new Error("GitHub did not recognise this code. Try again.");
      throw new Error(str(j.error_description) || err || "GitHub sign-in failed.");
    }
    throw new Error("Sign-in timed out. Try again.");
  } finally {
    end(ac);
  }
}
