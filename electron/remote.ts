import http from "node:http";
import net from "node:net";
import crypto from "node:crypto";
import os from "node:os";
import path from "node:path";
import { promises as fs } from "node:fs";
import { app } from "electron";
import type { RemoteConfig } from "../shared/types";
import { GoogleVerifyError, SessionStore, verifyFirebaseIdToken } from "./google-verify";

type Handler = (...args: unknown[]) => unknown;

const MAX_BODY = 20 * 1024 * 1024;
const MAX_AUTH_BODY = 16 * 1024;
const MAX_FAILS = 8;
const LOCKOUT_MS = 5 * 60_000;
/** Google sign-in attempts allowed per client and in total, per window. */
const AUTH_WINDOW_MS = 10 * 60_000;
const AUTH_PER_CLIENT = 10;
const AUTH_TOTAL = 40;
const SESSION_HEADER = "x-firecave-session";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".txt": "text/plain; charset=utf-8",
};

// Marks the page as served by the remote server. A cookie (not injected HTML) keeps hydration clean.
const REMOTE_COOKIE = "lc_remote=1; Path=/; SameSite=Lax";

export function newToken(): string {
  return crypto.randomBytes(24).toString("base64url");
}

function digest(s: string): Buffer {
  return crypto.createHash("sha256").update(s).digest();
}

export interface RemoteGoogle {
  /** Every /api call except ping and auth/google also needs a Google-verified session */
  required: boolean;
  /** Firebase project whose ID tokens are accepted; without it nobody can verify */
  projectId?: string;
  /** Allowed Google account emails (compared lower-cased) */
  allowedEmails: string[];
}

export interface RemoteOptions {
  config: RemoteConfig;
  token: string;
  /** Only these channels are callable over the network. */
  handlers: Record<string, Handler>;
  /** Folder with the static Next export (production). */
  staticDir: string;
  /** In dev, proxy page requests to the Next dev server instead. */
  devProxyPort?: number;
  google: RemoteGoogle;
}

/**
 * Optional HTTP server that lets another device drive this app (LAN, or the internet through a Cloudflare tunnel).
 * LAN/local: everything under /api (except an empty ping) needs the bearer token, plus a Google-verified session when
 * google.required is set. Internet: there is no token; everything except ping and auth/google needs a Google-verified
 * session for an allowed account. Pages and assets are static and hold no secrets.
 */
export class RemoteServer {
  private server: http.Server | null = null;
  /** Open event streams -> id of the Google session they were opened with (null = none) */
  private sse = new Map<http.ServerResponse, string | null>();
  private fails = new Map<string, { n: number; until: number }>();
  private authHits = new Map<string, number[]>();
  private authTotal: number[] = [];
  private tokenDigest: Buffer = Buffer.alloc(0);
  private opts: RemoteOptions | null = null;
  private google: RemoteGoogle = { required: false, allowedEmails: [] };
  private sessions: SessionStore;
  lastError: string | undefined;

  /**
   * `sessionFile`: where Google-verified session digests persist across restarts. Defaults to
   * <userData>/remote-sessions.json; pass null to keep sessions in memory only.
   */
  constructor(sessionFile?: string | null) {
    this.sessions = new SessionStore(
      sessionFile === null ? undefined : (sessionFile ?? (() => path.join(app.getPath("userData"), "remote-sessions.json"))),
    );
  }

  get running(): boolean {
    return !!this.server?.listening;
  }
  get clients(): number {
    return this.sse.size;
  }
  /** Devices currently holding a valid Google-verified session */
  get sessionCount(): number {
    return this.sessions.size;
  }

  setToken(token: string): void {
    this.tokenDigest = digest(token);
    // Drop existing event streams so old tokens stop receiving output.
    for (const r of this.sse.keys()) r.end();
    this.sse.clear();
  }

