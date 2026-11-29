import { spawn, spawnSync, execFile, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import https from "node:https";
import path from "node:path";
import zlib from "node:zlib";
import { createReadStream, existsSync, promises as fs, statSync } from "node:fs";
import { promisify } from "node:util";
import type { TunnelStatus } from "../shared/types";

/**
 * Cloudflare Tunnel for remote access "internet".
 *
 * Firecave runs `cloudflared` itself. A cloudflared already on PATH is used as is; otherwise a pinned release is
 * downloaded from Cloudflare's GitHub releases into <userData>/bin and verified before it is ever executed:
 *  - the SHA-256 of every file is pinned below (taken from release CLOUDFLARED_VERSION);
 *  - before downloading, the release is fetched from the GitHub API and must agree with the pins: the "SHA256 Checksums"
 *    block in the release notes (Cloudflare's own list; for the macOS .tgz it is the hash of the binary inside) and
 *    GitHub's per-asset `digest` (sha256 computed by GitHub of the uploaded file). Any disagreement fails closed;
 *    if the API is unreachable (offline, rate-limited) the pins alone decide.
 *  - the downloaded file (and the binary extracted from a .tgz) must match the pins, or nothing is written.
 * A previously downloaded copy is re-hashed before every start.
 *
 * Tunnel tokens are only ever handed to cloudflared through the TUNNEL_TOKEN environment variable and never logged.
 */

export const CLOUDFLARED_VERSION = "2026.11.2";

interface Pin {
  asset: string;
  /** sha256 of the downloaded file (equals GitHub's asset digest) */
  file: string;
  /** sha256 of the executable (equals the release-notes checksum); same as `file` unless the asset is a .tgz */
  binary: string;
}

const PINS: Record<string, Pin> = {
  // No Windows arm64 build is published; Windows on Arm runs the x64 build under emulation.
  "win32-x64": { asset: "cloudflared-windows-amd64.exe", file: "555b46c85582461d189cac30d14ad05480d612613801be9f110b8ce08c5b2113", binary: "555b46c85582461d189cac30d14ad05480d612613801be9f110b8ce08c5b2113" },
  "win32-arm64": { asset: "cloudflared-windows-amd64.exe", file: "555b46c85582461d189cac30d14ad05480d612613801be9f110b8ce08c5b2113", binary: "555b46c85582461d189cac30d14ad05480d612613801be9f110b8ce08c5b2113" },
  "darwin-x64": { asset: "cloudflared-darwin-amd64.tgz", file: "6153d9ec629174882a3adbff2f7dc5a24b4f3bdd7ccc38eaa84fba26eb890311", binary: "870dc2094f98befdd993c455234562be4eee51f8fca6e2e356df4579fa7e6766" },
  "darwin-arm64": { asset: "cloudflared-darwin-arm64.tgz", file: "f6d58eeec91ad1ec5fd1f7e4a587303772929b2625be5d24068033851c36ff55", binary: "8654fbdc9057f3e13e95f7892f417f8643113bee1b91ee2388fd0acb05210d55" },
  "linux-x64": { asset: "cloudflared-linux-amd64", file: "56f13335143ec0e22772963290683a84a04114a35ec64cbc794a4d39ff9bb8cf", binary: "56f13335143ec0e22772963290683a84a04114a35ec64cbc794a4d39ff9bb8cf" },
  "linux-arm64": { asset: "cloudflared-linux-arm64", file: "04a7b7f08bce85d56b26ffe1fdbfbb21a074495a363d16f0783c40e25b5c5281", binary: "04a7b7f08bce85d56b26ffe1fdbfbb21a074495a363d16f0783c40e25b5c5281" },
};

const ALLOWED_HOSTS = new Set(["github.com", "api.github.com", "objects.githubusercontent.com", "release-assets.githubusercontent.com"]);
const EXE = process.platform === "win32" ? "cloudflared.exe" : "cloudflared";
const MAX_DOWNLOAD = 150 * 1024 * 1024;

// ---------- download + verification ----------

function get(url: string, onProgress?: (got: number, total: number) => void, redirects = 0, timeout = 30_000): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      return reject(new Error("Bad download URL"));
    }
    if (u.protocol !== "https:" || !ALLOWED_HOSTS.has(u.hostname)) return reject(new Error(`Refusing to download from ${u.host}`));
    const req = https.get(u, { headers: { "user-agent": "Firecave", accept: u.hostname === "api.github.com" ? "application/vnd.github+json" : "*/*" }, timeout }, (res) => {
      const code = res.statusCode ?? 0;
      if (code >= 300 && code < 400 && res.headers.location) {
        res.resume();
        if (redirects >= 5) return reject(new Error("Too many redirects"));
        return resolve(get(new URL(res.headers.location, u).toString(), onProgress, redirects + 1, timeout));
      }
      if (code !== 200) {
        res.resume();
        return reject(new Error(`Download failed (HTTP ${code})`));
      }
      const total = Number(res.headers["content-length"]) || 0;
      const chunks: Buffer[] = [];
      let got = 0;
      res.on("data", (c: Buffer) => {
        got += c.length;
        if (got > MAX_DOWNLOAD) {
          req.destroy(new Error("Download too large"));
          return;
        }
        chunks.push(c);
        onProgress?.(got, total);
      });
      res.on("end", () => resolve(Buffer.concat(chunks)));
      res.on("error", reject);
    });
    req.on("timeout", () => req.destroy(new Error("Download timed out")));
    req.on("error", reject);
  });
}

