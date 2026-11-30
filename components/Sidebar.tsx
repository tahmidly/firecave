"use client";

import { useEffect, useMemo, useState } from "react";
import { Moon, Star, Sun } from "lucide-react";
import type { Conversation } from "@/shared/types";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Icon, type IconName } from "@/components/Icon";
import { Logo } from "@/components/Logo";
import { ContextMenu } from "@/components/shell/ContextMenu";
import { Hint } from "@/components/shell/Hint";
import { IconButton } from "@/components/shell/IconButton";
import { ProjectAvatar, folderName } from "@/components/shell/ProjectAvatar";
import { cn } from "@/lib/utils";
import { Fragment } from "react";

/** Subagents Claude started in a session (Claude Code's Task / Agent tool calls). */
function subagentsOf(c: Conversation): { id: string; title: string; kind?: string; state: "running" | "done" | "error" }[] {
  const out: { id: string; title: string; kind?: string; state: "running" | "done" | "error" }[] = [];
  for (const m of c.messages)
    for (const t of m.tools) {
      if (t.name !== "Task" && t.name !== "Agent") continue;
      let inp: { description?: string; subagent_type?: string; prompt?: string } = {};
      try {
        inp = JSON.parse(t.input) as typeof inp;
      } catch {
        /* partial input while streaming */
      }
      const title = (inp.description || inp.prompt || "Subagent").trim().split(/\r?\n/)[0].slice(0, 80);
      out.push({ id: t.id, title, kind: inp.subagent_type, state: t.isError ? "error" : t.result !== undefined ? "done" : "running" });
    }
  return out;
}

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
  /** Code mode: show the "Projects" nav row, which opens the Projects page. */
  onProjects?: () => void;
  /** The Projects page is showing (highlights its nav row). */
  projectsOpen?: boolean;
  /** Pin / unpin a session in the Starred section. */
  onStar?: (id: string, starred: boolean) => void;
  /** Open a subagent in its own tab. */
  onOpenSubagent?: (convId: string, toolId: string) => void;
  /** Start a new session in a folder (the "+" on a folder heading). */
  onNewInFolder?: (dir: string) => void;
}

