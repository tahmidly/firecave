"use client";

import { useEffect, useMemo, useState } from "react";
import { Moon, Sun } from "lucide-react";
import type { Conversation } from "@/shared/types";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Icon, type IconName } from "@/components/Icon";
import { Logo } from "@/components/Logo";
import { RemoteQuickToggle } from "@/components/RemoteSection";
import { ContextMenu } from "@/components/shell/ContextMenu";
import { Hint } from "@/components/shell/Hint";
import { IconButton } from "@/components/shell/IconButton";
import { EmptyAvatar, ProjectAvatar, folderName } from "@/components/shell/ProjectAvatar";
import { cn } from "@/lib/utils";

interface Props {
  list: Conversation[];
  activeId: string | null;
  busy: boolean;
  theme: "dark" | "light";
  onSelect: (id: string) => void;
  onNew: () => void;
  onDelete: (id: string) => void;
  onCollapse: () => void;
  onSettings: () => void;
  onPlugins: () => void;
  onPairing?: () => void;
  onToggleTheme: () => void;
  width?: number;
  /** Sessions Claude is working on right now (shows opencode's activity ring on the row). */
  busyIds?: string[];
  /** Focus the search field when this number changes (the titlebar's search button). */
  searchRequest?: number;
  /** Phone layout: fills the left drawer, 40px rows, a close button instead of the collapse toggle, no hover-only controls. */
  mobile?: boolean;
}

const DAY = 86_400_000;

function group(c: Conversation, now: number): string {
  const startToday = new Date(now).setHours(0, 0, 0, 0);
  if (c.updatedAt >= startToday) return "Today";
  if (c.updatedAt >= startToday - DAY) return "Yesterday";
  if (c.updatedAt >= startToday - 7 * DAY) return "Previous 7 days";
  return "Older";
}

/** opencode sidebar action row: faint icon + label that brighten on hover, a tint when pressed or current. */
function ActionRow({ icon, label, onClick, current, trailing, tall }: { icon: React.ReactNode; label: string; onClick: () => void; current?: boolean; trailing?: React.ReactNode; tall?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-state={current ? "pressed" : undefined}
      aria-current={current ? "page" : undefined}
      className={cn(
        "oc-row group flex w-full shrink-0 items-center gap-2 rounded-[6px] px-2 text-left leading-4 outline-none hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
        tall ? "h-10 gap-3 text-[14px]" : "h-7 text-[13px]",
        current ? "text-foreground" : "text-faint",
      )}
    >
      {icon}
      <span className="min-w-0 flex-1 truncate">{label}</span>
      {trailing}
    </button>
  );
}

const icon = (name: IconName) => <Icon name={name} className="shrink-0" />;