const sha256 = (b: Buffer) => crypto.createHash("sha256").update(b).digest("hex");

function sha256File(file: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const h = crypto.createHash("sha256");
    createReadStream(file)
      .on("data", (c) => h.update(c))
      .on("end", () => resolve(h.digest("hex")))
      .on("error", reject);
  });
}

/** Cross-check the pins with what the GitHub release says right now. Throws on any disagreement. */
async function checkReleaseMetadata(pin: Pin): Promise<void> {
  let rel: { tag_name?: string; body?: string; assets?: { name: string; digest?: string | null }[] };
  try {
    // Short timeout: a slow or rate-limited API must not hold up the tunnel (the pins still decide).
    rel = JSON.parse((await get(`https://api.github.com/repos/cloudflare/cloudflared/releases/tags/${CLOUDFLARED_VERSION}`, undefined, 0, 8_000)).toString("utf8"));
  } catch {
    return; // offline or rate-limited: the pinned hashes are still enforced on the download itself
  }
  if (rel.tag_name !== CLOUDFLARED_VERSION) throw new Error("cloudflared release metadata does not match the pinned version");
  const m = new RegExp(`^\\s*${pin.asset.replace(/[.]/g, "\\.")}:\\s*([0-9a-f]{64})\\s*$`, "m").exec(rel.body ?? "");
  if (!m) throw new Error("cloudflared release notes have no checksum for " + pin.asset);
  if (m[1] !== pin.binary) throw new Error("cloudflared release checksum does not match the pinned checksum");
  const digest = rel.assets?.find((a) => a.name === pin.asset)?.digest;
  if (digest && digest !== `sha256:${pin.file}`) throw new Error("cloudflared asset digest does not match the pinned checksum");
}

/** Pull the "cloudflared" file out of a .tar (the macOS release archive holds just that). */
function untarOne(tar: Buffer, want: string): Buffer | null {
  let off = 0;
  while (off + 512 <= tar.length) {
    const h = tar.subarray(off, off + 512);
    if (h.every((b) => b === 0)) break;
    const str = (a: number, b: number) => h.subarray(a, b).toString("utf8").replace(/\0.*$/s, "");
    const name = (str(345, 500) ? str(345, 500) + "/" : "") + str(0, 100);
    const size = parseInt(str(124, 136).trim() || "0", 8);
    const type = String.fromCharCode(h[156] || 48);
    const start = off + 512;
    if (!Number.isFinite(size) || size < 0 || start + size > tar.length) return null;
    if ((type === "0" || type === "\0") && path.posix.basename(name) === want) return tar.subarray(start, start + size);
    off = start + Math.ceil(size / 512) * 512;
  }
  return null;
}