  /** Live update of the Google requirement / allowlist. Sessions whose email is no longer allowed are dropped. */
  setGoogle(google: RemoteGoogle): void {
    const allowed = new Set((google?.allowedEmails ?? []).map((e) => String(e).trim().toLowerCase()).filter(Boolean));
    this.google = { required: !!google?.required, projectId: google?.projectId || undefined, allowedEmails: [...allowed] };
    this.sessions.dropWhere((email) => !allowed.has(email));
    this.closeStaleStreams();
  }

  /** Revoke every Google-verified session (e.g. when the access token is regenerated). */
  revokeSessions(): void {
    this.sessions.clear();
    this.closeStaleStreams();
  }

  /** End event streams whose session is gone, or that have none while Google is required. */
  private closeStaleStreams(): void {
    for (const [r, sid] of this.sse) {
      if (sid ? !this.sessions.has(sid) : this.google.required) {
        r.end();
        this.sse.delete(r);
      }
    }
  }

  urls(config: RemoteConfig): string[] {
    // "local" and "internet" listen on loopback only; for "internet" the Cloudflare tunnel is the way in.
    if (config.access !== "lan") return [`http://127.0.0.1:${config.port}`];
    const out: string[] = [];
    for (const list of Object.values(os.networkInterfaces())) {
      for (const i of list ?? []) if (i.family === "IPv4" && !i.internal) out.push(`http://${i.address}:${config.port}`);
    }
    return out.length ? out : [`http://127.0.0.1:${config.port}`];
  }

  /** Push any JSON message to every connected device (run output and sync updates share one stream). */
  broadcast(msg: object): void {
    if (this.sse.size === 0) return;
    const data = `data: ${JSON.stringify(msg)}\n\n`;
    for (const r of this.sse.keys()) r.write(data);
  }

