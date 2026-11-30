"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Bookmark,
  Bug,
  ChevronDown,
  ChevronUp,
  ChevronsDown,
  ChevronsUp,
  CircleDot,
  Equal,
  ExternalLink,
  GitBranch,
  LoaderCircle,
  PanelLeft,
  Play,
  RefreshCw,
  Search,
  SquareCheck,
  TriangleAlert,
  X,
  Zap,
} from "lucide-react";
import type { TrackerId, TrackerIssue, TrackerProject, TrackerQuery, TrackerStatus, TrackerTransition } from "@/shared/types";
import { getApi } from "@/lib/transport";
import { Icon } from "@/components/Icon";
import { Markdown } from "@/components/Markdown";
import { Btn, IconBtn } from "@/components/settings-ui";
import { IntegrationLogo } from "@/components/settings/integration-icons";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { cn } from "@/lib/utils";

/*
 * Tasks: issues from the connected trackers (Jira, Linear, GitHub) as a Jira-style table with filters, sorting,
 * inline status transitions and due-date edits (Jira only), a Jira projects sidebar, a detail pane and "Start session".
 * Layout and flow follow Orca's task-tracker views (https://github.com/stablyai/orca, MIT).
 */

interface Props {
  /** Start a coding session on this issue (page.tsx builds the prompt with issuePrompt). */
  onStart: (issue: TrackerIssue) => void;
  /** Open Settings → Integrations to connect a tracker */
  onConnect: () => void;
  onBack?: () => void;
  mobile?: boolean;
}

/** The first message of a session started from an issue. */
export function issuePrompt(issue: TrackerIssue): string {
  const meta = [issue.state && `Status: ${issue.state}`, issue.priority && `Priority: ${issue.priority}`, issue.labels?.length ? `Labels: ${issue.labels.join(", ")}` : ""]
    .filter(Boolean)
    .join(" · ");
  const body = issue.body?.trim();
  return [`Work on ${issue.key}: ${issue.title}`, issue.url, meta, body ? `Description:\n\n${body}` : ""].filter(Boolean).join("\n\n");
}

const TRACKER_NAMES: Record<TrackerId, string> = { jira: "Jira", linear: "Linear", github: "GitHub" };
const LS_TRACKER = "localclaw.tasks.tracker";
const LS_PROJECT = "localclaw.tasks.jiraProject";
const LS_SIDEBAR = "localclaw.tasks.projectsOpen";
const UNASSIGNED = "\u0000unassigned";

function lsGet(k: string): string | null {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}
function lsSet(k: string, v: string) {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* storage unavailable */
  }
}

const cleanError = (e: unknown) => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") : String(e));

// ---------- pure helpers ----------

/** "now" / "5m" / "3h" / "2d", then a short date. */
export function ago(ts: number, now = Date.now()): string {
  if (!ts) return "";
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 60) return "now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d`;
  return new Date(ts).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** YYYY-MM-DD → local Date (midnight), or null. */