/**
 * Make sure a verified cloudflared exists in binDir and return its path. Downloads and verifies the pinned release
 * when needed. onProgress gets 0–1.
 */
export async function ensureCloudflared(binDir: string, onProgress?: (p: number) => void): Promise<string> {
  const pin = PINS[`${process.platform}-${process.arch}`];
  if (!pin) throw new Error(`No cloudflared download for ${process.platform}/${process.arch}. Install cloudflared yourself and restart Firecave.`);
  const target = path.join(binDir, EXE);
  if (existsSync(target) && (await sha256File(target).catch(() => "")) === pin.binary) return target;

  await checkReleaseMetadata(pin);
  onProgress?.(0);
  const file = await get(`https://github.com/cloudflare/cloudflared/releases/download/${CLOUDFLARED_VERSION}/${pin.asset}`, (got, total) => {
    if (total) onProgress?.(Math.min(0.99, got / total));
  });
  if (sha256(file) !== pin.file) throw new Error("Downloaded cloudflared failed its checksum check; it was not installed");
  let bin = file;
  if (pin.asset.endsWith(".tgz")) {
    const tar = await promisify(zlib.gunzip)(file);
    const found = untarOne(tar, "cloudflared");
    if (!found) throw new Error("cloudflared archive did not contain the program");
    bin = Buffer.from(found);
  }
  if (sha256(bin) !== pin.binary) throw new Error("Downloaded cloudflared failed its checksum check; it was not installed");

  await fs.mkdir(binDir, { recursive: true });
  const tmp = target + `.${process.pid}.tmp`;
  await fs.writeFile(tmp, bin, { mode: 0o755 });
  await fs.rm(target, { force: true });
  await fs.rename(tmp, target);
  onProgress?.(1);
  return target;
}

/** A cloudflared the user installed themselves, if any. */
function findOnPath(): string | null {
  for (const dir of (process.env.PATH ?? "").split(path.delimiter)) {
    if (!dir) continue;
    const p = path.join(dir.replace(/^"|"$/g, ""), EXE);
    try {
      if (statSync(p).isFile()) return p;
    } catch {
      /* not here */
    }
  }
  return null;
}

function versionOf(bin: string): Promise<string | undefined> {
  return new Promise((resolve) => {
    execFile(bin, ["--version"], { timeout: 10_000, windowsHide: true }, (_err, stdout, stderr) => {
      resolve(/version\s+(\d+\.\d+\.\d+)/.exec(`${stdout}${stderr}`)?.[1]);
    });
  });
}

// ---------- process management ----------

export interface TunnelOptions {
  /** Local port of the remote-control server (bound to 127.0.0.1) */
  port: number;
  /** Named-tunnel token; quick tunnel (random trycloudflare.com address) when absent */
  token?: string | null;
}

const QUICK_URL = /https:\/\/[a-z0-9-]+\.trycloudflare\.com/;
const REGISTERED = /Registered tunnel connection|Connection [0-9a-f-]+ registered/i;
const MAX_FAILS = 8;

export class TunnelManager {
  status: TunnelStatus = { state: "off", mode: "quick" };
  private child: ChildProcess | null = null;
  private want: (TunnelOptions & { key: string }) | null = null;
  private gen = 0;
  private fails = 0;
  private retry: NodeJS.Timeout | null = null;
  private stable: NodeJS.Timeout | null = null;
  private binary: Promise<string> | null = null;

  constructor(
    private binDir: string,
    private onChange: () => void,
  ) {}

  private set(s: Partial<TunnelStatus>, replace = false) {
    this.status = replace ? ({ mode: this.status.mode, ...s } as TunnelStatus) : { ...this.status, ...s };
    this.onChange();
  }

