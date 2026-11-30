import { spawn, execFile, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import type { ClaudeEvent, ClaudeStatus, ContextReport, ProviderStatus, RunMessage, RunOptions } from "../shared/types";
import { geminiArgs, geminiStatus, resolveGemini, translateGemini } from "./gemini";
import { apiProviderStatuses, cancelApiRun, startApiRun } from "./api-providers";

const execFileP = promisify(execFile);

interface Resolved {
  file: string;
  shell: boolean;
}

/** Locate the official claude executable (prefers the real .exe behind the npm shim). */
async function resolveClaude(): Promise<Resolved | null> {
  const finder = process.platform === "win32" ? "where.exe" : "which";
  let lines: string[] = [];
  try {
    const { stdout } = await execFileP(finder, ["claude"]);
    lines = stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  } catch {
    return null;
  }
  for (const l of lines) {
    if (l.toLowerCase().endsWith(".exe") && existsSync(l)) return { file: l, shell: false };
  }
  for (const l of lines) {
    if (l.toLowerCase().endsWith(".cmd")) {
      const exe = path.join(path.dirname(l), "node_modules", "@anthropic-ai", "claude-code", "bin", "claude.exe");
      if (existsSync(exe)) return { file: exe, shell: false };
      return { file: l, shell: true };
    }
  }
  const first = lines.find((l) => !l.toLowerCase().endsWith(".ps1"));
  return first ? { file: first, shell: false } : null;
}

export async function getStatus(): Promise<ClaudeStatus> {
  const r = await resolveClaude();
  if (!r) return { installed: false, loggedIn: false, error: "Claude Code CLI not found on PATH" };
  const status: ClaudeStatus = { installed: true, path: r.file, loggedIn: false };
  try {
    const v = await execFileP(r.file, ["--version"], { shell: r.shell, timeout: 15000 });
    status.version = v.stdout.trim();
    const a = await execFileP(r.file, ["auth", "status"], { shell: r.shell, timeout: 15000 });
    const j = JSON.parse(a.stdout) as { loggedIn?: boolean; authMethod?: string; subscriptionType?: string };
    status.loggedIn = !!j.loggedIn;
    status.authMethod = j.authMethod;
    status.subscriptionType = j.subscriptionType;
  } catch (e) {
    status.error = e instanceof Error ? e.message : String(e);
  }
  return status;
}

const runs = new Map<string, { child: ChildProcess; cancelled: boolean }>();

export async function startRun(opts: RunOptions, emit: (m: RunMessage) => void): Promise<{ ok: boolean; error?: string }> {
  if (runs.has(opts.runId)) return { ok: false, error: "Run already active" };
  if (opts.provider?.startsWith("api:")) return startApiRun(opts, emit);
  if (opts.provider === "gemini") {
    const g = await resolveGemini();
    if (!g) return { ok: false, error: "Gemini CLI not found" };
    return launch(opts, emit, g.file, [...g.prefix, ...geminiArgs(opts)], false, g.env, translateGemini);
  }
  const r = await resolveClaude();
  if (!r) return { ok: false, error: "Claude Code CLI not found" };

  // Live session: stream-json input keeps the CLI open between messages (like the Agent SDK / Orca), so messages sent
  // while Claude is busy are queued by Claude itself and background agents can report back into the same session.
  const args = ["-p", "--input-format", "stream-json", "--output-format", "stream-json", "--verbose", "--include-partial-messages", "--permission-mode", opts.permissionMode ?? "auto"];
  if (opts.mode === "chat") {
    args.push("--tools", "", "--strict-mcp-config", "--disable-slash-commands");
  } else {
    // Isolation: Firecave uses only its own plugins, not Claude Code's connectors, plugins or user settings.
    if (opts.isolate !== false) args.push("--strict-mcp-config", "--setting-sources", "project,local");
    if (opts.mcpConfig) args.push("--mcp-config", opts.mcpConfig);
    for (const dir of opts.pluginDirs ?? []) args.push("--plugin-dir", dir);
  }
  if (opts.effort) args.push("--effort", opts.effort);
  // Fast mode is a Claude Code setting; the CLI reports in the result event if the account can't use it.
  if (opts.fast) args.push("--settings", JSON.stringify({ fastMode: true }));
  if (opts.allowedTools?.length) args.push("--allowedTools", ...opts.allowedTools);
  if (opts.model) args.push("--model", opts.model);
  if (opts.sessionId) args.push("--resume", opts.sessionId);

  return liveRun(opts, emit, r.file, args, r.shell);
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Live Claude sessions: one open CLI process per conversation                                                         */
/* ------------------------------------------------------------------------------------------------------------------ */

interface Live {
  child: ChildProcess;
  /** What the process was started with: a different model / effort / permissions / approved tools needs a new one. */
  key: string;
  /** Firecave runs waiting on this process, in order: the first gets the events until its `result`. */
  queue: string[];
  convId: string;
  cancelled: boolean;
  idle?: NodeJS.Timeout;
  bgCount: number;
}

const live = new Map<string, Live>();
/** A live session with nothing to do closes after this long (it reopens with --resume on the next message). */
const IDLE_MS = 20 * 60_000;

function userLine(opts: RunOptions): string {
  const content: unknown[] = [{ type: "text", text: opts.prompt }];
  for (const im of opts.images ?? []) content.push({ type: "image", source: { type: "base64", media_type: im.mediaType, data: im.data } });
  return JSON.stringify({ type: "user", message: { role: "user", content } }) + "\n";
}

function liveKey(opts: RunOptions, args: string[]): string {
  // --resume differs between the first and later messages of the same session; it does not need a new process.
  return JSON.stringify([opts.cwd ?? "", args.filter((a, i) => a !== "--resume" && args[i - 1] !== "--resume")]);
}

function liveRun(opts: RunOptions, emitRaw: (m: RunMessage) => void, file: string, args: string[], shell: boolean): { ok: boolean; error?: string } {
  const convId = opts.convId;
  // Every message names its chat, so a window that reloaded mid-reply can attach to the running session again.
  const emit = (m: RunMessage) => emitRaw(m.kind === "turn" || !convId ? m : { ...m, convId });
  const key = liveKey(opts, args);
  let s = convId ? live.get(convId) : undefined;
  // Same settings: the message goes into the open session (queued by Claude if it is busy).
  if (s && s.key === key && !s.child.killed && s.child.exitCode === null) {
    if (s.idle) clearTimeout(s.idle);
    s.queue.push(opts.runId);
    runs.set(opts.runId, { child: s.child, cancelled: false });
    s.child.stdin?.write(userLine(opts));
    return { ok: true };
  }
  // Different settings (model, effort, approvals…) with nothing in flight: close the old process, start a new one.
  if (s) {
    if (s.queue.length) {
      // Busy: keep the open session and send it there; the new settings apply from the next idle message.
      if (s.idle) clearTimeout(s.idle);
      s.queue.push(opts.runId);
      runs.set(opts.runId, { child: s.child, cancelled: false });
      s.child.stdin?.write(userLine(opts));
      return { ok: true };
    }
    closeLive(s);
  }

  const child = spawn(file, args, { cwd: opts.cwd || undefined, shell, env: process.env, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  const entry: Live = { child, key, queue: [opts.runId], convId: convId ?? opts.runId, cancelled: false, bgCount: 0 };
  if (convId) live.set(convId, entry);
  runs.set(opts.runId, { child, cancelled: false });
  child.stdin.write(userLine(opts));

  /** The run events belong to: the oldest waiting message, or a background turn Claude started on its own. */
  const current = (): string => {
    if (entry.queue.length) return entry.queue[0];
    // Claude continued by itself (a background agent finished): a new reply in the chat.
    const bg = `bg:${entry.convId}:${Date.now().toString(36)}${++entry.bgCount}`;
    entry.queue.push(bg);
    emit({ runId: bg, kind: "turn", convId: entry.convId });
    return bg;
  };

  let buf = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    buf += chunk;
    let i: number;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      let event: ClaudeEvent;
      try {
        event = JSON.parse(line) as ClaudeEvent;
      } catch {
        emit({ runId: entry.queue[0] ?? opts.runId, kind: "stderr", text: line });
        continue;
      }
      // Between replies the CLI can still print status lines (rate limits, system notes). Only real content — Claude
      // writing, a tool step or a background agent's report — starts a turn of its own; the rest is dropped there.
      if (!entry.queue.length && !["stream_event", "assistant", "user"].includes(String(event.type))) {
        if (event.type === "rate_limit_event") emit({ runId: opts.runId, kind: "event", event });
        continue;
      }
      const runId = current();
      emit({ runId, kind: "event", event });
      // A reply ends at its result; the process stays open for the next message.
      if (event.type === "result") {
        entry.queue.shift();
        runs.delete(runId);
        emit({ runId, kind: "exit", code: event.is_error ? 1 : 0, cancelled: false });
        if (!entry.queue.length) {
          if (entry.idle) clearTimeout(entry.idle);
          entry.idle = setTimeout(() => !entry.queue.length && closeLive(entry), IDLE_MS);
        }
      }
    }
  });
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (t: string) => emit({ runId: entry.queue[0] ?? opts.runId, kind: "stderr", text: t }));
  child.on("error", (e) => emit({ runId: entry.queue[0] ?? opts.runId, kind: "stderr", text: e.message }));
  child.on("close", (code) => {
    if (entry.idle) clearTimeout(entry.idle);
    if (live.get(entry.convId) === entry) live.delete(entry.convId);
    // Anything still waiting ends here (stopped, crashed or closed).
    for (const runId of entry.queue.splice(0)) {
      runs.delete(runId);
      emit({ runId, kind: "exit", code, cancelled: entry.cancelled });
    }
  });
  return { ok: true };
}

