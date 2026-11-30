"use client";

import { SquareTerminal } from "lucide-react";
import { AgentIcon } from "@/components/settings/agent-icons";
import { cn } from "@/lib/utils";

/** Agents that have a brand mark in agent-icons; anything else gets a terminal glyph. */
const BRANDED = new Set(["claude", "gemini", "copilot", "rovo", "pi", "cursor", "cline", "codebuddy", "opencode", "qwen", "kimi", "junie", "jules", "vibe"]);

const NAMES: Record<string, string> = { claude: "Claude Code", gemini: "Gemini CLI", codex: "Codex", opencode: "OpenCode", cursor: "Cursor CLI", copilot: "GitHub Copilot CLI" };

/** Small agent mark for sidebar session rows (13px by default). `agent` is an agent id ("claude", "codex", …). */
export function AgentGlyph({ agent, size = 13, className }: { agent?: string | null; size?: number; className?: string }) {
  const id = agent || "claude";
  const style = { width: size, height: size };
  if (BRANDED.has(id))
    return (
      <span className={cn("flex shrink-0 items-center justify-center", className)} style={style}>
        <AgentIcon id={id} name={NAMES[id] ?? id} className="size-full" />
      </span>
    );
  return <SquareTerminal aria-label={NAMES[id] ?? id} className={cn("shrink-0 text-icon-muted", className)} style={style} strokeWidth={2} />;
}
