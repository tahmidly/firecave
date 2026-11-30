"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Markdown } from "@/components/Markdown";
import type { ToolCall } from "@/shared/types";
import { CopyButton } from "@/components/CopyButton";
import { Icon } from "@/components/Icon";
import { Bot, Brain, ChevronRight, CircleHelp, Eye, Folder, Globe, ListChecks, Pencil, Plug, Search, SquareTerminal, Wrench, type LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";
import { Spinner } from "./Spinner";
import "./chat.css";

/** Build the narrowest allow-rule for one denied tool call, or null if none is safe. */
export function ruleFor(t: ToolCall): string | null {
  let inp: Record<string, unknown> = {};
  try {
    inp = JSON.parse(t.input) as Record<string, unknown>;
  } catch {
    return null;
  }
  // Plugin (MCP) tools are allowed by their exact tool name.
  if (t.name.startsWith("mcp__") && !t.name.includes("*")) return t.name;
  const esc = (s: string) => s.replace(/[()]/g, (c) => "\\" + c);
  if (t.name === "Bash" || t.name === "PowerShell") {
    const cmd = String(inp.command ?? "");
    return cmd && !cmd.includes("*") ? `${t.name}(${esc(cmd)})` : null;
  }
  const p = inp.file_path ?? inp.notebook_path;
  if (typeof p === "string" && p && !p.includes("*")) return `${t.name}(${esc(p.replace(/\\/g, "/"))})`;
  return null;
}

/** Orca's tool sentence: a verb (past tense when done, present while running) and a category glyph. */
function meta(name: string, running = false): { title: string; icon: LucideIcon } {
  const v = (done: string, now: string) => (running ? now : done);
  switch (name) {
    case "Read":
      return { title: v("Read", "Reading"), icon: Eye };
    case "Glob":
    case "Grep":
      return { title: v("Searched", "Searching"), icon: Search };
    case "LS":
      return { title: v("Listed", "Listing"), icon: Folder };
    case "Bash":
    case "PowerShell":
      return { title: v("Ran", "Running"), icon: SquareTerminal };
    case "Edit":
    case "MultiEdit":
    case "NotebookEdit":
      return { title: v("Edited", "Editing"), icon: Pencil };
    case "Write":
      return { title: v("Wrote", "Writing"), icon: Pencil };
    case "Task":
    case "Agent":
      return { title: "Agent", icon: Bot };
    case "TodoWrite":
      return { title: v("Updated plan", "Planning"), icon: ListChecks };
    case "WebFetch":
      return { title: v("Fetched", "Fetching"), icon: Globe };
    case "WebSearch":
      return { title: v("Searched the web", "Searching the web"), icon: Globe };
    case "Skill":
      return { title: v("Used skill", "Using skill"), icon: Brain };
    default:
      if (name.startsWith("mcp__")) return { title: name.split("__").slice(1).join(" · "), icon: Plug };
      return { title: name, icon: Wrench };
  }
}

function parse(t: ToolCall): Record<string, unknown> {
  try {
    return JSON.parse(t.input) as Record<string, unknown>;
  } catch {
    return {};
  }
}

/** Subtitle: the file name, command or pattern the tool is working on. */
function subtitle(t: ToolCall): string {
  const inp = parse(t);
  const file = inp.file_path ?? inp.notebook_path ?? inp.path;
  if (typeof file === "string") return file.split(/[\\/]/).slice(-2).join("/");
  const v = inp.command ?? inp.pattern ?? inp.url ?? inp.query ?? inp.description ?? inp.skill;
  return typeof v === "string" ? v.replace(/\s+/g, " ") : "";
}

const lines = (s: string) => (s ? s.replace(/\n$/, "").split("\n") : []);

/** Removed and added text of an Edit/Write/MultiEdit call, or null for other tools. */
function edits(t: ToolCall): { removed: string; added: string } | null {
  const inp = parse(t);
  if (t.name === "Write") return { removed: "", added: String(inp.content ?? "") };
  if (t.name === "Edit") return { removed: String(inp.old_string ?? ""), added: String(inp.new_string ?? "") };
  if (t.name === "MultiEdit" && Array.isArray(inp.edits)) {
    const e = inp.edits as { old_string?: string; new_string?: string }[];
    return { removed: e.map((x) => x.old_string ?? "").join("\n"), added: e.map((x) => x.new_string ?? "").join("\n") };
  }
  return null;
}

/** "+12 -3" change counts shown after an edit's file name, as in opencode. */
function DiffChanges({ t }: { t: ToolCall }) {
  const e = edits(t);
  if (!e) return null;
  const add = lines(e.added).length;
  const del = lines(e.removed).length;
  return (
    <span className="flex shrink-0 items-center gap-1 font-mono text-[11px] tabular-nums">
      {add > 0 && <span className="text-success">+{add}</span>}
      {del > 0 && <span className="text-destructive">-{del}</span>}
    </span>
  );
}

/** Unified diff for Edit/Write calls, using the diff colour tokens. */
function Diff({ t }: { t: ToolCall }) {
  const e = edits(t);
  if (!e) return null;
  const row = "grid grid-cols-[14px_minmax(0,1fr)] whitespace-pre-wrap break-all px-2 max-md:whitespace-pre max-md:break-normal";
  return (
    <Panel>
      <pre className="max-h-72 overflow-auto py-1 font-mono text-[12px] leading-relaxed max-md:overscroll-x-contain">
        {/* Phones: rows keep their lines and the whole diff scrolls sideways, backgrounds spanning the widest line. */}
        <div className="max-md:w-max max-md:min-w-full">
          {lines(e.removed).map((l, i) => (
            <div key={"d" + i} className={row} style={{ background: "var(--diff-del-bg)", color: "var(--diff-del-fg)" }}>
              <span className="select-none opacity-70">-</span>
              <span>{l || " "}</span>
            </div>
          ))}
          {lines(e.added).map((l, i) => (
            <div key={"a" + i} className={row} style={{ background: "var(--diff-add-bg)", color: "var(--diff-add-fg)" }}>
              <span className="select-none opacity-70">+</span>
              <span>{l || " "}</span>
            </div>
          ))}
        </div>
      </pre>
    </Panel>
  );
}

/** Orca's tool output panel: a rounded-lg box on the code surface with a hairline border. */
function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("oc-reveal-host relative w-full overflow-hidden rounded-lg border border-[var(--chat-code-border)] bg-[var(--chat-code-surface)] text-[var(--chat-foreground)]", className)}>
      {children}
    </div>
  );
}

