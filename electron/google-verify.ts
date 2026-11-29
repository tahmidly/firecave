import crypto from "node:crypto";
import path from "node:path";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";

/**
 * Google sign-in checks for remote devices, using node:crypto only.
 *
 * A remote device signs in with Google on the Firebase project's own hosting domain (see
 * hosting/firecave-remote-login.html) and hands us the resulting Firebase ID token. We verify it the way the
 * Firebase Admin SDK does: RS256 against Google's published certificates, then the standard claims.
 */

const CERTS_URL = "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";
const SKEW_S = 120;
const MAX_TOKEN_LEN = 8192;

export class GoogleVerifyError extends Error {
  constructor(
    /** Machine-readable reason, safe to send to the client */
    readonly code: "invalid_token" | "expired" | "wrong_provider" | "email_unverified" | "verify_unavailable",
    readonly status: 400 | 401 | 503,
    message: string,
  ) {
    super(message);
  }
}

export interface VerifiedGoogleUser {
  uid: string;
  /** Lower-cased */
  email: string;
}

type CertMap = Record<string, crypto.KeyObject>;

/** Fetches Google's signing certificates, honouring Cache-Control max-age. */
export class CertCache {
  private keys: CertMap = {};
  private expires = 0;
  private fetchedAt = 0;
  private inflight: Promise<void> | null = null;

  constructor(private readonly fetchImpl: typeof fetch = (...a) => fetch(...a)) {}

  async get(kid: string): Promise<crypto.KeyObject | undefined> {
    const now = Date.now();
    if (now >= this.expires) await this.refresh();
    // Keys rotate; an unknown kid justifies one early refetch (at most once a minute).
    else if (!this.keys[kid] && now - this.fetchedAt > 60_000) await this.refresh();
    return Object.prototype.hasOwnProperty.call(this.keys, kid) ? this.keys[kid] : undefined;
  }

  private refresh(): Promise<void> {
    this.inflight ??= this.load().finally(() => {
      this.inflight = null;
    });
    return this.inflight;
  }

  private async load(): Promise<void> {
    let res: Response;
    try {
      res = await this.fetchImpl(CERTS_URL, { signal: AbortSignal.timeout(10_000) });
    } catch {
      throw new GoogleVerifyError("verify_unavailable", 503, "Could not reach Google to check the sign-in. Try again.");
    }
    if (!res.ok) throw new GoogleVerifyError("verify_unavailable", 503, `Google certificate request failed (${res.status}).`);
    const body = (await res.json()) as Record<string, unknown>;
    const keys: CertMap = {};
    for (const [kid, pem] of Object.entries(body ?? {})) {
      if (typeof pem !== "string") continue;
      try {
        keys[kid] = new crypto.X509Certificate(pem).publicKey;
      } catch {
        /* skip unparsable entries */
      }
    }
    if (!Object.keys(keys).length) throw new GoogleVerifyError("verify_unavailable", 503, "Google returned no signing certificates.");
    const m = /max-age=(\d+)/i.exec(res.headers.get("cache-control") ?? "");
    const maxAge = Math.min(Math.max(m ? Number(m[1]) : 3600, 60), 24 * 3600);
    this.keys = keys;
    this.fetchedAt = Date.now();
    this.expires = this.fetchedAt + maxAge * 1000;
  }
}

const defaultCerts = new CertCache();

function b64urlJson(part: string): Record<string, unknown> {
  const v = JSON.parse(Buffer.from(part, "base64url").toString("utf8")) as unknown;
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new Error("not an object");
  return v as Record<string, unknown>;
}

const bad = (msg: string, status: 400 | 401 = 401) => new GoogleVerifyError("invalid_token", status, msg);

/**
 * Verify a Firebase ID token produced by a Google sign-in. Throws GoogleVerifyError; never includes the token in
 * error messages. The caller still has to check the email against its allowlist.
 */
export async function verifyFirebaseIdToken(
  idToken: unknown,
  projectId: string,
  opts: { certs?: { get(kid: string): Promise<crypto.KeyObject | undefined> }; now?: number } = {},
): Promise<VerifiedGoogleUser> {
  if (!projectId) throw new GoogleVerifyError("verify_unavailable", 503, "Google verification is not configured.");
  if (typeof idToken !== "string" || !idToken || idToken.length > MAX_TOKEN_LEN) throw bad("Missing or oversized ID token.", 400);
  const parts = idToken.split(".");
  if (parts.length !== 3 || parts.some((p) => !/^[A-Za-z0-9_-]+$/.test(p))) throw bad("Malformed ID token.", 400);

  let header: Record<string, unknown>;
  let payload: Record<string, unknown>;
  try {
    header = b64urlJson(parts[0]);
    payload = b64urlJson(parts[1]);
  } catch {
    throw bad("Malformed ID token.", 400);
  }
  if (header.alg !== "RS256") throw bad("Unexpected token algorithm.");
  if (typeof header.kid !== "string" || !header.kid || header.kid.length > 128) throw bad("Token has no key id.");

  const key = await (opts.certs ?? defaultCerts).get(header.kid);
  if (!key) throw bad("Token was signed with an unknown key.");
  const sig = Buffer.from(parts[2], "base64url");
  const ok = crypto.verify("RSA-SHA256", Buffer.from(`${parts[0]}.${parts[1]}`), key, sig);
  if (!ok) throw bad("Token signature is invalid.");

  const now = Math.floor((opts.now ?? Date.now()) / 1000);
  const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : NaN);
  const exp = num(payload.exp);
  const iat = num(payload.iat);
  const authTime = num(payload.auth_time);
  if (payload.aud !== projectId) throw bad("Token is for a different Firebase project.");
  if (payload.iss !== `https://securetoken.google.com/${projectId}`) throw bad("Token issuer is wrong.");
  if (!(exp > iat) || !(iat <= now + SKEW_S) || !(authTime <= now + SKEW_S) || exp - iat > 2 * 3600) throw bad("Token times are invalid.");
  if (!(exp > now - SKEW_S)) throw new GoogleVerifyError("expired", 401, "Sign-in expired. Sign in again.");
  if (typeof payload.sub !== "string" || !payload.sub || payload.sub.length > 128) throw bad("Token has no subject.");
  const fb = payload.firebase as { sign_in_provider?: unknown } | undefined;
  if (!fb || typeof fb !== "object" || fb.sign_in_provider !== "google.com")
    throw new GoogleVerifyError("wrong_provider", 401, "Sign in with Google (other providers are not accepted).");
  if (typeof payload.email !== "string" || !payload.email.includes("@")) throw bad("Token has no email address.");
  if (payload.email_verified !== true) throw new GoogleVerifyError("email_unverified", 401, "That Google account's email is not verified.");
  return { uid: payload.sub, email: payload.email.trim().toLowerCase() };
}

