"use client";

import { useEffect, useMemo, useState } from "react";
import { Bell, ChevronDown, CircleCheck, FolderPlus, GitBranch, House, Moon, Plus, SlidersHorizontal, Star, Sun, FolderX, Inbox } from "lucide-react";
import type { Conversation, GitInfo } from "@/shared/types";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { AddProjectMenu, type AddProjectKind } from "@/components/AddProjectMenu";
import { AgentGlyph } from "@/components/shell/AgentGlyph";
import { Icon, type IconName } from "@/components/Icon";
import { Logo } from "@/components/Logo";
import { ContextMenu } from "@/components/shell/ContextMenu";
import { Hint } from "@/components/shell/Hint";
import { IconButton } from "@/components/shell/IconButton";
import { ProjectAvatar, folderName } from "@/components/shell/ProjectAvatar";
import { cn } from "@/lib/utils";
import { Fragment } from "react";
import { workerState } from "@/components/SubagentView";

/** Subagents Claude started in a session (Claude Code's Task / Agent tool calls). */
function subagentsOf(c: Conversation): { id: string; title: string; kind?: string; state: "running" | "done" | "error"; background: boolean }[] {
  const out: { id: string; title: string; kind?: string; state: "running" | "done" | "error"; background: boolean }[] = [];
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
      const w = workerState(t);
      out.push({ id: t.id, title, kind: inp.subagent_type, state: w.state === "stopped" ? "error" : w.state, background: w.background });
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
  /** Code mode: the "Tasks" nav row (Jira / Linear / GitHub issues). */
  onTasks?: () => void;
  tasksOpen?: boolean;
  /** The Projects page is showing (highlights its nav row). */
  projectsOpen?: boolean;
  /** Pin / unpin a session in the Starred section. */
  onStar?: (id: string, starred: boolean) => void;
  /** Open a subagent in its own tab. */
  onOpenSubagent?: (convId: string, toolId: string) => void;
  /** The subagent tab on screen ("sub:<session>:<tool>"): its row is highlighted. */
  activeSubId?: string | null;
  /** Workers removed from the list ("<session>:<tool>"). */
  dismissedSubs?: string[];
  onDismissSub?: (convId: string, toolId: string) => void;
  onStopSub?: (convId: string, toolId: string) => void;
  /** Start a new session in a folder (the "+" on a project or checkout row). */
  onNewInFolder?: (dir: string) => void;
  /** Git details per session folder (cwd): groups checkouts under their project and labels them with the branch. */
  gitInfo?: Record<string, GitInfo | undefined>;
  /** The Projects header's "Add project" menu: browse for a folder, clone a repository or create a project. */
  onAddProject?: (kind: AddProjectKind) => void;
  /** Project row menu: show the folder in Explorer / Finder. */
  onRevealProject?: (dir: string) => void;
  /** Project row menu: remove the project (and its sessions) from Firecave. */
  onRemoveProject?: (dir: string) => void;
  /** New workspace (git worktree on its own branch, 1–5 parallel agents) in a project. */
  onNewWorkspace?: (dir: string) => void;
  /** Remove a linked worktree (its folder and, optionally, its branch). */
  onRemoveWorktree?: (dir: string) => void;
}

