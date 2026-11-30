"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Markdown } from "@/components/Markdown";
import type { ToolCall } from "@/shared/types";
import { CopyButton } from "@/components/CopyButton";
import { Icon, type IconName } from "@/components/Icon";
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

/** opencode-style title and icon for each tool. */
function meta(name: string): { title: string; icon: IconName } {
  switch (name) {
    case "Read":
      return { title: "Read", icon: "glasses" };
    case "Glob":
      return { title: "Glob", icon: "magnifying-glass-menu" };
    case "Grep":
      return { title: "Grep", icon: "magnifying-glass-menu" };
    case "LS":
      return { title: "List", icon: "bullet-list" };
    case "Bash":
    case "PowerShell":
      return { title: "Shell", icon: "terminal" };
    case "Edit":
    case "MultiEdit":
      return { title: "Edit", icon: "code-lines" };
    case "Write":
      return { title: "Write", icon: "code-lines" };
    case "NotebookEdit":
      return { title: "Notebook", icon: "code-lines" };
    case "Task":
    case "Agent":
      return { title: "Agent", icon: "task" };
    case "TodoWrite":
      return { title: "To-dos", icon: "checklist" };
    case "WebFetch":
      return { title: "Webfetch", icon: "globe" };
    case "WebSearch":
      return { title: "Web Search", icon: "globe" };
    case "Skill":
      return { title: "Skill", icon: "post-skill" };
    default:
      if (name.startsWith("mcp__")) return { title: name.split("__").slice(1).join(" · "), icon: "mcp" };
      return { title: name, icon: "code" };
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
    <span className="flex shrink-0 items-center gap-1 font-mono text-[12px] tabular-nums">
      {add > 0 && <span className="text-success">+{add}</span>}
      {del > 0 && <span className="text-destructive">-{del}</span>}
    </span>
  );
}

/** Unified diff for Edit/Write calls, using the diff colour tokens. */
function Diff({ t }: { t: ToolCall }) {
  const e = edits(t);
  if (!e) return null;
  const row = "grid grid-cols-[20px_minmax(0,1fr)] whitespace-pre-wrap break-all pr-3 max-md:whitespace-pre max-md:break-normal";
  return (
    <Panel>
      <pre className="max-h-72 overflow-auto py-1 font-mono text-[12px] leading-5 max-md:overscroll-x-contain">
        {/* Phones: rows keep their lines and the whole diff scrolls sideways, backgrounds spanning the widest line. */}
        <div className="max-md:w-max max-md:min-w-full">
          {lines(e.removed).map((l, i) => (
            <div key={"d" + i} className={row} style={{ background: "var(--diff-del-bg)", color: "var(--diff-del-fg)" }}>
              <span className="select-none text-center opacity-70">-</span>
              <span>{l || " "}</span>
            </div>
          ))}
          {lines(e.added).map((l, i) => (
            <div key={"a" + i} className={row} style={{ background: "var(--diff-add-bg)", color: "var(--diff-add-fg)" }}>
              <span className="select-none text-center opacity-70">+</span>
              <span>{l || " "}</span>
            </div>
          ))}
        </div>
      </pre>
    </Panel>
  );
}

/** The bordered output card opencode uses for shell and tool output. */
function Panel({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("oc-reveal-host relative w-full overflow-hidden rounded-[6px] border-[0.5px] border-border", className)}>{children}</div>;
}

// Desktop wraps long lines; phones keep them and scroll sideways inside the panel.
const pre =
  "max-h-60 overflow-auto whitespace-pre-wrap break-words p-3 font-mono text-[12px] leading-5 [overflow-wrap:anywhere] max-md:whitespace-pre max-md:[overflow-wrap:normal] max-md:overscroll-x-contain";