  async start(opts: RemoteOptions): Promise<void> {
    await this.stop();
    this.opts = opts;
    this.lastError = undefined;
    this.setToken(opts.token);
    this.setGoogle(opts.google);
    const server = http.createServer((req, res) => {
      this.handle(req, res).catch((e) => {
        if (!res.headersSent) res.writeHead(500, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: false, error: e instanceof Error ? e.message : "Server error" }));
      });
    });
    if (opts.devProxyPort) {
      // Dev only: Next's hot-reload socket must reach the dev server too, or the page never hydrates.
      const port = opts.devProxyPort;
      server.on("upgrade", (req, socket, head) => {
        const target = pagePath(req.url);
        if (!target) {
          socket.destroy();
          return;
        }
        const up = net.connect(port, "127.0.0.1", () => {
          let raw = `${req.method} ${target} HTTP/1.1\r\n`;
          for (let i = 0; i < req.rawHeaders.length; i += 2) {
            const k = req.rawHeaders[i];
            const lower = k.toLowerCase();
            if (lower === "origin" || lower === "referer") continue;
            raw += `${k}: ${lower === "host" ? `127.0.0.1:${port}` : req.rawHeaders[i + 1]}\r\n`;
          }
          up.write(raw + "\r\n");
          if (head.length) up.write(head);
          socket.pipe(up);
          up.pipe(socket);
        });
        up.on("error", () => socket.destroy());
        socket.on("error", () => up.destroy());
      });
    }
    server.on("error", (e) => {
      this.lastError = e.message;
    });
    await new Promise<void>((resolve, reject) => {
      server.once("error", reject);
      server.listen(opts.config.port, opts.config.access === "lan" ? "0.0.0.0" : "127.0.0.1", () => resolve());
    }).catch((e: Error) => {
      this.lastError = e.message;
      throw e;
    });
    this.server = server;
  }

  async stop(): Promise<void> {
    for (const r of this.sse.keys()) r.end();
    this.sse.clear();
    const s = this.server;
    this.server = null;
    if (s) await new Promise<void>((resolve) => s.close(() => resolve()));
  }

  /**
   * Who is calling, for rate limits. Behind the Cloudflare tunnel every request arrives from loopback, so use the
   * address Cloudflare reports (it overwrites CF-Connecting-IP; in that mode the server only listens on loopback).
   */
  private clientIp(req: http.IncomingMessage): string {
    const ip = req.socket.remoteAddress ?? "unknown";
    const cf = req.headers["cf-connecting-ip"];
    if (this.opts?.config.access === "internet" && typeof cf === "string" && cf && cf.length < 64 && isLoopback(ip)) return "cf:" + cf;
    return ip;
  }

  /** "internet" is Google-only: no bearer token at all; every device signs in with an allowed Google account. */
  private get tokenRequired(): boolean {
    return this.opts?.config.access !== "internet";
  }

  /** Answers 429 and returns false while this client is locked out after too many bad tokens. */
  private notLockedOut(req: http.IncomingMessage, res: http.ServerResponse): boolean {
    const f = this.fails.get(this.clientIp(req));
    if (f && f.until > Date.now()) {
      res.writeHead(429, { "content-type": "application/json", "retry-after": "300" });
      res.end(JSON.stringify({ ok: false, error: "Too many failed attempts. Try again in a few minutes." }));
      return false;
    }
    return true;
  }

  private bearer(req: http.IncomingMessage): string {
    const h = req.headers.authorization ?? "";
    return h.startsWith("Bearer ") ? h.slice(7) : "";
  }

  private authorized(req: http.IncomingMessage, res: http.ServerResponse): boolean {
    const ip = this.clientIp(req);
    if (!this.notLockedOut(req, res)) return false;
    const given = this.bearer(req);
    if (given && crypto.timingSafeEqual(digest(given), this.tokenDigest)) {
      this.fails.delete(ip);
      return true;
    }
    const f = this.fails.get(ip);
    const n = (f?.n ?? 0) + 1;
    this.fails.set(ip, { n, until: n >= MAX_FAILS ? Date.now() + LOCKOUT_MS : 0 });
    res.writeHead(401, { "content-type": "application/json" });
    res.end(JSON.stringify({ ok: false, error: "Unauthorized" }));
    return false;
  }

  private async handle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    const opts = this.opts!;
    const url = new URL(req.url ?? "/", "http://localhost");
    res.setHeader("x-content-type-options", "nosniff");
    res.setHeader("referrer-policy", "no-referrer");
    res.setHeader("x-frame-options", "DENY");

    if (url.pathname.startsWith("/api/")) {
      res.setHeader("cache-control", "no-store");
      const tokenRequired = this.tokenRequired;
      // Google is always required without a token (internet); fail closed even if the config said otherwise.
      const googleRequired = this.google.required || !tokenRequired;

      // Ping works without credentials so a new device can learn what to ask for. Without a valid token (where one
      // is required) it reveals nothing beyond that.
      if (url.pathname === "/api/ping" && req.method === "GET") {
        if (tokenRequired && !this.bearer(req)) {
          if (!this.notLockedOut(req, res)) return;
          return sendJson(res, 200, { ok: true, tokenRequired: true, google: false, verified: false });
        }
        if (tokenRequired && !this.authorized(req, res)) return;
        return sendJson(res, 200, { ok: true, tokenRequired, google: googleRequired, verified: this.verifiedSession(req) !== null });
      }

      if (tokenRequired && !this.authorized(req, res)) return;

      if (url.pathname === "/api/auth/google") {
        if (req.method !== "POST") return sendJson(res, 405, { ok: false, error: "method_not_allowed" });
        return this.authGoogle(req, res);
      }

      const session = this.verifiedSession(req);
      const verified = session !== null;

      if (googleRequired && !verified) {
        sendJson(res, 403, { ok: false, error: "google_required", message: "Sign in with an allowed Google account." });
        return;
      }

      if (url.pathname === "/api/events" && req.method === "GET") {
        res.writeHead(200, { "content-type": "text/event-stream", connection: "keep-alive", "x-accel-buffering": "no" });
        res.write(": connected\n\n");
        this.sse.set(res, session ? session.id : null);
        const beat = setInterval(() => res.write(": hb\n\n"), 20_000);
        req.on("close", () => {
          clearInterval(beat);
          this.sse.delete(res);
        });
        return;
      }

      const m = /^\/api\/rpc\/([\w:.-]+)$/.exec(url.pathname);
      if (m && req.method === "POST") {
        const fn = Object.prototype.hasOwnProperty.call(opts.handlers, m[1]) ? opts.handlers[m[1]] : undefined;
        if (!fn) {
          res.writeHead(404, { "content-type": "application/json" });
          res.end(JSON.stringify({ ok: false, error: "Unknown channel" }));
          return;
        }
        const body = await readBody(req, MAX_BODY);
        const args = body ? (JSON.parse(body) as unknown) : [];
        const result = await fn(...(Array.isArray(args) ? args : []));
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify({ ok: true, result: result ?? null }));
        return;
      }

      res.writeHead(404, { "content-type": "application/json" });
      res.end('{"ok":false,"error":"Not found"}');
      return;
    }

    // Anything that decodes to an /api path but was not routed above never reaches the dev proxy or the disk.
    const target = pagePath(req.url);
    if (!target) {
      sendJson(res, 404, { ok: false, error: "Not found" });
      return;
    }
    if (opts.devProxyPort) return proxyDev(req, res, opts.devProxyPort, target);
    if (req.method !== "GET" && req.method !== "HEAD") {
      res.writeHead(405);
      res.end();
      return;
    }
    await serveStatic(opts.staticDir, url.pathname, res);
  }

  /** The caller's Google session, only while its email is still allowed (setGoogle prunes too; belt and braces). */
  private verifiedSession(req: http.IncomingMessage): { id: string; email: string } | null {
    const s = this.sessions.check(req.headers[SESSION_HEADER]);
    return s && this.google.allowedEmails.includes(s.email) ? s : null;
  }

  /** Sliding-window limit for Google sign-in attempts. Answers 429 and returns false when exceeded. */
  private authAllowed(req: http.IncomingMessage, res: http.ServerResponse): boolean {
    const now = Date.now();
    const ip = this.clientIp(req);
    const mine = (this.authHits.get(ip) ?? []).filter((t) => now - t < AUTH_WINDOW_MS);
    this.authTotal = this.authTotal.filter((t) => now - t < AUTH_WINDOW_MS);
    if (mine.length >= AUTH_PER_CLIENT || this.authTotal.length >= AUTH_TOTAL) {
      this.authHits.set(ip, mine);
      res.writeHead(429, { "content-type": "application/json", "retry-after": "600" });
      res.end(JSON.stringify({ ok: false, error: "rate_limited", message: "Too many sign-in attempts. Try again in a few minutes." }));
      return false;
    }
    mine.push(now);
    this.authTotal.push(now);
    this.authHits.set(ip, mine);
    if (this.authHits.size > 1000) {
      for (const [k, v] of this.authHits) if (!v.some((t) => now - t < AUTH_WINDOW_MS)) this.authHits.delete(k);
    }
    return true;
  }

  /** POST /api/auth/google { idToken } -> { ok, session, email }. The ID token is never logged or echoed. */
  private async authGoogle(req: http.IncomingMessage, res: http.ServerResponse): Promise<void> {
    if (!this.authAllowed(req, res)) return;
    const projectId = this.google.projectId;
    if (!projectId) {
      sendJson(res, 503, { ok: false, error: "not_configured", message: "Google verification is not set up in this Firecave build." });
      return;
    }
    let idToken: unknown;
    try {
      const body = await readBody(req, MAX_AUTH_BODY);
      idToken = (JSON.parse(body) as { idToken?: unknown } | null)?.idToken;
    } catch {
      if (!res.destroyed) sendJson(res, 400, { ok: false, error: "bad_request", message: "Send JSON { idToken } (max 16 KB)." });
      return;
    }
    let email: string;
    try {
      ({ email } = await verifyFirebaseIdToken(idToken, projectId));
    } catch (e) {
      if (e instanceof GoogleVerifyError) sendJson(res, e.status, { ok: false, error: e.code, message: e.message });
      else sendJson(res, 401, { ok: false, error: "invalid_token", message: "Could not verify the sign-in." });
      return;
    }
    // Read the allowlist again: it may have changed while certificates were being fetched.
    if (!this.google.allowedEmails.includes(email)) {
      sendJson(res, 403, {
        ok: false,
        error: "not_allowed",
        message: `${email} is not allowed to use this Firecave. Add it under Settings → Remote on the computer.`,
      });
      return;
    }
    const session = this.sessions.create(email);
    sendJson(res, 200, { ok: true, session, email });
  }
}