/** Orca's short relative time: "now", "5m", "3h", "2d", "4w". */
function shortAgo(ts: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 60) return "now";
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)}d`;
  if (s < 86400 * 365) return `${Math.floor(s / (86400 * 7))}w`;
  return `${Math.floor(s / (86400 * 365))}y`;
}

const AGENT_NAMES: Record<string, string> = { codex: "codex", opencode: "opencode", cursor: "cursor", copilot: "copilot", gemini: "gemini" };

/** The pill on a session row: the model the CLI reported, the chosen model, or the terminal agent's name. */
function modelPill(c: Conversation): string | null {
  if (c.agent) return AGENT_NAMES[c.agent] ?? c.agent;
  const m = c.stats?.model ?? (c.model && c.model !== "default" ? c.model : null);
  // "claude-opus-5-5" -> "opus-5-5": the agent icon already says which CLI it is.
  return m ? m.replace(/^claude-/, "").replace(/\[1m\]$/, " 1M") : null;
}

function loadLocal(k: string): string | null {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}
function saveLocal(k: string, v: string): void {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* ignore */
  }
}

/** A checkout (folder sessions run in) inside a project: the main checkout or a linked worktree. */
interface Checkout {
  cwd: string;
  items: Conversation[];
  last: number;
}
interface ProjectGroup {
  /** Main checkout path ("" = sessions without a project) */
  dir: string;
  checkouts: Checkout[];
  last: number;
  count: number;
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
  onTasks,
  tasksOpen = false,
  projectsOpen = false,
  onStar,
  onNewInFolder,
  onOpenSubagent,
  activeSubId,
  dismissedSubs,
  onDismissSub,
  onStopSub,
  gitInfo = {},
  onAddProject,
  onRevealProject,
  onRemoveProject,
  onNewWorkspace,
  onRemoveWorktree,
}: Props) {
  /** Bell: "activity" shows every session in one list, newest first, instead of the project tree. */
  const [view, setView] = useState<"projects" | "activity">(() => (loadLocal("localclaw.sidebar.view") === "activity" ? "activity" : "projects"));
  const [sort, setSort] = useState<"recent" | "name" | "custom">(() => {
    const v = loadLocal("localclaw.sidebar.sort");
    return v === "name" || v === "custom" ? v : "recent";
  });
  /** Drag-and-drop order, remembered per device: project folders, and session ids per project folder. */
  const [projOrder, setProjOrder] = useState<string[]>(() => {
    try {
      const v = JSON.parse(loadLocal("localclaw.sidebar.projOrder") ?? "[]");
      return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
    } catch {
      return [];
    }
  });
  const [sessOrder, setSessOrder] = useState<Record<string, string[]>>(() => {
    try {
      const v = JSON.parse(loadLocal("localclaw.sidebar.sessOrder") ?? "{}");
      return v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, string[]>) : {};
    } catch {
      return {};
    }
  });
  useEffect(() => saveLocal("localclaw.sidebar.projOrder", JSON.stringify(projOrder)), [projOrder]);
  useEffect(() => saveLocal("localclaw.sidebar.sessOrder", JSON.stringify(sessOrder)), [sessOrder]);
  /** What is being dragged, and where it would land (before / after the row under the pointer). */
  const [drag, setDrag] = useState<{ kind: "project" | "session"; id: string; dir: string } | null>(null);
  const [dropAt, setDropAt] = useState<{ id: string; after: boolean } | null>(null);
  const [showEmpty, setShowEmpty] = useState(() => loadLocal("localclaw.sidebar.showEmpty") === "1");
  useEffect(() => saveLocal("localclaw.sidebar.view", view), [view]);
  useEffect(() => saveLocal("localclaw.sidebar.sort", sort), [sort]);
  useEffect(() => saveLocal("localclaw.sidebar.showEmpty", showEmpty ? "1" : "0"), [showEmpty]);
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
      .filter((c) => c.messages.length > 0 || !!c.agent)
      .filter((c) => !s || c.title.toLowerCase().includes(s) || c.messages.some((m) => m.text.toLowerCase().includes(s)));
    return { starred: shown.filter((c) => c.starred), recents: shown.filter((c) => !c.starred) };
  }, [list, q]);

  /**
   * Unstarred sessions as a tree: project (its main checkout) -> checkout (the session's folder) -> sessions.
   * Projects sort by latest activity or name; "No project" always comes last.
   */
  const projects = useMemo((): ProjectGroup[] => {
    const m = new Map<string, Map<string, Conversation[]>>();
    const add = (c: Conversation, withSession: boolean) => {
      const cwd = c.cwd ?? "";
      const dir = cwd ? (gitInfo[cwd]?.mainRoot ?? cwd) : "";
      const p = m.get(dir) ?? new Map<string, Conversation[]>();
      const items = p.get(cwd) ?? [];
      if (withSession) items.push(c);
      p.set(cwd, items);
      m.set(dir, p);
    };
    for (const c of recents) add(c, true);
    // "Show empty projects": folders whose sessions were never used still get a (session-less) project row.
    if (showEmpty && !q.trim()) for (const c of list) if (c.cwd && c.messages.length === 0 && !c.agent && !c.starred) add(c, false);
    // Workspaces (linked worktrees) always get their card, like Orca, even before anything was sent there.
    if (!q.trim()) for (const c of list) if (c.cwd && c.messages.length === 0 && !c.agent && gitInfo[c.cwd]?.mainCheckout === false) add(c, false);
    const groups = [...m.entries()].map(([dir, byCwd]): ProjectGroup => {
      const checkouts = [...byCwd.entries()]
        .map(([cwd, items]): Checkout => ({ cwd, items, last: Math.max(0, ...items.map((c) => c.updatedAt), ...list.filter((c) => c.cwd === cwd).map((c) => c.updatedAt)) }))
        // The main checkout first, then worktrees by activity.
        .sort((a, b) => (a.cwd === dir ? -1 : b.cwd === dir ? 1 : b.last - a.last));
      return { dir, checkouts, last: Math.max(0, ...checkouts.map((c) => c.last)), count: checkouts.reduce((n, c) => n + c.items.length, 0) };
    });
    return groups.sort((a, b) => {
      if (!a.dir !== !b.dir) return a.dir ? -1 : 1;
      if (sort === "custom") {
        // Dragged order; projects that were never placed go first, newest first.
        const ia = projOrder.indexOf(a.dir);
        const ib = projOrder.indexOf(b.dir);
        if (ia < 0 || ib < 0) return ia < 0 && ib < 0 ? b.last - a.last : ia < 0 ? -1 : 1;
        return ia - ib;
      }
      return sort === "name" ? folderName(a.dir).localeCompare(folderName(b.dir), undefined, { sensitivity: "base" }) : b.last - a.last;
    });
  }, [recents, list, gitInfo, sort, showEmpty, q, projOrder]);

  /** A project's sessions: in the dragged order when there is one (new sessions on top), otherwise newest first. */
  const orderSessions = (dir: string, items: Conversation[]) => {
    const ord = sessOrder[dir];
    const byRecent = [...items].sort((a, b) => b.updatedAt - a.updatedAt);
    if (!ord?.length) return byRecent;
    const known = byRecent.filter((c) => ord.includes(c.id)).sort((a, b) => ord.indexOf(a.id) - ord.indexOf(b.id));
    return [...byRecent.filter((c) => !ord.includes(c.id)), ...known];
  };

  /** Drag handlers for a project header or a session row (desktop; sessions move within their own project). */
  function dragProps(kind: "project" | "session", id: string, dir: string) {
    if (mobile || q.trim()) return {};
    const move = () => {
      if (!drag || !dropAt || drag.id === dropAt.id) return;
      const current =
        kind === "project"
          ? projects.map((g) => g.dir).filter(Boolean)
          : orderSessions(dir, projects.find((g) => g.dir === dir)?.checkouts.flatMap((co) => co.items) ?? []).map((c) => c.id);
      const without = current.filter((x) => x !== drag.id);
      const at = without.indexOf(dropAt.id);
      if (at < 0) return;
      without.splice(dropAt.after ? at + 1 : at, 0, drag.id);
      if (kind === "project") {
        setProjOrder(without);
        setSort("custom");
      } else setSessOrder((o) => ({ ...o, [dir]: without }));
    };
    return {
      draggable: true,
      onDragStart: (e: React.DragEvent) => {
        e.stopPropagation();
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("text/plain", id);
        setDrag({ kind, id, dir });
      },
      onDragEnd: () => {
        setDrag(null);
        setDropAt(null);
      },
      onDragOver: (e: React.DragEvent) => {
        if (!drag || drag.kind !== kind || (kind === "session" && drag.dir !== dir)) return;
        e.preventDefault();
        e.stopPropagation();
        if (drag.id === id) return setDropAt(null);
        const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
        const after = e.clientY > r.top + r.height / 2;
        if (dropAt?.id !== id || dropAt.after !== after) setDropAt({ id, after });
      },
      onDrop: (e: React.DragEvent) => {
        if (!drag || drag.kind !== kind) return;
        e.preventDefault();
        e.stopPropagation();
        move();
        setDrag(null);
        setDropAt(null);
      },
    };
  }

  /** The blue line showing where a dragged row will land. */
  const dropLine = (id: string) =>
    dropAt?.id === id ? (
      <span aria-hidden className={cn("pointer-events-none absolute inset-x-1 z-10 h-0.5 rounded-full bg-primary", dropAt.after ? "-bottom-[2px]" : "-top-[2px]")} />
    ) : null;
  // Chat mode (no project actions) with only folder-less sessions: a plain "Recents" list. Code mode always shows
  // the Projects section, so its header (add project, new session) is there even before the first session.
  const treeMode = !!(onNewInFolder || onAddProject);
  const plainRecents = !treeMode && (projects.length === 0 || (projects.length === 1 && projects[0].dir === ""));
  /** Activity view (bell): every shown session, newest first. */
  const activity = useMemo(() => [...starred, ...recents].sort((a, b) => b.updatedAt - a.updatedAt), [starred, recents]);

  const ordered =
    view === "activity" && !plainRecents ? activity : [...starred, ...projects.flatMap((p) => p.checkouts.flatMap((c) => c.items))];
  // Empty sessions in a workspace (linked worktree) keep its card in the list, so they are not "clean up" material.
  const emptyIds = list.filter((c) => c.messages.length === 0 && !c.agent && c.id !== activeId && !(c.cwd && gitInfo[c.cwd]?.mainCheckout === false)).map((c) => c.id);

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

  /** Project row ⋯ / right-click menu. */
  function projectMenu(dir: string) {
    const repo = !!gitInfo[dir]?.isRepo || Object.values(gitInfo).some((g) => g?.isRepo && g.mainRoot === dir);
    return (
      <>
        {onNewInFolder && (
          <DropdownMenuItem className={itemCls} disabled={busy} onClick={() => onNewInFolder(dir)}>
            <Icon name="new-session" /> New session
          </DropdownMenuItem>
        )}
        {onRevealProject && (
          <DropdownMenuItem className={itemCls} onClick={() => onRevealProject(dir)}>
            <Icon name="folder" /> Reveal in file manager
          </DropdownMenuItem>
        )}
        <DropdownMenuItem className={itemCls} onClick={() => void navigator.clipboard?.writeText(dir)}>
          <Icon name="copy" /> Copy path
        </DropdownMenuItem>
        {onProjects && (
          <DropdownMenuItem className={itemCls} onClick={onProjects}>
            <Icon name="folder-add-left" /> Open Projects page
          </DropdownMenuItem>
        )}
        {onRemoveProject && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" className={itemCls} onClick={() => onRemoveProject(dir)}>
              <Icon name="trash" /> Remove project…
            </DropdownMenuItem>
          </>
        )}
      </>
    );
  }

  /** A checkout card's menu: worktree actions (the main checkout gets the project's new-workspace item). */
  function checkoutMenu(cwd: string, label: string) {
    const info = gitInfo[cwd];
    return (
      <>
        {onNewInFolder && (
          <DropdownMenuItem className={itemCls} disabled={busy} onClick={() => onNewInFolder(cwd)}>
            <Icon name="new-session" /> New session here
          </DropdownMenuItem>
        )}
        {onRevealProject && (
          <DropdownMenuItem className={itemCls} onClick={() => onRevealProject(cwd)}>
            <Icon name="folder" /> Reveal in file manager
          </DropdownMenuItem>
        )}
        {info?.branch && (
          <DropdownMenuItem className={itemCls} onClick={() => void navigator.clipboard?.writeText(info.branch ?? "")}>
            <Icon name="copy" /> Copy branch name
          </DropdownMenuItem>
        )}
        <DropdownMenuItem className={itemCls} onClick={() => void navigator.clipboard?.writeText(cwd)}>
          <Icon name="copy" /> Copy path
        </DropdownMenuItem>
        {onRemoveWorktree && info?.isRepo && info.mainCheckout === false && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" className={itemCls} onClick={() => onRemoveWorktree(cwd)}>
              <Icon name="trash" /> Remove worktree {label}…
            </DropdownMenuItem>
          </>
        )}
      </>
    );
  }

  /**
   * One session row. `depth`: 0 = top level (Starred, Recents, Activity), 2 = under a project and checkout row.
   * Orca's compact agent row: status, agent mark, title, model pill and time (the time gives way to ⋯ on hover).
   */
  function row(c: Conversation, depth: 0 | 2 = 0, dir?: string) {
    const indent = depth > 0;
    const isSelected = selected.has(c.id);
    const active = c.id === activeId && !projectsOpen;
    const running = busyIds.includes(c.id);
    const project = c.cwd ? folderName(c.cwd) : null;
    // Subagents are listed under the session that is open or still working.
    const every = subagentsOf(c).filter((a) => !dismissedSubs?.includes(`${c.id}:${a.id}`));
    const allSubs = active || running ? every : every.filter((a) => a.background && a.state === "running");
    // Subagent rows can be hidden per session (the chevron on the row); a running one still shows its spinner on the row.
    const subsHidden = collapsed.has(`subs:${c.id}`);
    const subs = subsHidden ? [] : allSubs;
    const toggleSubs = () =>
      setCollapsed((st) => {
        const n = new Set(st);
        const k = `subs:${c.id}`;
        if (n.has(k)) n.delete(k);
        else n.add(k);
        return n;
      });
    const pill = modelPill(c);
    return (
      <Fragment key={c.id}>
      <ContextMenu menu={menuItems(c, isSelected)}>
        <div
          {...(dir !== undefined ? dragProps("session", c.id, dir) : {})}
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
            indent ? (mobile ? "h-9 text-[14px]" : "h-7 text-[13px]") : mobile ? "h-10 text-[14px]" : "h-7 text-[13px]",
            indent ? "ps-2 font-normal" : "ps-2",
            active || isSelected ? "text-foreground" : indent ? "text-muted-foreground" : "text-faint",
            indent && active && "bg-background shadow-[0_0.5px_1px_rgba(0,0,0,0.06),inset_0_0_0_0.5px_var(--border-muted)] dark:bg-layer-3",
            drag?.id === c.id && "opacity-40",
          )}
          title={project ? `${c.title}\n${c.cwd}` : c.title}
        >
          {dropLine(c.id)}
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
          {!selecting && (
            <span className="flex size-3.5 shrink-0 items-center justify-center" aria-label={running ? "Working" : undefined}>
              {running ? (
                <span className="oc-activity scale-90" />
              ) : c.agent ? (
                <span className="size-1.5 rounded-full bg-success" aria-label="Terminal agent" />
              ) : c.messages.length > 0 ? (
                <CircleCheck className="size-3 text-success" strokeWidth={2.25} aria-label="Done" />
              ) : null}
            </span>
          )}
          <AgentGlyph agent={c.agent ?? c.provider ?? "claude"} size={13} className="-ms-0.5" />
          <span className="min-w-0 flex-1 truncate" dir="auto">
            {c.title}
          </span>
          {pill && (
            <span className="min-w-0 max-w-24 shrink truncate font-mono text-[10px] font-normal text-faint" title={pill}>
              {pill}
            </span>
          )}
          <span
            className={cn(
              "shrink-0 text-[10px] font-normal tabular-nums text-faint",
              // The time stays put on hover (no ⋯ swap); the session menu is a right-click away.
              mobile && "hidden",
            )}
          >
            {shortAgo(c.updatedAt)}
          </span>
          {allSubs.length > 0 && (
            <button
              type="button"
              aria-label={subsHidden ? `Show ${allSubs.length} subagents` : "Hide subagents"}
              aria-expanded={!subsHidden}
              title={subsHidden ? `Show ${allSubs.length} subagent${allSubs.length === 1 ? "" : "s"}` : "Hide subagents"}
              onClick={(e) => {
                e.stopPropagation();
                toggleSubs();
              }}
              className="flex h-5 shrink-0 items-center gap-0.5 rounded-[4px] px-0.5 text-icon-muted outline-none hover:bg-accent hover:text-icon focus-visible:ring-2 focus-visible:ring-ring"
            >
              {subsHidden && <span className="text-[10px] tabular-nums">{allSubs.length}</span>}
              <ChevronDown className={cn("size-3.5 transition-transform", subsHidden && "-rotate-90")} strokeWidth={2.25} />
            </button>
          )}
          <DropdownMenu>
            <DropdownMenuTrigger
              onClick={(e) => e.stopPropagation()}
              aria-label="Session options"
              className={cn(
                "items-center justify-center rounded-[4px] text-icon-muted outline-none hover:bg-accent hover:text-icon data-[popup-open]:flex data-[popup-open]:bg-pressed data-[popup-open]:text-icon",
                // Phones have no hover: the options button is always there, and big enough to tap.
                mobile ? "-mr-1.5 flex size-9 rounded-[6px]" : "hidden",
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
        const workerMenu = (
          <>
            <DropdownMenuItem className={itemCls} onClick={() => (onOpenSubagent ? onOpenSubagent(c.id, a.id) : onSelect(c.id))}>
              <Icon name="task" /> Open
            </DropdownMenuItem>
            {onStopSub && a.background && state === "running" && (
              <DropdownMenuItem className={itemCls} onClick={() => onStopSub(c.id, a.id)}>
                <Icon name="stop" /> Stop agent
              </DropdownMenuItem>
            )}
            {onDismissSub && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem className={itemCls} onClick={() => onDismissSub(c.id, a.id)}>
                  <Icon name="close" /> Remove from list
                </DropdownMenuItem>
              </>
            )}
          </>
        );
        return (
          <ContextMenu key={a.id} menu={workerMenu}>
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
            data-state={activeSubId === `sub:${c.id}:${a.id}` ? "pressed" : undefined}
            aria-current={activeSubId === `sub:${c.id}:${a.id}` ? "page" : undefined}
            className={cn(
              "oc-row flex w-full shrink-0 cursor-default items-center gap-2 rounded-[6px] pe-2 text-faint hover:text-muted-foreground",
              activeSubId === `sub:${c.id}:${a.id}` && "text-foreground",
              mobile ? "h-9 text-[13px]" : "h-6 text-[12px]",
              indent ? "ps-6" : "ps-7",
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
          </ContextMenu>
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
        {onTasks && (
          <NavRow tall={mobile} icon={icon("checklist")} label="Tasks" current={tasksOpen} onClick={onTasks} />
        )}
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
          <div role="group" aria-label={view === "activity" ? "Activity" : "Projects"} className={cn("flex shrink-0 flex-col", view === "activity" ? "gap-[3px]" : "gap-4", starred.length > 0 && "mt-3")}>
            {/* Orca's section header: title, then activity (bell), list options, add project and new session. */}
            <div className={cn("-mb-1 flex shrink-0 items-center gap-1 ps-2 pe-0.5", mobile ? "h-9" : "h-7")}>
              <span className={cn("min-w-0 flex-1 truncate font-medium leading-4 text-faint", mobile ? "text-[13px]" : "text-[12px]")}>
                {view === "activity" ? "Activity" : "Projects"}
              </span>
              <Hint label={view === "activity" ? "Show projects" : "Show activity"}>
                <IconButton
                  size="normal"
                  aria-label={view === "activity" ? "Show projects" : "Show activity"}
                  aria-pressed={view === "activity"}
                  onClick={() => setView((v) => (v === "activity" ? "projects" : "activity"))}
                  className={cn(mobile && "size-8")}
                >
                  <Bell className="size-4" strokeWidth={2} />
                </IconButton>
              </Hint>
              <DropdownMenu>
                <DropdownMenuTrigger
                  render={
                    <IconButton size="normal" aria-label="List options" title="List options" className={cn(mobile && "size-8")}>
                      <SlidersHorizontal className="size-4" strokeWidth={2} />
                    </IconButton>
                  }
                />
                <DropdownMenuContent align="end" className="w-52">
                  <DropdownMenuGroup>
                    <DropdownMenuLabel>Sort projects</DropdownMenuLabel>
                    <DropdownMenuRadioGroup value={sort} onValueChange={(v) => setSort(v === "name" || v === "custom" ? v : "recent")}>
                      <DropdownMenuRadioItem value="recent">Recent activity</DropdownMenuRadioItem>
                      <DropdownMenuRadioItem value="name">Name</DropdownMenuRadioItem>
                      <DropdownMenuRadioItem value="custom">Custom (drag to reorder)</DropdownMenuRadioItem>
                    </DropdownMenuRadioGroup>
                  </DropdownMenuGroup>
                  <DropdownMenuSeparator />
                  <DropdownMenuCheckboxItem checked={showEmpty} onCheckedChange={(v) => setShowEmpty(!!v)}>
                    Show empty projects
                  </DropdownMenuCheckboxItem>
                  <DropdownMenuCheckboxItem checked={view === "activity"} onCheckedChange={(v) => setView(v ? "activity" : "projects")}>
                    Activity view
                  </DropdownMenuCheckboxItem>
                </DropdownMenuContent>
              </DropdownMenu>
              {onAddProject && (
                <AddProjectMenu
                  onPick={onAddProject}
                  trigger={
                    <IconButton size="normal" aria-label="Add project" title="Add project" className={cn(mobile && "size-8")}>
                      <FolderPlus className="size-4" strokeWidth={2} />
                    </IconButton>
                  }
                />
              )}
              <Hint label="New session">
                <IconButton size="normal" aria-label="New session" disabled={busy} onClick={() => (onNewWorkspace ? onNewWorkspace("") : onNew())} className={cn(mobile && "size-8")}>
                  <Plus className="size-4" strokeWidth={2} />
                </IconButton>
              </Hint>
            </div>

            {view === "activity"
              ? activity.map((c) => row(c))
              : projects.map((p) => {
                  const name = p.dir ? folderName(p.dir) : "No project";
                  const isCollapsed = collapsed.has(p.dir) && !q;
                  const anyRunning = p.checkouts.some((co) => co.items.some((c) => busyIds.includes(c.id)));
                  const header = (
                    // Project row: 28px, avatar and bold name; hover reveals the chevron, new session and ⋯ menu.
                    <div
                      {...(p.dir ? dragProps("project", p.dir, p.dir) : {})}
                      className={cn(
                        "group/fh relative flex shrink-0 items-center rounded-[8px] pe-1 hover:bg-accent has-[:focus-visible]:bg-accent has-[[data-popup-open]]:bg-accent",
                        mobile ? "h-10" : "h-8",
                        drag?.id === p.dir && drag.kind === "project" && "opacity-40",
                      )}
                    >
                      {p.dir && dropLine(p.dir)}
                      <button
                        type="button"
                        title={p.dir || undefined}
                        aria-expanded={!isCollapsed}
                        onClick={() =>
                          setCollapsed((s) => {
                            const n = new Set(s);
                            if (n.has(p.dir)) n.delete(p.dir);
                            else n.add(p.dir);
                            return n;
                          })
                        }
                        className={cn(
                          "flex h-full min-w-0 flex-1 cursor-default items-center gap-2 rounded-[8px] px-2 text-left leading-4 font-normal text-foreground outline-none",
                          mobile ? "text-[15px]" : "text-[14px]",
                        )}
                      >
                        <span className="flex size-4 shrink-0 items-center justify-center">
                          {p.dir ? <ProjectAvatar name={name} /> : <FolderX className="size-3.5 text-icon-muted" strokeWidth={2.25} />}
                        </span>
                        <span className="min-w-0 truncate" dir="auto">
                          {name}
                        </span>
                        <ChevronDown
                          aria-hidden
                          className={cn(
                            "size-3 shrink-0 text-icon-muted transition-transform",
                            isCollapsed && "-rotate-90",
                            !mobile && !isCollapsed && "opacity-0 group-hover/fh:opacity-100",
                          )}
                          strokeWidth={2.25}
                        />
                        <span className="flex-1" />
                        {isCollapsed && anyRunning && <span className="oc-activity shrink-0" />}
                        {isCollapsed && p.count > 0 && (
                          <span className={cn("text-[11px] font-normal leading-4 text-faint tabular-nums", p.dir && !mobile && "group-hover/fh:hidden group-has-[[data-popup-open]]/fh:hidden")}>
                            {p.count}
                          </span>
                        )}
                      </button>
                      {p.dir && (
                        <span
                          className={cn(
                            "flex shrink-0 items-center gap-0.5",
                            !mobile && "hidden group-hover/fh:flex group-has-[:focus-visible]/fh:flex group-has-[[data-popup-open]]/fh:flex",
                          )}
                        >
                          {onNewInFolder && (
                            <Hint label={`New session in ${name}`}>
                              <IconButton size="small" aria-label={`New session in ${name}`} disabled={busy} onClick={() => onNewInFolder(p.dir)} className={cn(mobile && "size-8")}>
                                <Plus className="size-3.5" strokeWidth={2.25} />
                              </IconButton>
                            </Hint>
                          )}
                          <DropdownMenu>
                            <DropdownMenuTrigger
                              render={
                                <IconButton size="small" aria-label={`${name} options`} className={cn(mobile && "size-8")}>
                                  <Icon name="outline-dots" size={14} />
                                </IconButton>
                              }
                            />
                            <DropdownMenuContent align="end" className="min-w-48">
                              {projectMenu(p.dir)}
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </span>
                      )}
                    </div>
                  );
                  return (
                    <div key={p.dir || "-"} role="group" aria-label={name} className="flex shrink-0 flex-col gap-0.5">
                      {p.dir ? <ContextMenu menu={projectMenu(p.dir)}>{header}</ContextMenu> : header}
                      {/* Sessions sit directly under their project (newest first); branch / worktree cards are off for now. */}
                      {!isCollapsed && (
                        <div className="flex flex-col gap-0.5 ps-4">
                          {orderSessions(
                            p.dir,
                            p.checkouts.flatMap((co) => co.items),
                          ).map((c) => row(c, 2, p.dir))}
                        </div>
                      )}
                    </div>
                  );
                })}
          </div>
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
