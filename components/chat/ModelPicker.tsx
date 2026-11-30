"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Zap } from "lucide-react";
import type { ProviderId } from "@/shared/types";
import { Icon } from "@/components/Icon";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

export interface ModelChoice {
  id: string;
  label: string;
  hint: string;
}

export interface ModelGroup {
  provider: ProviderId;
  name: string;
  signedIn: boolean;
  models: ModelChoice[];
}

export interface EffortChoice {
  id: string;
  label: string;
  short: string;
  hint: string;
}

interface Props {
  groups: ModelGroup[];
  provider: ProviderId;
  model: string;
  onModel: (m: string, provider: ProviderId) => void;
  efforts: EffortChoice[];
  effort: string;
  onEffort: (e: string) => void;
  fast?: boolean;
  onFast?: (v: boolean) => void;
  /** Why fast mode is unavailable, as reported by the CLI. */
  fastNote?: string;
  /** Chip class shared with the other toolbar chips. */
  chipClassName: string;
}

/**
 * Orca-style model picker: one chip ("Opus Med ⚡") opening a popover with a searchable model list (name, one-line
 * description, check on the current one) and the session options below it (Effort segments, Fast toggle).
 */
export function ModelPicker(p: Props) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [cursor, setCursor] = useState(0);
  const listRef = useRef<HTMLDivElement>(null);
  const claude = p.provider === "claude";

  const current = p.groups.find((g) => g.provider === p.provider)?.models.find((m) => m.id === p.model) ?? p.groups.find((g) => g.provider === p.provider)?.models[0];
  const effort = p.efforts.find((e) => e.id === p.effort) ?? p.efforts[0];
  const showProviderNames = p.groups.length > 1;
  const modelLabel = claude || !showProviderNames ? current?.label : `${p.groups.find((g) => g.provider === p.provider)?.name ?? ""} / ${current?.label ?? ""}`;
  const effortShort = claude && effort && effort.id !== "default" ? effort.short : null;

  /** Filtered rows, flattened for keyboard navigation (order kept). */
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return p.groups
      .map((g) => ({ ...g, models: g.models.filter((m) => !s || m.label.toLowerCase().includes(s) || m.hint.toLowerCase().includes(s) || g.name.toLowerCase().includes(s)) }))
      .filter((g) => g.models.length > 0);
  }, [p.groups, q]);
  const flat = useMemo(() => filtered.flatMap((g) => g.models.map((m) => ({ g, m }))), [filtered]);

  useEffect(() => {
    if (!open) return;
    setQ("");
    const i = flat.findIndex(({ g, m }) => g.provider === p.provider && m.id === p.model);
    setCursor(Math.max(0, i));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => setCursor((c) => Math.min(c, Math.max(0, flat.length - 1))), [flat.length]);

  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-index="${cursor}"]`)?.scrollIntoView({ block: "nearest" });
  }, [cursor]);

  const pick = (prov: ProviderId, id: string) => {
    p.onModel(id, prov);
    setOpen(false);
  };

  let index = -1;
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tooltip>
        <TooltipTrigger
          render={
            <PopoverTrigger
              className={cn(p.chipClassName, "max-w-[280px] justify-start")}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown" || e.key === "ArrowUp") {
                  e.preventDefault();
                  setOpen(true);
                }
              }}
            />
          }
        >
          {claude && p.fast && <Zap className="size-3 shrink-0 text-warning" aria-label="Fast mode" />}
          <span className="flex min-w-0 items-baseline gap-1 whitespace-nowrap leading-4">
            <bdi className="min-w-0 truncate text-foreground">{modelLabel || "Select model"}</bdi>
            {effortShort && <span className="shrink-0 text-faint">{effortShort}</span>}
          </span>
          <span className="-ml-0.5 -mr-1 flex shrink-0 text-faint">
            <Icon name="chevron-down" />
          </span>
        </TooltipTrigger>
        <TooltipContent>{[current?.label, claude ? effort?.label : null, claude && p.fast ? "Fast" : null].filter(Boolean).join(" · ")}</TooltipContent>
      </Tooltip>

      <PopoverContent side="top" align="end" sideOffset={8} className="flex w-96 max-w-[calc(100vw-16px)] flex-col">
        {/* Search */}
        <div className="flex h-10 shrink-0 items-center gap-2 border-b border-border-muted px-3">
          <Icon name="magnifying-glass" className="shrink-0 text-icon-muted" />
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setCursor((c) => Math.min(c + 1, flat.length - 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setCursor((c) => Math.max(c - 1, 0));
              } else if (e.key === "Enter") {
                e.preventDefault();
                const row = flat[cursor];
                if (row) pick(row.g.provider, row.m.id);
              }
            }}
            placeholder="Search models…"
            aria-label="Search models"
            className="min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-faint"
          />
        </div>

        {/* Models */}
        <div ref={listRef} role="listbox" aria-label="Models" className="max-h-[min(260px,50vh)] overflow-y-auto p-1" onMouseDown={(e) => e.preventDefault()}>
          {filtered.length === 0 && <p className="px-2 py-3 text-center text-[13px] text-faint">No models found</p>}
          {filtered.map((g) => (
            <div key={g.provider} role="group" aria-label={g.name}>
              {showProviderNames && (
                <div className="flex h-7 items-center justify-between px-2 text-[11px] font-medium uppercase tracking-wide text-faint">
                  <span>{g.name}</span>
                  {!g.signedIn && <span className="normal-case tracking-normal text-warning">not signed in</span>}
                </div>
              )}
              {g.models.map((m) => {
                index++;
                const i = index;
                const selected = g.provider === p.provider && m.id === p.model;
                return (
                  <button
                    key={g.provider + m.id}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    data-index={i}
                    onMouseEnter={() => setCursor(i)}
                    onClick={() => pick(g.provider, m.id)}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-[6px] px-2 py-1.5 text-left outline-none",
                      i === cursor && "bg-accent",
                      selected && i !== cursor && "bg-accent/60",
                    )}
                  >
                    <span className="flex min-w-0 flex-1 flex-col">
                      <span className="truncate text-[13px] leading-5 text-foreground">{m.label}</span>
                      {m.hint && <span className="truncate text-[12px] leading-4 text-muted-foreground">{m.hint}</span>}
                    </span>
                    <span className="flex size-3.5 shrink-0 items-center justify-center">{selected && <Check className="size-3.5 text-muted-foreground" />}</span>
                  </button>
                );
              })}
            </div>
          ))}
        </div>

        {/* Session options (Claude Code) */}
        {claude && (
          <div className="flex flex-col gap-1 border-t border-border-muted px-1 py-2">
            <div className="flex min-h-7 items-center justify-between gap-3 px-2 text-[12px] text-muted-foreground">
              <span>Effort</span>
              <div role="radiogroup" aria-label="Effort" className="flex items-center gap-0.5">
                {p.efforts.map((e) => {
                  const on = e.id === effort?.id;
                  return (
                    <Tooltip key={e.id}>
                      <TooltipTrigger
                        render={
                          <button
                            type="button"
                            role="radio"
                            aria-checked={on}
                            onClick={() => {
                              p.onEffort(e.id);
                              setOpen(false);
                            }}
                            className={cn(
                              "h-6 rounded-[5px] px-2 text-[12px] leading-4 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                              on ? "bg-foreground/12 font-medium text-foreground" : "text-muted-foreground hover:text-foreground",
                            )}
                          />
                        }
                      >
                        {e.short}
                      </TooltipTrigger>
                      <TooltipContent>{e.hint ? `${e.label} · ${e.hint}` : e.label}</TooltipContent>
                    </Tooltip>
                  );
                })}
              </div>
            </div>
            {p.onFast && (
              <div className="flex min-h-7 flex-col justify-center px-2">
                <div className="flex items-center justify-between gap-3 text-[12px] text-muted-foreground">
                  <span>Speed</span>
                  <button
                    type="button"
                    aria-pressed={!!p.fast}
                    onClick={() => p.onFast?.(!p.fast)}
                    title="Faster output on supported models (uses extra usage)"
                    className={cn(
                      "inline-flex h-6 items-center gap-1 rounded-[5px] px-2 text-[12px] leading-4 outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                      p.fast ? "bg-foreground/12 font-medium text-foreground" : "text-muted-foreground shadow-[inset_0_0_0_1px_var(--border)] hover:text-foreground",
                    )}
                  >
                    <Zap className="size-3" />
                    Fast
                  </button>
                </div>
                {p.fast && p.fastNote && <p className="mt-1 text-[11px] leading-4 text-warning">{p.fastNote}</p>}
              </div>
            )}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}
