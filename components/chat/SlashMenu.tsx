"use client";

import { useEffect, useRef } from "react";
import { Sparkles, SquareSlash } from "lucide-react";
import { cn } from "@/lib/utils";

export interface SlashCommand {
  name: string;
  description?: string;
  /** "skill" for installed skills, "firecave" for commands Firecave handles itself */
  kind?: "command" | "skill" | "firecave";
}

/** What the common Claude Code commands do (names come from the CLI; anything unknown is listed without a line). */
const CLAUDE_DESCRIPTIONS: Record<string, string> = {
  clear: "Start a fresh session (new conversation)",
  compact: "Summarize the conversation so far to free up context",
  context: "Show what is using the context window",
  cost: "Show usage and cost for this session",
  usage: "Show plan usage limits",
  init: "Create a CLAUDE.md with notes about this project",
  model: "Switch the model",
  effort: "Set how hard Claude thinks",
  fast: "Turn fast mode on or off",
  review: "Review the current changes",
  "code-review": "Review the current diff for bugs",
  "security-review": "Security review of the pending changes",
  simplify: "Clean up and simplify the changed code",
  agents: "Manage subagents",
  "list-agents": "List available subagents",
  mcp: "Manage MCP servers",
  config: "Open settings",
  memory: "Edit memory files",
  recap: "Recap the session so far",
  insights: "Insights about how you use Claude Code",
  doctor: "Check the Claude Code installation",
  rename: "Rename this session",
  "output-style": "Change the output style",
  autocompact: "Configure automatic compacting",
  goal: "Set a goal for the session",
  loop: "Run a prompt on a repeating interval",
  schedule: "Schedule a cloud agent",
  batch: "Run a prompt over many inputs",
  run: "Launch and drive this project's app",
  debug: "Debug a problem step by step",
  verify: "Verify a change works",
  focus: "Focus mode",
  advisor: "Ask for advice",
  "reload-skills": "Reload skills",
  "reload-plugins": "Reload plugins",
  ultrareview: "Deep multi-agent review in the cloud",
};

/** Built-in list until a session reports the real one (Claude Code sends it when a session starts). */
export const CLAUDE_FALLBACK = ["clear", "compact", "context", "cost", "usage", "init", "model", "effort", "review", "code-review", "security-review", "simplify", "agents", "mcp", "memory", "recap", "doctor", "rename"];

/** Gemini CLI's commands (passed to the CLI as typed). */
export const GEMINI_COMMANDS: SlashCommand[] = [
  { name: "clear", description: "Start a fresh session", kind: "firecave" },
  { name: "compress", description: "Replace the conversation with a summary" },
  { name: "memory", description: "Show or refresh the GEMINI.md memory" },
  { name: "stats", description: "Session statistics and token usage" },
  { name: "tools", description: "List available tools" },
  { name: "mcp", description: "List MCP servers and tools" },
  { name: "chat", description: "Save or resume a conversation checkpoint" },
  { name: "restore", description: "Restore files to a checkpoint" },
  { name: "about", description: "Version information" },
];

/** Claude Code's list (commands + skills from the session's init event) with descriptions. */
export function claudeCommands(names: string[], skills: string[]): SlashCommand[] {
  const skill = new Set(skills);
  const hidden = /^__|^workflow-launch|^heapdump$|^design-consent$|^design-revoke$/;
  const list = [...new Set(["clear", ...names])].filter((n) => !hidden.test(n));
  return list.map((name) => ({
    name,
    description: CLAUDE_DESCRIPTIONS[name] ?? (skill.has(name) ? "Skill" : undefined),
    kind: name === "clear" ? "firecave" : skill.has(name) ? "skill" : "command",
  }));
}

/** Commands matching what was typed after "/": prefix matches first, then the rest that contain it. */
export function matchCommands(all: SlashCommand[], query: string): SlashCommand[] {
  const q = query.toLowerCase();
  const starts = all.filter((c) => c.name.toLowerCase().startsWith(q));
  const contains = all.filter((c) => !c.name.toLowerCase().startsWith(q) && (c.name.toLowerCase().includes(q) || c.description?.toLowerCase().includes(q)));
  return [...starts, ...contains].slice(0, 50);
}

/** The menu above the composer while a "/command" is being typed. */
export function SlashMenu({ items, cursor, onPick, onHover }: { items: SlashCommand[]; cursor: number; onPick: (c: SlashCommand) => void; onHover: (i: number) => void }) {
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${cursor}"]`)?.scrollIntoView({ block: "nearest" });
  }, [cursor]);
  if (!items.length) return null;
  return (
    <div
      role="listbox"
      aria-label="Commands"
      ref={listRef}
      onMouseDown={(e) => e.preventDefault()}
      className="absolute inset-x-0 bottom-full z-30 mb-2 max-h-72 overflow-y-auto rounded-[12px] border border-menu-border bg-popover p-[6px] text-popover-foreground shadow-[0_1px_2px_rgba(0,0,0,0.04),0_8px_24px_rgba(0,0,0,0.08)] dark:shadow-[0_12px_32px_rgba(0,0,0,0.45)]"
    >
      {items.map((c, i) => (
        <div
          key={c.name}
          role="option"
          aria-selected={i === cursor}
          data-index={i}
          onMouseEnter={() => onHover(i)}
          onClick={() => onPick(c)}
          className={cn("flex h-8 cursor-default items-center gap-2 rounded-md px-2.5 text-[13px]", i === cursor && "bg-black/8 dark:bg-white/14")}
        >
          {c.kind === "skill" ? <Sparkles className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} /> : <SquareSlash className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />}
          <span className="shrink-0 font-mono text-[12.5px] text-foreground">/{c.name}</span>
          {c.description && <span className="min-w-0 truncate text-muted-foreground">{c.description}</span>}
          {c.kind === "skill" && <span className="ms-auto shrink-0 text-[11px] text-faint">skill</span>}
        </div>
      ))}
    </div>
  );
}
