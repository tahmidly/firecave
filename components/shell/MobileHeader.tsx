"use client";

import { Moon, Sun } from "lucide-react";
import type { AppMode } from "@/shared/types";
import { Icon, type IconName } from "@/components/Icon";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { IconButton } from "@/components/shell/IconButton";
import { EmptyAvatar, ProjectAvatar } from "@/components/shell/ProjectAvatar";
import { cn } from "@/lib/utils";

export type MobilePanelKind = "files" | "changes" | "activity" | "context";

interface Props {
  title: string;
  project: string | null;
  mode: AppMode;
  /** Shown in place of the subtitle in red (e.g. "Not signed in"). */
  warning?: string | null;
  /** Claude is working on this session. */
  busy?: boolean;
  /** "12k · $0.04" readout for the menu's Context row. */
  usage?: string | null;
  /** Panels on offer (Files/Review/Terminal need a code session). */
  panels: MobilePanelKind[];
  theme: "dark" | "light";
  /** Disable mode switching and new sessions while a run is going. */
  locked?: boolean;
  onMenu: () => void;
  onNew: () => void;
  /** Omitted when Chat mode is turned off in Settings. */
  onMode?: (m: AppMode) => void;
  onPanel: (k: MobilePanelKind) => void;
  onSettings: () => void;
  onToggleTheme: () => void;
}

const PANELS: Record<MobilePanelKind, { label: string; icon: IconName }> = {
  files: { label: "Files", icon: "open-file" },
  changes: { label: "Changes", icon: "review" },
  activity: { label: "Terminal", icon: "terminal" },
  context: { label: "Context", icon: "status" },
};

/** Menu rows sized for fingers (40px). */
const row = "min-h-10 gap-3 text-[14px]";

/**
 * Phone session header (opencode's mobile session header): sessions drawer on the left, the session's title with its
 * project and mode under it, then new session and an overflow menu holding everything the desktop titlebar shows.
 */
export function MobileHeader(p: Props) {
  return (
    <header data-slot="mobile-header" className="box-content flex h-12 shrink-0 items-center gap-1 border-b border-border-muted bg-background pt-safe pr-[max(4px,env(safe-area-inset-right))] pl-[max(4px,env(safe-area-inset-left))]">
      <IconButton className="size-10" onClick={p.onMenu} aria-label="Sessions">
        <Icon name="menu" size={20} />
      </IconButton>

      <button type="button" onClick={p.onMenu} className="flex min-w-0 flex-1 flex-col items-start justify-center px-1 text-left outline-none" aria-label="Open sessions">
        <span className="flex w-full min-w-0 items-center gap-1.5">
          <span className="truncate text-[14px] leading-5 font-medium text-foreground" dir="auto">
            {p.title}
          </span>
          {p.busy && <span className="oc-activity shrink-0" aria-label="Working" />}
        </span>
        <span className={cn("flex w-full min-w-0 items-center gap-1 text-[12px] leading-4", p.warning ? "text-destructive" : "text-faint")}>
          {p.warning ? (
            <span className="truncate">{p.warning}</span>
          ) : (
            <>
              {p.project ? <ProjectAvatar name={p.project} className="size-3 text-[8px]" /> : p.mode === "code" ? <EmptyAvatar className="size-3" /> : null}
              <span className="truncate">{p.project ?? (p.mode === "code" ? "No project" : "Chat")}</span>
              {p.project && <span className="shrink-0">· {p.mode === "chat" ? "Chat" : "Code"}</span>}
            </>
          )}
        </span>
      </button>

      <IconButton className="size-10" onClick={p.onNew} disabled={p.locked} aria-label="New session">
        <Icon name="new-session" size={20} />
      </IconButton>

      <DropdownMenu>
        <DropdownMenuTrigger
          aria-label="More"
          className="inline-flex size-10 shrink-0 items-center justify-center rounded-[6px] text-icon-muted outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring active:bg-pressed data-[popup-open]:bg-pressed data-[popup-open]:text-icon"
        >
          <Icon name="outline-dots" size={20} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" sideOffset={6} className="w-64 max-w-[calc(100vw-16px)] p-1">
          {p.onMode && (
          <DropdownMenuGroup>
            <DropdownMenuLabel>Mode</DropdownMenuLabel>
            {(
              [
                ["chat", "Chat", "prompt"],
                ["code", "Code", "code"],
              ] as const
            ).map(([id, label, icon]) => (
              <DropdownMenuItem key={id} className={row} disabled={p.locked && p.mode !== id} onClick={() => p.onMode?.(id)}>
                <Icon name={icon} className="text-icon-muted" />
                <span className="flex-1">{label}</span>
                {p.mode === id && <Icon name="check" className="text-foreground" />}
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
          )}
          {p.panels.length > 0 && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuGroup>
                <DropdownMenuLabel>Panels</DropdownMenuLabel>
                {p.panels.map((k) => (
                  <DropdownMenuItem key={k} className={row} onClick={() => p.onPanel(k)}>
                    <Icon name={PANELS[k].icon} className="text-icon-muted" />
                    <span className="flex-1">{PANELS[k].label}</span>
                    {k === "context" && p.usage && <span className="text-[12px] text-faint tabular-nums">{p.usage}</span>}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
            </>
          )}
          <DropdownMenuSeparator />
          <DropdownMenuItem className={row} onClick={p.onSettings}>
            <Icon name="settings-gear" className="text-icon-muted" />
            Settings
          </DropdownMenuItem>
          <DropdownMenuItem className={row} onClick={p.onToggleTheme}>
            {p.theme === "dark" ? <Sun className="size-4 text-icon-muted" /> : <Moon className="size-4 text-icon-muted" />}
            {p.theme === "dark" ? "Light theme" : "Dark theme"}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </header>
  );
}