export function Sidebar({ list, activeId, busy, theme, onSelect, onNew, onDelete, onCollapse, onSettings, onPlugins, onPairing, onToggleTheme, width = 264, busyIds = [], searchRequest, mobile = false }: Props) {
  const [q, setQ] = useState("");
  const [searching, setSearching] = useState(false);
  /** Multi-select: Ctrl/Cmd+click toggles, Shift+click selects a range, the checkbox toggles too. */
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  const [confirming, setConfirming] = useState(false);
  const selecting = selected.size > 0;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelected(new Set());
        setConfirming(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (searchRequest) setSearching(true);
  }, [searchRequest]);

  // Forget selections for sessions that no longer exist.
  useEffect(() => {
    setSelected((sel) => {
      const ids = new Set(list.map((c) => c.id));
      const next = new Set([...sel].filter((id) => ids.has(id)));
      return next.size === sel.size ? sel : next;
    });
  }, [list]);

  const groups = useMemo(() => {
    const s = q.trim().toLowerCase();
    const now = Date.now();
    const filtered = [...list]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      // A session only shows up once something has been sent in it.
      .filter((c) => c.messages.length > 0)
      .filter((c) => !s || c.title.toLowerCase().includes(s) || c.messages.some((m) => m.text.toLowerCase().includes(s)));
    const map = new Map<string, Conversation[]>();
    for (const c of filtered) {
      const g = group(c, now);
      map.set(g, [...(map.get(g) ?? []), c]);
    }
    return [...map.entries()];
  }, [list, q]);

  const ordered = groups.flatMap(([, items]) => items);
  const emptyIds = list.filter((c) => c.messages.length === 0 && c.id !== activeId).map((c) => c.id);

  function toggle(id: string) {
    setSelected((sel) => {
      const next = new Set(sel);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setAnchor(id);
    setConfirming(false);
  }

  function range(id: string) {
    const a = ordered.findIndex((c) => c.id === (anchor ?? activeId));
    const b = ordered.findIndex((c) => c.id === id);
    if (a < 0 || b < 0) return toggle(id);
    const [from, to] = a < b ? [a, b] : [b, a];
    setSelected((sel) => new Set([...sel, ...ordered.slice(from, to + 1).map((c) => c.id)]));
    setConfirming(false);
  }

  function deleteSelected() {
    for (const id of selected) onDelete(id);
    setSelected(new Set());
    setConfirming(false);
  }

  return (
    <aside
      data-slot="sidebar"
      style={mobile ? undefined : { width }}
      className={cn(
        "flex h-full shrink-0 flex-col bg-deep text-sidebar-foreground",
        mobile
          ? "w-full pt-[max(4px,env(safe-area-inset-top))] pr-2 pb-[max(8px,env(safe-area-inset-bottom))] pl-[max(8px,env(safe-area-inset-left))]"
          : "max-w-[85vw] pt-2 pr-[3px] pb-2.5 pl-[11px] md:pt-0",
      )}
    >
      {/* Header: brand on the left, hide-sidebar toggle (phones: close) on the right. */}
      <div className={cn("mb-0.5 flex shrink-0 items-center gap-2 pl-1.5", mobile ? "h-12" : "h-10")}>
        <Logo className="size-5 rounded-[5px]" />
        <span className={cn("font-medium tracking-[-0.16px]", mobile ? "text-[15px]" : "text-[13px]")}>Firecave</span>
        {mobile ? (
          <IconButton onClick={onCollapse} aria-label="Close sessions" className="ml-auto size-10">
            <Icon name="close" size={20} />
          </IconButton>
        ) : (
          <Hint label="Hide sidebar">
            <IconButton onClick={onCollapse} aria-label="Hide sidebar" className="ml-auto">
              <Icon name="sidebar-active" />
            </IconButton>
          </Hint>
        )}
      </div>

      <div className="flex shrink-0 flex-col gap-[3px]">
        <ActionRow tall={mobile} icon={icon("new-session")} label="New session" onClick={() => !busy && onNew()} />
        {searching ? (
          <div className={cn("flex items-center gap-2 rounded-[6px] bg-background px-2 shadow-input", mobile ? "h-10" : "h-7")}>
            <Icon name="magnifying-glass" className="shrink-0 text-icon-muted" />
            <input
              autoFocus
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onBlur={() => !q && setSearching(false)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  setQ("");
                  setSearching(false);
                }
              }}
              placeholder="Search sessions"
              className="touch-input min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-faint"
            />
            {q && (
              <IconButton size="small" className={cn(mobile && "size-8")} aria-label="Clear search" onMouseDown={(e) => e.preventDefault()} onClick={() => setQ("")}>
                <Icon name="close" size={14} />
              </IconButton>
            )}
          </div>
        ) : (
          <ActionRow tall={mobile} icon={icon("magnifying-glass")} label="Search" onClick={() => setSearching(true)} />
        )}
        <ActionRow tall={mobile} icon={icon("puzzle")} label="Plugins" onClick={onPlugins} />
      </div>
      <div className="h-4 w-full shrink-0" aria-hidden />

      <nav aria-label="Sessions" className="no-scrollbar flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto pb-2.5">
        {groups.map(([label, items]) => (
          <div key={label} role="group" aria-label={label} className="flex shrink-0 flex-col gap-0.5">
            <div className={cn("flex shrink-0 items-center px-2 text-[13px] leading-4 font-medium text-muted-foreground", mobile ? "h-8" : "h-6")}>{label}</div>
            {items.map((c) => {
              const project = c.cwd ? folderName(c.cwd) : null;
              const isSelected = selected.has(c.id);
              const active = c.id === activeId;
              const running = busyIds.includes(c.id);
              return (
                <ContextMenu
                  key={c.id}
                  menu={
                    <>
                      <DropdownMenuItem disabled={busy} onClick={() => onSelect(c.id)}>
                        <Icon name="open-file" /> Open
                      </DropdownMenuItem>
                      <DropdownMenuItem onClick={() => toggle(c.id)}>
                        <Icon name="check" /> {isSelected ? "Deselect" : "Select"}
                      </DropdownMenuItem>
                      {c.cwd && (
                        <DropdownMenuItem onClick={() => void navigator.clipboard?.writeText(c.cwd ?? "")}>
                          <Icon name="copy" /> Copy project path
                        </DropdownMenuItem>
                      )}
                      <DropdownMenuSeparator />
                      <DropdownMenuItem variant="destructive" disabled={busy} onClick={() => onDelete(c.id)}>
                        <Icon name="trash" /> Delete
                      </DropdownMenuItem>
                    </>
                  }
                >
                  <div
                    role="button"
                    tabIndex={0}
                    aria-current={active ? "page" : undefined}
                    data-state={active || isSelected ? "pressed" : undefined}
                    onClick={(e) => {
                      if (busy) return;
                      if (e.shiftKey) range(c.id);
                      else if (e.ctrlKey || e.metaKey || selecting) toggle(c.id);
                      else onSelect(c.id);
                    }}
                    onKeyDown={(e) => e.key === "Enter" && !busy && onSelect(c.id)}
                    className={cn(
                      "oc-row group relative flex w-full shrink-0 cursor-default items-center gap-2 rounded-[6px] px-2 leading-4 font-medium outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
                      mobile ? "h-10 text-[14px]" : "h-7 text-[13px]",
                      active || isSelected ? "text-foreground" : "text-faint hover:text-foreground",
                    )}
                    title={c.cwd ?? undefined}
                  >
                    <span
                      role="checkbox"
                      aria-checked={isSelected}
                      aria-label="Select session"
                      onClick={(e) => {
                        e.stopPropagation();
                        if (!busy) toggle(c.id);
                      }}
                      className="relative flex size-4 shrink-0 items-center justify-center"
                    >
                      <span className={cn("absolute inset-0 flex items-center justify-center", selecting || isSelected ? "hidden" : "group-hover:hidden")}>
                        {project ? <ProjectAvatar name={project} /> : <EmptyAvatar />}
                      </span>
                      <span
                        className={cn(
                          "size-3.5 items-center justify-center rounded-[3px] shadow-[inset_0_0_0_0.5px_var(--border-strong)]",
                          isSelected ? "flex bg-primary text-primary-foreground shadow-none" : selecting ? "flex bg-background" : "hidden bg-background group-hover:flex",
                        )}
                      >
                        {isSelected && <Icon name="check" size={12} />}
                      </span>
                    </span>
                    <span className="min-w-0 flex-1 truncate" dir="auto">
                      {c.title}
                    </span>
                    {project && <span className={cn("max-w-[40%] shrink-0 truncate font-normal text-faint", mobile ? "text-[12px]" : "text-[11px] group-hover:hidden group-has-[[data-popup-open]]:hidden")}>{project}</span>}
                    {running && (
                      <span className={cn("flex size-4 shrink-0 items-center justify-center", !mobile && "group-hover:hidden group-has-[[data-popup-open]]:hidden")}>
                        <span className="oc-activity" />
                      </span>
                    )}
                    <DropdownMenu>
                      <DropdownMenuTrigger
                        onClick={(e) => e.stopPropagation()}
                        aria-label="Session options"
                        className={cn(
                          "items-center justify-center rounded-[4px] text-icon-muted outline-none hover:bg-accent hover:text-icon data-[popup-open]:flex data-[popup-open]:bg-pressed data-[popup-open]:text-icon",
                          // Phones have no hover: the options button is always there, and big enough to tap.
                          mobile ? "-mr-1.5 flex size-9 rounded-[6px]" : "-mr-1 hidden size-5 group-hover:flex",
                        )}
                      >
                        <Icon name="outline-dots" size={mobile ? 16 : 14} />
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end" className="min-w-40">
                        {c.cwd && mobile && (
                          <DropdownMenuItem
                            className="min-h-10 text-[14px]"
                            onClick={(e) => {
                              e.stopPropagation();
                              void navigator.clipboard?.writeText(c.cwd ?? "");
                            }}
                          >
                            <Icon name="copy" /> Copy project path
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem
                          className={cn(mobile && "min-h-10 text-[14px]")}
                          onClick={(e) => {
                            e.stopPropagation();
                            toggle(c.id);
                          }}
                        >
                          <Icon name="check" /> {isSelected ? "Deselect" : "Select"}
                        </DropdownMenuItem>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem
                          variant="destructive"
                          className={cn(mobile && "min-h-10 text-[14px]")}
                          disabled={busy}
                          onClick={(e) => {
                            e.stopPropagation();
                            onDelete(c.id);
                          }}
                        >
                          <Icon name="trash" /> Delete
                        </DropdownMenuItem>
                      </DropdownMenuContent>
                    </DropdownMenu>
                  </div>
                </ContextMenu>
              );
            })}
          </div>
        ))}
        {groups.length === 0 && <p className="px-2 py-2 text-[13px] leading-4 text-faint">{q ? "No sessions found" : "No sessions yet"}</p>}
      </nav>

      {selecting ? (
        <div className="mb-1.5 shrink-0 rounded-[8px] bg-layer-1 p-1 shadow-raised">
          {confirming ? (
            <div className="flex flex-col gap-1.5 p-1">
              <p className="text-[13px] leading-4 text-muted-foreground">
                Delete {selected.size} session{selected.size === 1 ? "" : "s"}? This can&apos;t be undone.
              </p>
              <div className="flex gap-1.5">
                <button
                  type="button"
                  onClick={() => setConfirming(false)}
                  className={cn("flex-1 rounded-[6px] text-[13px] font-medium text-foreground hover:bg-accent active:bg-pressed", mobile ? "h-10" : "h-7")}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={deleteSelected}
                  className={cn(mobile ? "h-10" : "h-7", "flex-1 rounded-[6px] bg-btn-neutral text-[13px] font-medium text-destructive shadow-btn hover:[background-image:linear-gradient(var(--accent),var(--accent))] active:[background-image:linear-gradient(var(--pressed),var(--pressed))]")}
                >
                  Delete
                </button>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-0.5">
              <span className="flex-1 px-1.5 text-[13px] font-medium">{selected.size} selected</span>
              <button
                type="button"
                onClick={() => setSelected(new Set(ordered.map((c) => c.id)))}
                className={cn("rounded-[4px] px-2 text-[12px] font-medium text-muted-foreground hover:bg-accent hover:text-foreground", mobile ? "h-10 px-3" : "h-6")}
              >
                All
              </button>
              <Hint label="Delete selected">
                <IconButton size="normal" aria-label="Delete selected" disabled={busy} onClick={() => setConfirming(true)} className={cn("text-destructive", mobile && "size-10")}>
                  <Icon name="trash" />
                </IconButton>
              </Hint>
              <Hint label="Clear selection">
                <IconButton size="normal" aria-label="Clear selection" onClick={() => setSelected(new Set())} className={cn(mobile && "size-10")}>
                  <Icon name="close" />
                </IconButton>
              </Hint>
            </div>
          )}
        </div>
      ) : (
        emptyIds.length > 1 && (
          <button
            type="button"
            onClick={() => {
              setSelected(new Set(emptyIds));
              setConfirming(true);
            }}
            className={cn("oc-row mb-1 shrink-0 rounded-[6px] px-2 text-left text-[13px] text-faint hover:text-foreground", mobile ? "h-10" : "h-7")}
          >
            Clean up {emptyIds.length} empty sessions
          </button>
        )
      )}

      <div className="shrink-0">
        <RemoteQuickToggle onSettings={onPairing ?? onSettings} />
      </div>
      <div className="mt-0.5 flex shrink-0 items-center gap-0.5 border-t border-border-muted pt-2">
        <div className="min-w-0 flex-1">
          <ActionRow tall={mobile} icon={icon("settings-gear")} label="Settings" onClick={onSettings} />
        </div>
        <Hint label={theme === "dark" ? "Light theme" : "Dark theme"} side="top">
          <IconButton onClick={onToggleTheme} aria-label={theme === "dark" ? "Light theme" : "Dark theme"} className={cn(mobile && "size-10")}>
            {theme === "dark" ? <Sun className="size-4" /> : <Moon className="size-4" />}
          </IconButton>
        </Hint>
      </div>
    </aside>
  );
}