/** Shell call: the command on the base surface, its output below on the inset layer. */
function ShellOutput({ t }: { t: ToolCall }) {
  const cmd = String(parse(t).command ?? "");
  return (
    <Panel className="bg-background">
      <div className="relative">
        <pre className={cn(pre, "text-foreground")}>
          <span className="select-none text-faint">$ </span>
          {cmd}
        </pre>
        <div className="oc-reveal absolute right-1 top-1">
          <CopyButton text={cmd} />
        </div>
      </div>
      {t.result !== undefined && (
        <div className="relative border-t-[0.5px] border-border bg-layer-1">
          <pre className={cn(pre, t.isError ? "text-destructive" : "text-muted-foreground")}>{t.result || "(no output)"}</pre>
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
  if (!entries.length) return <pre className={cn(pre, "text-muted-foreground")}>{t.input}</pre>;
  return (
    <pre className={cn(pre, "text-muted-foreground")}>
      {entries.map(([k, v]) => (
        <div key={k}>
          <span className="text-faint">{k}: </span>
          <span className="text-foreground">{typeof v === "string" ? v : JSON.stringify(v, null, 2)}</span>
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
          <div className="max-h-40 overflow-y-auto whitespace-pre-wrap rounded-[6px] bg-layer-1 px-3 py-2 text-[13px] leading-5 text-muted-foreground">{inp.prompt}</div>
        </div>
      )}
      {steps.length > 0 && (
        <div className="flex flex-col gap-1">
          <span className="text-[12px] font-[530] text-faint">
            {steps.length} step{steps.length === 1 ? "" : "s"}
          </span>
          <div className="flex flex-col border-l border-border-muted pl-2">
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
        <Panel className="bg-background">
          <Args t={t} />
          {t.result !== undefined && (
            <div className="relative border-t-[0.5px] border-border bg-layer-1">
              <pre className={cn(pre, t.isError ? "text-destructive" : "text-muted-foreground")}>{t.result || "(empty)"}</pre>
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
        <div className="rounded-[6px] border-[0.5px] border-destructive/30 bg-destructive/5 px-3 py-2 font-mono text-[12px] leading-5 text-destructive max-md:[overflow-wrap:anywhere]">{t.result}</div>
      )}
    </div>
  );
}

/** The collapsible trigger row shared by single tools and context groups. */
function Trigger({
  open,
  onToggle,
  icon,
  busy,
  error,
  title,
  children,
}: {
  open: boolean;
  onToggle: () => void;
  icon: IconName;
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
      className="oc-tool-trigger flex h-7 max-w-full cursor-default items-center gap-2 rounded-[4px] text-left text-[13px] leading-5 tracking-[-0.04px] outline-none focus-visible:ring-2 focus-visible:ring-ring max-md:-mx-1 max-md:h-11 max-md:w-[calc(100%+8px)] max-md:max-w-none max-md:rounded-[8px] max-md:px-1 max-md:text-[14px]"
    >
      <span className="flex size-4 shrink-0 items-center justify-center">
        {busy ? <Spinner className="text-faint" /> : <Icon name={icon} className={error ? "text-destructive" : "text-faint"} />}
      </span>
      <span className={cn("shrink-0 font-[530] text-foreground", busy && "oc-shimmer")}>{title}</span>
      {children}
      <span className="oc-tool-arrow -ml-1 flex size-4 shrink-0 items-center justify-center text-faint">
        <Icon name="chevron-down" size={14} />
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
  const { title, icon } = meta(t.name);
  const pending = t.denied?.state === "pending";
  const inFlight = running && t.result === undefined && !t.denied;
  const rule = t.denied?.overridable !== false ? ruleFor(t) : null;
  const sub = subtitle(t);

  return (
    <div ref={root} data-tool-id={t.id} className="flex w-full min-w-0 scroll-mt-4 flex-col">
      <Trigger open={open} onToggle={() => setOpen((o) => !o)} icon={icon} busy={inFlight} error={t.isError && !pending} title={title}>
        {sub && <span className="min-w-0 truncate text-muted-foreground">{sub}</span>}
        <DiffChanges t={t} />
        {pending && <Icon name="warning" size={14} className="shrink-0 text-warning" />}
      </Trigger>

      {open && (
        <div className="min-w-0 pb-2 pl-3 pt-1 max-md:pl-0">
          <Details t={t} />
        </div>
      )}

      {pending && <PermissionDock t={t} rule={rule} canAct={canAct} onAllow={onAllow} onReject={onReject} />}
      {t.denied?.state === "allowed" && <div className="pl-6 text-[12px] leading-5 text-success">Approved</div>}
      {t.denied?.state === "rejected" && <div className="pl-6 text-[12px] leading-5 text-faint">Denied</div>}
    </div>
  );
}

/** opencode's permission dock: a raised card with the request, what it will run, and Deny / Allow once. */
function PermissionDock({ t, rule, canAct, onAllow, onReject }: { t: ToolCall; rule: string | null; canAct: boolean; onAllow: (t: ToolCall) => void; onReject: (t: ToolCall) => void }) {
  const inp = parse(t);
  const action = String(inp.command ?? inp.file_path ?? inp.notebook_path ?? inp.url ?? inp.pattern ?? "");
  return (
    <div className="my-2 flex flex-col overflow-clip rounded-xl bg-background shadow-raised dark:bg-layer-1">
      <div className="flex flex-col gap-4 px-3 pt-3">
        <div className="grid grid-cols-[20px_1fr] items-center gap-x-2">
          <span className="flex items-center justify-center text-warning">
            <Icon name="warning" />
          </span>
          <div className="text-[13px] font-[530] leading-5">Permission required</div>
        </div>
        <div className="flex flex-col gap-1">
          <div className="grid grid-cols-[20px_1fr] items-start gap-x-2">
            <span aria-hidden="true" />
            <div className="text-[13px] leading-5 text-muted-foreground">
              {meta(t.name).title}
              {t.denied?.reason ? ` · ${t.denied.reason}` : ""}
            </div>
          </div>
          {action && (
            <div className="grid grid-cols-[20px_1fr] items-start gap-x-2">
              <span aria-hidden="true" />
              <code className="mt-2 max-h-40 overflow-y-auto whitespace-pre-wrap break-all font-mono text-[13px] leading-5 tracking-[-0.04px] text-foreground">{action}</code>
            </div>
          )}
          {rule && (
            <div className="grid grid-cols-[20px_1fr] items-start gap-x-2">
              <span aria-hidden="true" />
              <code className="mt-2 break-all font-mono text-[12px] leading-5 text-faint">{rule}</code>
            </div>
          )}
        </div>
      </div>
      <div className="flex items-center justify-end gap-2 p-2 max-md:flex-col max-md:items-stretch max-md:p-3 max-md:pt-4">
        {rule ? (
          <>
            <button
              type="button"
              onClick={() => onReject(t)}
              className="h-8 rounded-[6px] px-3 text-[13px] font-[530] max-md:h-11 max-md:w-full max-md:rounded-[8px] max-md:bg-accent max-md:text-[15px] text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
            >
              Deny
            </button>
            <button
              type="button"
              disabled={!canAct}
              onClick={() => onAllow(t)}
              className="btn-submit h-8 rounded-[6px] px-3 text-[13px] font-[530] max-md:h-11 max-md:w-full max-md:rounded-[8px] max-md:text-[15px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              Allow once
            </button>
          </>
        ) : (
          <span className="px-2 py-1.5 text-[12px] text-faint">Blocked by a safety check — run it yourself</span>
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
      <Trigger open={open} onToggle={() => setOpen((o) => !o)} icon="magnifying-glass-menu" busy={busy} title={busy ? "Exploring" : "Explored"}>
        <span className="min-w-0 truncate text-muted-foreground">{parts.join(", ")}</span>
      </Trigger>
      {open && (
        <div className="flex min-w-0 flex-col pl-3 max-md:pl-2">
          {tools.map((t) => (
            <ToolCard key={t.id} tool={t} running={running} canAct={canAct} onAllow={onAllow} onReject={onReject} />
          ))}
        </div>
      )}
    </div>
  );
}
