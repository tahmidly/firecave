"use client";

import { Globe } from "lucide-react";

import { useEffect, useMemo, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { DropdownMenu, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Btn, IconBtn, MenuSurface, Segmented } from "@/components/settings-ui";
import { ProjectAvatar, folderName } from "@/components/shell/ProjectAvatar";
import { cn } from "@/lib/utils";
import { ContextMenu } from "@/components/shell/ContextMenu";

export interface ProjectSummary {
  dir: string;
  count: number;
  last: number;
  running: boolean;
}

interface Props {
  /** Most recent first */
  projects: ProjectSummary[];
  /** Start a new session in that project */
  onOpen: (dir: string) => void;
  /** Desktop only: "New project" primary button */
  onNewProject?: () => void;
  onCloneProject?: () => void;
  /** Desktop only: "Open folder" secondary button */
  onOpenFolder?: () => void;
  /** Desktop only: "Open in Explorer/Finder" menu item */
  onReveal?: (dir: string) => void;
  /** Remove the project (and its sessions) from Firecave; files on disk are untouched. */
  onRemove?: (dir: string) => void;
  /** Close the page (Escape too) */
  onBack: () => void;
  /** Phone layout: single column, 40px touch targets, back button in the header */
  mobile?: boolean;
}

type Sort = "recent" | "name";

/** "just now" / "5m ago" / "3h ago" / "2d ago", then a short date. */
function relativeTime(ts: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 60) return "just now";
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.floor(h / 24);
  if (d < 7) return `${d}d ago`;
  const date = new Date(ts);
  const sameYear = date.getFullYear() === new Date(now).getFullYear();
  return date.toLocaleDateString(undefined, sameYear ? { month: "short", day: "numeric" } : { month: "short", day: "numeric", year: "numeric" });
}

const isMac = () => typeof navigator !== "undefined" && /Mac/.test(navigator.platform);

function Actions({ onNewProject, onCloneProject, onOpenFolder, mobile }: Pick<Props, "onNewProject" | "onCloneProject" | "onOpenFolder" | "mobile">) {
  if (!onNewProject && !onOpenFolder && !onCloneProject) return null;
  return (
    <>
      {onOpenFolder && (
        <Btn variant="ghost" onClick={onOpenFolder} className={cn(mobile && "h-10")}>
          <Icon name="folder-add-left" className="text-muted-foreground" />
          Open folder
        </Btn>
      )}
      {onCloneProject && (
        <Btn variant="ghost" onClick={onCloneProject} className={cn(mobile && "h-10")}>
          <Globe className="size-4 text-muted-foreground" />
          Clone repo
        </Btn>
      )}
      {onNewProject && (
        <Btn variant="primary" onClick={onNewProject} className={cn(mobile && "h-10")}>
          <Icon name="workspace-new" />
          New project
        </Btn>
      )}
    </>
  );
}