// ---------------------------------------------------------------------------------------------------------------
// Sessions

export const SESSION_TTL_MS = 30 * 24 * 3600 * 1000;
export const MAX_SESSIONS = 20;

interface Session {
  /** Non-secret handle, used to match open event streams */
  id: string;
  /** SHA-256 of the session token; the token itself is never stored */
  digest: Buffer;
  email: string;
  created: number;
}

const sha256 = (s: string) => crypto.createHash("sha256").update(s).digest();

/**
 * Google-verified device sessions. Only SHA-256 digests are kept (in memory and in the optional JSON file),
 * so a copy of the file cannot be replayed as a session.
 */
export class SessionStore {
  private list: Session[] = [];
  private loaded = false;

  /** `file` = where to persist digests (or a function that resolves it lazily); omit for memory only. */
  constructor(private readonly file?: string | (() => string | undefined)) {}

  private path(): string | undefined {
    try {
      return typeof this.file === "function" ? this.file() : this.file;
    } catch {
      return undefined;
    }
  }

  private ensureLoaded(): void {
    if (this.loaded) return;
    this.loaded = true;
    const p = this.path();
    if (!p) return;
    try {
      const raw = JSON.parse(readFileSync(p, "utf8")) as { v?: number; sessions?: unknown[] };
      for (const s of Array.isArray(raw?.sessions) ? raw.sessions : []) {
        const o = s as Record<string, unknown>;
        if (typeof o.id !== "string" || typeof o.d !== "string" || typeof o.email !== "string" || typeof o.created !== "number") continue;
        const digest = Buffer.from(o.d, "base64");
        if (digest.length !== 32) continue;
        this.list.push({ id: o.id, digest, email: o.email, created: o.created });
      }
    } catch {
      /* no file yet, or unreadable: start empty */
    }
    this.prune(false);
  }

  private save(): void {
    const p = this.path();
    if (!p) return;
    try {
      mkdirSync(path.dirname(p), { recursive: true });
      const data = JSON.stringify({
        v: 1,
        sessions: this.list.map((s) => ({ id: s.id, d: s.digest.toString("base64"), email: s.email, created: s.created })),
      });
      const tmp = `${p}.${process.pid}.tmp`;
      writeFileSync(tmp, data, { mode: 0o600 });
      renameSync(tmp, p);
    } catch {
      /* persistence is best effort: sessions still work for this run */
    }
  }

  /** Drop expired sessions. Returns the ids removed. */
  private prune(persist = true): string[] {
    const cutoff = Date.now() - SESSION_TTL_MS;
    const gone = this.list.filter((s) => s.created < cutoff).map((s) => s.id);
    if (gone.length) {
      this.list = this.list.filter((s) => s.created >= cutoff);
      if (persist) this.save();
    }
    return gone;
  }

  get size(): number {
    this.ensureLoaded();
    this.prune();
    return this.list.length;
  }

  /** Create a session for a verified email; returns the opaque token (shown to the device once). */
  create(email: string): string {
    this.ensureLoaded();
    this.prune(false);
    const token = "fcs_" + crypto.randomBytes(32).toString("base64url");
    this.list.push({ id: crypto.randomBytes(8).toString("hex"), digest: sha256(token), email, created: Date.now() });
    // Keep the newest MAX_SESSIONS.
    if (this.list.length > MAX_SESSIONS) this.list = this.list.sort((a, b) => a.created - b.created).slice(-MAX_SESSIONS);
    this.save();
    return token;
  }

  /** Constant-time lookup: every stored digest is compared, no early exit. */
  check(token: unknown): { id: string; email: string } | null {
    if (typeof token !== "string" || token.length < 20 || token.length > 200) return null;
    this.ensureLoaded();
    const d = sha256(token);
    const cutoff = Date.now() - SESSION_TTL_MS;
    let hit: Session | null = null;
    for (const s of this.list) {
      if (crypto.timingSafeEqual(d, s.digest) && s.created >= cutoff) hit = s;
    }
    return hit ? { id: hit.id, email: hit.email } : null;
  }

  has(id: string): boolean {
    this.ensureLoaded();
    return this.list.some((s) => s.id === id);
  }

  /** Remove sessions matching `pred`; returns removed ids. */
  dropWhere(pred: (email: string) => boolean): string[] {
    this.ensureLoaded();
    const gone = this.list.filter((s) => pred(s.email)).map((s) => s.id);
    if (gone.length) {
      this.list = this.list.filter((s) => !pred(s.email));
      this.save();
    }
    return gone;
  }

  clear(): void {
    this.ensureLoaded();
    this.list = [];
    this.save();
  }
}
