"use client";

import {
  siAtlassian,
  siClaude,
  siCline,
  siCodebuddy,
  siCursor,
  siGithubcopilot,
  siGooglegemini,
  siGooglejules,
  siJetbrains,
  siKimi,
  siMistralai,
  siOpencode,
  siPi,
  siQwen,
  type SimpleIcon,
} from "simple-icons";
import { cn } from "@/lib/utils";

/** Brand marks from simple-icons (CC0), bundled locally. Agents without one get a neutral letter tile. */
const BRAND: Record<string, SimpleIcon> = {
  claude: siClaude,
  gemini: siGooglegemini,
  copilot: siGithubcopilot,
  rovo: siAtlassian,
  pi: siPi,
  cursor: siCursor,
  cline: siCline,
  codebuddy: siCodebuddy,
  opencode: siOpencode,
  qwen: siQwen,
  kimi: siKimi,
  junie: siJetbrains,
  jules: siGooglejules,
  vibe: siMistralai,
};

/** Near-black marks would vanish on a dark surface: draw them in the text colour instead. */
function fill(hex: string): string {
  const n = parseInt(hex, 16);
  const lum = 0.2126 * ((n >> 16) & 255) + 0.7152 * ((n >> 8) & 255) + 0.0722 * (n & 255);
  return lum < 60 ? "currentColor" : `#${hex}`;
}

export function AgentIcon({ id, name, dim, className }: { id: string; name: string; dim?: boolean; className?: string }) {
  const icon = BRAND[id];
  if (icon)
    return (
      <svg viewBox="0 0 24 24" role="img" aria-label={name} className={cn("size-4 shrink-0 text-foreground", dim && "opacity-40 grayscale", className)}>
        <path d={icon.path} fill={fill(icon.hex)} />
      </svg>
    );
  return (
    <span
      aria-hidden
      className={cn(
        "flex size-4 shrink-0 items-center justify-center rounded-[4px] bg-layer-2 text-[10px] font-semibold uppercase leading-none text-muted-foreground shadow-[inset_0_0_0_0.5px_var(--border)]",
        dim && "opacity-60",
        className,
      )}
    >
      {name.charAt(0)}
    </span>
  );
}
