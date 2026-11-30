"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, Copy, GitBranch, Info, Plus, Search } from "lucide-react";
import { getApi } from "@/lib/transport";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

/**
 * Orca's branch switcher: the branch chip under the composer opens a searchable list of local branches. Switching is
 * blocked while the working tree has uncommitted changes; a search that matches no branch offers to create it.
 */
export function BranchSwitcher({ cwd, branch, detached, className, onSwitched }: { cwd: string; branch?: string; detached?: boolean; className?: string; onSwitched?: () => void }) {
  const api = getApi();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [data, setData] = useState<{ current?: string; branches: string[]; changed: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [cursor, setCursor] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open || !api?.gitBranches) return;
    setQ("");
    setError(null);
    setData(null);
    void api
      .gitBranches(cwd)
      .then(setData)
      .catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)));
  }, [open, cwd]); // eslint-disable-line react-hooks/exhaustive-deps

  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (data?.branches ?? []).filter((b) => !s || b.toLowerCase().includes(s));
  }, [data, q]);
  const name = q.trim();
  const canCreate = !!name && !!data && !data.branches.includes(name);
  const blocked = (data?.changed ?? 0) > 0;
  useEffect(() => setCursor(0), [q]);

  async function go(target: string, create = false) {
    if (!api?.gitSwitch || busy) return;
    if (!create && target === data?.current) return setOpen(false);
    setBusy(true);
    setError(null);
    try {
      await api.gitSwitch(cwd, target, create);
      setOpen(false);
      onSwitched?.();
    } catch (e) {
      setError(e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") : String(e));
    } finally {
      setBusy(false);
    }
  }

  const label = detached ? "detached" : branch;
  if (!api?.gitBranches) {
    return (
      <span className={className} title={label}>
        <GitBranch className="size-3.5 shrink-0" />
        <span className="truncate font-mono text-[11px]">{label}</span>
      </span>
    );
  }

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        title="Switch branch"
        className={cn(className, "hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[popup-open]:bg-accent data-[popup-open]:text-foreground")}
      >
        <GitBranch className="size-3.5 shrink-0" />
        <span className="truncate font-mono text-[11px]">{label}</span>
      </PopoverTrigger>
      <PopoverContent side="top" align="start" sideOffset={6} initialFocus={inputRef} className="flex w-80 max-w-[calc(100vw-16px)] flex-col">
        <div className="flex h-11 shrink-0 items-center gap-2 border-b border-menu-separator px-3">
          <Search className="size-4 shrink-0 text-muted-foreground" strokeWidth={1.75} />
          <input
            ref={inputRef}
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => {
              const total = list.length + (canCreate ? 1 : 0);
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setCursor((c) => Math.min(total - 1, c + 1));
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setCursor((c) => Math.max(0, c - 1));
              } else if (e.key === "Enter") {
                e.preventDefault();
                if (cursor < list.length) {
                  if (!blocked) void go(list[cursor]);
                } else if (canCreate) void go(name, true);
              }
            }}
            placeholder="Search branches"
            spellCheck={false}
            className="min-w-0 flex-1 bg-transparent text-[14px] text-foreground outline-none placeholder:text-faint"
          />
        </div>

        {blocked && (
          <div className="flex gap-2 border-b border-menu-separator px-3 py-2.5 text-[12px] leading-4 text-muted-foreground">
            <Info className="mt-px size-3.5 shrink-0" strokeWidth={1.75} />
            <span>
              Commit or discard {data!.changed} changed file{data!.changed === 1 ? "" : "s"} before switching branches.
            </span>
          </div>
        )}

        <div className="max-h-[min(280px,50vh)] overflow-y-auto p-1.5">
          {!data && !error && <div className="px-2.5 py-2 text-[13px] text-faint">Loading branches…</div>}
          {data && list.length === 0 && !canCreate && <div className="px-2.5 py-2 text-[13px] text-faint">No branches</div>}
          {list.map((b, i) => {
            const current = b === data?.current;
            const disabled = blocked && !current;
            return (
              <div
                key={b}
                role="option"
                aria-selected={current}
                aria-disabled={disabled}
                onMouseEnter={() => setCursor(i)}
                onClick={() => !disabled && void go(b)}
                className={cn(
                  "group/br flex h-8 cursor-default items-center gap-2 rounded-md px-2.5 text-[13px]",
                  i === cursor && "bg-black/8 dark:bg-white/14",
                  disabled ? "text-faint" : "text-foreground",
                )}
              >
                <span className="min-w-0 flex-1 truncate font-mono text-[12px]" title={b}>
                  {b}
                </span>
                <button
                  type="button"
                  aria-label={`Copy ${b}`}
                  title="Copy branch name"
                  onClick={(e) => {
                    e.stopPropagation();
                    void navigator.clipboard?.writeText(b);
                    setCopied(b);
                    setTimeout(() => setCopied((c) => (c === b ? null : c)), 1200);
                  }}
                  className="flex size-6 shrink-0 items-center justify-center rounded-md text-muted-foreground opacity-0 hover:bg-black/8 hover:text-foreground group-hover/br:opacity-100 dark:hover:bg-white/14"
                >
                  {copied === b ? <Check className="size-3.5" /> : <Copy className="size-3.5" strokeWidth={1.75} />}
                </button>
                <span className="flex size-4 shrink-0 items-center justify-center">{current && <Check className="size-3.5 text-foreground" strokeWidth={2} />}</span>
              </div>
            );
          })}
          {canCreate && (
            <div
              role="option"
              aria-selected={false}
              onMouseEnter={() => setCursor(list.length)}
              onClick={() => void go(name, true)}
              className={cn("flex h-8 cursor-default items-center gap-2 rounded-md px-2.5 text-[13px] text-foreground", cursor === list.length && "bg-black/8 dark:bg-white/14")}
            >
              <Plus className="size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.75} />
              <span className="min-w-0 truncate">
                Create branch <span className="font-mono text-[12px]">{name}</span>
                {blocked ? <span className="text-faint"> (keeps your changes)</span> : null}
              </span>
            </div>
          )}
        </div>

        {error && <div className="border-t border-menu-separator px-3 py-2 text-[12px] leading-4 text-destructive">{error}</div>}
        {busy && <div className="border-t border-menu-separator px-3 py-2 text-[12px] text-faint">Switching…</div>}
      </PopoverContent>
    </Popover>
  );
}
