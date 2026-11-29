"use client";

import { useEffect, useState } from "react";
import { getApi } from "@/lib/transport";
import { cn } from "@/lib/utils";
import { Icon } from "@/components/Icon";
import { Btn, Field, SHEET } from "@/components/settings-ui";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";

const clean = (e: unknown) => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") : String(e));
const sep = (p: string) => (p.includes("\\") ? "\\" : "/");

/** New project: a fresh folder (optionally a git repository) that a new Code session opens in. Desktop only. */
export function NewProjectDialog({ open, onOpenChange, onCreated }: { open: boolean; onOpenChange: (o: boolean) => void; onCreated: (dir: string, note?: string) => void }) {
  const api = getApi();
  const [name, setName] = useState("");
  const [parent, setParent] = useState("");
  const [git, setGit] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName("");
    setError(null);
    setBusy(false);
    if (!parent) api?.projectDefaultParent?.().then(setParent).catch(() => {});
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  async function browse() {
    const f = await api?.selectFolder();
    if (f) setParent(f);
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

  const n = name.trim();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn("sm:max-w-[460px]", SHEET)}>
        <form
          autoComplete="off"
          className="grid gap-4"
          onSubmit={(e) => {
            e.preventDefault();
            void create();
          }}
        >
          <DialogHeader className="flex-row items-center gap-3 pr-8">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-[8px] bg-layer-2 shadow-[inset_0_0_0_0.5px_var(--border)]">
              <Icon name="workspace-new" size={18} />
            </span>
            <div className="flex min-w-0 flex-col">
              <DialogTitle>New project</DialogTitle>
              <DialogDescription className="truncate">Create a folder and start coding in it</DialogDescription>
            </div>
          </DialogHeader>

          <div className="grid gap-3">
            <label className="grid gap-1.5">
              <span className="text-[13px] font-medium leading-5 text-foreground">Name</span>
              <Field size="form" autoFocus spellCheck={false} value={name} onChange={(e) => setName(e.target.value)} className="w-full" />
            </label>
            <div className="grid gap-1.5">
              <span className="text-[13px] font-medium leading-5 text-foreground">Location</span>
              <div className="flex gap-2">
                <Field size="form" spellCheck={false} value={parent} onChange={(e) => setParent(e.target.value)} className="min-w-0 flex-1 font-mono" aria-label="Location" />
                <Btn type="button" variant="ghost" onClick={() => void browse()} className="h-9 shrink-0">
                  Browse…
                </Btn>
              </div>
              {n && parent && (
                <span className="truncate text-[12px] leading-4 text-faint" title={`${parent}${sep(parent)}${n}`}>
                  {parent.replace(/[\\/]+$/, "")}
                  {sep(parent)}
                  <span className="text-muted-foreground">{n}</span>
                </span>
              )}
            </div>
            <label className="flex min-h-9 items-center justify-between gap-3">
              <span className="flex flex-col">
                <span className="text-[13px] font-medium leading-5 text-foreground">Initialize git repository</span>
                <span className="text-[12px] leading-4 text-muted-foreground">Track changes from the first edit</span>
              </span>
              <Switch aria-label="Initialize git repository" checked={git} onCheckedChange={setGit} />
            </label>
          </div>

          {error && <p className="text-[13px] leading-5 text-destructive">{error}</p>}
          <DialogFooter>
            <Btn type="button" variant="ghost" onClick={() => onOpenChange(false)}>
              Cancel
            </Btn>
            <Btn type="submit" variant="primary" disabled={!n || !parent.trim() || busy}>
              {busy ? "Creating…" : "Create project"}
            </Btn>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