// Desktop wraps long lines; phones keep them and scroll sideways inside the panel.
const pre =
  "max-h-64 overflow-auto whitespace-pre-wrap break-words p-2.5 font-mono text-[12px] leading-[1.6] [overflow-wrap:anywhere] [scrollbar-width:thin] max-md:whitespace-pre max-md:[overflow-wrap:normal] max-md:overscroll-x-contain";

/** Shell call: the command on the base surface, its output below on the inset layer. */
function ShellOutput({ t }: { t: ToolCall }) {
  const cmd = String(parse(t).command ?? "");
  return (
    <Panel>
      <div className="relative">
        <pre className={cn(pre, "text-[var(--chat-foreground-strong)]")}>
          <span className="select-none text-[var(--chat-foreground-faint)]">$ </span>
          {cmd}
        </pre>
        <div className="oc-reveal absolute right-1 top-1">
          <CopyButton text={cmd} />
        </div>
      </div>
      {t.result !== undefined && (
        <div className="relative border-t border-[var(--chat-code-border)]">
          <pre className={cn(pre, t.isError ? "text-destructive" : "text-[var(--chat-foreground)]")}>{t.result || "(no output)"}</pre>
          {t.result && (
            <div className="oc-reveal absolute right-1 top-1">
              <CopyButton text={t.result} />
            </div>
          )}
        </div>
      )}
    </Panel>
  );
}

/** TodoWrite: the list itself, like opencode's todo part. */
function Todos({ t }: { t: ToolCall }) {
  const todos = parse(t).todos;
  if (!Array.isArray(todos)) return null;
  return (
    <div className="flex flex-col gap-1 py-1">
      {(todos as { content?: string; status?: string }[]).map((x, i) => (
        <div key={i} className="flex items-start gap-2 text-[13px] leading-5">
          <span
            className={cn(
              "mt-[3px] flex size-3.5 shrink-0 items-center justify-center rounded-[4px] border-[0.5px]",
              x.status === "completed" ? "border-transparent bg-foreground/80 text-background" : "border-faint",
              x.status === "in_progress" && "border-primary",
            )}
          >
            {x.status === "completed" && <Icon name="check" size={10} />}
            {x.status === "in_progress" && <span className="size-1.5 rounded-full bg-primary" />}
          </span>
          <span className={cn(x.status === "completed" ? "text-faint line-through" : x.status === "in_progress" ? "text-foreground" : "text-muted-foreground")}>
            {x.content}
          </span>
        </div>
      ))}
    </div>
  );
}