/** Close a live session: end its input so the CLI finishes and exits (it is reopened with --resume later). */
function closeLive(s: Live): void {
  if (s.idle) clearTimeout(s.idle);
  if (live.get(s.convId) === s) live.delete(s.convId);
  try {
    s.child.stdin?.end();
  } catch {
    /* already closed */
  }
}

function killTree(child: ChildProcess): void {
  if (process.platform === "win32" && child.pid) spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
  else child.kill("SIGTERM");
}

/** Stop a conversation's live session (Stop button): the reply in progress, queued messages and its background agents. */
export function stopLive(convId: string): boolean {
  const s = live.get(convId);
  if (!s) return false;
  s.cancelled = true;
  live.delete(convId);
  killTree(s.child);
  return true;
}

/** Spawn a CLI, feed the prompt on stdin and stream its JSON lines (translated to Claude-shaped events) to the UI. */
function launch(
  opts: RunOptions,
  emit: (m: RunMessage) => void,
  file: string,
  args: string[],
  shell: boolean,
  env: NodeJS.ProcessEnv,
  translate: (ev: Record<string, unknown>) => ClaudeEvent[],
): { ok: boolean; error?: string } {
  const child = spawn(file, args, { cwd: opts.cwd || undefined, shell, env, windowsHide: true, stdio: ["pipe", "pipe", "pipe"] });
  const entry = { child, cancelled: false };
  runs.set(opts.runId, entry);

  // Prompt goes via stdin: no shell quoting issues, no command-line length limits.
  if (opts.images?.length && (!opts.provider || opts.provider === "claude")) {
    const content = [
      { type: "text", text: opts.prompt },
      ...opts.images.map((im) => ({ type: "image", source: { type: "base64", media_type: im.mediaType, data: im.data } })),
    ];
    child.stdin.write(JSON.stringify({ type: "user", message: { role: "user", content } }) + "\n");
  } else child.stdin.write(opts.prompt);
  child.stdin.end();

  let buf = "";
  child.stdout.setEncoding("utf8");
  child.stdout.on("data", (chunk: string) => {
    buf += chunk;
    let i: number;
    while ((i = buf.indexOf("\n")) >= 0) {
      const line = buf.slice(0, i).trim();
      buf = buf.slice(i + 1);
      if (!line) continue;
      try {
        for (const event of translate(JSON.parse(line) as Record<string, unknown>)) {
          if (event.type === "local_stderr") emit({ runId: opts.runId, kind: "stderr", text: String(event.text) });
          else emit({ runId: opts.runId, kind: "event", event });
        }
      } catch {
        emit({ runId: opts.runId, kind: "stderr", text: line });
      }
    }
  });
  child.stderr.setEncoding("utf8");
  child.stderr.on("data", (t: string) => emit({ runId: opts.runId, kind: "stderr", text: t }));
  child.on("error", (e) => emit({ runId: opts.runId, kind: "stderr", text: e.message }));
  child.on("close", (code) => {
    runs.delete(opts.runId);
    emit({ runId: opts.runId, kind: "exit", code, cancelled: entry.cancelled });
  });
  return { ok: true };
}

