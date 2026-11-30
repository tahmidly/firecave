"use client";

import { useEffect, useState } from "react";
import { FolderOpen, GitBranch, Globe, House, Plus, Users } from "lucide-react";
import type { GitInfo } from "@/shared/types";
import { getApi } from "@/lib/transport";
import { cn } from "@/lib/utils";
import { Btn, Field } from "@/components/settings-ui";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ProjectAvatar, folderName } from "@/components/shell/ProjectAvatar";
import { Icon } from "@/components/Icon";

const clean = (e: unknown) => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") : String(e));
const WORDS = ["amber", "brisk", "cedar", "delta", "ember", "flint", "grove", "harbor", "iris", "juniper", "kestrel", "lumen", "maple", "nova", "onyx", "pine", "quartz", "river", "sage", "tide"];
const suggest = () => `fc/${WORDS[Math.floor(Math.random() * WORDS.length)]}-${Math.random().toString(16).slice(2, 6)}`;
const branchFor = (base: string, i: number, n: number) => (n > 1 ? `${base}-${i + 1}` : base);

type Where = "main" | "worktree";

/**
 * New session / workspace (Orca's "+"): pick the project, then where the agent works — the main checkout or its own
 * git worktree on a new branch ("<repo>-worktrees/<branch>"). With a worktree, 1–5 agents can run in parallel, each
 * in its own worktree, without touching each other's files.
 */
export function NewWorkspaceDialog({
  dir,
  projects,
  onOpenChange,
  onCreated,
  onAddProject,
}: {
  /** null = closed; "" = let the user pick the project; a folder = that project preselected (worktree mode). */
  dir: string | null;
  /** Known project folders, most recent first. */
  projects: string[];
  onOpenChange: (open: boolean) => void;
  /** Folders to start sessions in (one per agent) and the task to start each with ("" = none). */
  onCreated: (paths: string[], task: string) => void;
  /** "New project…" / "Clone…" from the project picker (closes this dialog). */
  onAddProject?: (kind: "create" | "clone") => void;
}) {
  const api = getApi();
  const [project, setProject] = useState<string | null>(null);
  const [git, setGit] = useState<GitInfo | null>(null);
  const [where, setWhere] = useState<Where>("main");
  const [branch, setBranch] = useState("");
  const [count, setCount] = useState(1);
  const [task, setTask] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const open = dir !== null;

  useEffect(() => {
    if (!open) return;
    setProject(dir || projects[0] || null);
    setBranch(suggest());
    setCount(1);
    setTask("");
    setError(null);
    setBusy(null);
  }, [open, dir]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setGit(null);
    if (!project || !api?.gitInfo) return;
    void api.gitInfo(project).then(setGit).catch(() => setGit({ isRepo: false }));
  }, [project]); // eslint-disable-line react-hooks/exhaustive-deps

  const repo = !!git?.isRepo;
  const root = git?.mainRoot ?? project ?? "";
  // Worktrees are off for now: sessions always start in the project folder.
  const worktree = false as boolean;
  const agents = worktree ? count : 1;
  const b = branch.trim();
  const branches = Array.from({ length: agents }, (_, i) => branchFor(b, i, agents));
  const name = project ? folderName(root || project) : "";
  const choices = [...new Set([...(project ? [project] : []), ...projects])];

  async function browse() {
    const f = await api?.selectFolder?.();
    if (f) setProject(f);
  }

  async function create() {
    if (!project || busy) return;
    if (!worktree) {
      onCreated([project], task.trim());
      onOpenChange(false);
      return;
    }
    if (!api?.gitWorktreeAdd || !b) return;
    setError(null);
    const made: string[] = [];
    try {
      for (const [i, br] of branches.entries()) {
        setBusy(agents > 1 ? `Creating worktree ${i + 1} of ${agents}…` : "Creating worktree…");
        made.push(await api.gitWorktreeAdd(root, br));
      }
      onCreated(made, task.trim());
      onOpenChange(false);
    } catch (e) {
      setError(clean(e) + (made.length ? ` (${made.length} worktree${made.length === 1 ? " was" : "s were"} created and kept)` : ""));
      if (made.length) onCreated(made, task.trim());
    } finally {
      setBusy(null);
    }
  }

  const label = "text-[13px] font-medium text-foreground";
  return (
    <Dialog open={open} onOpenChange={(o) => !busy && onOpenChange(o)}>
      <DialogContent className="sm:max-w-[500px]">
        <DialogHeader>
          <DialogTitle>New session</DialogTitle>
          <DialogDescription>Choose the project and tell the agent what to do.</DialogDescription>
        </DialogHeader>

        <form
          className="flex flex-col gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
        >
          {/* Project */}
          <div className="flex flex-col gap-1.5">
            <span className={label}>Project</span>
            <DropdownMenu>
              <DropdownMenuTrigger className="flex h-9 w-full items-center gap-2 rounded-md border border-border bg-background px-2.5 text-left text-[13px] text-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring/50 data-[popup-open]:bg-accent">
                {project ? <ProjectAvatar name={name} /> : <FolderOpen className="size-4 text-muted-foreground" strokeWidth={1.75} />}
                <span className="min-w-0 flex-1 truncate">{project ? name : "Choose a project"}</span>
                {project && <span className="max-w-[45%] truncate text-[11px] text-faint">{project}</span>}
                <Icon name="chevron-down" size={14} className="shrink-0 text-icon-muted" />
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" className="w-[var(--anchor-width)] min-w-72">
                {choices.map((d) => (
                  <DropdownMenuItem key={d} title={d} onClick={() => setProject(d)}>
                    <ProjectAvatar name={folderName(d)} />
                    <span className="min-w-0 flex-1 truncate">{folderName(d)}</span>
                    <span className="max-w-40 truncate text-[11px] text-faint">{d}</span>
                  </DropdownMenuItem>
                ))}
                {choices.length > 0 && <DropdownMenuSeparator />}
                <DropdownMenuItem onClick={() => void browse()}>
                  <FolderOpen /> Browse folder…
                </DropdownMenuItem>
                {onAddProject && (
                  <>
                    <DropdownMenuItem onClick={() => onAddProject("clone")}>
                      <Globe /> Clone from URL…
                    </DropdownMenuItem>
                    <DropdownMenuItem onClick={() => onAddProject("create")}>
                      <Plus /> Create new project…
                    </DropdownMenuItem>
                  </>
                )}
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          {project && (
            <label className="flex flex-col gap-1.5">
              <span className={label}>
                Instructions <span className="font-normal text-faint">(optional)</span>
              </span>
              <textarea
                value={task}
                onChange={(e) => setTask(e.target.value)}
                rows={3}
                placeholder="What should the agent do? It starts right away (leave empty to just open the session)"
                className="min-h-[72px] resize-y rounded-md border border-border bg-background px-3 py-2 text-[13px] leading-5 text-foreground outline-none placeholder:text-faint focus-visible:ring-2 focus-visible:ring-ring/50"
              />
            </label>
          )}

          {error && <p className="text-[12px] leading-4 text-destructive">{error}</p>}

          <DialogFooter>
            <Btn type="button" variant="ghost" disabled={!!busy} onClick={() => onOpenChange(false)}>
              Cancel
            </Btn>
            <Btn type="submit" variant="primary" disabled={!project || (worktree && !b) || !!busy}>
              {busy ?? (worktree ? (agents > 1 ? `Create ${agents} workspaces` : "Create workspace") : "Start session")}
            </Btn>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
