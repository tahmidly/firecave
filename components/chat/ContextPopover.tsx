"use client";

import { useState } from "react";
import type { ContextReport, Conversation } from "@/shared/types";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

/** 18600 -> "18.6k", 981400 -> "981.4k", 1000000 -> "1M". */
export function formatTokens(n: number): string {
  if (!Number.isFinite(n) || n < 0) return "0";
  if (n >= 1_000_000) return `${+(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1000) return `${+(n / 1000).toFixed(1)}k`;
  return String(Math.round(n));
}

type Stats = Conversation["stats"];

function Ring({ value }: { value: number }) {
  const r = 5.5;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value));
  return (
    <svg viewBox="0 0 14 14" className="size-4 shrink-0 -rotate-90" aria-hidden>
      <circle cx="7" cy="7" r={r} fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="1.75" />
      {v > 0 && <circle cx="7" cy="7" r={r} fill="none" stroke={v >= 0.9 ? "var(--destructive)" : "currentColor"} strokeWidth="1.75" strokeDasharray={`${v * c} ${c}`} strokeLinecap="round" />}
    </svg>
  );
}

/**
 * Orca-style context readout: a ring and the used tokens; hovering (or clicking) shows the breakdown Claude Code
 * reports through `/context`, or an estimate from the last reply's usage until that report arrives.
 */
export function ContextPopover({ report, stats, onOpen, onDetails }: { report: ContextReport | null | undefined; stats: Stats; onOpen?: () => void; onDetails?: () => void }) {
  const [open, setOpen] = useState(false);

  const windowTokens = report?.windowTokens || stats?.contextWindow || 0;
  const used = report?.usedTokens ?? stats?.tokens ?? 0;
  const share = windowTokens ? used / windowTokens : 0;
  const pct = (n: number) => (windowTokens ? `${((n / windowTokens) * 100).toFixed(1)}%` : "—");

  const rows: { name: string; tokens: number }[] = report
    ? report.rows.filter((r) => !r.deferred && r.tokens > 0).sort((a, b) => b.tokens - a.tokens)
    : stats
      ? [
          { name: "Messages", tokens: (stats.input ?? 0) + (stats.cacheRead ?? 0) + (stats.cacheWrite ?? 0) },
          { name: "Output", tokens: stats.output ?? 0 },
          ...(windowTokens ? [{ name: "Free space", tokens: Math.max(0, windowTokens - stats.tokens) }] : []),
        ]
          .filter((r) => r.tokens > 0)
          .sort((a, b) => b.tokens - a.tokens)
      : [];
  const deferred = report?.rows.filter((r) => r.deferred && r.tokens > 0).sort((a, b) => b.tokens - a.tokens) ?? [];

  return (
    <Popover
      open={open}
      onOpenChange={(v, d) => {
        // A click only ever opens it (hover already may have).
        if (!v && d.reason === "trigger-press") return;
        if (v && !open) onOpen?.();
        setOpen(v);
      }}
    >
      <PopoverTrigger
        openOnHover
        delay={150}
        closeDelay={100}
        onMouseDown={(e) => e.preventDefault()}
        aria-label="Context usage"
        className="flex h-7 items-center gap-1.5 rounded-md px-1.5 text-[12px] leading-4 whitespace-nowrap text-[var(--chat-foreground-faint)] tabular-nums outline-none transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring data-[popup-open]:bg-accent data-[popup-open]:text-accent-foreground"
      >
        <Ring value={share} />
        {formatTokens(used)}
      </PopoverTrigger>
      <PopoverContent side="bottom" align="end" className="w-72">
        <div className="p-4">
          <div className="flex items-baseline justify-between gap-2 text-[14px] leading-5">
            <span className="font-semibold text-foreground">Context</span>
            <span className="tabular-nums text-muted-foreground">
              {formatTokens(used)}/{windowTokens ? formatTokens(windowTokens) : "—"}
            </span>
          </div>
          <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-foreground/10">
            <div className={cn("h-full rounded-full transition-[width]", share >= 0.9 ? "bg-destructive" : "bg-foreground")} style={{ width: `${Math.min(100, share * 100)}%` }} />
          </div>
          {rows.length > 0 ? (
            <ul className="mt-3 space-y-1 text-[12px] leading-[18px]">
              {rows.map((r) => (
                <li key={r.name} className="flex items-center justify-between gap-2">
                  <span className="truncate text-foreground">{r.name}</span>
                  <span className="shrink-0 tabular-nums text-muted-foreground">{pct(r.tokens)}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-[12px] leading-4 text-muted-foreground">Figures appear after the first reply.</p>
          )}
          {deferred.length > 0 && (
            <div className="mt-3 border-t border-menu-separator pt-3">
              <p className="mb-1.5 text-[12px] leading-4 text-muted-foreground">Loaded on demand. Not counted in the used total.</p>
              <ul className="space-y-1 text-[12px] leading-[18px]">
                {deferred.map((r) => (
                  <li key={r.name} className="flex items-center justify-between gap-2">
                    <span className="truncate text-foreground">{r.name} (deferred)</span>
                    <span className="shrink-0 tabular-nums text-muted-foreground">{formatTokens(r.tokens)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <div className="mt-3 flex items-center justify-between gap-2 text-[11px] leading-4 text-muted-foreground">
            <span>{report ? (stats ? `$${stats.cost.toFixed(2)} so far` : "") : stats ? "Estimated from the last reply." : ""}</span>
            {onDetails && (
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  onDetails();
                }}
                className="rounded-md px-1 text-muted-foreground underline-offset-4 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring"
              >
                Details
              </button>
            )}
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}