function ProjectCard({ p, onOpen, onReveal, onRemove, mobile }: { p: ProjectSummary; onOpen: (dir: string) => void; onReveal?: (dir: string) => void; onRemove?: (dir: string) => void; mobile?: boolean }) {
  const name = folderName(p.dir);
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(p.dir);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable */
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`New session in ${name}`}
      title={p.dir}
      onClick={() => onOpen(p.dir)}
      onKeyDown={(e) => {
        if (e.target !== e.currentTarget) return;
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          onOpen(p.dir);
        }
      }}
      className={cn(
        "oc-row group/card relative flex min-w-0 cursor-default flex-col gap-3 rounded-[10px] p-4 outline-none transition-shadow [--row-base:var(--layer-1)]",
        "shadow-[inset_0_0_0_0.5px_var(--border)] focus-visible:ring-2 focus-visible:ring-ring",
        mobile && "p-3.5",
      )}
    >
      <div className="flex min-w-0 items-start gap-2.5">
        <ProjectAvatar name={name} className="mt-0.5 size-5 rounded-[5px] text-[12px]" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="truncate text-[14px] font-semibold leading-6 text-foreground">{name}</span>
          <span dir="rtl" className="truncate text-left text-[12px] leading-4 text-faint">
            <bdi>{p.dir}</bdi>
          </span>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger
            aria-label={`${name} actions`}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            className={cn(
              "-mr-1.5 -mt-1 flex size-7 shrink-0 items-center justify-center rounded-[6px] text-faint outline-none transition-[opacity,color,background-color] hover:bg-accent hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring data-[popup-open]:bg-accent data-[popup-open]:text-foreground data-[popup-open]:opacity-100",
              mobile ? "-mr-2 -mt-2 size-10" : "opacity-0 group-hover/card:opacity-100 group-focus-within/card:opacity-100 [@media(hover:none)]:opacity-100",
            )}
          >
            <Icon name="outline-dots" />
          </DropdownMenuTrigger>
          <MenuSurface className="min-w-48">
            <DropdownMenuItem className={cn(mobile && "min-h-10")} onClick={(e) => { e.stopPropagation(); onOpen(p.dir); }}>
              <Icon name="new-session" className="text-muted-foreground" />
              New session
            </DropdownMenuItem>
            {onReveal && (
              <DropdownMenuItem className={cn(mobile && "min-h-10")} onClick={(e) => { e.stopPropagation(); onReveal(p.dir); }}>
                <Icon name="folder" className="text-muted-foreground" />
                {isMac() ? "Open in Finder" : "Open in Explorer"}
              </DropdownMenuItem>
            )}
            <DropdownMenuSeparator />
            <DropdownMenuItem className={cn(mobile && "min-h-10")} onClick={(e) => { e.stopPropagation(); void copy(); }}>
              <Icon name="copy" className="text-muted-foreground" />
              Copy path
            </DropdownMenuItem>
            {onRemove && (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuItem variant="destructive" className={cn(mobile && "min-h-10")} onClick={(e) => { e.stopPropagation(); onRemove(p.dir); }}>
                  <Icon name="trash" />
                  Remove project…
                </DropdownMenuItem>
              </>
            )}
          </MenuSurface>
        </DropdownMenu>
      </div>
      <div className="flex min-w-0 items-center gap-2 text-[12px] leading-4 text-muted-foreground">
        <span className="min-w-0 truncate">
          {p.count} {p.count === 1 ? "session" : "sessions"} · Updated {relativeTime(p.last)}
        </span>
        {p.running && <span className="oc-activity ml-auto shrink-0" role="status" aria-label="Running" />}
        {copied && <span className={cn("shrink-0 text-faint", !p.running && "ml-auto")}>Copied</span>}
      </div>
    </div>
  );
}

/**
 * Projects page (claude.ai's Projects grid in opencode dress): header with actions, a search field and Recent / Name
 * sort, then a grid of project cards. Clicking a card starts a new session in that project. Escape closes the page.
 */