/** Sidebar nav row (opencode's SidebarAction): 28px, 13px, faint until hovered, a tint plus base text when current. */
function NavRow({ icon, label, onClick, current, trailing, tall }: { icon: React.ReactNode; label: string; onClick: () => void; current?: boolean; trailing?: React.ReactNode; tall?: boolean }) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-state={current ? "pressed" : undefined}
      aria-current={current ? "page" : undefined}
      className={cn(
        "oc-row group flex w-full shrink-0 items-center rounded-[6px] px-2 text-left leading-4 outline-none hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
        tall ? "h-10 gap-3 text-[14px]" : "h-7 gap-2 text-[13px]",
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

/** Section label ("Starred", "Recents"): opencode's sidebar section heading, 24px, 12px medium, faint. */
function SectionLabel({ children, mobile }: { children: React.ReactNode; mobile?: boolean }) {
  return <div className={cn("flex shrink-0 items-center px-2 font-medium leading-4 text-faint", mobile ? "h-8 text-[13px]" : "h-6 text-[12px]")}>{children}</div>;
}

export function Sidebar({
  list,
  activeId,
  busy,
  theme,
  onSelect,
  onNew,
  onDelete,
  onCollapse,
  onSettings,
  onPlugins,
  onPairing,
  onToggleTheme,
  width = 264,
  busyIds = [],
  searchRequest,
  mobile = false,
  onProjects,
  projectsOpen = false,
  onStar,
  onNewInFolder,
  onOpenSubagent,
}: Props) {
  /** Folder groups the user collapsed (by path; "" = no project). */
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const [searching, setSearching] = useState(false);
  /** Multi-select: Ctrl/Cmd+click toggles, Shift+click selects a range. */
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

  const { starred, recents } = useMemo(() => {
    const s = q.trim().toLowerCase();
    const shown = [...list]
      .sort((a, b) => b.updatedAt - a.updatedAt)
      // A session only shows up once something has been sent in it.
      .filter((c) => c.messages.length > 0)
      .filter((c) => !s || c.title.toLowerCase().includes(s) || c.messages.some((m) => m.text.toLowerCase().includes(s)));
    return { starred: shown.filter((c) => c.starred), recents: shown.filter((c) => !c.starred) };
  }, [list, q]);

  /** Unstarred sessions divided by project folder, the most recently active folder first ("" = no project). */
  const folders = useMemo(() => {
    const m = new Map<string, Conversation[]>();
    for (const c of recents) {
      const k = c.cwd ?? "";
      m.set(k, [...(m.get(k) ?? []), c]);
    }
    return [...m.entries()];
  }, [recents]);
  // Only one bucket and it has no folder (e.g. Chat mode): a plain "Recents" list.
  const plainRecents = folders.length === 1 && folders[0][0] === "";

  const ordered = [...starred, ...folders.flatMap(([, items]) => items)];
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

  const itemCls = cn(mobile && "min-h-10 text-[14px]");

  function menuItems(c: Conversation, isSelected: boolean) {
    return (
      <>
        {onStar && (
          <DropdownMenuItem className={itemCls} onClick={(e) => (e.stopPropagation(), onStar(c.id, !c.starred))}>
            <Star className={cn("size-4", c.starred && "fill-current")} /> {c.starred ? "Unstar" : "Star"}
          </DropdownMenuItem>
        )}
        <DropdownMenuItem className={itemCls} onClick={(e) => (e.stopPropagation(), toggle(c.id))}>
          <Icon name="check" /> {isSelected ? "Deselect" : "Select"}
        </DropdownMenuItem>
        {c.cwd && (
          <DropdownMenuItem className={itemCls} onClick={(e) => (e.stopPropagation(), void navigator.clipboard?.writeText(c.cwd ?? ""))}>
            <Icon name="copy" /> Copy path
          </DropdownMenuItem>
        )}
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" className={itemCls} disabled={busy} onClick={(e) => (e.stopPropagation(), onDelete(c.id))}>
          <Icon name="trash" /> Delete
        </DropdownMenuItem>
      </>
    );
  }

  /** `indent`: under a project heading, opencode indents the title past the heading's 16px icon (ps-8). */
  function row(c: Conversation, indent = false) {
    const isSelected = selected.has(c.id);
    const active = c.id === activeId && !projectsOpen;
    const running = busyIds.includes(c.id);
    const project = c.cwd ? folderName(c.cwd) : null;
    // Subagents are listed under the session that is open or still working.
    const subs = active || running ? subagentsOf(c) : [];
    return (
      <Fragment key={c.id}>
      <ContextMenu menu={menuItems(c, isSelected)}>
        <div
          role="button"
          tabIndex={0}
          aria-current={active ? "page" : undefined}
          aria-selected={selecting ? isSelected : undefined}
          data-state={active || isSelected ? "pressed" : undefined}
          onClick={(e) => {
            if (busy) return;
            if (e.shiftKey) range(c.id);
            else if (e.ctrlKey || e.metaKey || selecting) toggle(c.id);
            else onSelect(c.id);
          }}
          onKeyDown={(e) => e.key === "Enter" && !busy && onSelect(c.id)}
          className={cn(
            "oc-row group relative flex w-full shrink-0 cursor-default items-center gap-2 rounded-[6px] pe-2 leading-4 font-medium outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
            mobile ? "h-10 text-[14px]" : "h-7 text-[13px]",
            indent && !selecting ? "ps-8" : "ps-2",
            active || isSelected ? "text-foreground" : "text-faint",
          )}
          title={project ? `${c.title}\n${c.cwd}` : c.title}
        >
          {selecting && (
            <span
              aria-hidden
              className={cn(
                "flex size-3.5 shrink-0 items-center justify-center rounded-[3px]",
                isSelected ? "bg-primary text-primary-foreground" : "bg-background shadow-[inset_0_0_0_0.5px_var(--border-strong)]",
              )}
            >
              {isSelected && <Icon name="check" size={12} />}
            </span>
          )}
          <span className="min-w-0 flex-1 truncate" dir="auto">
            {c.title}
          </span>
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
              {menuItems(c, isSelected)}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </ContextMenu>
      {subs.map((a) => {
        const state = a.state === "running" && !running ? "done" : a.state; // the run ended without a result line
        return (
          <div
            key={a.id}
            role="button"
            tabIndex={-1}
            onClick={() => {
              if (busy) return;
              if (onOpenSubagent) return onOpenSubagent(c.id, a.id);
              onSelect(c.id);
              // No tab support (e.g. phone drawer): open the session and scroll to this subagent's card.
              setTimeout(() => window.dispatchEvent(new CustomEvent("firecave:focus-tool", { detail: a.id })), 120);
            }}
            title={a.kind ? `${a.title} · ${a.kind}` : a.title}
            className={cn(
              "oc-row flex w-full shrink-0 cursor-default items-center gap-2 rounded-[6px] pe-2 text-faint hover:text-muted-foreground",
              mobile ? "h-9 text-[13px]" : "h-6 text-[12px]",
              indent ? "ps-11" : "ps-5",
            )}
          >
            <span className="flex size-3.5 shrink-0 items-center justify-center">
              {state === "running" ? (
                <span className="oc-activity scale-75" />
              ) : state === "error" ? (
                <Icon name="close" size={12} className="text-destructive" />
              ) : (
                <Icon name="check" size={12} className="text-icon-muted" />
              )}
            </span>
            <span className="min-w-0 flex-1 truncate" dir="auto">
              {a.title}
            </span>
            {a.kind && a.kind !== "general-purpose" && <span className="max-w-[35%] shrink-0 truncate text-[11px] text-faint">{a.kind}</span>}
          </div>
        );
      })}
      </Fragment>
    );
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
      {/* Phones: brand and a close button. Desktop has no header, like opencode's sidebar under the Windows titlebar
          (the titlebar's toggle hides it). */}
      {mobile ? (
        <div className="mb-2 flex h-12 shrink-0 items-center gap-2.5 pl-2">
          <Logo className="size-5 rounded-[5px]" />
          <span className="text-[15px] font-medium tracking-[-0.16px]">Firecave</span>
          <IconButton onClick={onCollapse} aria-label="Close sessions" className="ml-auto size-10">
            <Icon name="close" size={20} />
          </IconButton>
        </div>
      ) : null}

      <nav aria-label="Main" className={cn("flex shrink-0 flex-col", mobile ? "gap-0.5" : "gap-[3px]")}>
        <NavRow tall={mobile} icon={icon("new-session")} label="New session" onClick={() => !busy && onNew()} />
        {searching ? (
          <div className={cn("flex items-center gap-2.5 rounded-[6px] bg-background px-2 shadow-input", mobile ? "h-10" : "h-7")}>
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
          <NavRow tall={mobile} icon={icon("magnifying-glass")} label="Search" onClick={() => setSearching(true)} />
        )}
        {onProjects && <NavRow tall={mobile} icon={icon("folder")} label="Projects" current={projectsOpen} onClick={onProjects} />}
      </nav>

      {/* opencode: a 16px gap under the actions, then rows 3px apart; section headings get 8px more above them. */}
      <div aria-label="Sessions" role="navigation" className={cn("no-scrollbar mt-4 flex min-h-0 flex-1 flex-col overflow-y-auto pb-2.5", mobile ? "gap-0.5" : "gap-[3px]")}>
        {starred.length > 0 && (
          <div role="group" aria-label="Starred" className={cn("flex shrink-0 flex-col", mobile ? "gap-0.5" : "gap-[3px]")}>
            <SectionLabel mobile={mobile}>Starred</SectionLabel>
            {starred.map((c) => row(c))}
          </div>
        )}
        {plainRecents ? (
          <div role="group" aria-label="Recents" className={cn("flex shrink-0 flex-col [&:not(:first-child)]:mt-2", mobile ? "gap-0.5" : "gap-[3px]")}>
            <SectionLabel mobile={mobile}>Recents</SectionLabel>
            {recents.map((c) => row(c))}
          </div>
        ) : (
          folders.map(([dir, items], i) => {
            const name = dir ? folderName(dir) : "No project";
            const isCollapsed = collapsed.has(dir) && !q;
            const anyRunning = items.some((c) => busyIds.includes(c.id));
            return (
              <div key={dir || "-"} role="group" aria-label={name} className={cn("flex shrink-0 flex-col", mobile ? "gap-0.5" : "gap-[3px]", i === 0 && starred.length > 0 && "mt-2")}>
                {/* opencode's project row: 28px, 13px muted (base on hover) with the project's avatar, the hidden count
                    when collapsed, and a hover-revealed new-session button. */}
                <div
                  className={cn(
                    "group/fh relative flex shrink-0 items-center rounded-[6px] pe-1 hover:bg-accent has-[:focus-visible]:bg-accent",
                    mobile ? "h-10" : "h-7",
                  )}
                >
                  <button
                    type="button"
                    title={dir || undefined}
                    aria-expanded={!isCollapsed}
                    onClick={() =>
                      setCollapsed((s) => {
                        const n = new Set(s);
                        if (n.has(dir)) n.delete(dir);
                        else n.add(dir);
                        return n;
                      })
                    }
                    className={cn(
                      "flex h-full min-w-0 flex-1 cursor-default items-center gap-2 rounded-[6px] px-2 text-left leading-4 font-normal text-muted-foreground outline-none group-hover/fh:text-foreground focus-visible:text-foreground",
                      mobile ? "text-[14px]" : "text-[13px]",
                    )}
                  >
                    <span className="flex size-4 shrink-0 items-center justify-center">
                      {dir ? <ProjectAvatar name={name} /> : <Icon name="outline-dots" className="text-icon-muted" />}
                    </span>
                    <span className="min-w-0 flex-1 truncate" dir="auto">
                      {name}
                    </span>
                    {isCollapsed && anyRunning && <span className="oc-activity shrink-0" />}
                  </button>
                  <span className="relative flex size-5 shrink-0 items-center justify-center">
                    {isCollapsed && (
                      <span
                        className={cn(
                          "text-[11px] leading-4 text-faint tabular-nums",
                          dir && onNewInFolder && !mobile && "group-hover/fh:invisible group-has-[:focus-visible]/fh:invisible",
                        )}
                      >
                        {items.length}
                      </span>
                    )}
                    {dir && onNewInFolder && (
                      <span className={cn("absolute inset-0 flex items-center justify-center", !mobile && "opacity-0 group-hover/fh:opacity-100 focus-within:opacity-100")}>
                        <Hint label={`New session in ${name}`}>
                          <IconButton
                            size="small"
                            aria-label={`New session in ${name}`}
                            disabled={busy}
                            onClick={() => onNewInFolder(dir)}
                            className={cn(mobile && "size-8")}
                          >
                            <Icon name="edit" />
                          </IconButton>
                        </Hint>
                      </span>
                    )}
                  </span>
                </div>
                {!isCollapsed && items.map((c) => row(c, true))}
              </div>
            );
          })
        )}
        {ordered.length === 0 && <p className="px-2 py-2 text-[13px] leading-4 text-faint">{q ? "No sessions found" : "No sessions yet"}</p>}
      </div>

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

      <div className="mt-0.5 flex shrink-0 items-center gap-0.5 border-t border-border-muted pt-2">
        <div className="min-w-0 flex-1">
          <NavRow tall={mobile} icon={icon("settings-gear")} label="Settings" onClick={onSettings} />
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