  /** Start (or keep running) a tunnel for these options. Changing port or token restarts it. */
  async start(opts: TunnelOptions): Promise<void> {
    const key = `${opts.port}:${opts.token ? crypto.createHash("sha256").update(opts.token).digest("hex") : "quick"}`;
    if (this.want?.key === key && (this.child || this.retry || this.status.state === "downloading" || this.status.state === "starting")) return;
    await this.stop();
    this.want = { ...opts, key };
    this.fails = 0;
    this.status = { state: "off", mode: opts.token ? "named" : "quick" };
    await this.launch(++this.gen);
  }

  /** Stop the tunnel and forget the wish to run it (no restarts). */
  async stop(): Promise<void> {
    this.gen++;
    this.want = null;
    this.clearTimers();
    const c = this.child;
    this.child = null;
    if (c) await killTree(c);
    if (this.status.state !== "off" || this.status.url) this.set({ state: "off", mode: this.status.mode }, true);
  }

  /** Synchronous kill for app quit. */
  killNow(): void {
    this.gen++;
    this.want = null;
    this.clearTimers();
    const c = this.child;
    this.child = null;
    if (c) killTreeSync(c);
  }

  private clearTimers() {
    if (this.retry) clearTimeout(this.retry);
    if (this.stable) clearTimeout(this.stable);
    this.retry = this.stable = null;
  }

  private resolveBinary(): Promise<string> {
    const onPath = findOnPath();
    if (onPath) return Promise.resolve(onPath);
    if (!this.binary) {
      this.binary = ensureCloudflared(this.binDir, (p) => {
        // Throttle: only push whole-percent changes.
        if (Math.round(p * 100) !== Math.round((this.status.progress ?? -1) * 100)) this.set({ state: "downloading", progress: p });
      }).finally(() => {
        this.binary = null;
      });
    }
    return this.binary;
  }

  private async launch(gen: number): Promise<void> {
    const want = this.want;
    if (!want || gen !== this.gen) return;
    this.set({ state: "starting", url: undefined, error: undefined, progress: undefined });
    let bin: string;
    try {
      bin = await this.resolveBinary();
    } catch (e) {
      if (gen !== this.gen) return;
      this.set({ state: "error", progress: undefined, error: e instanceof Error ? e.message : "Could not get cloudflared" });
      return; // a failed or unverifiable download is not retried automatically; toggling access retries
    }
    if (gen !== this.gen) return;
    const version = this.status.version ?? (await versionOf(bin));
    if (gen !== this.gen) return;
    this.set({ state: "starting", progress: undefined, version });

    const env: NodeJS.ProcessEnv = { ...process.env };
    delete env.TUNNEL_TOKEN;
    // --url is the ingress for quick and locally-managed named tunnels; a dashboard-managed config overrides it.
    const args = ["tunnel", "--no-autoupdate", "--url", `http://127.0.0.1:${want.port}`];
    if (want.token) {
      env.TUNNEL_TOKEN = want.token; // never on the command line, where other local users could read it
      args.push("run");
    }
    let child: ChildProcess;
    try {
      child = spawn(bin, args, { env, windowsHide: true, detached: process.platform !== "win32", stdio: ["ignore", "pipe", "pipe"] });
    } catch (e) {
      this.set({ state: "error", error: e instanceof Error ? e.message : "Could not start cloudflared" });
      return;
    }
    this.child = child;
    let lastErr: string | undefined;
    let buf = "";
    const onData = (d: Buffer) => {
      buf += d.toString("utf8");
      let i: number;
      while ((i = buf.indexOf("\n")) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 1);
        if (gen !== this.gen) continue;
        this.onLine(line, want, (e) => (lastErr = e));
      }
      if (buf.length > 64_000) buf = "";
    };
    child.stdout?.on("data", onData);
    child.stderr?.on("data", onData);
    child.on("error", (e) => {
      lastErr = e.message;
    });
    child.on("exit", (code) => {
      if (this.child === child) this.child = null;
      if (gen !== this.gen || !this.want) return;
      if (this.stable) clearTimeout(this.stable);
      this.stable = null;
      this.fails++;
      const error = lastErr ?? `cloudflared stopped (exit code ${code ?? "?"})`;
      if (this.fails >= MAX_FAILS || /token.*(not valid|invalid)|invalid.*token/i.test(error)) {
        this.set({ state: "error", url: undefined, error });
        return;
      }
      const delay = Math.min(60_000, 2_000 * 2 ** (this.fails - 1));
      this.set({ state: "error", url: undefined, error: `${error}. Retrying in ${Math.round(delay / 1000)}s…` });
      this.retry = setTimeout(() => {
        this.retry = null;
        void this.launch(gen);
      }, delay);
    });
  }

  private onLine(raw: string, want: TunnelOptions, setErr: (e: string) => void) {
    // Belt and braces: cloudflared does not print the token, but never let it into status text.
    const line = want.token ? raw.split(want.token).join("[token]") : raw;
    if (!want.token && !this.status.url) {
      const u = QUICK_URL.exec(line)?.[0];
      if (u && !/api\.trycloudflare\.com/.test(u)) this.set({ url: u });
    }
    if (want.token && line.includes("Updated to new configuration")) {
      const host = namedHostname(line, want.port);
      if (host) this.set({ url: `https://${host}` });
    }
    if (REGISTERED.test(line)) {
      if (this.status.state !== "running") this.set({ state: "running", error: undefined });
      if (!this.stable) this.stable = setTimeout(() => (this.fails = 0), 60_000);
    }
    const err = /\b(ERR|FTL)\b\s+(.*)$/.exec(line)?.[2];
    if (err) setErr(err.trim().slice(0, 300));
  }
}

