"use client";

import { useEffect, useRef, useState } from "react";
import type { Conversation } from "@/shared/types";
import { Icon } from "@/components/Icon";
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu";
import { ContextMenu } from "@/components/shell/ContextMenu";
import { Hint } from "@/components/shell/Hint";
import { IconButton } from "@/components/shell/IconButton";
import { EmptyAvatar, ProjectAvatar, folderName } from "@/components/shell/ProjectAvatar";
import { cn } from "@/lib/utils";

interface Props {
  tabs: Conversation[];
  activeId: string | null;
  busyIds: string[];
  onSelect: (id: string) => void;
  onClose: (id: string) => void;
  /** Close several tabs at once, keeping `keep` open (context menu: close others / to the right). */
  onCloseTabs?: (ids: string[], keep: string) => void;
  onNew: () => void;
  onToggleSidebar: () => void;
  /** Whether the session sidebar is showing (draws the toggle as pressed). */
  sidebarOpen?: boolean;
  onSearch: () => void;
  onSettings: () => void;
  /** Leave room on the right for the native window buttons (desktop app only). */
  nativeControls: boolean;
  /** Desktop OS, to leave room for the native window controls on the right side */
  platform?: string;
  mode: "chat" | "code";
  /** Omitted when Chat mode is turned off in Settings: no Chat / Code switch. */
  onMode?: (m: "chat" | "code") => void;
}

/**
 * opencode's titlebar (horizontal tabs layout): sidebar toggle, search and settings, the Chat / Code switch, one tab per
 * open session, then "+". The empty space doubles as the window drag area.
 */
