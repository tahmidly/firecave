import { spawn, execFileSync, type ChildProcessWithoutNullStreams } from "node:child_process";
import { existsSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { WebContents } from "electron";
import { isApprovedRoot } from "./fs-safe";
import { agentLaunchLine } from "./agents";

/** Minimal surface shared by a real PTY and the pipe fallback. */
interface Term {
  write(data: string): void;
  resize(cols: number, rows: number): void;
  kill(): void;
}

type PtyModule = typeof import("@lydell/node-pty");

const MAX_TERMINALS = 8;
const MAX_WRITE = 64 * 1024;

let ptyMod: PtyModule | null | undefined;
/** Loads the native PTY lazily; null when it is unavailable (then the pipe fallback is used). */
function loadPty(): PtyModule | null {
  if (ptyMod !== undefined) return ptyMod;
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    ptyMod = require("@lydell/node-pty") as PtyModule;
  } catch (err) {
    console.warn("[terminal] node-pty unavailable, using a pipe shell:", err);
    ptyMod = null;
  }
  return ptyMod;
}

let shellCache: { file: string; args: string[] } | undefined;
function pickShell(): { file: string; args: string[] } {
  if (shellCache) return shellCache;
  if (process.platform === "win32") {
    // Prefer Git Bash (bash, like on macOS/Linux); PowerShell only when Git for Windows isn't installed.
    const gitRoots = [process.env.ProgramFiles, process.env["ProgramFiles(x86)"], process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, "Programs")]
      .filter((d): d is string => !!d)
      .map((d) => path.join(d, "Git", "bin", "bash.exe"));
    const bash = gitRoots.find((p) => existsSync(p));
    if (bash) {
      shellCache = { file: bash, args: ["--login", "-i"] };
      return shellCache;
    }
    let file = "powershell.exe";
    try {
      execFileSync("where.exe", ["pwsh.exe"], { stdio: "ignore", timeout: 3000, windowsHide: true });
      file = "pwsh.exe";
    } catch {
      /* no PowerShell 7 on PATH */
    }
    shellCache = { file, args: ["-NoLogo"] };
  } else {
    const sh = process.env.SHELL && existsSync(process.env.SHELL) ? process.env.SHELL : "/bin/bash";
    shellCache = { file: sh, args: ["-l"] };
  }
  return shellCache;
}

const terms = new Map<string, { term: Term; owner: WebContents }>();
let seq = 0;

function clampDim(n: unknown, def: number, max: number): number {
  const v = Math.floor(Number(n));
  return Number.isFinite(v) && v > 0 ? Math.min(v, max) : def;
}

function send(owner: WebContents, ch: string, payload: unknown) {
  if (!owner.isDestroyed()) owner.send(ch, payload);
}

export async function terminalCreate(owner: WebContents, opts: unknown): Promise<string> {
  const o = (opts && typeof opts === "object" ? opts : {}) as { cwd?: unknown; cols?: unknown; rows?: unknown; agent?: unknown };
  // An agent tab: start the detected CLI inside the shell (the shell stays when the agent exits).
  const launch = o.agent !== undefined ? await agentLaunchLine(o.agent) : null;
  if (o.agent !== undefined && !launch) throw new Error("That agent isn't installed");
  let cwd: string;
  if (o.cwd === null || o.cwd === undefined || o.cwd === "") {
    cwd = os.homedir();
  } else {
    if (typeof o.cwd !== "string" || !path.isAbsolute(o.cwd) || !isApprovedRoot(o.cwd)) throw new Error("Project folder was not selected by the user");
    if (!existsSync(o.cwd) || !statSync(o.cwd).isDirectory()) throw new Error("Project folder not found");
    cwd = path.resolve(o.cwd);
  }
  if (terms.size >= MAX_TERMINALS) throw new Error(`At most ${MAX_TERMINALS} terminals can be open`);
  const cols = clampDim(o.cols, 80, 500);
  const rows = clampDim(o.rows, 24, 200);
  const id = `t${++seq}`;
  const { file, args } = pickShell();
  const env: NodeJS.ProcessEnv = { ...process.env, TERM: "xterm-256color", COLORTERM: "truecolor" };
  delete env.LOCALCLAW_DEV;
  delete env.ELECTRON_RUN_AS_NODE;

  const onExit = (code: number | null) => {
    if (!terms.has(id)) return;
    terms.delete(id);
    send(owner, "terminal:exit", { id, code });
  };

  const pty = loadPty();
  let term: Term;
  if (pty) {
    const p = pty.spawn(file, args, { name: "xterm-256color", cols, rows, cwd, env: env as Record<string, string>, useConpty: true });
    p.onData((data) => send(owner, "terminal:data", { id, data }));
    p.onExit(({ exitCode }) => onExit(exitCode));
    term = {
      write: (d) => p.write(d),
      resize: (c, r) => p.resize(c, r),
      kill: () => p.kill(),
    };
  } else {
    // No PTY: a plain piped shell. No line editing or full-screen apps, but commands work.
    const cp: ChildProcessWithoutNullStreams = spawn(file, process.platform === "win32" ? ["-NoLogo", "-NoExit", "-Command", "-"] : ["-i"], {
      cwd,
      env,
      windowsHide: true,
    });
    const out = (b: Buffer) => send(owner, "terminal:data", { id, data: b.toString("utf8").replace(/\r?\n/g, "\r\n") });
    cp.stdout.on("data", out);
    cp.stderr.on("data", out);
    cp.on("exit", (code) => onExit(code));
    cp.on("error", (err) => {
      send(owner, "terminal:data", { id, data: `\r\n${err.message}\r\n` });
      onExit(-1);
    });
    term = {
      // Local echo, since there is no TTY to echo for us.
      write: (d) => {
        const text = d.replace(/\r/g, "\n");
        send(owner, "terminal:data", { id, data: d.replace(/\r/g, "\r\n") });
        cp.stdin.write(text);
      },
      resize: () => {},
      kill: () => cp.kill(),
    };
  }
  terms.set(id, { term, owner });
  if (launch) setTimeout(() => terms.get(id)?.term.write(`${launch}\r`), 400);
  return id;
}

function get(owner: WebContents, id: unknown) {
  const t = typeof id === "string" ? terms.get(id) : undefined;
  // A window may only drive the terminals it created.
  return t && t.owner === owner ? t : undefined;
}

export function terminalWrite(owner: WebContents, id: unknown, data: unknown): void {
  if (typeof data !== "string" || data.length > MAX_WRITE) return;
  get(owner, id)?.term.write(data);
}

export function terminalResize(owner: WebContents, id: unknown, cols: unknown, rows: unknown): void {
  const t = get(owner, id);
  if (!t) return;
  try {
    t.term.resize(clampDim(cols, 80, 500), clampDim(rows, 24, 200));
  } catch {
    /* the process may have just exited */
  }
}

export function terminalKill(owner: WebContents, id: unknown): void {
  const t = get(owner, id);
  if (!t) return;
  terms.delete(id as string);
  try {
    t.term.kill();
  } catch {
    /* already gone */
  }
}

/** Kill every terminal (app quit), or only those owned by one window (window closed / reloaded). */
export function terminalKillAll(owner?: WebContents): void {
  for (const [id, t] of terms) {
    if (owner && t.owner !== owner) continue;
    terms.delete(id);
    try {
      t.term.kill();
    } catch {
      /* already gone */
    }
  }
}