/** Best effort: the public hostname of a dashboard-managed tunnel, from cloudflared's "Updated to new configuration" log. */
export function namedHostname(line: string, port: number): string | undefined {
  const raw = /config="((?:[^"\\]|\\.)*)"/.exec(line)?.[1];
  if (!raw) return undefined;
  let ingress: unknown;
  try {
    ingress = (JSON.parse(JSON.parse(`"${raw}"`)) as { ingress?: unknown }).ingress;
  } catch {
    return undefined;
  }
  if (!Array.isArray(ingress)) return undefined;
  const hosts = ingress
    .map((r: { hostname?: unknown; service?: unknown }) => ({ host: typeof r?.hostname === "string" ? r.hostname.toLowerCase() : "", service: String(r?.service ?? "") }))
    .filter((h) => /^[a-z0-9.-]+\.[a-z0-9-]+$/.test(h.host));
  const ours = hosts.find((h) => new RegExp(`(127\\.0\\.0\\.1|localhost):${port}\\b`).test(h.service));
  return (ours ?? hosts[0])?.host;
}

function killTreeSync(c: ChildProcess): void {
  if (c.pid === undefined || c.exitCode !== null) return;
  try {
    if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(c.pid), "/T", "/F"], { windowsHide: true, timeout: 5000 });
    else process.kill(-c.pid, "SIGTERM"); // detached: its own process group
  } catch {
    /* already gone */
  }
  try {
    c.kill();
  } catch {
    /* already gone */
  }
}

function killTree(c: ChildProcess): Promise<void> {
  if (c.pid === undefined || c.exitCode !== null || c.signalCode !== null) return Promise.resolve();
  return new Promise((resolve) => {
    const done = () => {
      clearTimeout(hard);
      resolve();
    };
    c.once("exit", done);
    const hard = setTimeout(() => {
      try {
        if (process.platform !== "win32" && c.pid) process.kill(-c.pid, "SIGKILL");
        else c.kill();
      } catch {
        /* gone */
      }
      setTimeout(resolve, 500);
    }, 4000);
    killTreeSync(c);
  });
}
