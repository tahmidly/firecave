"use client";

import { Globe } from "lucide-react";

import { useMemo, useRef, useState, type JSX, type KeyboardEvent as ReactKeyboardEvent } from "react";
import type { Conversation, AppMode } from "@/shared/types";
import type { ProjectSummary } from "@/components/ProjectsPage";
import { Icon } from "@/components/Icon";
import { Btn, IconBtn, MenuSurface } from "@/components/settings-ui";
import { DropdownMenu, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { EmptyAvatar, ProjectAvatar, folderName } from "@/components/shell/ProjectAvatar";
import { Wordmark } from "@/components/Wordmark";
import { cn } from "@/lib/utils";
import { ContextMenu } from "@/components/shell/ContextMenu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

/*
 * Home screen, ported from opencode's HomeView (packages/app/src/home): a projects column on the left and the
 * session list on the right, under a sticky search field. Renders the contents of the raised main panel.
 */

interface Props {
  mode: AppMode;
  sessions: Conversation[];
  projects: ProjectSummary[];
  busyIds: string[];
  onOpenSession: (id: string) => void;
  onNewSession: () => void;
  onOpenProject: (dir: string) => void;
  onNewProject?: () => void;
  onCloneProject?: () => void;
  onOpenFolder?: () => void;
  /** opencode's utility links under the projects column */
  onOpenSettings?: () => void;
  onOpenHelp?: () => void;
  /** Right-click menu on a session (opencode): add it as a tab without switching, rename, delete. */
  onOpenInBackground?: (id: string) => void;
  /** Project row right-click menu */
  onRevealProject?: (dir: string) => void;
  onRemoveProject?: (dir: string) => void;
  onRename?: (id: string, title: string) => void;
  onDelete?: (id: string) => void;
  mobile?: boolean;
}

/** Save a session as Markdown (Export…). */
export function exportSession(c: Conversation) {
  const lines = [`# ${c.title || "Untitled"}`, ""];
  if (c.cwd) lines.push(`Project: ${c.cwd}`, "");
  for (const m of c.messages) {
    lines.push(m.role === "user" ? "## You" : "## Claude", "", m.text.trim(), "");
    for (const t of m.tools) lines.push(`> Tool: ${t.name}`, "");
  }
  const url = URL.createObjectURL(new Blob([lines.join(String.fromCharCode(10))], { type: "text/markdown;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = `${(c.title || "session").replace(/[\\/:*?"<>|]+/g, " ").trim().slice(0, 80) || "session"}.md`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

type GroupId = "today" | "yesterday" | "week" | "older";
interface Group {
  id: GroupId;
  title: string;
  sessions: Conversation[];
}

/** opencode's HOME_SECTION_LABEL: muted, regular weight. */
const SECTION_LABEL = "text-muted-foreground font-normal";
/** opencode's HOME_PROJECT_NAV_LABEL */
const NAV_LABEL = "min-w-0 flex-1 overflow-hidden text-ellipsis whitespace-nowrap";
const FOCUS = "outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring";

/** Same folder on any platform: forward slashes, no trailing slash, case-insensitive. */
const pathKey = (p: string) => p.replace(/\\/g, "/").replace(/\/+$/, "").toLowerCase();

/** "now" / "5m" / "3h" / "2d", then a short date. */
function relativeTime(ts: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 60) return "now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d`;
  const date = new Date(ts);
  const sameYear = date.getFullYear() === new Date(now).getFullYear();
  return date.toLocaleDateString(undefined, sameYear ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" });
}

/** Today / Yesterday / Previous 7 days / Older, by local calendar day. Empty groups are dropped. */
function groupSessions(list: Conversation[], now = new Date()): Group[] {
  const startOf = (offset: number) => new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset).getTime();
  const today = startOf(0);
  const yesterday = startOf(1);
  const week = startOf(7);
  const groups: Group[] = [
    { id: "today", title: "Today", sessions: [] },
    { id: "yesterday", title: "Yesterday", sessions: [] },
    { id: "week", title: "Previous 7 days", sessions: [] },
    { id: "older", title: "Older", sessions: [] },
  ];
  for (const c of list) {
    const t = c.updatedAt;
    const g = t >= today ? 0 : t >= yesterday ? 1 : t >= week ? 2 : 3;
    groups[g].sessions.push(c);
  }
  const shown = groups.filter((g) => g.sessions.length > 0);
  // Like opencode: when everything is old, the only group is just "Sessions".
  if (shown.length === 1 && shown[0].id === "older") shown[0] = { ...shown[0], title: "Sessions" };
  return shown;
}

/** Moves focus between session rows with the arrow keys (and back up into the search field). */
function moveFocus(e: ReactKeyboardEvent<HTMLElement>, root: HTMLElement | null, search: HTMLInputElement | null) {
  if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
  if (e.altKey || e.metaKey || e.ctrlKey) return;
  const rows = Array.from(root?.querySelectorAll<HTMLButtonElement>("[data-home-session]") ?? []);
  if (rows.length === 0) return;
  const i = rows.indexOf(e.currentTarget as HTMLButtonElement);
  e.preventDefault();
  if (e.key === "ArrowDown") rows[Math.min(rows.length - 1, i + 1)]?.focus();
  else if (i <= 0) search?.focus();
  else rows[i - 1].focus();
}

export function HomePage(props: Props): JSX.Element {
  const { mode, sessions, projects, busyIds, onOpenSession, onNewSession, onOpenProject, onNewProject, onCloneProject, onOpenFolder, onOpenSettings, onOpenHelp, onRevealProject, onRemoveProject, onOpenInBackground, onRename, onDelete, mobile } = props;
  const [deleting, setDeleting] = useState<Conversation | null>(null);
  const code = mode === "code";
  const [query, setQuery] = useState("");
  // The project filter survives restarts (per mode).
  const [picked, setPickedRaw] = useState<string | null>(() => {
    try {
      return localStorage.getItem(`localclaw.home.project.${mode}`);
    } catch {
      return null;
    }
  });
  const setPicked = (fn: (cur: string | null) => string | null) =>
    setPickedRaw((cur) => {
      const next = fn(cur);
      try {
        if (next) localStorage.setItem(`localclaw.home.project.${mode}`, next);
        else localStorage.removeItem(`localclaw.home.project.${mode}`);
      } catch {
        /* ignore */
      }
      return next;
    });
  const searchRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  const busy = useMemo(() => new Set(busyIds), [busyIds]);

  // A picked project that has since gone away no longer filters anything.
  const selected = code && picked ? (projects.find((p) => pathKey(p.dir) === pathKey(picked)) ?? null) : null;

  const withMessages = useMemo(
    () => sessions.filter((c) => c.messages.length > 0 || !!c.agent).sort((a, b) => b.updatedAt - a.updatedAt),
    [sessions],
  );

  const filtered = useMemo(() => {
    let list = withMessages;
    if (selected) {
      const key = pathKey(selected.dir);
      list = list.filter((c) => c.cwd && pathKey(c.cwd) === key);
    }
    const q = query.trim().toLowerCase();
    if (q) list = list.filter((c) => (c.title || "").toLowerCase().includes(q) || c.messages.some((m) => m.text.toLowerCase().includes(q)));
    return list;
  }, [withMessages, selected, query]);

  const groups = useMemo(() => groupSessions(filtered), [filtered]);

  const pick = (dir: string | null) => setPicked((cur) => (dir && cur && pathKey(cur) === pathKey(dir) ? null : dir));
  const searching = query.trim().length > 0;
  const hasProjectActions = !!(onNewProject || onOpenFolder);

  const scope =
    code && (projects.length > 0 || hasProjectActions) ? (
      <ProjectScope
        projects={projects}
        selected={selected}
        mobile={mobile}
        onPick={pick}
        onNewProject={onNewProject} onCloneProject={onCloneProject}
        onOpenFolder={onOpenFolder}
      />
    ) : null;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="isolate min-h-0 flex-1 overflow-y-auto [container-type:size]">
        <div
          className={cn(
            "mx-auto grid min-h-full w-full px-3 lg:px-6",
            code ? "max-w-[1056px] grid-rows-[minmax(0,1fr)] lg:grid-cols-[256px_minmax(0,720px)] lg:gap-8" : "max-w-[720px] grid-rows-[minmax(0,1fr)]",
          )}
        >
          {code && (
            <ProjectsColumn
              projects={projects}
              selected={selected}
              onPick={pick}
              onOpenProject={onOpenProject}
              onNewProject={onNewProject} onCloneProject={onCloneProject}
              onOpenFolder={onOpenFolder}
              onOpenSettings={onOpenSettings}
              onOpenHelp={onOpenHelp}
              onRevealProject={onRevealProject}
              onRemoveProject={onRemoveProject}
            />
          )}

          <section
            aria-label="Recent sessions"
            className={cn(
              "flex min-h-0 min-w-0 flex-1 flex-col",
              mobile ? "[--home-hdr:72px] md:[--home-hdr:104px]" : "[--home-hdr:68px] md:[--home-hdr:100px]",
            )}
          >
            {/* Sticky search header */}
            <div className="sticky top-0 z-30 shrink-0 bg-background pb-2 pt-6 md:pb-4 md:pt-12">
              <label
                className={cn(
                  "relative flex w-full items-center gap-2 rounded-[6px] bg-layer-2/60 ps-3 pe-2 text-icon-muted",
                  "transition-[background-color,box-shadow] duration-[120ms] ease-in-out hover:bg-layer-2 focus-within:bg-layer-2",
                  "has-[input:focus-visible]:shadow-[0_0_0_1px_var(--ring)]",
                  mobile ? "h-10 pe-1" : "h-9 py-1",
                )}
              >
                <Icon name="magnifying-glass" />
                <input
                  ref={searchRef}
                  type="text"
                  value={query}
                  spellCheck={false}
                  autoComplete="off"
                  aria-label="Search sessions"
                  placeholder={selected ? `Search ${folderName(selected.dir)}` : "Search sessions"}
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape") {
                      if (query) {
                        e.preventDefault();
                        e.stopPropagation();
                        e.nativeEvent.stopImmediatePropagation();
                        setQuery("");
                      } else e.currentTarget.blur();
                      return;
                    }
                    if (e.key === "Enter" && !e.nativeEvent.isComposing && searching && filtered.length > 0) {
                      e.preventDefault();
                      onOpenSession(filtered[0].id);
                      return;
                    }
                    if (e.key === "ArrowDown") {
                      const first = listRef.current?.querySelector<HTMLButtonElement>("[data-home-session]");
                      if (first) {
                        e.preventDefault();
                        first.focus();
                      }
                    }
                  }}
                  className="touch-input min-w-0 flex-1 border-0 bg-transparent text-[14px] font-normal text-foreground outline-0 placeholder:text-faint"
                />
                {query && (
                  <IconBtn
                    label="Clear search"
                    onClick={() => {
                      setQuery("");
                      searchRef.current?.focus();
                    }}
                    className={cn("text-icon-muted", mobile ? "size-8 max-md:size-8" : "size-6 max-md:size-6")}
                  >
                    <Icon name="close" />
                  </IconBtn>
                )}
                {scope && (
                  <div className="contents lg:hidden">
                    {query && <div aria-hidden className="mx-0.5 h-4 w-px shrink-0 bg-border-muted" />}
                    {scope}
                  </div>
                )}
              </label>
            </div>

            {/* "New session", pinned to the group header line on the right (opencode places it the same way). */}
            <div className={cn("pointer-events-none sticky top-(--home-hdr) z-20 h-0", withMessages.length === 0 && "hidden")}>
              <div className="flex justify-end">
                <Btn
                  variant="ghost-muted"
                  onClick={onNewSession}
                  className={cn("pointer-events-auto px-2 font-medium", mobile ? "h-10 max-md:h-10" : "h-7 max-md:h-7")}
                >
                  <Icon name="new-session" className="text-icon-muted" />
                  New session
                </Btn>
              </div>
            </div>

            <div ref={listRef} className="relative min-h-0 pb-16">
              {groups.length === 0 ? (
                <NoResults
                  searching={searching}
                  query={query.trim()}
                  project={selected}
                  mobile={mobile}
                  onClear={() => {
                    setQuery("");
                    searchRef.current?.focus();
                  }}
                  onOpenProject={onOpenProject}
                  onNewSession={onNewSession}
                />
              ) : (
                groups.map((g, gi) => (
                  <div key={g.id} role="group" aria-label={g.title}>
                    <div
                      className={cn(
                        "pointer-events-none sticky top-(--home-hdr) flex h-7 min-w-0 items-center bg-background ps-1.5 text-[14px] md:ps-3",
                        // Later headers slide over the first one.
                        gi === 0 ? "z-[5]" : "z-10",
                        mobile && "h-10",
                      )}
                    >
                      <span className={SECTION_LABEL}>{g.title}</span>
                    </div>
                    <div className={cn("flex min-w-0 flex-col gap-px pt-2 md:pt-4", gi < groups.length - 1 && "mb-6")}>
                      {g.sessions.map((c) => (
                        <SessionRow
                          key={c.id}
                          c={c}
                          code={code}
                          showProject={code && !selected}
                          busy={busy.has(c.id)}
                          mobile={mobile}
                          onOpen={onOpenSession}
                          onKeyDown={(e) => moveFocus(e, listRef.current, searchRef.current)}
                          onOpenInBackground={onOpenInBackground}
                          onRename={onRename}
                          onDelete={onDelete ? () => setDeleting(c) : undefined}
                        />
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </div>
      <Dialog open={!!deleting} onOpenChange={(o) => !o && setDeleting(null)}>
        <DialogContent className="sm:max-w-[400px]">
          <DialogHeader>
            <DialogTitle>Delete session?</DialogTitle>
            <DialogDescription>
              &ldquo;<bdi>{deleting?.title || "Untitled"}</bdi>&rdquo; and its messages will be deleted. This can&apos;t be undone.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Btn variant="ghost" onClick={() => setDeleting(null)}>
              Cancel
            </Btn>
            <Btn
              variant="danger"
              onClick={() => {
                if (deleting) onDelete?.(deleting.id);
                setDeleting(null);
              }}
            >
              Delete
            </Btn>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Sessions                                                                                                            */
/* ------------------------------------------------------------------------------------------------------------------ */

function SessionRow({
  c,
  code,
  showProject,
  busy,
  mobile,
  onOpen,
  onKeyDown,
  onOpenInBackground,
  onRename,
  onDelete,
}: {
  c: Conversation;
  code: boolean;
  showProject: boolean;
  busy: boolean;
  mobile?: boolean;
  onOpen: (id: string) => void;
  onKeyDown: (e: ReactKeyboardEvent<HTMLButtonElement>) => void;
  onOpenInBackground?: (id: string) => void;
  onRename?: (id: string, title: string) => void;
  onDelete?: () => void;
}) {
  const title = c.title?.trim() || "Untitled";
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title);

  if (editing) {
    const commit = () => {
      const t = draft.trim();
      if (t && t !== title) onRename?.(c.id, t);
      setEditing(false);
    };
    return (
      <div className={cn("flex w-full min-w-0 items-center rounded-[6px] bg-layer-1 ps-1.5 pe-3 md:ps-3", mobile ? "h-12" : "h-10")}>
        <input
          autoFocus
          value={draft}
          aria-label="Session name"
          onChange={(e) => setDraft(e.target.value)}
          onFocus={(e) => e.currentTarget.select()}
          onBlur={commit}
          onKeyDown={(e) => {
            if (e.key === "Enter") commit();
            if (e.key === "Escape") {
              e.stopPropagation();
              setEditing(false);
            }
          }}
          className="touch-input h-7 min-w-0 flex-1 rounded-[4px] bg-background px-2 text-[14px] font-medium text-foreground shadow-input outline-none"
        />
      </div>
    );
  }

  const menu = (
    <>
      <DropdownMenuItem onClick={() => onOpen(c.id)}>Open</DropdownMenuItem>
      {onOpenInBackground && <DropdownMenuItem onClick={() => onOpenInBackground(c.id)}>Open in background</DropdownMenuItem>}
      <DropdownMenuSeparator />
      {onRename && (
        <DropdownMenuItem
          onClick={() => {
            setDraft(title);
            setEditing(true);
          }}
        >
          Rename
        </DropdownMenuItem>
      )}
      <DropdownMenuItem onClick={() => exportSession(c)}>Export…</DropdownMenuItem>
      {onDelete && (
        <>
          <DropdownMenuSeparator />
          <DropdownMenuItem variant="destructive" onClick={onDelete}>
            Delete…
          </DropdownMenuItem>
        </>
      )}
    </>
  );
  const project = c.cwd ? folderName(c.cwd) : null;
  const projectName = showProject ? project : null;
  // Phones stack title and project on two lines (opencode's home view.css), in a 48px row.
  const stacked = !!mobile && !!projectName;

  return (
    <ContextMenu menu={menu}>
    <button
      type="button"
      data-home-session
      title={c.cwd ? `${title}\n${c.cwd}` : title}
      onClick={() => onOpen(c.id)}
      onKeyDown={onKeyDown}
      className={cn(
        "oc-row group/session flex w-full min-w-0 shrink-0 cursor-default items-center rounded-[6px] py-3 ps-1.5 pe-3 text-start text-[14px] text-muted-foreground md:ps-3",
        "transition-[background-color,color] duration-[120ms] ease-in-out",
        FOCUS,
        stacked ? "h-12 gap-2 py-0" : "h-10",
        mobile ? "gap-2" : "gap-1.5",
      )}
    >
      {code ? (
        project ? (
          <ProjectAvatar name={project} />
        ) : (
          <EmptyAvatar />
        )
      ) : (
        <Icon name="comment" className="text-icon-muted" />
      )}
      <span className={cn("flex min-w-0 flex-1", stacked ? "flex-col items-stretch" : "items-center gap-1.5")}>
        <span
          dir="auto"
          className={cn(
            "min-w-0 truncate font-normal text-foreground",
            stacked && "text-[13px] leading-4",
            !stacked && (projectName ? "max-w-[min(70%,480px)] flex-[0_1_auto]" : "flex-[1_1_auto]"),
          )}
        >
          {title}
        </span>
        {projectName && (
          <span dir="auto" className={cn("min-w-0 flex-[1_1_auto] truncate font-normal text-muted-foreground", stacked && "flex-none text-[13px] leading-4")}>
            {projectName}
          </span>
        )}
      </span>
      <time dateTime={new Date(c.updatedAt).toISOString()} className="shrink-0 text-[12px] font-normal tabular-nums text-faint">
        {relativeTime(c.updatedAt)}
      </time>
      {busy && <span className="oc-activity ms-0.5 shrink-0" role="status" aria-label="Running" />}
    </button>
    </ContextMenu>
  );
}

function NoResults({
  searching,
  query,
  project,
  mobile,
  onClear,
  onOpenProject,
  onNewSession,
}: {
  searching: boolean;
  query: string;
  project: ProjectSummary | null;
  mobile?: boolean;
  onClear: () => void;
  onOpenProject: (dir: string) => void;
  onNewSession: () => void;
}) {
  if (searching) {
    return (
      <div className="flex flex-col items-center gap-3 px-6 pt-[52px] text-center">
        <div className="text-[13px] font-medium leading-5 text-foreground">No sessions match &ldquo;{query}&rdquo;</div>
        <Btn variant="ghost-muted" onClick={onClear} className={cn(mobile && "h-10 max-md:h-10")}>
          Clear search
        </Btn>
      </div>
    );
  }
  const name = project ? folderName(project.dir) : null;
  if (!name) {
    // opencode's empty Home: "Nothing here yet" with a New session button.
    return (
      <div className="flex flex-col items-center gap-4 px-6 pt-[52px] text-center">
        <div className="text-[14px] font-medium leading-5 text-foreground">Nothing here yet</div>
        <p className="text-[14px] leading-5 font-normal text-muted-foreground">Create a session to get started</p>
        <Btn variant="neutral" onClick={onNewSession} className={cn("gap-2 px-3 text-[14px]", mobile ? "h-10 max-md:h-10" : "h-8")}>
          <Icon name="new-session" className="text-icon-muted" />
          New session
        </Btn>
      </div>
    );
  }
  return (
    <div className="flex flex-col items-center gap-4 px-6 pt-[52px] text-center">
      <div className="text-[13px] font-medium leading-5 text-foreground">No sessions yet</div>
      <p className="mb-1 text-[13px] leading-5 font-normal text-muted-foreground">
        {name ? <>Start a session in <bdi>{name}</bdi> to see it here.</> : "Start a session to see it here."}
      </p>
      {project && (
        <Btn variant="neutral" onClick={() => onOpenProject(project.dir)} className={cn(mobile && "h-10 max-md:h-10")}>
          <Icon name="new-session" className="text-icon-muted" />
          New session
        </Btn>
      )}
    </div>
  );
}

/** No sessions at all: opencode's project landing, with our wordmark on top. */
function Landing({
  code,
  mobile,
  onNewSession,
  onNewProject,
  onCloneProject,
  onOpenFolder,
}: {
  code: boolean;
  mobile?: boolean;
  onNewSession: () => void;
  onNewProject?: () => void;
  onCloneProject?: () => void;
  onOpenFolder?: () => void;
}) {
  return (
    <div className="m-auto flex max-w-full flex-col items-center gap-3 px-6 py-12 text-center">
      <Wordmark className="mb-6 h-9 w-auto text-foreground max-md:h-7" />
      <Btn variant="neutral" onClick={onNewSession} className="h-9 gap-2 px-4 text-[14px] max-md:h-10 max-md:px-4">
        <Icon name="new-session" className="text-icon-muted" />
        New session
      </Btn>
      <p className="max-w-[320px] text-[13px] leading-5 font-normal text-muted-foreground">
        {code ? "Start coding with your agent in a folder on this machine." : "Start a conversation with your agent."}
      </p>
      {code && (onOpenFolder || onNewProject) && (
        <div className="flex flex-wrap items-center justify-center gap-1">
          {onOpenFolder && (
            <Btn variant="ghost-muted" onClick={onOpenFolder} className={cn(mobile && "h-10 max-md:h-10")}>
              <Icon name="folder-add-left" className="text-icon-muted" />
              Open folder
            </Btn>
          )}
          {onNewProject && (
            <Btn variant="ghost-muted" onClick={onNewProject} className={cn(mobile && "h-10 max-md:h-10")}>
              <Icon name="workspace-new" className="text-icon-muted" />
              New project
            </Btn>
          )}
          {onCloneProject && (
            <Btn variant="ghost-muted" onClick={onCloneProject} className={cn(mobile && "h-10 max-md:h-10")}>
              <Globe className="size-4 text-icon-muted" />
              Clone repo
            </Btn>
          )}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------------------------ */
/* Projects                                                                                                            */
/* ------------------------------------------------------------------------------------------------------------------ */

/** opencode's HomeProjectNavButton: 28px row, muted label, layer-1 on hover, layer-3 when selected. */
function navButton(selected: boolean) {
  return cn(
    "flex h-7 w-full min-w-0 shrink-0 cursor-default items-center gap-2 rounded-[6px] bg-transparent px-1.5 text-left text-[14px] font-normal",
    "transition-[background-color,color] duration-[120ms] ease-in-out",
    FOCUS,
    selected ? "text-foreground" : "text-muted-foreground hover:text-foreground",
  );
}

/** Row surface shared by the label and the hover actions, so the actions fade over the label (opencode view.css). */
function rowSurface(selected: boolean) {
  return selected
    ? "[--row-bg:var(--layer-3)]"
    : "[--row-bg:var(--background)] hover:[--row-bg:var(--layer-1)] focus-within:[--row-bg:var(--layer-1)] has-[[data-popup-open]]:[--row-bg:var(--layer-1)]";
}

function ProjectsColumn({
  projects,
  selected,
  onPick,
  onOpenProject,
  onNewProject,
  onCloneProject,
  onOpenFolder,
  onOpenSettings,
  onOpenHelp,
  onRevealProject,
  onRemoveProject,
}: {
  onRevealProject?: (dir: string) => void;
  onRemoveProject?: (dir: string) => void;
  projects: ProjectSummary[];
  selected: ProjectSummary | null;
  onPick: (dir: string | null) => void;
  onOpenProject: (dir: string) => void;
  onNewProject?: () => void;
  onCloneProject?: () => void;
  onOpenFolder?: () => void;
  onOpenSettings?: () => void;
  onOpenHelp?: () => void;
}) {
  const hasActions = !!(onNewProject || onCloneProject || onOpenFolder);
  return (
    <aside
      aria-label="Projects"
      className="hidden min-h-0 min-w-0 flex-col gap-4 overflow-hidden lg:sticky lg:top-14 lg:mt-14 lg:flex lg:h-[calc(100cqh-56px)] lg:self-start lg:pt-[44px]"
    >
      <div className="flex h-7 min-w-0 shrink-0 items-center justify-between pl-1.5 pr-3">
        <div className="text-[14px] font-medium text-muted-foreground">Projects</div>
        {hasActions && (
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label="Add project"
              title="Add project"
              className={cn(
                "flex size-7 shrink-0 items-center justify-center rounded-[6px] text-icon-muted transition-colors hover:bg-accent hover:text-foreground data-[popup-open]:bg-pressed data-[popup-open]:text-foreground",
                FOCUS,
              )}
            >
              <Icon name="folder-add-left" />
            </DropdownMenuTrigger>
            <MenuSurface className="min-w-44">
              <ProjectActionItems onNewProject={onNewProject} onCloneProject={onCloneProject} onOpenFolder={onOpenFolder} />
            </MenuSurface>
          </DropdownMenu>
        )}
      </div>

      <div className="min-h-0 min-w-0 shrink overflow-y-auto pr-3">
        <div className="flex min-w-0 flex-col gap-1">
          {projects.map((p) => (
            <ProjectRow
              key={p.dir}
              p={p}
              selected={!!selected && pathKey(selected.dir) === pathKey(p.dir)}
              onPick={onPick}
              onOpenProject={onOpenProject}
              onReveal={onRevealProject}
              onRemove={onRemoveProject}
            />
          ))}
          {projects.length === 0 && onOpenFolder && (
            <button type="button" onClick={onOpenFolder} className={navButton(false)}>
              <Icon name="folder-add-left" className="text-icon-muted" />
              <span className={NAV_LABEL}>Open folder…</span>
            </button>
          )}
          {projects.length === 0 && !onOpenFolder && (
            <p className="px-1.5 text-[13px] leading-5 text-faint">Projects you open appear here.</p>
          )}
        </div>
      </div>
      {(onOpenSettings || onOpenHelp) && (
        <div className="mb-8 mt-4 flex shrink-0 flex-col gap-1 pr-3">
          {onOpenSettings && (
            <button type="button" onClick={onOpenSettings} className={cn(navButton(false), "text-faint hover:bg-layer-1")}>
              <Icon name="settings-gear" className="text-icon-muted" />
              <span className={NAV_LABEL}>Settings</span>
            </button>
          )}
          {onOpenHelp && (
            <button type="button" onClick={onOpenHelp} className={cn(navButton(false), "text-faint hover:bg-layer-1")}>
              <Icon name="help" className="text-icon-muted" />
              <span className={NAV_LABEL}>Help</span>
            </button>
          )}
        </div>
      )}
    </aside>
  );
}

function ProjectRow({
  p,
  selected,
  onPick,
  onOpenProject,
  onReveal,
  onRemove,
}: {
  p: ProjectSummary;
  selected: boolean;
  onPick: (dir: string | null) => void;
  onOpenProject: (dir: string) => void;
  onReveal?: (dir: string) => void;
  onRemove?: (dir: string) => void;
}) {
  const name = folderName(p.dir);
  return (
    <ContextMenu
      menu={
        <>
          <DropdownMenuItem onClick={() => onOpenProject(p.dir)}>
            <Icon name="new-session" className="text-muted-foreground" /> New session
          </DropdownMenuItem>
          {onReveal && (
            <DropdownMenuItem onClick={() => onReveal(p.dir)}>
              <Icon name="folder" className="text-muted-foreground" /> {typeof navigator !== "undefined" && /Mac/.test(navigator.platform) ? "Open in Finder" : "Open in Explorer"}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onClick={() => void navigator.clipboard?.writeText(p.dir)}>
            <Icon name="copy" className="text-muted-foreground" /> Copy path
          </DropdownMenuItem>
          {onRemove && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onClick={() => onRemove(p.dir)}>
                <Icon name="trash" /> Remove project…
              </DropdownMenuItem>
            </>
          )}
        </>
      }
    >
    <div className={cn("group/project relative flex h-7 min-w-0 items-center rounded-[6px] bg-(--row-bg)", rowSurface(selected))}>
      <button
        type="button"
        title={p.dir}
        aria-pressed={selected}
        onClick={() => onPick(p.dir)}
        className={navButton(selected)}
      >
        <ProjectAvatar name={name} />
        <span className={NAV_LABEL}>{name}</span>
        <span className="flex shrink-0 items-center gap-1.5 group-hover/project:invisible group-focus-within/project:invisible [@media(hover:none)]:invisible">
          {p.running && <span className="oc-activity" role="status" aria-label="Running" />}
          <span className="text-[12px] tabular-nums text-faint" aria-label={`${p.count} ${p.count === 1 ? "session" : "sessions"}`}>
            {p.count}
          </span>
        </span>
      </button>
      <div
        className={cn(
          "absolute bottom-0 right-1 top-0 flex items-center rounded-r-[6px] pl-2 opacity-0 transition-opacity duration-[120ms]",
          "bg-[linear-gradient(to_right,transparent,var(--row-bg)_8px)]",
          "group-hover/project:opacity-100 focus-within:opacity-100 [@media(hover:none)]:opacity-100",
        )}
      >
        <IconBtn label={`New session in ${name}`} onClick={() => onOpenProject(p.dir)} className="size-5 rounded-[4px] text-icon-muted max-md:size-5">
          <Icon name="plus" />
        </IconBtn>
      </div>
    </div>
    </ContextMenu>
  );
}

function ProjectActionItems({
  onNewProject,
  onCloneProject,
  onOpenFolder,
  mobile,
}: {
  onNewProject?: () => void;
  onCloneProject?: () => void;
  onOpenFolder?: () => void;
  mobile?: boolean;
}) {
  return (
    <>
      {onNewProject && (
        <DropdownMenuItem className={cn(mobile && "min-h-10")} onClick={onNewProject}>
          <Icon name="workspace-new" className="text-muted-foreground" />
          New project…
        </DropdownMenuItem>
      )}
      {onCloneProject && (
        <DropdownMenuItem className={cn(mobile && "min-h-10")} onClick={onCloneProject}>
          <Globe className="size-4 text-muted-foreground" />
          Clone from URL…
        </DropdownMenuItem>
      )}
      {onOpenFolder && (
        <DropdownMenuItem className={cn(mobile && "min-h-10")} onClick={onOpenFolder}>
          <Icon name="folder-add-left" className="text-muted-foreground" />
          Open folder…
        </DropdownMenuItem>
      )}
    </>
  );
}

/** Below lg the projects column has no room: a compact picker at the end of the search field (opencode's scope). */
function ProjectScope({
  projects,
  selected,
  mobile,
  onPick,
  onNewProject,
  onCloneProject,
  onOpenFolder,
}: {
  projects: ProjectSummary[];
  selected: ProjectSummary | null;
  mobile?: boolean;
  onPick: (dir: string | null) => void;
  onNewProject?: () => void;
  onCloneProject?: () => void;
  onOpenFolder?: () => void;
}) {
  const label = selected ? folderName(selected.dir) : "All projects";
  const item = cn("pr-3", mobile && "min-h-10");
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Project: ${label}`}
        className={cn(
          "relative -me-1 flex min-w-0 max-w-[220px] shrink-0 items-center gap-1.5 rounded-[4px] ps-2 pe-1.5 text-[13px] font-normal text-muted-foreground",
          "hover:bg-accent hover:text-foreground data-[popup-open]:bg-pressed data-[popup-open]:text-foreground",
          FOCUS,
          mobile ? "h-8" : "h-7",
        )}
      >
        {selected && <ProjectAvatar name={folderName(selected.dir)} />}
        <bdi className="min-w-0 truncate">{label}</bdi>
        <Icon name="chevron-down" className="text-icon-muted" />
      </DropdownMenuTrigger>
      <MenuSurface className="max-h-[min(60dvh,var(--available-height))] w-[280px] max-w-[calc(100vw-24px)] p-1.5">
        <DropdownMenuItem className={cn(item, !selected && "bg-layer-3")} onClick={() => onPick(null)}>
          <Icon name="folder" className="text-icon-muted" />
          <span className={NAV_LABEL}>All projects</span>
        </DropdownMenuItem>
        {projects.map((p) => {
          const name = folderName(p.dir);
          const on = !!selected && pathKey(selected.dir) === pathKey(p.dir);
          return (
            <DropdownMenuItem key={p.dir} className={cn(item, on && "bg-layer-3")} title={p.dir} onClick={() => onPick(on ? null : p.dir)}>
              <ProjectAvatar name={name} />
              <span className={NAV_LABEL}>{name}</span>
              {p.running && <span className="oc-activity shrink-0" />}
              <span className="shrink-0 text-[12px] tabular-nums text-faint">{p.count}</span>
            </DropdownMenuItem>
          );
        })}
        {(onNewProject || onOpenFolder) && (
          <>
            <DropdownMenuSeparator />
            <ProjectActionItems onNewProject={onNewProject} onCloneProject={onCloneProject} onOpenFolder={onOpenFolder} mobile={mobile} />
          </>
        )}
      </MenuSurface>
    </DropdownMenu>
  );
}