/** "35k" / "1m" / "669" -> tokens */
function parseCount(s: string): number | null {
  const m = /^([\d.,]+)\s*([km])?$/i.exec(s.trim());
  if (!m) return null;
  const n = Number(m[1].replace(/,/g, ""));
  if (!Number.isFinite(n)) return null;
  const mult = m[2]?.toLowerCase() === "m" ? 1_000_000 : m[2]?.toLowerCase() === "k" ? 1000 : 1;
  return Math.round(n * mult);
}

/** Parse the markdown that `/context` prints in print mode. */
export function parseContextReport(md: string): ContextReport | null {
  const tokens = /\*\*Tokens:\*\*\s*([\d.,]+\s*[km]?)\s*\/\s*([\d.,]+\s*[km]?)/i.exec(md);
  if (!tokens) return null;
  const usedTokens = parseCount(tokens[1]);
  const windowTokens = parseCount(tokens[2]);
  if (usedTokens === null || !windowTokens) return null;
  const model = /\*\*Model:\*\*\s*([^\s]+)/.exec(md)?.[1];
  const section = md.split(/###\s+Estimated usage by category/i)[1]?.split(/\n###\s/)[0] ?? "";
  const rows: ContextReport["rows"] = [];
  for (const line of section.split(/\r?\n/)) {
    const cells = line.split("|").map((c) => c.trim());
    if (cells.length < 4 || !cells[1] || /^-+$/.test(cells[1]) || cells[1] === "Category") continue;
    const t = parseCount(cells[2]);
    if (t === null) continue;
    const name = cells[1].replace(/\s*\(deferred\)\s*$/i, "");
    rows.push({ name, tokens: t, deferred: /\(deferred\)/i.test(cells[1]) || undefined });
  }
  return { model, usedTokens, windowTokens, rows, at: Date.now() };
}

/**
 * Context breakdown for a Claude session: runs `/context` against it in print mode. That is a local command (no
 * model call, no cost) and, with --no-session-persistence, leaves the session's transcript untouched.
 */
export async function contextUsage(opts: Pick<RunOptions, "sessionId" | "cwd" | "model" | "mcpConfig" | "pluginDirs" | "isolate" | "mode">): Promise<ContextReport | null> {
  const r = await resolveClaude();
  if (!r) return null;
  const args = ["-p", "--output-format", "json", "--no-session-persistence"];
  if (opts.mode === "chat") args.push("--tools", "", "--strict-mcp-config");
  else {
    if (opts.isolate !== false) args.push("--strict-mcp-config", "--setting-sources", "project,local");
    if (opts.mcpConfig) args.push("--mcp-config", opts.mcpConfig);
    for (const dir of opts.pluginDirs ?? []) args.push("--plugin-dir", dir);
  }
  if (opts.model) args.push("--model", opts.model);
  if (opts.sessionId) args.push("--resume", opts.sessionId);
  return new Promise((resolve) => {
    const child = spawn(r.file, args, { cwd: opts.cwd || undefined, shell: r.shell, windowsHide: true, stdio: ["pipe", "pipe", "ignore"] });
    let out = "";
    const timer = setTimeout(() => child.kill(), 30_000);
    child.stdout.setEncoding("utf8");
    child.stdout.on("data", (c: string) => (out += c));
    child.on("error", () => resolve(null));
    child.on("close", () => {
      clearTimeout(timer);
      try {
        const j = JSON.parse(out) as { result?: string };
        resolve(typeof j.result === "string" ? parseContextReport(j.result) : null);
      } catch {
        resolve(null);
      }
    });
    child.stdin.write("/context");
    child.stdin.end();
  });
}

export function cancelRun(runId: string): void {
  if (cancelApiRun(runId)) return;
  // A run in a live Claude session: Stop ends that session (the reply, queued messages and its background agents).
  for (const s of live.values()) if (s.queue.includes(runId)) return void stopLive(s.convId);
  const e = runs.get(runId);
  if (!e) return;
  e.cancelled = true;
  if (process.platform === "win32" && e.child.pid) {
    // Kill the whole process tree (the CLI spawns children).
    spawn("taskkill", ["/pid", String(e.child.pid), "/T", "/F"], { windowsHide: true });
  } else {
    e.child.kill("SIGTERM");
  }
}

export function cancelAll(): void {
  for (const s of [...live.values()]) stopLive(s.convId);
  for (const id of [...runs.keys()]) cancelRun(id);
}

export async function providersStatus(): Promise<ProviderStatus[]> {
  const [cl, ge] = await Promise.all([getStatus(), geminiStatus()]);
  return [
    { id: "claude", name: "Claude Code", installed: cl.installed, loggedIn: cl.loggedIn, version: cl.version, path: cl.path, hint: cl.loggedIn ? undefined : "Run `claude auth login` in a terminal" },
    ge,
    ...apiProviderStatuses(),
  ];
}