/** Arguments as a readable key/value list rather than raw JSON. */
function Args({ t }: { t: ToolCall }) {
  const inp = parse(t);
  const entries = Object.entries(inp);
  if (!entries.length) return <pre className={cn(pre, "text-[var(--chat-foreground)]")}>{t.input}</pre>;
  return (
    <pre className={cn(pre, "text-[var(--chat-foreground)]")}>
      {entries.map(([k, v]) => (
        <div key={k}>
          <span className="text-[var(--chat-foreground-faint)]">{k}: </span>
          <span className="text-[var(--chat-foreground-strong)]">{typeof v === "string" ? v : JSON.stringify(v, null, 2)}</span>
        </div>
      ))}
    </pre>
  );
}

/** Text of a tool result that may be a JSON array of content blocks. */
function resultText(raw?: string): string {
  if (!raw) return "";
  try {
    const v = JSON.parse(raw) as unknown;
    if (Array.isArray(v)) return v.map((b) => (b && typeof b === "object" && "text" in b ? String((b as { text: unknown }).text) : "")).filter(Boolean).join("\n\n");
  } catch {
    /* plain text */
  }
  return raw;
}

/** A subagent: its task, each step it took (live), and its final answer. */
export function AgentDetails({ t }: { t: ToolCall }) {
  const inp = parse(t);
  const steps = t.steps ?? [];
  const result = resultText(t.result);
  return (
    <div className="flex flex-col gap-3">
      {typeof inp.prompt === "string" && inp.prompt && (
        <div className="flex flex-col gap-1">
          <span className="text-[12px] font-[530] text-faint">Task</span>
          <div className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-lg border border-[var(--chat-code-border)] bg-[var(--chat-code-surface)] px-3 py-2 text-[13px] leading-relaxed text-[var(--chat-foreground)]">{inp.prompt}</div>
        </div>
      )}
      {steps.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-[12px] font-[530] text-faint">
            {steps.length} step{steps.length === 1 ? "" : "s"}
          </span>
          <div className="flex flex-col border-l border-[var(--chat-code-border)] pl-2.5">
            {steps.map((s) => (
              <ToolCard key={s.id} tool={s} running={t.result === undefined} canAct={false} onAllow={() => {}} onReject={() => {}} />
            ))}
          </div>
        </div>
      )}
      {t.subText && t.result === undefined && (
        <div className="text-[13px] leading-5 text-muted-foreground">
          <Markdown>{t.subText}</Markdown>
        </div>
      )}
      {result && (
        <div className="flex flex-col gap-1">
          <span className={cn("text-[12px] font-[530]", t.isError ? "text-destructive" : "text-faint")}>{t.isError ? "Failed" : "Result"}</span>
          <div className={cn("text-[13px] leading-5", t.isError ? "text-destructive" : "text-foreground")}>
            <Markdown>{result}</Markdown>
          </div>
        </div>
      )}
    </div>
  );
}

function Details({ t }: { t: ToolCall }) {
  if (t.name === "Agent" || t.name === "Task") return <AgentDetails t={t} />;
  if (t.name === "Bash" || t.name === "PowerShell") return <ShellOutput t={t} />;
  if (t.name === "TodoWrite") return <Todos t={t} />;
  const diff = edits(t) ? <Diff t={t} /> : null;
  return (
    <div className="flex flex-col gap-2">
      {diff ?? (
        <Panel>
          <Args t={t} />
          {t.result !== undefined && (
            <div className="relative border-t border-[var(--chat-code-border)]">
              <pre className={cn(pre, t.isError ? "text-destructive" : "text-[var(--chat-foreground)]")}>{t.result || "(empty)"}</pre>
              {t.result && (
                <div className="oc-reveal absolute right-1 top-1">
                  <CopyButton text={t.result} />
                </div>
              )}
            </div>
          )}
        </Panel>
      )}
      {diff && t.isError && t.result && (
        <div className="rounded-lg border border-destructive/30 bg-destructive/5 p-2.5 font-mono text-[12px] leading-[1.6] text-destructive max-md:[overflow-wrap:anywhere]">{t.result}</div>
      )}
    </div>
  );
}

