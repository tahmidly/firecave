"use client";

import { cn } from "@/lib/utils";
import "./chat.css";

// Sweep order of the 3x3 grid (clockwise from the top-left, centre last) so the dots read as a rotating radar.
const ORDER = [0, 1, 2, 7, 8, 3, 6, 5, 4];

/** opencode-style activity spinner: a small dot grid with a sweeping highlight. */
export function Spinner({ className }: { className?: string }) {
  return (
    <span className={cn("oc-spinner", className)} aria-hidden="true">
      {ORDER.map((step, i) => (
        <i key={i} style={{ animationDelay: `${(step * 1.2) / 9 - 1.2}s` }} />
      ))}
    </span>
  );
}
