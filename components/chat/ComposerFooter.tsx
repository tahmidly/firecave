"use client";

import { Folder, Monitor } from "lucide-react";
import type { GitInfo } from "@/shared/types";
import { Icon } from "@/components/Icon";
import { ProjectAvatar, folderName } from "@/components/shell/ProjectAvatar";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { BranchSwitcher } from "./BranchSwitcher";

interface Props {
  /** This computer's name */
  host?: string | null;
  cwd: string | null;
  git: GitInfo | null | undefined;
  /** Recent project folders (most recent first) */
  recent: string[];
  onPickFolder: () => void;
  onPick: (dir: string) => void;
  onNone?: () => void;
  onReveal?: (dir: string) => void;
  /** Show the folder menu (off when the composer has its own project chip). */
  folder?: boolean;
  /** Called after the branch switcher changed branch (refresh git info). */
  onBranchSwitched?: () => void;
}

const item =
  "inline-flex h-6 min-w-0 shrink items-center gap-1.5 rounded-[5px] px-1.5 text-[12px] leading-4 text-faint outline-none transition-colors";

/** The row under the composer (Orca): computer · folder/checkout · branch. The folder opens a project menu. */
export function ComposerFooter({ host, cwd, git, recent, onPickFolder, onPick, onNone, onReveal, folder = true, onBranchSwitched }: Props) {
  const repo = !!git?.isRepo;
  const checkout = repo ? `${git?.mainCheckout === false ? "Worktree" : "Main checkout"}` : null;
  const folderLabel = !cwd ? "No project" : repo ? `${cwd ? folderName(cwd) : ""} · ${checkout}` : folderName(cwd);
  const branch = repo ? (git?.detached ? "detached" : git?.branch) : null;
  const others = recent.filter((r) => r !== cwd);

  return (
    <div className="flex h-8 min-w-0 items-center gap-1.5 px-2 pt-2">
      {host && (
        <span className={item} title="This computer">
          <Monitor className="size-3.5 shrink-0" />
          <span className="truncate">{host}</span>
        </span>
      )}
      {folder && (
      <DropdownMenu>
        <DropdownMenuTrigger
          title={cwd ?? "Choose the folder the agent works in"}
          className={cn(item, "hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[popup-open]:bg-accent data-[popup-open]:text-foreground")}
        >
          <Folder className="size-3.5 shrink-0" />
          <span className="truncate">{folderLabel}</span>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" side="top" sideOffset={6} className="w-72 max-w-[calc(100vw-16px)]">
          {others.length > 0 && (
            <>
              <DropdownMenuLabel>Recent projects</DropdownMenuLabel>
              {others.map((r) => (
                <DropdownMenuItem key={r} title={r} onClick={() => onPick(r)}>
                  <ProjectAvatar name={folderName(r)} />
                  <span className="min-w-0 flex-1 truncate">{folderName(r)}</span>
                  <span className="max-w-32 truncate text-[11px] text-faint">{r}</span>
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuItem onClick={onPickFolder}>
            <Icon name="folder-add-left" /> Open folder…
          </DropdownMenuItem>
          {cwd && onReveal && (
            <DropdownMenuItem onClick={() => onReveal(cwd)}>
              <Icon name="folder" /> Reveal in Explorer
            </DropdownMenuItem>
          )}
          {cwd && onNone && (
            <DropdownMenuItem onClick={onNone}>
              <Icon name="close" /> No project
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
      )}
      {branch && cwd && <BranchSwitcher cwd={cwd} branch={git?.branch} detached={git?.detached} className={item} onSwitched={onBranchSwitched} />}
    </div>
  );
}