export function parseDay(s: string | undefined): Date | null {
  const m = s ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(s) : null;
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

/** "Dec 4" (this year) or "Dec 4, 2027". */
export function formatDue(s: string | undefined, now = new Date()): string {
  const d = parseDay(s);
  if (!d) return "";
  return d.toLocaleDateString(undefined, d.getFullYear() === now.getFullYear() ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" });
}

/** Due before today and not finished. */
export function isOverdue(issue: Pick<TrackerIssue, "dueDate" | "stateKind">, now = new Date()): boolean {
  const d = parseDay(issue.dueDate);
  if (!d || issue.stateKind === "done") return false;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return d.getTime() < today.getTime();
}

/** Higher = more urgent; unknown names sit in the middle-low. */
export function priorityRank(p: string | undefined): number {
  if (!p) return 0;
  const n = p.toLowerCase();
  if (/highest|blocker|critical|urgent|^p0$/.test(n)) return 5;
  if (/high|major|^p1$/.test(n)) return 4;
  if (/medium|normal|^p2$/.test(n)) return 3;
  if (/lowest|trivial|^p4$/.test(n)) return 1;
  if (/low|minor|^p3$/.test(n)) return 2;
  return 2.5;
}

/** "ABC-12" < "ABC-101" (numeric issue numbers), "repo#3" < "repo#20". */
export function compareKeys(a: string, b: string): number {
  const ma = /^(.*?)(\d+)$/.exec(a);
  const mb = /^(.*?)(\d+)$/.exec(b);
  if (ma && mb && ma[1] === mb[1]) return Number(ma[2]) - Number(mb[2]);
  return a.localeCompare(b);
}

const KIND_ORDER: Record<string, number> = { todo: 0, progress: 1, other: 2, done: 3 };

export type SortCol = "type" | "key" | "title" | "status" | "assignee" | "priority" | "due" | "updated";

export function compareIssues(a: TrackerIssue, b: TrackerIssue, col: SortCol): number {
  const str = (x?: string, y?: string) => (x ?? "").localeCompare(y ?? "", undefined, { sensitivity: "base" });
  switch (col) {
    case "type":
      return str(a.type, b.type);
    case "key":
      return compareKeys(a.key, b.key);
    case "title":
      return str(a.title, b.title);
    case "status":
      return (KIND_ORDER[a.stateKind ?? "other"] ?? 2) - (KIND_ORDER[b.stateKind ?? "other"] ?? 2) || str(a.state, b.state);
    case "assignee":
      // Unassigned last in ascending order
      return !a.assignee !== !b.assignee ? (a.assignee ? -1 : 1) : str(a.assignee, b.assignee);
    case "priority":
      return priorityRank(a.priority) - priorityRank(b.priority);
    case "due": {
      // No due date last in ascending order
      if (!a.dueDate !== !b.dueDate) return a.dueDate ? -1 : 1;
      return str(a.dueDate, b.dueDate);
    }
    case "updated":
      return a.updatedAt - b.updatedAt;
  }
}

export interface ClientFilters {
  kinds: { todo: boolean; progress: boolean; done: boolean };
  assignees: string[];
  types: string[];
  priorities: string[];
}

export function filterIssues(list: TrackerIssue[], f: ClientFilters): TrackerIssue[] {
  return list.filter((i) => {
    const k = i.stateKind ?? "other";
    if (k === "todo" && !f.kinds.todo) return false;
    if (k === "progress" && !f.kinds.progress) return false;
    if (k === "done" && !f.kinds.done) return false;
    if (f.assignees.length && !f.assignees.includes(i.assignee ?? UNASSIGNED)) return false;
    if (f.types.length && !f.types.includes(i.type ?? "")) return false;
    if (f.priorities.length && !f.priorities.includes(i.priority ?? "")) return false;
    return true;
  });
}

/** Distinct non-empty values, sorted. */
const distinct = (xs: (string | undefined)[]) => [...new Set(xs.filter((x): x is string => !!x))].sort((a, b) => a.localeCompare(b));
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("") || "?";
const TILE_COLORS = ["#2563eb", "#7c3aed", "#db2777", "#ea580c", "#16a34a", "#0891b2", "#ca8a04", "#4f46e5"];
const tileColor = (s: string) => TILE_COLORS[[...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % TILE_COLORS.length];

const SERVER_SORTS: { id: NonNullable<TrackerQuery["sort"]>; label: string }[] = [
  { id: "updated", label: "Updated" },
  { id: "created", label: "Created" },
  { id: "priority", label: "Priority" },
  { id: "duedate", label: "Due date" },
];
const KIND_LABELS = { todo: "To Do", progress: "In Progress", done: "Done" } as const;
const DEFAULT_KINDS = { todo: true, progress: true, done: false };

// ---------- small pieces ----------

function pillTone(kind: TrackerIssue["stateKind"]) {
  return kind === "progress"
    ? "bg-[color-mix(in_oklab,var(--warning)_16%,transparent)] text-warning"
    : kind === "done"
      ? "bg-[color-mix(in_oklab,var(--success,#22c55e)_16%,transparent)] text-[var(--success,#16a34a)]"
      : "bg-layer-2 text-muted-foreground";
}

function StatePill({ issue, className }: { issue: Pick<TrackerIssue, "state" | "stateKind">; className?: string }) {
  if (!issue.state) return null;
  return (
    <span title={issue.state} className={cn("inline-flex h-6 max-w-44 shrink-0 items-center truncate rounded-full px-2.5 text-[12px] font-medium leading-4", pillTone(issue.stateKind), className)}>
      {/* Jira shouts some statuses ("READY FOR TESTING"): show them in sentence case. */}
      {issue.state === issue.state.toUpperCase() ? issue.state.charAt(0) + issue.state.slice(1).toLowerCase() : issue.state}
    </span>
  );
}

function TypeIcon({ issue }: { issue: TrackerIssue }) {
  const [broken, setBroken] = useState(false);
  if (issue.typeIcon && !broken)
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={issue.typeIcon} alt={issue.type ?? ""} title={issue.type} width={16} height={16} referrerPolicy="no-referrer" onError={() => setBroken(true)} className="size-4 shrink-0" />;
  if (!issue.type) return <IntegrationLogo id={issue.tracker} name={TRACKER_NAMES[issue.tracker]} size={14} className="shrink-0" />;
  const n = issue.type.toLowerCase();
  const [Ico, color] = /bug|defect/.test(n)
    ? [Bug, "text-[#e5493a]"]
    : /story/.test(n)
      ? [Bookmark, "text-[#63ba3c]"]
      : /epic/.test(n)
        ? [Zap, "text-[#904ee2]"]
        : /sub/.test(n)
          ? [GitBranch, "text-[#4bade8]"]
          : /task/.test(n)
            ? [SquareCheck, "text-[#4bade8]"]
            : [CircleDot, "text-muted-foreground"];
  return (
    <span title={issue.type} className="inline-flex">
      <Ico className={cn("size-4 shrink-0", color)} aria-label={issue.type} />
    </span>
  );
}

function PriorityIcon({ priority }: { priority?: string }) {
  if (!priority) return null;
  const r = priorityRank(priority);
  const [Ico, color] =
    r >= 5
      ? [ChevronsUp, "text-[#e5493a]"]
      : r >= 4
        ? [ChevronUp, "text-[#f15c2b]"]
        : r >= 3
          ? [Equal, "text-[#e2a400]"]
          : r >= 2.5
            ? [CircleDot, "text-muted-foreground"]
            : r >= 2
              ? [ChevronDown, "text-[#2a7de1]"]
              : [ChevronsDown, "text-[#4a9cf0]"];
  return <Ico className={cn("size-4 shrink-0", color)} aria-hidden />;
}

function Avatar({ name, src, size = 22 }: { name?: string; src?: string; size?: number }) {
  const [broken, setBroken] = useState(false);
  if (!name) return null;
  if (src && !broken)
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={src} alt="" width={size} height={size} referrerPolicy="no-referrer" onError={() => setBroken(true)} className="shrink-0 rounded-full" style={{ width: size, height: size }} />;
  return (
    <span className="flex shrink-0 items-center justify-center rounded-full text-[10px] font-semibold text-white" style={{ width: size, height: size, background: tileColor(name) }} aria-hidden>
      {initials(name)}
    </span>
  );
}

function ProjectAvatar({ project, size = 16 }: { project: Pick<TrackerProject, "key" | "name" | "avatar">; size?: number }) {
  if (project.avatar)
    // eslint-disable-next-line @next/next/no-img-element
    return <img src={project.avatar} alt="" width={size} height={size} className="shrink-0 rounded-[4px]" style={{ width: size, height: size }} />;
  return (
    <span
      aria-hidden
      className="flex shrink-0 items-center justify-center rounded-[4px] text-[10px] font-semibold text-white"
      style={{ width: size, height: size, background: tileColor(project.key) }}
    >
      {(project.name || project.key).slice(0, 1).toUpperCase()}
    </span>
  );
}

function Skeleton() {
  return (
    <div className="flex flex-col p-1" aria-busy="true" aria-label="Loading issues">
      {Array.from({ length: 9 }, (_, i) => (
        <div key={i} className="flex h-9 items-center gap-3 px-2">
          <span className="size-4 shrink-0 animate-pulse rounded-[4px] bg-layer-2" />
          <span className="h-3 w-16 shrink-0 animate-pulse rounded bg-layer-2" />
          <span className="h-3 flex-1 animate-pulse rounded bg-layer-2" style={{ maxWidth: `${45 + ((i * 37) % 40)}%` }} />
          <span className="ml-auto h-4 w-20 shrink-0 animate-pulse rounded-[4px] bg-layer-2" />
        </div>
      ))}
    </div>
  );
}

function Centered({ icon, title, text, action }: { icon: React.ReactNode; title: string; text?: string; action?: React.ReactNode }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center gap-3 px-6 py-16 text-center">
      <span className="flex size-12 items-center justify-center rounded-[10px] bg-layer-1 text-muted-foreground shadow-[inset_0_0_0_0.5px_var(--border)]">{icon}</span>
      <div className="flex flex-col gap-1">
        <h2 className="text-[15px] font-semibold leading-6 text-foreground">{title}</h2>
        {text && <p className="max-w-[360px] text-[13px] leading-5 text-muted-foreground">{text}</p>}
      </div>
      {action}
    </div>
  );
}

const FILTER_BTN =
  "flex h-8 shrink-0 items-center gap-1.5 rounded-[6px] px-2.5 text-[13px] font-medium text-muted-foreground outline-none shadow-[inset_0_0_0_1px_var(--border)] transition-colors hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-popup-open:bg-accent data-popup-open:text-foreground disabled:opacity-50";

function FilterButton({ label, count, children, disabled }: { label: string; count?: number; children: React.ReactNode; disabled?: boolean }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger disabled={disabled} className={cn(FILTER_BTN, !!count && "bg-[color-mix(in_oklab,var(--foreground)_10%,transparent)] text-foreground shadow-none")}>
        {label}
        {!!count && <span className="rounded-[4px] bg-foreground px-1 text-[10px] font-semibold leading-4 text-background">{count}</span>}
        <ChevronDown className="size-3.5 opacity-70" />
      </DropdownMenuTrigger>
      <DropdownMenuContent className="max-h-80">{children}</DropdownMenuContent>
    </DropdownMenu>
  );
}

function Chip({ children, onRemove }: { children: React.ReactNode; onRemove: () => void }) {
  return (
    <span className="flex h-6 max-w-64 items-center gap-1 rounded-[4px] bg-layer-2 pl-2 pr-0.5 text-[12px] text-foreground">
      <span className="flex min-w-0 items-center gap-1 truncate">{children}</span>
      <button type="button" aria-label="Remove filter" onClick={onRemove} className="flex size-5 shrink-0 items-center justify-center rounded-[3px] text-faint hover:bg-accent hover:text-foreground">
        <X className="size-3" />
      </button>
    </span>
  );
}

const toggleIn = (xs: string[], x: string, on: boolean) => (on ? [...new Set([...xs, x])] : xs.filter((y) => y !== x));

// ---------- editable cells (Jira) ----------

function StatusCell({
  issue,
  editable,
  pending,
  loadTransitions,
  onTransition,
}: {
  issue: TrackerIssue;
  editable: boolean;
  pending: boolean;
  loadTransitions: (issue: TrackerIssue) => Promise<TrackerTransition[]>;
  onTransition: (issue: TrackerIssue, t: TrackerTransition) => void;
}) {
  const [list, setList] = useState<TrackerTransition[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  if (!editable)
    return (
      <span className="flex items-center gap-1.5">
        <StatePill issue={issue} />
      </span>
    );
  return (
    <DropdownMenu
      onOpenChange={(open) => {
        if (!open) return;
        setErr(null);
        setList(null);
        loadTransitions(issue).then(setList, (e: unknown) => setErr(cleanError(e)));
      }}
    >
      <DropdownMenuTrigger
        disabled={pending}
        aria-label={`Status: ${issue.state}. Change status`}
        className="group/status flex max-w-full items-center gap-1 rounded-[4px] outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-progress"
      >
        <StatePill issue={issue} className="group-hover/status:brightness-95 dark:group-hover/status:brightness-125" />
        {pending ? <LoaderCircle className="size-3.5 shrink-0 animate-spin text-faint" /> : <ChevronDown className="size-3.5 shrink-0 text-faint opacity-0 group-hover/status:opacity-100 group-data-popup-open/status:opacity-100" />}
      </DropdownMenuTrigger>
      <DropdownMenuContent className="min-w-52">
        <DropdownMenuLabel>Move to</DropdownMenuLabel>
        {err ? (
          <p className="max-w-64 whitespace-normal px-2.5 py-1.5 text-[12px] text-destructive">{err}</p>
        ) : list === null ? (
          <p className="flex items-center gap-2 px-2.5 py-1.5 text-[12px] text-muted-foreground">
            <LoaderCircle className="size-3.5 animate-spin" />
            Loading…
          </p>
        ) : list.length === 0 ? (
          <p className="px-2.5 py-1.5 text-[12px] text-muted-foreground">No transitions available</p>
        ) : (
          list.map((t) => (
            <DropdownMenuItem key={t.id} onClick={() => onTransition(issue, t)} disabled={t.to === issue.state && t.name === issue.state}>
              <StatePill issue={{ state: t.to, stateKind: t.toKind }} />
              {t.name !== t.to && <span className="text-[12px] text-muted-foreground">{t.name}</span>}
            </DropdownMenuItem>
          ))
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function DueCell({ issue, editable, pending, onSave }: { issue: TrackerIssue; editable: boolean; pending: boolean; onSave: (issue: TrackerIssue, due: string | null) => void }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const overdue = isOverdue(issue);
  const text = formatDue(issue.dueDate);
  const label = (
    <span className={cn("truncate tabular-nums", overdue ? "font-medium text-destructive" : text ? "text-foreground" : "text-faint")} title={overdue ? "Overdue" : undefined}>
      {text || (editable ? "None" : "")}
    </span>
  );
  if (!editable) return label;
  return (
    <Popover
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) setDraft(issue.dueDate ?? "");
      }}
    >
      <PopoverTrigger
        disabled={pending}
        aria-label={`Due date: ${text || "none"}. Change due date`}
        className="flex h-6 max-w-full items-center gap-1 rounded-[4px] px-1 -mx-1 outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-progress"
      >
        {pending && <LoaderCircle className="size-3 shrink-0 animate-spin text-faint" />}
        {label}
      </PopoverTrigger>
      <PopoverContent align="end" className="w-60 p-3">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (draft && !parseDay(draft)) return;
            setOpen(false);
            if ((draft || null) !== (issue.dueDate ?? null)) onSave(issue, draft || null);
          }}
          className="flex flex-col gap-3"
        >
          <label className="flex flex-col gap-1.5 text-[12px] font-medium text-muted-foreground">
            Due date
            <input
              type="date"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              autoFocus
              className="h-8 rounded-[6px] bg-background px-2 text-[13px] text-foreground shadow-btn outline-none [color-scheme:light] focus:shadow-[0_0_0_1px_var(--ring)] dark:[color-scheme:dark]"
            />
          </label>
          <div className="flex items-center justify-between gap-2">
            <Btn
              variant="ghost"
              type="button"
              disabled={!issue.dueDate && !draft}
              onClick={() => {
                setOpen(false);
                if (issue.dueDate) onSave(issue, null);
              }}
            >
              Clear
            </Btn>
            <Btn variant="primary" type="submit">
              Save
            </Btn>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}

// ---------- page ----------

export function TasksPage({ onStart, onConnect, onBack, mobile }: Props) {
  const api = getApi();
  const [status, setStatus] = useState<TrackerStatus[] | null>(null);
  const [tracker, setTracker] = useState<TrackerId | null>(null);
  /** The tracker whose per-tracker state (project filter) has been restored */
  const [ready, setReady] = useState<TrackerId | null>(null);
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  const [mine, setMine] = useState(true);
  const [projectInput, setProjectInput] = useState("");
  const [project, setProject] = useState("");
  const [kinds, setKinds] = useState(DEFAULT_KINDS);
  const [assignees, setAssignees] = useState<string[]>([]);
  const [types, setTypes] = useState<string[]>([]);
  const [priorities, setPriorities] = useState<string[]>([]);
  const [sort, setSort] = useState<NonNullable<TrackerQuery["sort"]>>("updated");
  const [colSort, setColSort] = useState<{ col: SortCol; desc: boolean } | null>(null);
  const [issues, setIssues] = useState<TrackerIssue[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState<TrackerIssue | null>(null);
  const [detail, setDetail] = useState<TrackerIssue | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [pending, setPending] = useState<Set<string>>(() => new Set());
  const [toast, setToast] = useState<{ id: number; text: string } | null>(null);
  const [projects, setProjects] = useState<TrackerProject[] | null>(null);
  const [projectsError, setProjectsError] = useState<string | null>(null);
  const [projectSearch, setProjectSearch] = useState("");
  const [sidebarOpen, setSidebarOpen] = useState(() => !mobile && lsGet(LS_SIDEBAR) !== "0");
  const seq = useRef(0);
  const transitionsCache = useRef(new Map<string, TrackerTransition[]>());

  const isJira = tracker === "jira";
  const canEdit = isJira && !!api?.trackersTransition && !!api?.trackersUpdate;
  const hasProjects = isJira && !!api?.trackersProjects;

  // Which trackers are connected; pick the remembered or first connected one.
  const loadStatus = useCallback(() => {
    if (!api?.trackersStatus) return setStatus([]);
    void api
      .trackersStatus()
      .then((s) => {
        setStatus(s);
        const saved = lsGet(LS_TRACKER);
        const connected = s.filter((x) => x.connected);
        setTracker((cur) => (cur && connected.some((x) => x.id === cur) ? cur : (connected.find((x) => x.id === saved) ?? connected[0])?.id ?? null));
      })
      .catch(() => setStatus([]));
  }, [api]);
  useEffect(loadStatus, [loadStatus]);

  useEffect(() => {
    const t = setTimeout(() => {
      setDebounced(query.trim());
      setProject(projectInput.trim());
    }, 350);
    return () => clearTimeout(t);
  }, [query, projectInput]);

  /** Set the project filter now (sidebar, chips) and remember it for Jira. */
  const chooseProject = useCallback(
    (key: string) => {
      setProjectInput(key);
      setProject(key);
      if (tracker === "jira") lsSet(LS_PROJECT, key);
    },
    [tracker],
  );

  const load = useCallback(() => {
    // Wait until the tracker switch below has restored that tracker's project filter (avoids a wasted request).
    if (!tracker || ready !== tracker || !api?.trackersList) return;
    const n = ++seq.current;
    setLoading(true);
    setError(null);
    void api
      .trackersList({ tracker, query: debounced || undefined, assignedToMe: mine, project: project || undefined, includeDone: kinds.done, sort })
      .then((list) => n === seq.current && setIssues(list))
      .catch((e: unknown) => {
        if (n !== seq.current) return;
        setIssues(null);
        setError(cleanError(e));
      })
      .finally(() => n === seq.current && setLoading(false));
  }, [api, tracker, ready, debounced, mine, project, kinds.done, sort]);
  useEffect(load, [load]);

  const loadProjects = useCallback(
    (refresh = false) => {
      if (tracker !== "jira" || !api?.trackersProjects) return setProjects(null);
      setProjectsError(null);
      void api
        .trackersProjects("jira", refresh)
        .then(setProjects)
        .catch((e: unknown) => setProjectsError(cleanError(e)));
    },
    [api, tracker],
  );
  useEffect(() => loadProjects(), [loadProjects]);

  useEffect(() => {
    if (!tracker) return;
    lsSet(LS_TRACKER, tracker);
    setSelected(null);
    setIssues(null);
    setAssignees([]);
    setTypes([]);
    setPriorities([]);
    setColSort(null);
    transitionsCache.current.clear();
    // The project filter belongs to the tracker: Jira restores the last chosen project.
    const p = tracker === "jira" ? (lsGet(LS_PROJECT) ?? "") : "";
    setProjectInput(p);
    setProject(p);
    setReady(tracker);
  }, [tracker]);

  // Full issue (with description) for the detail pane.
  useEffect(() => {
    setDetail(null);
    setDetailError(null);
    if (!selected || !api?.trackersGet) return;
    let live = true;
    setDetailLoading(true);
    void api
      .trackersGet(selected.tracker, selected.id)
      .then((d) => live && setDetail(d))
      .catch((e: unknown) => live && setDetailError(cleanError(e)))
      .finally(() => live && setDetailLoading(false));
    return () => {
      live = false;
    };
    // Only refetch when a different issue is chosen, not when the row is edited.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [api, selected?.tracker, selected?.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if ((e.target as HTMLElement | null)?.closest?.("[role=menu],[role=dialog],[data-slot=popover-content]")) return;
      if (selected) setSelected(null);
      else if (mobile && sidebarOpen) setSidebarOpen(false);
      else onBack?.();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onBack, selected, mobile, sidebarOpen]);

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);

  const showToast = (text: string) => setToast({ id: Date.now(), text });

  /** Replace one issue everywhere it is shown (row, selected, detail). */
  const replaceIssue = useCallback((key: string, next: (i: TrackerIssue) => TrackerIssue) => {
    setIssues((list) => list?.map((i) => (i.tracker === "jira" && i.id === key ? next(i) : i)) ?? list);
    setSelected((s) => (s && s.tracker === "jira" && s.id === key ? next(s) : s));
    setDetail((d) => (d && d.tracker === "jira" && d.id === key ? { ...next(d), body: d.body } : d));
  }, []);

  const setBusy = (key: string, on: boolean) =>
    setPending((p) => {
      const n = new Set(p);
      if (on) n.add(key);
      else n.delete(key);
      return n;
    });

  const loadTransitions = useCallback(
    async (issue: TrackerIssue) => {
      const hit = transitionsCache.current.get(issue.id);
      if (hit) return hit;
      if (!api?.trackersTransitions) throw new Error("Editing is not available here");
      const list = await api.trackersTransitions("jira", issue.id);
      transitionsCache.current.set(issue.id, list);
      return list;
    },
    [api],
  );

  const doTransition = useCallback(
    (issue: TrackerIssue, t: TrackerTransition) => {
      if (!api?.trackersTransition) return;
      const before = { state: issue.state, stateKind: issue.stateKind };
      replaceIssue(issue.id, (i) => ({ ...i, state: t.to, stateKind: t.toKind }));
      setBusy(issue.id, true);
      transitionsCache.current.delete(issue.id);
      void api
        .trackersTransition("jira", issue.id, t.id)
        .then((fresh) => replaceIssue(issue.id, (i) => ({ ...i, ...fresh, body: undefined })))
        .catch((e: unknown) => {
          replaceIssue(issue.id, (i) => ({ ...i, ...before }));
          showToast(`${issue.key}: ${cleanError(e)}`);
        })
        .finally(() => setBusy(issue.id, false));
    },
    [api, replaceIssue],
  );

  const doDue = useCallback(
    (issue: TrackerIssue, due: string | null) => {
      if (!api?.trackersUpdate) return;
      const before = issue.dueDate;
      replaceIssue(issue.id, (i) => ({ ...i, dueDate: due ?? undefined }));
      setBusy(issue.id, true);
      void api
        .trackersUpdate("jira", issue.id, { dueDate: due })
        .then((fresh) => replaceIssue(issue.id, (i) => ({ ...i, ...fresh, body: undefined })))
        .catch((e: unknown) => {
          replaceIssue(issue.id, (i) => ({ ...i, dueDate: before }));
          showToast(`${issue.key}: ${cleanError(e)}`);
        })
        .finally(() => setBusy(issue.id, false));
    },
    [api, replaceIssue],
  );

  const connected = useMemo(() => (status ?? []).filter((s) => s.connected), [status]);
  const projectHint = tracker === "github" ? "owner/repo" : tracker === "linear" ? "Team key" : "Project key";
  const shown = detail ?? selected;

  // Values present in the results, for the client-side filters.
  const present = useMemo(() => {
    const l = issues ?? [];
    return {
      assignees: distinct(l.map((i) => i.assignee)),
      unassigned: l.some((i) => !i.assignee),
      types: distinct(l.map((i) => i.type)),
      priorities: distinct(l.map((i) => i.priority)).sort((a, b) => priorityRank(b) - priorityRank(a)),
    };
  }, [issues]);

  const rows = useMemo(() => {
    if (!issues) return null;
    let out = filterIssues(issues, { kinds, assignees, types, priorities });
    // Non-Jira trackers ignore the server sort: apply it here.
    if (!isJira && sort !== "updated") {
      const col: SortCol = sort === "priority" ? "priority" : sort === "duedate" ? "due" : "updated";
      out = [...out].sort((a, b) => (sort === "duedate" ? compareIssues(a, b, col) : -compareIssues(a, b, col)) || b.updatedAt - a.updatedAt);
    }
    if (colSort) out = [...out].sort((a, b) => (colSort.desc ? -1 : 1) * compareIssues(a, b, colSort.col) || b.updatedAt - a.updatedAt);
    return out;
  }, [issues, kinds, assignees, types, priorities, isJira, sort, colSort]);

  const selectedProject = useMemo(() => (isJira && project ? (projects?.find((p) => p.key.toLowerCase() === project.toLowerCase()) ?? { key: project, name: project }) : null), [isJira, project, projects]);

  const kindsChanged = kinds.todo !== DEFAULT_KINDS.todo || kinds.progress !== DEFAULT_KINDS.progress || kinds.done !== DEFAULT_KINDS.done;
  const anyFilter = kindsChanged || !mine || assignees.length > 0 || types.length > 0 || priorities.length > 0 || !!project || !!debounced;
  const clearFilters = () => {
    setKinds(DEFAULT_KINDS);
    setMine(true);
    setAssignees([]);
    setTypes([]);
    setPriorities([]);
    setQuery("");
    setDebounced("");
    chooseProject("");
  };
  const refresh = () => {
    transitionsCache.current.clear();
    loadStatus();
    load();
    loadProjects(true);
  };
  const toggleSidebar = () =>
    setSidebarOpen((v) => {
      if (!mobile) lsSet(LS_SIDEBAR, v ? "0" : "1");
      return !v;
    });

  const header = (
    <div className="flex min-w-0 items-center gap-2">
      {onBack && (
        <IconBtn label="Close tasks" onClick={onBack} className={cn("-ml-1.5", mobile && "-ml-2 size-10 max-md:size-10 text-muted-foreground")}>
          <Icon name="arrow-left" />
        </IconBtn>
      )}
      {hasProjects && (
        <IconBtn label={sidebarOpen ? "Hide projects" : "Show projects"} aria-pressed={sidebarOpen} onClick={toggleSidebar} className={cn(!onBack && "-ml-1.5")}>
          <PanelLeft className="size-4" />
        </IconBtn>
      )}
      <div className="flex min-w-0 flex-1 flex-col">
        <h1 className={cn("truncate font-semibold text-foreground", mobile ? "text-[17px] leading-6" : "text-[20px] leading-7")}>Tasks</h1>
        {selectedProject && (
          <span className="flex min-w-0 items-center gap-1.5 text-[12px] leading-4 text-muted-foreground">
            <ProjectAvatar project={selectedProject} size={14} />
            <span className="truncate">{selectedProject.name}</span>
            <span className="font-mono text-faint">{selectedProject.key}</span>
          </span>
        )}
      </div>
      {connected.length > 0 && (
        <Btn variant="ghost-muted" onClick={onConnect}>
          <Icon name="plus" />
          Connect
        </Btn>
      )}
    </div>
  );

  // Not connected anywhere yet.
  if (status && connected.length === 0)
    return (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-background px-6 pb-10 pt-5">
        {header}
        <Centered
          icon={<Icon name="checklist" size={22} />}
          title="Connect a task tracker"
          text="Connect Jira, Linear or GitHub to see the issues assigned to you and start a session on one with a click."
          action={
            <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
              {(["jira", "linear", "github"] as TrackerId[]).map((id) => (
                <span key={id} className="flex items-center gap-1.5 rounded-[6px] px-2 py-1 text-[12px] text-muted-foreground shadow-[inset_0_0_0_0.5px_var(--border)]">
                  <IntegrationLogo id={id} name={TRACKER_NAMES[id]} size={16} />
                  {TRACKER_NAMES[id]}
                </span>
              ))}
              <Btn variant="primary" onClick={onConnect} className="w-full sm:w-auto">
                Connect in Settings
              </Btn>
            </div>
          }
        />
      </div>
    );

  // ---------- projects sidebar (Jira) ----------

  const ps = projectSearch.trim().toLowerCase();
  const matchesSearch = (p: TrackerProject) => !ps || p.name.toLowerCase().includes(ps) || p.key.toLowerCase().includes(ps);
  const projectRow = (p: TrackerProject, section: string) => {
    const active = project.toLowerCase() === p.key.toLowerCase();
    return (
      <li key={`${section}:${p.key}`}>
        <button
          type="button"
          onClick={() => {
            chooseProject(p.key);
            if (mobile) setSidebarOpen(false);
          }}
          aria-current={active || undefined}
          title={`${p.name} (${p.key})`}
          className={cn(
            "flex h-9 w-full min-w-0 items-center gap-2.5 rounded-[8px] px-2.5 text-left text-[13px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
            active ? "bg-pressed font-medium text-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground",
          )}
        >
          <ProjectAvatar project={p} />
          <span className="min-w-0 flex-1 truncate">{p.name}</span>
        </button>
      </li>
    );
  };
  const recent = (projects ?? []).filter((p) => p.recent);
  const sidebar = hasProjects && sidebarOpen && (
    <>
      {mobile && <div className="fixed inset-0 z-30 bg-black/30" onClick={() => setSidebarOpen(false)} aria-hidden />}
      <nav
        aria-label="Jira projects"
        className={cn("flex min-h-0 shrink-0 flex-col bg-background", mobile ? "fixed inset-y-0 left-0 z-40 w-[260px] pt-safe pb-safe shadow-raised" : "w-[240px] border-r border-border-muted")}
      >
        <div className="flex h-12 shrink-0 items-center gap-2 px-3 pt-2">
          <IntegrationLogo id="jira" name="Jira" size={14} />
          <h2 className="flex-1 text-[13px] font-semibold text-foreground">Projects</h2>
          {mobile && (
            <IconBtn label="Close projects" onClick={() => setSidebarOpen(false)}>
              <X className="size-4" />
            </IconBtn>
          )}
        </div>
        {(projects?.length ?? 0) > 10 && (
          <div className="mx-2 mb-1 flex h-7 shrink-0 items-center rounded-[6px] bg-background text-[12px] shadow-btn focus-within:shadow-[0_0_0_1px_var(--ring)]">
            <Search className="mx-1.5 size-3 shrink-0 text-faint" />
            <input
              value={projectSearch}
              onChange={(e) => setProjectSearch(e.target.value)}
              placeholder="Find a project"
              aria-label="Find a project"
              className="touch-input h-full min-w-0 flex-1 bg-transparent pr-2 text-foreground outline-none placeholder:text-faint"
            />
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto px-2.5 pb-4">
          <button
            type="button"
            onClick={() => chooseProject("")}
            aria-current={!project || undefined}
            className={cn(
              "flex h-9 w-full items-center gap-2.5 rounded-[8px] px-2.5 text-left text-[13px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
              !project ? "bg-pressed font-medium text-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground",
            )}
          >
            <span className="flex size-4 items-center justify-center rounded-[4px] bg-layer-2">
              <Icon name="checklist" size={11} />
            </span>
            All projects
          </button>
          {projectsError ? (
            <p className="px-2 py-2 text-[12px] leading-4 text-destructive">{projectsError}</p>
          ) : projects === null ? (
            <div className="mt-2 flex flex-col gap-1" aria-busy="true">
              {[70, 55, 80, 60].map((w) => (
                <div key={w} className="flex h-8 items-center gap-2 px-2">
                  <span className="size-4 animate-pulse rounded-[4px] bg-layer-2" />
                  <span className="h-3 animate-pulse rounded bg-layer-2" style={{ width: `${w}%` }} />
                </div>
              ))}
            </div>
          ) : ps ? (
            <ul className="mt-2 flex flex-col gap-0.5">{projects.filter(matchesSearch).map((p) => projectRow(p, "search"))}</ul>
          ) : (
            <>
              {recent.length > 0 && (
                <>
                  <h3 className="px-2.5 pb-1.5 pt-5 text-[11px] font-semibold text-faint">Recent</h3>
                  <ul className="flex flex-col gap-0.5">{recent.map((p) => projectRow(p, "recent"))}</ul>
                </>
              )}
              {projects.some((p) => !p.recent) && (
                <>
                  <h3 className="px-2.5 pb-1.5 pt-5 text-[11px] font-semibold text-faint">All projects</h3>
                  <ul className="flex flex-col gap-0.5">{projects.filter((p) => !p.recent).map((p) => projectRow(p, "all"))}</ul>
                </>
              )}
              {projects.length === 0 && <p className="px-2 py-2 text-[12px] text-faint">No projects</p>}
            </>
          )}
        </div>
      </nav>
    </>
  );

  // ---------- table ----------

  const sortHeader = (col: SortCol, label: string, className?: string) => {
    const active = colSort?.col === col;
    return (
      <th scope="col" className={cn("sticky top-0 z-10 h-10 bg-background px-3 text-left font-normal", className)} aria-sort={active ? (colSort!.desc ? "descending" : "ascending") : undefined}>
        <button
          type="button"
          onClick={() => setColSort((s) => (s?.col === col ? (s.desc ? null : { col, desc: true }) : { col, desc: false }))}
          className={cn("flex max-w-full items-center gap-1 rounded-[4px] text-[12px] outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring", active ? "text-foreground" : "text-muted-foreground")}
          title={`Sort by ${label.toLowerCase() || "type"}`}
        >
          <span className="truncate">{label}</span>
          {active && (colSort!.desc ? <ArrowDown className="size-3 shrink-0" /> : <ArrowUp className="size-3 shrink-0" />)}
        </button>
      </th>
    );
  };

  const stop = (e: React.SyntheticEvent) => e.stopPropagation();

  const table = rows && (
    // Summary keeps at least ~360px; narrower windows scroll the table sideways instead of squeezing it.
    <table className={cn("w-full table-fixed border-separate [border-spacing:0_2px] text-[13px]", !mobile && "min-w-[1040px]")}>
      <colgroup>
        <col className="w-12" />
        <col className={mobile ? "w-20" : "w-[92px]"} />
        <col />
        <col className={mobile ? "w-[112px]" : "w-[176px]"} />
        {!mobile && (
          <>
            <col className="w-[150px]" />
            <col className="w-[96px]" />
            <col className="w-[84px]" />
            <col className="w-[60px]" />
          </>
        )}
      </colgroup>
      <thead>
        <tr>
          {sortHeader("type", "", "pl-3")}
          {sortHeader("key", "Key")}
          {sortHeader("title", "Summary")}
          {sortHeader("status", "Status")}
          {!mobile && (
            <>
              {sortHeader("assignee", "Assignee")}
              {sortHeader("priority", "Priority")}
              {sortHeader("due", "Due date")}
              {sortHeader("updated", "Updated", "pr-3")}
            </>
          )}
        </tr>
      </thead>
      <tbody>
        {rows.map((i) => {
          const active = selected?.tracker === i.tracker && selected.id === i.id;
          const busy = pending.has(i.id);
          const cell = cn(
            "h-12 px-3 align-middle transition-colors first:rounded-l-[10px] last:rounded-r-[10px]",
            active ? "bg-pressed" : "group-hover/row:bg-accent group-focus-visible/row:bg-accent",
          );
          return (
            <tr
              key={`${i.tracker}:${i.id}`}
              tabIndex={0}
              aria-selected={active}
              onClick={() => setSelected(i)}
              onKeyDown={(e) => {
                if ((e.key === "Enter" || e.key === " ") && e.target === e.currentTarget) {
                  e.preventDefault();
                  setSelected(i);
                }
              }}
              className="group/row cursor-default outline-none"
            >
              <td className={cn(cell, "pl-4")}>
                <TypeIcon issue={i} />
              </td>
              <td className={cell}>
                <span className="block truncate font-mono text-[12px] text-faint" title={i.key}>
                  {i.key}
                </span>
              </td>
              <td className={cell}>
                <span className="block truncate text-foreground" dir="auto" title={i.title}>
                  {i.title}
                </span>
              </td>
              <td className={cell} onClick={canEdit ? stop : undefined} onKeyDown={canEdit ? stop : undefined}>
                <StatusCell issue={i} editable={canEdit} pending={busy} loadTransitions={loadTransitions} onTransition={doTransition} />
              </td>
              {!mobile && (
                <>
                  <td className={cell}>
                    {i.assignee ? (
                      <span className="flex min-w-0 items-center gap-2" title={i.assignee}>
                        <Avatar name={i.assignee} src={i.assigneeAvatar} />
                        <span className="truncate text-muted-foreground">{i.assignee}</span>
                      </span>
                    ) : (
                      <span className="text-faint">Unassigned</span>
                    )}
                  </td>
                  <td className={cell}>
                    {i.priority && (
                      <span className="flex min-w-0 items-center gap-1.5" title={i.priority}>
                        <PriorityIcon priority={i.priority} />
                        <span className="truncate text-muted-foreground">{i.priority}</span>
                      </span>
                    )}
                  </td>
                  <td className={cell} onClick={canEdit ? stop : undefined} onKeyDown={canEdit ? stop : undefined}>
                    <DueCell issue={i} editable={canEdit} pending={busy} onSave={doDue} />
                  </td>
                  <td className={cn(cell, "pr-4 text-[12px] tabular-nums text-faint")} title={i.updatedAt ? new Date(i.updatedAt).toLocaleString() : undefined}>
                    {ago(i.updatedAt)}
                  </td>
                </>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );

  const assigneeLabel = (a: string) => (a === UNASSIGNED ? "Unassigned" : a);
  const shownKinds = (Object.keys(KIND_LABELS) as (keyof typeof KIND_LABELS)[]).filter((k) => kinds[k]);
  const truncated = (issues?.length ?? 0) >= 100;

  const toolbar = (
    <>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <div className="flex h-8 min-w-[180px] flex-1 items-center rounded-[6px] bg-background text-[13px] shadow-btn focus-within:shadow-[0_0_0_1px_var(--ring)]">
          <Search className="mx-2 size-3.5 shrink-0 text-faint" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={isJira ? "Search or type an issue key…" : "Search issues…"}
            aria-label="Search issues"
            className="touch-input h-full min-w-0 flex-1 bg-transparent pr-2 text-foreground outline-none placeholder:text-faint"
          />
          {query && (
            <button type="button" aria-label="Clear search" onClick={() => setQuery("")} className="mr-1 flex size-6 items-center justify-center rounded-[4px] text-faint hover:bg-accent hover:text-foreground">
              <X className="size-3.5" />
            </button>
          )}
        </div>
        <input
          value={projectInput}
          onChange={(e) => {
            setProjectInput(e.target.value);
            if (isJira) lsSet(LS_PROJECT, e.target.value.trim());
          }}
          placeholder={projectHint}
          aria-label={projectHint}
          className="touch-input h-8 w-28 rounded-[6px] bg-background px-2.5 text-[13px] text-foreground shadow-btn outline-none placeholder:text-faint focus:shadow-[0_0_0_1px_var(--ring)]"
        />
        <FilterButton label="Status" count={kindsChanged ? shownKinds.length : undefined}>
          <DropdownMenuLabel>Status category</DropdownMenuLabel>
          {(Object.keys(KIND_LABELS) as (keyof typeof KIND_LABELS)[]).map((k) => (
            <DropdownMenuCheckboxItem key={k} checked={kinds[k]} onCheckedChange={(v) => setKinds((s) => ({ ...s, [k]: !!v }))}>
              <StatePill issue={{ state: KIND_LABELS[k], stateKind: k }} />
            </DropdownMenuCheckboxItem>
          ))}
        </FilterButton>
        <FilterButton label="Assignee" count={(mine ? 0 : 1) + assignees.length || undefined}>
          <DropdownMenuRadioGroup value={mine ? "me" : "anyone"} onValueChange={(v) => setMine(v === "me")}>
            <DropdownMenuRadioItem value="me" closeOnClick>
              Assigned to me
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="anyone" closeOnClick>
              Anyone
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
          {(present.assignees.length > 0 || present.unassigned) && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>In these results</DropdownMenuLabel>
              {present.assignees.map((a) => (
                <DropdownMenuCheckboxItem key={a} checked={assignees.includes(a)} onCheckedChange={(v) => setAssignees((s) => toggleIn(s, a, !!v))}>
                  <Avatar name={a} src={issues?.find((i) => i.assignee === a)?.assigneeAvatar} size={18} />
                  <span className="truncate">{a}</span>
                </DropdownMenuCheckboxItem>
              ))}
              {present.unassigned && (
                <DropdownMenuCheckboxItem checked={assignees.includes(UNASSIGNED)} onCheckedChange={(v) => setAssignees((s) => toggleIn(s, UNASSIGNED, !!v))}>
                  Unassigned
                </DropdownMenuCheckboxItem>
              )}
            </>
          )}
        </FilterButton>
        {present.types.length > 0 && (
          <FilterButton label="Type" count={types.length || undefined}>
            {present.types.map((t) => (
              <DropdownMenuCheckboxItem key={t} checked={types.includes(t)} onCheckedChange={(v) => setTypes((s) => toggleIn(s, t, !!v))}>
                <TypeIcon issue={issues!.find((i) => i.type === t)!} />
                {t}
              </DropdownMenuCheckboxItem>
            ))}
          </FilterButton>
        )}
        {present.priorities.length > 0 && (
          <FilterButton label="Priority" count={priorities.length || undefined}>
            {present.priorities.map((p) => (
              <DropdownMenuCheckboxItem key={p} checked={priorities.includes(p)} onCheckedChange={(v) => setPriorities((s) => toggleIn(s, p, !!v))}>
                <PriorityIcon priority={p} />
                {p}
              </DropdownMenuCheckboxItem>
            ))}
          </FilterButton>
        )}
        <DropdownMenu>
          <DropdownMenuTrigger className={FILTER_BTN}>
            Sort: {SERVER_SORTS.find((s) => s.id === sort)?.label}
            <ChevronDown className="size-3.5 opacity-70" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuRadioGroup
              value={sort}
              onValueChange={(v) => {
                setSort(v as NonNullable<TrackerQuery["sort"]>);
                setColSort(null);
              }}
            >
              {SERVER_SORTS.map((s) => (
                <DropdownMenuRadioItem key={s.id} value={s.id} closeOnClick>
                  {s.label}
                </DropdownMenuRadioItem>
              ))}
            </DropdownMenuRadioGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <IconBtn label="Refresh" onClick={refresh}>
          <RefreshCw className={cn("size-3.5", loading && "animate-spin")} />
        </IconBtn>
        {rows && (
          <span className="shrink-0 text-[12px] tabular-nums text-faint" title={truncated ? "Only the first 100 matches are loaded; narrow the filters to see others" : undefined}>
            {rows.length !== issues!.length ? `${rows.length} of ${issues!.length}` : rows.length}
            {truncated ? "+" : ""} {issues!.length === 1 ? "issue" : "issues"}
          </span>
        )}
      </div>

      {anyFilter && (
        <div className="mt-2 flex flex-wrap items-center gap-1.5">
          {selectedProject && (
            <Chip onRemove={() => chooseProject("")}>
              <ProjectAvatar project={selectedProject} size={14} />
              <span className="truncate">{selectedProject.name}</span>
            </Chip>
          )}
          {!isJira && project && <Chip onRemove={() => chooseProject("")}>{projectHint}: {project}</Chip>}
          {debounced && <Chip onRemove={() => setQuery("")}>“{debounced}”</Chip>}
          {kindsChanged && <Chip onRemove={() => setKinds(DEFAULT_KINDS)}>Status: {shownKinds.map((k) => KIND_LABELS[k]).join(", ") || "none"}</Chip>}
          {!mine && <Chip onRemove={() => setMine(true)}>Assignee: anyone</Chip>}
          {assignees.length > 0 && <Chip onRemove={() => setAssignees([])}>Assignee: {assignees.map(assigneeLabel).join(", ")}</Chip>}
          {types.length > 0 && <Chip onRemove={() => setTypes([])}>Type: {types.join(", ")}</Chip>}
          {priorities.length > 0 && <Chip onRemove={() => setPriorities([])}>Priority: {priorities.join(", ")}</Chip>}
          <button type="button" onClick={clearFilters} className="ml-1 rounded-[4px] text-[12px] text-muted-foreground underline-offset-2 outline-none hover:text-foreground hover:underline focus-visible:ring-2 focus-visible:ring-ring">
            Clear filters
          </button>
        </div>
      )}
    </>
  );

  const list = (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      {/* Tracker tabs */}
      <div role="tablist" aria-label="Tracker" className="mt-4 flex items-center gap-1 border-b border-border-muted">
        {(status === null ? [] : connected).map((s) => (
          <button
            key={s.id}
            role="tab"
            type="button"
            aria-selected={tracker === s.id}
            onClick={() => setTracker(s.id)}
            title={s.account}
            className={cn(
              "-mb-px flex h-8 items-center gap-1.5 border-b-2 px-2 text-[13px] font-medium outline-none transition-colors focus-visible:text-foreground",
              tracker === s.id ? "border-foreground text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            <IntegrationLogo id={s.id} name={s.name} size={14} />
            {s.name}
          </button>
        ))}
      </div>

      {toolbar}

      {/* Table */}
      <div className="mt-3 min-h-0 flex-1 overflow-auto">
        {error ? (
          <Centered
            icon={<Icon name="circle-x" size={22} />}
            title={`Couldn't load ${tracker ? TRACKER_NAMES[tracker] : ""} issues`}
            text={error}
            action={
              <div className="flex gap-2">
                <Btn onClick={load}>Try again</Btn>
                <Btn variant="ghost" onClick={onConnect}>
                  Integrations
                </Btn>
              </div>
            }
          />
        ) : rows === null || status === null ? (
          <Skeleton />
        ) : rows.length === 0 ? (
          <Centered
            icon={<Icon name="checklist" size={22} />}
            title={issues!.length ? "No issues match these filters" : "No open issues"}
            text={
              issues!.length || debounced || project || kindsChanged
                ? "Try removing a filter."
                : mine
                  ? "Nothing open is assigned to you. Switch Assignee to “Anyone” to see more."
                  : "No open issues found."
            }
            action={anyFilter ? <Btn onClick={clearFilters}>Clear filters</Btn> : undefined}
          />
        ) : (
          <div className="pb-4">{table}</div>
        )}
      </div>
    </div>
  );

  const pane = shown && (
    <aside
      aria-label="Issue"
      className={cn(
        "flex min-h-0 flex-col overflow-hidden bg-background",
        mobile ? "fixed inset-0 z-40 pt-safe pb-safe" : "w-[min(42%,500px)] shrink-0 border-l border-border-muted",
      )}
    >
      <div className="flex h-12 shrink-0 items-center gap-2 px-4">
        <TypeIcon issue={shown} />
        <span className="font-mono text-[12px] text-muted-foreground">{shown.key}</span>
        <span className="flex-1" />
        {shown.url && (
          <a
            href={shown.url}
            target="_blank"
            rel="noopener noreferrer"
            className="flex h-7 items-center gap-1.5 rounded-[6px] px-2 text-[13px] text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            <ExternalLink className="size-3.5" />
            Open in browser
          </a>
        )}
        <IconBtn label="Close issue" onClick={() => setSelected(null)}>
          <X className="size-4" />
        </IconBtn>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-6">
        <h2 className="text-[17px] font-semibold leading-6 text-foreground" dir="auto">
          {shown.title}
        </h2>
        <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[12px] text-muted-foreground">
          <StatePill issue={shown} />
          {shown.type && <span>{shown.type}</span>}
          {shown.priority && (
            <span className="flex items-center gap-1">
              <PriorityIcon priority={shown.priority} />
              {shown.priority}
            </span>
          )}
          {shown.assignee && (
            <span className="flex items-center gap-1.5">
              <Avatar name={shown.assignee} src={shown.assigneeAvatar} size={16} />
              {shown.assignee}
            </span>
          )}
          {shown.dueDate && <span className={cn(isOverdue(shown) && "font-medium text-destructive")}>Due {formatDue(shown.dueDate)}</span>}
          {shown.container && <span className="truncate">{shown.container}</span>}
        </div>
        <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-[12px] text-faint">
          {shown.reporter && <span>Reporter: {shown.reporter}</span>}
          {!!shown.createdAt && <span>Created {new Date(shown.createdAt).toLocaleDateString(undefined, { dateStyle: "medium" })}</span>}
          {shown.updatedAt > 0 && <span>Updated {new Date(shown.updatedAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</span>}
        </div>
        {!!shown.labels?.length && (
          <div className="mt-2 flex flex-wrap gap-1">
            {shown.labels.map((l) => (
              <span key={l} className="rounded-[4px] bg-layer-2 px-1.5 py-0.5 text-[11px] text-muted-foreground">
                {l}
              </span>
            ))}
          </div>
        )}
        <div className="mt-5 text-[13px] leading-6 text-foreground">
          {detailLoading ? (
            <div className="flex flex-col gap-2" aria-busy="true">
              {[90, 75, 82, 40].map((w) => (
                <span key={w} className="h-3 animate-pulse rounded bg-layer-2" style={{ width: `${w}%` }} />
              ))}
            </div>
          ) : detailError ? (
            <p className="text-destructive">{detailError}</p>
          ) : detail?.body?.trim() ? (
            <Markdown>{detail.body}</Markdown>
          ) : (
            <p className="text-faint">No description.</p>
          )}
        </div>
      </div>
      <div className="flex shrink-0 items-center justify-end gap-2 border-t border-border-muted px-4 py-3">
        <Btn
          variant="primary"
          disabled={detailLoading}
          onClick={() => onStart(detail ?? shown)}
          className={cn(mobile && "h-10 flex-1")}
          title="Start a new session with this issue as the task"
        >
          <Play className="size-3.5" />
          Start session
        </Btn>
      </div>
    </aside>
  );

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 bg-background">
      {sidebar}
      <div className={cn("flex min-h-0 min-w-0 flex-1 flex-col px-6 pb-4 pt-5", mobile && "px-4 pt-3")}>
        {header}
        {list}
      </div>
      {pane}
      {toast && (
        <div
          key={toast.id}
          role="alert"
          className="fixed bottom-4 right-4 z-50 flex max-w-[min(420px,calc(100vw-32px))] items-start gap-2 rounded-[6px] border border-menu-border bg-popover px-3 py-2.5 text-[13px] leading-5 text-popover-foreground shadow-raised"
        >
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-destructive" />
          <span className="min-w-0 flex-1">{toast.text}</span>
          <button type="button" aria-label="Dismiss" onClick={() => setToast(null)} className="flex size-5 shrink-0 items-center justify-center rounded-[4px] text-faint hover:bg-accent hover:text-foreground">
            <X className="size-3.5" />
          </button>
        </div>
      )}
    </div>
  );
}