export function ProjectsPage({ projects, onOpen, onNewProject, onCloneProject, onOpenFolder, onReveal, onRemove, onBack, mobile }: Props) {
  const [query, setQuery] = useState("");
  const [sort, setSort] = useState<Sort>("recent");
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    root.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      const t = e.target as HTMLElement | null;
      if (t?.closest?.("[role=menu],[role=dialog]")) return;
      onBack();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onBack]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q ? projects.filter((p) => folderName(p.dir).toLowerCase().includes(q) || p.dir.toLowerCase().includes(q)) : projects.slice();
    if (sort === "name") list.sort((a, b) => folderName(a.dir).localeCompare(folderName(b.dir), undefined, { sensitivity: "base" }));
    return list;
  }, [projects, query, sort]);

  const hasActions = !!(onNewProject || onOpenFolder);

  return (
    <div ref={root} tabIndex={-1} className="flex min-h-0 min-w-0 flex-1 flex-col overflow-y-auto bg-background outline-none">
      {/* Full width and full height: the title sits at the left, an empty page centres its message. */}
      <div className={cn("flex min-h-full w-full flex-1 flex-col px-6 pb-10 pt-5", mobile && "px-4 pb-[calc(48px+env(safe-area-inset-bottom))] pt-3")}>
        {/* Header */}
        <div className="flex min-w-0 items-center gap-2">
          {mobile ? (
            <IconBtn label="Back" onClick={onBack} className="-ml-2 size-10 max-md:size-10 text-muted-foreground">
              <Icon name="arrow-left" />
            </IconBtn>
          ) : (
            <IconBtn label="Close projects" onClick={onBack} className="-ml-1.5">
              <Icon name="arrow-left" />
            </IconBtn>
          )}
          <h1 className={cn("min-w-0 flex-1 truncate font-semibold text-foreground", mobile ? "text-[17px] leading-6" : "text-[20px] leading-7")}>Projects</h1>
          {!mobile && projects.length > 0 && (
            <div className="flex shrink-0 items-center gap-2">
              <Actions onNewProject={onNewProject} onCloneProject={onCloneProject} onOpenFolder={onOpenFolder} />
            </div>
          )}
        </div>

        {projects.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 pb-16 text-center">
            <span className="flex size-12 items-center justify-center rounded-[10px] bg-layer-1 text-muted-foreground shadow-[inset_0_0_0_0.5px_var(--border)]">
              <Icon name="folder" size={22} />
            </span>
            <div className="flex flex-col gap-1">
              <h2 className="text-[15px] font-semibold leading-6 text-foreground">No projects yet</h2>
              <p className="max-w-[320px] text-[13px] leading-5 text-muted-foreground">Create a project or open a folder to start coding in it.</p>
            </div>
            {hasActions && (
              <div className="mt-2 flex flex-wrap items-center justify-center gap-2">
                <Actions onNewProject={onNewProject} onCloneProject={onCloneProject} onOpenFolder={onOpenFolder} mobile={mobile} />
              </div>
            )}
          </div>
        ) : (
          <>
            {mobile && hasActions && (
              <div className="mt-3 flex items-center gap-2 [&>button]:flex-1">
                <Actions onNewProject={onNewProject} onCloneProject={onCloneProject} onOpenFolder={onOpenFolder} mobile />
              </div>
            )}

            {/* Toolbar: search + sort */}
            <div className={cn("mt-6 flex items-center gap-2", mobile && "mt-4")}>
              <div
                className={cn(
                  "flex h-8 min-w-0 flex-1 items-center rounded-[6px] bg-background text-[13px] shadow-btn focus-within:shadow-[0_0_0_1px_var(--ring)]",
                  mobile && "h-10 rounded-[8px]",
                )}
              >
                <span className="flex shrink-0 items-center pl-2.5 pr-0.5 text-faint">
                  <Icon name="magnifying-glass" />
                </span>
                <input
                  type="search"
                  value={query}
                  spellCheck={false}
                  autoComplete="off"
                  aria-label="Search projects"
                  placeholder="Search projects..."
                  onChange={(e) => setQuery(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Escape" && query) {
                      e.stopPropagation();
                      e.nativeEvent.stopImmediatePropagation();
                      setQuery("");
                    }
                  }}
                  className="touch-input h-full min-w-0 flex-1 bg-transparent px-1.5 text-foreground outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
                />
              </div>
              <div role="group" aria-label="Sort projects" className={cn("shrink-0", mobile && "[&>div]:h-10 [&_button]:h-9")}>
                <Segmented<Sort>
                  value={sort}
                  onChange={setSort}
                  options={[
                    { id: "recent", label: "Recent" },
                    { id: "name", label: "Name" },
                  ]}
                />
              </div>
            </div>

            {shown.length === 0 ? (
              <div className="flex flex-col items-center gap-1 py-16 text-center">
                <span className="text-[13px] font-medium leading-5 text-foreground">No projects match &ldquo;{query.trim()}&rdquo;</span>
                <button
                  type="button"
                  onClick={() => setQuery("")}
                  className="rounded-[4px] text-[13px] leading-5 text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  Clear search
                </button>
              </div>
            ) : (
              <div className={cn("mt-4 grid gap-3", mobile ? "grid-cols-1" : "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3")}>
                {shown.map((p) => (
                  <ContextMenu
                    key={p.dir}
                    menu={
                      <>
                        <DropdownMenuItem onClick={() => onOpen(p.dir)}>
                          <Icon name="new-session" className="text-muted-foreground" /> New session
                        </DropdownMenuItem>
                        {onReveal && (
                          <DropdownMenuItem onClick={() => onReveal(p.dir)}>
                            <Icon name="folder" className="text-muted-foreground" /> {isMac() ? "Open in Finder" : "Open in Explorer"}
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
                    <ProjectCard p={p} onOpen={onOpen} onReveal={onReveal} onRemove={onRemove} mobile={mobile} />
                  </ContextMenu>
                ))}
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
