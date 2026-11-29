"use client";

import { useState } from "react";
import { Icon } from "@/components/Icon";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

/** opencode-style ghost icon button that copies text and briefly shows a check. */
export function CopyButton({ text, label, className }: { text: string; label?: string; className?: string }) {
  const [done, setDone] = useState(false);

  const copy = async () => {
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(text);
      else {
        // Plain-HTTP pages (remote devices) have no async clipboard API.
        const ta = document.createElement("textarea");
        ta.value = text;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        const ok = document.execCommand("copy");
        ta.remove();
        if (!ok) return;
      }
      setDone(true);
      setTimeout(() => setDone(false), 1500);
    } catch {
      /* clipboard unavailable */
    }
  };

  const button = (
    <button
      type="button"
      aria-label={done ? "Copied" : "Copy"}
      className={cn(
        "inline-flex h-6 min-w-6 items-center justify-center gap-1 rounded-[6px] px-1 text-[12px] text-faint outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring",
        // Touch: a finger-sized target (the visible glyph stays the same).
        "pointer-coarse:h-9 pointer-coarse:min-w-9 pointer-coarse:active:bg-accent",
        className,
      )}
      onClick={copy}
    />
  );

  return (
    <Tooltip>
      <TooltipTrigger render={button}>
        <Icon name={done ? "check" : "copy"} size={14} className={done ? "text-success" : undefined} />
        {label && <span>{done ? "Copied" : label}</span>}
      </TooltipTrigger>
      <TooltipContent>{done ? "Copied" : "Copy"}</TooltipContent>
    </Tooltip>
  );
}