/** Orca's tool line: glyph, verb, target and trailing metadata, with a chevron that turns when open. */
function Trigger({
  open,
  onToggle,
  icon: Glyph,
  busy,
  error,
  title,
  children,
}: {
  open: boolean;
  onToggle: () => void;
  icon: LucideIcon;
  busy: boolean;
  error?: boolean;
  title: string;
  children?: ReactNode;
}) {
  return (
    <button
      type="button"
      aria-expanded={open}
      onClick={onToggle}
      className="oc-tool-trigger group/tool-line flex min-h-6.5 w-full min-w-0 cursor-pointer items-center gap-2 rounded-md text-left text-[14px] leading-5 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring max-md:-mx-1 max-md:min-h-11 max-md:w-[calc(100%+8px)] max-md:px-1 max-md:text-[15px]"
    >
      <span className="flex size-4 shrink-0 items-center justify-center">
        {busy ? (
          <Spinner className="text-[var(--chat-foreground-faint)]" />
        ) : (
          <Glyph aria-hidden className={cn("size-3.5", error ? "text-destructive/70" : "text-[var(--chat-foreground-faint)]")} />
        )}
      </span>
      <span
        className={cn(
          "shrink-0 text-[var(--chat-foreground-faint)] transition-colors group-hover/tool-line:text-[var(--chat-foreground)]",
          busy && "oc-shimmer",
        )}
      >
        {title}
      </span>
      {children}
      <span className="oc-tool-arrow ml-auto flex shrink-0 items-center pl-2 text-[var(--chat-foreground-faint)]">
        <ChevronRight className="size-3.5" />
      </span>
    </button>
  );
}

interface Props {
  tool: ToolCall;
  running: boolean;
  canAct: boolean;
  onAllow: (t: ToolCall) => void;
  onReject: (t: ToolCall) => void;
}

export function ToolCard({ tool: t, running, canAct, onAllow, onReject }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  // Clicking a subagent in the sidebar opens its card here and scrolls to it.
  useEffect(() => {
    const onFocus = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== t.id) return;
      setOpen(true);
      requestAnimationFrame(() => root.current?.scrollIntoView({ behavior: "smooth", block: "start" }));
    };
    window.addEventListener("firecave:focus-tool", onFocus);
    return () => window.removeEventListener("firecave:focus-tool", onFocus);
  }, [t.id]);
  const pending = t.denied?.state === "pending";
  const inFlight = running && t.result === undefined && !t.denied;
  const { title, icon } = meta(t.name, inFlight);
  const rule = t.denied?.overridable !== false ? ruleFor(t) : null;
  const sub = subtitle(t);

  return (
    <div ref={root} data-tool-id={t.id} className="flex w-full min-w-0 scroll-mt-4 flex-col">
      <Trigger open={open} onToggle={() => setOpen((o) => !o)} icon={icon} busy={inFlight} error={t.isError && !pending} title={title}>
        {sub && (
          <span className="min-w-0 truncate text-[var(--chat-foreground)] transition-colors group-hover/tool-line:text-[var(--chat-foreground-strong)]" title={sub}>
            {sub}
          </span>
        )}
        <DiffChanges t={t} />
        {pending && <CircleHelp aria-label="Needs approval" className="size-3.5 shrink-0 text-warning" />}
      </Trigger>

      {open && (
        <div className="ml-6 min-w-0 space-y-1.5 py-1 max-md:ml-0">
          <Details t={t} />
        </div>
      )}

      {pending && <PermissionDock t={t} rule={rule} canAct={canAct} onAllow={onAllow} onReject={onReject} />}
      {t.denied?.state === "allowed" && <div className="pl-6 text-[12px] leading-5 text-success">Approved</div>}
      {t.denied?.state === "rejected" && <div className="pl-6 text-[12px] leading-5 text-[var(--chat-foreground-faint)]">Denied</div>}
    </div>
  );
}

