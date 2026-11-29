"use client";

import type { ReactElement } from "react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

/** opencode keybind chip ("Ctrl" "Shift" "S"). */
export function Keybind({ keys, className }: { keys: string[]; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-0.5", className)}>
      {keys.map((k) => (
        <kbd
          key={k}
          className="inline-flex h-4 min-w-4 items-center justify-center rounded-[3px] bg-layer-2 px-1 font-sans text-[11px] leading-none font-medium text-faint shadow-[inset_0_0_0_0.5px_var(--border)]"
        >
          {k}
        </kbd>
      ))}
    </span>
  );
}

/** Wraps a control in an opencode-style tooltip: a small label, optionally followed by its keybind. */
export function Hint({ label, keys, side = "bottom", children }: { label: string; keys?: string[]; side?: "top" | "bottom" | "left" | "right"; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent side={side}>
        {label}
        {keys && keys.length > 0 && <Keybind keys={keys} className="ml-1" />}
      </TooltipContent>
    </Tooltip>
  );
}
