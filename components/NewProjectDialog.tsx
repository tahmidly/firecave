"use client";

import { useEffect, useRef, useState } from "react";
import { getApi } from "@/lib/transport";
import { cn } from "@/lib/utils";
import { Icon } from "@/components/Icon";
import { Btn, Field, SHEET } from "@/components/settings-ui";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const clean = (e: unknown) => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") : String(e));
const sep = (p: string) => (p.includes("\\") ? "\\" : "/");
/** Folder name git would pick for a URL: "https://github.com/a/b.git" -> "b". */
const repoName = (url: string) =>
  (url.trim().replace(/[\\/]+$/, "").split(/[\\/:]/).pop() ?? "").replace(/\.git$/i, "");

export type NewProjectKind = "create" | "clone";

/**
 * New project: create a fresh folder (optionally a git repository) or clone a repository from a URL. A new Code
 * session then opens in it. Desktop only.
 */
export function NewProjectDialog({
  open,
  onOpenChange,
  onCreated,
  initialKind = "create",
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onCreated: (dir: string, note?: string) => void;
  initialKind?: NewProjectKind;
}) {
  const api = getApi();
  const [kind, setKind] = useState<NewProjectKind>(initialKind);
  const [name, setName] = useState("");
  const [parent, setParent] = useState("");
  const [git, setGit] = useState(true);
  const [url, setUrl] = useState("");
  /** The folder name follows the URL until the user types their own. */
  const [nameTouched, setNameTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<{ phase: string; percent?: number } | null>(null);
  const cancelled = useRef(false);

  useEffect(() => {
    if (!open) return;
    setKind(initialKind);
    setName("");
    setUrl("");
    setNameTouched(false);
    setError(null);
    setBusy(false);
    setProgress(null);
    if (!parent) api?.projectDefaultParent?.().then(setParent).catch(() => {});
  }, [open, initialKind]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open || !api?.onCloneProgress) return;
    return api.onCloneProgress((p) => setProgress(p));
  }, [open, api]);

  const editing = (fn: () => void) => {
    fn();
    setError(null);
  };

  async function browse() {
    const f = await api?.selectFolder();
    if (f) editing(() => setParent(f));
  }

  async function create() {
    if (!api?.projectCreate || busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.projectCreate({ parent, name: name.trim(), git });
      onOpenChange(false);
      onCreated(r.path, r.gitError);
    } catch (e) {
      setError(clean(e));
    } finally {
      setBusy(false);
    }
  }

  async function clone() {
    if (!api?.projectClone || busy) return;
    setBusy(true);
    setError(null);
    setProgress({ phase: "Connecting" });
    cancelled.current = false;
    try {
      const r = await api.projectClone({ url: url.trim(), parent, name: cloneName || undefined });
      onOpenChange(false);
      onCreated(r.path);
    } catch (e) {
      if (!cancelled.current) setError(clean(e));
    } finally {
      setBusy(false);
      setProgress(null);
    }
  }

  function cancel() {
    if (busy && kind === "clone") {
      cancelled.current = true;
      void api?.projectCloneCancel?.();
      return;
    }
    onOpenChange(false);
  }

  const n = name.trim();
  const cloneName = nameTouched ? n : repoName(url);
  const target = kind === "create" ? n : cloneName;
  const canClone = !!api?.projectClone;
  const ready = kind === "create" ? !!n && !!parent.trim() : !!url.trim() && !!cloneName && !!parent.trim();

  return (
    <Dialog open={open} onOpenChange={(o) => (o ? onOpenChange(o) : cancel())}>
      <DialogContent className={cn("sm:max-w-[480px]", SHEET)}>
        <form
          autoComplete="off"
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void (kind === "create" ? create() : clone());
          }}
        >
          <DialogHeader className="flex-row items-center gap-3 pr-8">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-[8px] bg-layer-2 shadow-[inset_0_0_0_0.5px_var(--border)]">
              <Icon name="workspace-new" size={18} />
            </span>
            <div className="flex min-w-0 flex-col">
              <DialogTitle>{kind === "create" ? "New project" : "Clone repository"}</DialogTitle>
              <DialogDescription className="truncate">
                {kind === "create" ? "Create a folder and start coding in it" : "Copy a Git repository to this computer and open it"}
              </DialogDescription>
            </div>
          </DialogHeader>

          {canClone && (
            <div role="tablist" aria-label="Project source" className="grid grid-cols-2 gap-0.5 rounded-[8px] bg-layer-2 p-0.5 shadow-[inset_0_0_0_0.5px_var(--border)]">
              {(["create", "clone"] as const).map((k) => (
                <button
                  key={k}
                  type="button"
                  role="tab"
                  aria-selected={kind === k}
                  disabled={busy}
                  onClick={() => editing(() => setKind(k))}
                  className={cn(
                    "h-7 rounded-[6px] text-[13px] font-medium outline-none focus-visible:outline-2 focus-visible:outline-ring disabled:opacity-60",
                    kind === k ? "bg-background text-foreground shadow-btn" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {k === "create" ? "Create" : "Clone"}
                </button>
              ))}
            </div>
          )}

          <div className="grid gap-3">
            {kind === "clone" && (
              <label className="grid gap-1.5">
                <span className="text-[13px] font-medium leading-5 text-foreground">Repository URL</span>
                <Field
                  size="form"
                  autoFocus
                  spellCheck={false}
                  disabled={busy}
                  placeholder="https://github.com/owner/repo.git"
                  value={url}
                  onChange={(e) => editing(() => setUrl(e.target.value))}
                  className="w-full font-mono"
                />
              </label>
            )}
            <label className="grid gap-1.5">
              <span className="text-[13px] font-medium leading-5 text-foreground">{kind === "create" ? "Name" : "Folder name"}</span>
              <Field
                size="form"
                autoFocus={kind === "create"}
                spellCheck={false}
                disabled={busy}
                placeholder={kind === "create" ? "my-project" : repoName(url) || "repo"}
                value={kind === "create" ? name : nameTouched ? name : repoName(url)}
                onChange={(e) =>
                  editing(() => {
                    setName(e.target.value);
                    if (kind === "clone") setNameTouched(true);
                  })
                }
                className="w-full font-mono"
              />
            </label>
            <div className="grid gap-1.5">
              <span className="text-[13px] font-medium leading-5 text-foreground">Location</span>
              <div className="flex gap-2">
                <Field
                  size="form"
                  spellCheck={false}
                  disabled={busy}
                  value={parent}
                  onChange={(e) => editing(() => setParent(e.target.value))}
                  className="min-w-0 flex-1 font-mono"
                  aria-label="Location"
                />
                <Btn type="button" variant="ghost" disabled={busy} onClick={() => void browse()} className="h-9 shrink-0">
                  Browse…
                </Btn>
              </div>
              {target && parent && (
                <span className="truncate text-[12px] leading-4 text-faint" title={`${parent}${sep(parent)}${target}`}>
                  {parent.replace(/[\\/]+$/, "")}
                  {sep(parent)}
                  <span className="text-muted-foreground">{target}</span>
                </span>
              )}
            </div>
            {kind === "create" && (
              <label className="flex min-h-9 items-center justify-between gap-3">
                <span className="flex flex-col">
                  <span className="text-[13px] font-medium leading-5 text-foreground">Initialize git repository</span>
                  <span className="text-[12px] leading-4 text-muted-foreground">Track changes from the first edit</span>
                </span>
                <Switch aria-label="Initialize git repository" checked={git} onCheckedChange={setGit} />
              </label>
            )}
            {kind === "clone" && progress && (
              <div className="grid gap-1.5" aria-live="polite">
                <div className="flex items-center justify-between text-[12px] leading-4 text-muted-foreground">
                  <span>{progress.phase}…</span>
                  {progress.percent !== undefined && <span className="tabular-nums">{progress.percent}%</span>}
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-layer-2" role="progressbar" aria-valuenow={progress.percent ?? 0} aria-valuemin={0} aria-valuemax={100}>
                  <div
                    className={cn("h-full rounded-full bg-primary transition-[width] duration-200", progress.percent === undefined && "w-1/3 animate-pulse")}
                    style={progress.percent !== undefined ? { width: `${progress.percent}%` } : undefined}
                  />
                </div>
              </div>
            )}
          </div>

          {error && <p className="text-[13px] leading-5 text-destructive">{error}</p>}
          <DialogFooter>
            <Btn type="button" variant="ghost" onClick={cancel}>
              {busy && kind === "clone" ? "Cancel clone" : "Cancel"}
            </Btn>
            <Btn type="submit" variant="primary" disabled={!ready || busy}>
              {kind === "create" ? (busy ? "Creating…" : "Create project") : busy ? "Cloning…" : "Clone"}
            </Btn>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