/** Orca's approval card: a bordered card with the request, what it will run, and Deny / Allow once in its footer. */
function PermissionDock({ t, rule, canAct, onAllow, onReject }: { t: ToolCall; rule: string | null; canAct: boolean; onAllow: (t: ToolCall) => void; onReject: (t: ToolCall) => void }) {
  const inp = parse(t);
  const action = String(inp.command ?? inp.file_path ?? inp.notebook_path ?? inp.url ?? inp.pattern ?? "");
  const { title, icon: Glyph } = meta(t.name);
  return (
    <div className="my-2 w-full min-w-0 overflow-hidden rounded-xl border border-border bg-[var(--chat-user-surface)] text-[14px] text-card-foreground shadow-xs">
      <div className="flex gap-3 p-3">
        <CircleHelp aria-hidden className="mt-0.5 size-4 shrink-0 text-warning" />
        <div className="flex min-w-0 flex-1 flex-col gap-1.5">
          <div className="flex flex-wrap items-baseline gap-x-2 text-[12px] text-muted-foreground">
            <span className="flex items-center gap-1">
              <Glyph aria-hidden className="size-3" />
              {title}
            </span>
            {t.denied?.reason && <span className="min-w-0 [overflow-wrap:anywhere]">{t.denied.reason}</span>}
          </div>
          <div className="font-semibold text-foreground">Permission required</div>
          {action && (
            <pre className="max-h-40 overflow-y-auto whitespace-pre-wrap break-all rounded-lg border border-[var(--chat-code-border)] bg-[var(--chat-code-surface)] p-2.5 font-mono text-[12px] leading-[1.6] text-[var(--chat-foreground-strong)]">
              {action}
            </pre>
          )}
          {rule && <code className="break-all font-mono text-[11px] leading-4 text-[var(--chat-foreground-faint)]">Allow rule: {rule}</code>}
        </div>
      </div>
      <div className="flex items-center justify-end gap-2 border-t border-border px-3 py-2 max-md:flex-col max-md:items-stretch max-md:p-3">
        {rule ? (
          <>
            <button
              type="button"
              onClick={() => onReject(t)}
              className="inline-flex h-8 items-center justify-center rounded-md px-3 text-[13px] font-medium text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 max-md:h-11 max-md:w-full max-md:bg-accent max-md:text-[15px]"
            >
              Deny
            </button>
            <button
              type="button"
              disabled={!canAct}
              onClick={() => onAllow(t)}
              className="inline-flex h-8 items-center justify-center rounded-md bg-primary px-3 text-[13px] font-medium text-primary-foreground outline-none transition-colors hover:bg-primary/90 focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 max-md:h-11 max-md:w-full max-md:text-[15px]"
            >
              Allow once
            </button>
          </>
        ) : (
          <span className="py-1 text-[12px] text-[var(--chat-foreground-faint)]">Blocked by a safety check. Run it yourself if you trust it.</span>
        )}
      </div>
    </div>
  );
}

const CONTEXT_TOOLS = new Set(["Read", "Glob", "Grep", "LS"]);

/** True for read-only lookups that opencode folds into one "Explored" row. */
export function isContextTool(t: ToolCall): boolean {
  return CONTEXT_TOOLS.has(t.name) && !t.denied;
}

/** A run of consecutive read/search tools, collapsed to one summary row like opencode's context group. */
export function ContextGroup({ tools, running, canAct, onAllow, onReject }: { tools: ToolCall[]; running: boolean; canAct: boolean; onAllow: (t: ToolCall) => void; onReject: (t: ToolCall) => void }) {
  const [open, setOpen] = useState(false);
  const busy = running && tools.some((t) => t.result === undefined);
  const reads = tools.filter((t) => t.name === "Read").length;
  const searches = tools.filter((t) => t.name === "Glob" || t.name === "Grep").length;
  const lists = tools.filter((t) => t.name === "LS").length;
  const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
  const parts = [reads && plural(reads, "read", "reads"), searches && plural(searches, "search", "searches"), lists && plural(lists, "list", "lists")].filter(Boolean);

  return (
    <div className="flex w-full min-w-0 flex-col">
      <Trigger open={open} onToggle={() => setOpen((o) => !o)} icon={Search} busy={busy} title={busy ? "Exploring" : "Explored"}>
        <span className="min-w-0 truncate text-[var(--chat-foreground)]">{parts.join(", ")}</span>
      </Trigger>
      {open && (
        <div className="ml-6 flex min-w-0 flex-col max-md:ml-2">
          {tools.map((t) => (
            <ToolCard key={t.id} tool={t} running={running} canAct={canAct} onAllow={onAllow} onReject={onReject} />
          ))}
        </div>
      )}
    </div>
  );
}