function sendJson(res: http.ServerResponse, status: number, body: object): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
}

function isLoopback(ip: string): boolean {
  return ip === "127.0.0.1" || ip === "::1" || ip === "::ffff:127.0.0.1";
}

/**
 * Normalised path (+ query) for page/asset requests, or null when it resolves to the API namespace in any
 * spelling (percent-encoding, case, backslashes, dot segments) or cannot be parsed.
 */
function pagePath(rawUrl: string | undefined): string | null {
  let u: URL;
  try {
    u = new URL(rawUrl ?? "/", "http://localhost");
  } catch {
    return null;
  }
  let decoded: string;
  try {
    decoded = decodeURIComponent(u.pathname);
  } catch {
    return null;
  }
  const norm = path.posix.normalize(decoded.replace(/\\/g, "/")).toLowerCase();
  if (norm === "/api" || norm.startsWith("/api/")) return null;
  return u.pathname + u.search;
}

function readBody(req: http.IncomingMessage, limit: number): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (c: Buffer) => {
      size += c.length;
      if (size > limit) {
        reject(new Error("Request too large"));
        req.destroy();
        return;
      }
      chunks.push(c);
    });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

async function serveStatic(root: string, pathname: string, res: http.ServerResponse): Promise<void> {
  let rel: string;
  try {
    rel = decodeURIComponent(pathname);
  } catch {
    res.writeHead(400);
    res.end();
    return;
  }
  const rootAbs = path.resolve(root);
  let target = path.resolve(rootAbs, "." + rel);
  if (target !== rootAbs && !target.startsWith(rootAbs + path.sep)) {
    res.writeHead(403);
    res.end();
    return;
  }
  try {
    if ((await fs.stat(target)).isDirectory()) target = path.join(target, "index.html");
    const data = await fs.readFile(target);
    const ext = path.extname(target).toLowerCase();
    const type = MIME[ext] ?? "application/octet-stream";
    res.writeHead(200, ext === ".html" ? { "content-type": type, "set-cookie": REMOTE_COOKIE } : { "content-type": type });
    res.end(data);
  } catch {
    res.writeHead(404, { "content-type": "text/plain" });
    res.end("Not found. Build the app first (npm run build:web).");
  }
}

function proxyDev(req: http.IncomingMessage, res: http.ServerResponse, port: number, target: string): void {
  // Next's dev server refuses requests whose Origin is a LAN address, which leaves other devices with a
  // blank page. Dev-only proxy, so present the request as local by dropping those headers.
  // Credentials are for this server only; the dev server never sees them.
  const { origin: _o, referer: _r, authorization: _a, [SESSION_HEADER]: _s, ...rest } = req.headers;
  const up = http.request(
    { host: "127.0.0.1", port, path: target, method: req.method, headers: { ...rest, host: `127.0.0.1:${port}`, "accept-encoding": "identity" } },
    (r) => {
      const html = String(r.headers["content-type"] ?? "").includes("text/html");
      res.writeHead(r.statusCode ?? 200, html ? { ...r.headers, "set-cookie": REMOTE_COOKIE } : r.headers);
      r.pipe(res);
    },
  );
  up.on("error", () => {
    res.writeHead(502);
    res.end("Dev server not reachable");
  });
  req.pipe(up);
}