export function TitleBar(p: Props) {
  const scroller = useRef<HTMLDivElement>(null);
  const [fade, setFade] = useState({ left: false, right: false });

  // Feather the strip's edges while tabs overflow, like opencode.
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    const update = () => setFade({ left: el.scrollLeft > 0, right: el.scrollWidth - el.clientWidth - el.scrollLeft > 1 });
    update();
    el.addEventListener("scroll", update, { passive: true });
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => {
      el.removeEventListener("scroll", update);
      ro.disconnect();
    };
  }, [p.tabs.length]);

  // Keep the active tab in view.
  useEffect(() => {
    scroller.current?.querySelector<HTMLElement>("[data-active=true]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [p.activeId]);

  return (
    <header
      data-slot="titlebar"
      // opencode: 44px tall (the native caption buttons' height, which Windows reports and which changes with zoom and DPI),
      // and on Windows the row ends where the caption buttons start.
      style={
        p.nativeControls && p.platform !== "darwin"
          ? {
              height: "env(titlebar-area-height, 44px)",
              width: "env(titlebar-area-width, calc(100vw - 138px))",
              maxWidth: "env(titlebar-area-width, calc(100vw - 138px))",
              marginRight: "auto",
            }
          : undefined
      }
      className={cn(
        "relative flex h-11 shrink-0 select-none items-center gap-1.5 overflow-hidden bg-deep pr-3 [-webkit-app-region:drag]",
        !p.nativeControls ? "pl-2" : p.platform === "darwin" ? "pl-[84px]" : "pl-3.5",
      )}
    >
      <div className="-mr-0.5 flex shrink-0 items-center gap-0.5">
        <Hint label={p.sidebarOpen ? "Hide sidebar" : "Show sidebar"}>
          <IconButton className="w-9" onClick={p.onToggleSidebar} aria-label="Toggle sidebar" aria-pressed={p.sidebarOpen}>
            <Icon name={p.sidebarOpen ? "sidebar-active" : "sidebar"} />
          </IconButton>
        </Hint>
        <Hint label="Search sessions">
          <IconButton className="w-9" onClick={p.onSearch} aria-label="Search sessions">
            <Icon name="magnifying-glass" />
          </IconButton>
        </Hint>
        <Hint label="Settings">
          <IconButton className="w-9" onClick={p.onSettings} aria-label="Settings">
            <Icon name="settings-gear" />
          </IconButton>
        </Hint>
      </div>

      {/* Chat / Code as a segmented switch (only when Chat mode is enabled in Settings). */}
      {p.onMode && (<>
      <div role="tablist" aria-label="Mode" className="flex shrink-0 items-center gap-0.5 rounded-[8px] bg-layer-2 p-0.5 [-webkit-app-region:no-drag]">
        {(
          [
            ["chat", "Chat", "prompt"],
            ["code", "Code", "code"],
          ] as const
        ).map(([id, label, icon]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={p.mode === id}
            onClick={() => p.onMode?.(id)}
            className={cn(
              "flex h-6 items-center gap-1.5 rounded-[6px] px-2 text-[13px] font-medium outline-none transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
              p.mode === id ? "bg-background text-foreground shadow-btn dark:bg-layer-3" : "text-faint hover:text-foreground",
            )}
          >
            <Icon name={icon} size={14} />
            {label}
          </button>
        ))}
      </div>
      <div className="h-4 w-px shrink-0 bg-border-muted" />
      </>)}

      <div className="relative min-w-0">
        <div ref={scroller} role="tablist" aria-label="Open sessions" className="no-scrollbar flex min-w-0 items-center gap-1.5 overflow-x-auto [-webkit-app-region:no-drag]">
          {p.tabs.map((c, i) => {
            const active = c.id === p.activeId;
            const busy = p.busyIds.includes(c.id);
            const project = c.cwd ? folderName(c.cwd) : "";
            // Subagent tabs ("sub:…") and agent sessions keep their own name even without messages.
            const title = c.messages.length === 0 && !c.agent && !c.id.startsWith("sub:") ? "New session" : c.title;
            const others = p.tabs.filter((t) => t.id !== c.id).map((t) => t.id);
            const after = p.tabs.slice(i + 1).map((t) => t.id);
            return (
              <ContextMenu
                key={c.id}
                className="oc-tab-slot relative flex w-56 min-w-7 max-w-56 shrink"
                menu={
                  <>
                    <DropdownMenuItem onClick={() => p.onClose(c.id)}>Close tab</DropdownMenuItem>
                    <DropdownMenuItem disabled={!p.onCloseTabs || others.length === 0} onClick={() => p.onCloseTabs?.(others, c.id)}>
                      Close other tabs
                    </DropdownMenuItem>
                    <DropdownMenuItem disabled={!p.onCloseTabs || after.length === 0} onClick={() => p.onCloseTabs?.(after, c.id)}>
                      Close tabs to the right
                    </DropdownMenuItem>
                    {c.cwd && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem onClick={() => void navigator.clipboard?.writeText(c.cwd ?? "")}>Copy path</DropdownMenuItem>
                      </>
                    )}
                  </>
                }
              >
                <div
                  role="tab"
                  aria-selected={active}
                  data-active={active}
                  data-state={active ? "pressed" : undefined}
                  tabIndex={0}
                  title={c.cwd ? `${project} · ${title}` : title}
                  onMouseDown={(e) => {
                    // opencode switches on press, not release.
                    if (e.button === 0) p.onSelect(c.id);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      p.onSelect(c.id);
                    }
                  }}
                  onAuxClick={(e) => {
                    if (e.button !== 1) return;
                    e.preventDefault();
                    p.onClose(c.id);
                  }}
                  className={cn(
                    "oc-row oc-tab group relative flex h-7 w-full min-w-0 items-center gap-1.5 overflow-hidden rounded-[6px] px-1.5 text-[13px] font-medium whitespace-nowrap outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
                    active ? "text-foreground" : "text-faint",
                  )}
                >
                  {project ? <ProjectAvatar name={project} /> : <EmptyAvatar />}
                  <span className="min-w-0 flex-1 overflow-hidden pr-5 leading-4 text-clip [mask-image:linear-gradient(to_right,black_calc(100%-16px),transparent)]">{title}</span>
                  {busy && (
                    <span className="pointer-events-none absolute inset-y-0 right-1 my-auto flex size-5 items-center justify-center group-hover:opacity-0">
                      <span className="oc-activity" />
                    </span>
                  )}
                  <IconButton
                    size="small"
                    aria-label="Close tab"
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      p.onClose(c.id);
                    }}
                    className="absolute inset-y-0 right-1 my-auto opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
                  >
                    <Icon name="close" size={14} />
                  </IconButton>
                </div>
              </ContextMenu>
            );
          })}
        </div>
        {fade.left && <div className="pointer-events-none absolute inset-y-0 left-0 z-10 w-6 bg-[linear-gradient(to_right,var(--deep),transparent)]" />}
        {fade.right && <div className="pointer-events-none absolute inset-y-0 right-0 z-10 w-6 bg-[linear-gradient(to_left,var(--deep),transparent)]" />}
      </div>
      <Hint label="New session">
        <IconButton onClick={p.onNew} aria-label="New session">
          <Icon name="plus" />
        </IconButton>
      </Hint>
    </header>
  );
}
