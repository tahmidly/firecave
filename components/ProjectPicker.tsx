"use client";

import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Icon } from "@/components/Icon";
import { EmptyAvatar, ProjectAvatar, folderName } from "@/components/shell/ProjectAvatar";
import { cn } from "@/lib/utils";

interface Props {
  cwd: string | null;
  /** Folders used before, most recent first */
  recent: string[];
  onPick: (dir: string) => void;
  onBrowse: () => void;
  onNone: () => void;
  /** Phone layout: 40px trigger and menu rows. */
  mobile?: boolean;
}

const base = folderName;

/** opencode-style project row under the composer: "[D] Desktop ⌄" on the left, the full path on the right. */
export function ProjectPicker({ cwd, recent, onPick, onBrowse, onNone, mobile = false, inline = false }: Props & { inline?: boolean }) {
  const name = cwd ? base(cwd) : "No project";
  const item = mobile ? "min-h-10 text-[14px]" : undefined;
  const menu = (
      <DropdownMenu>
        <DropdownMenuTrigger
          title={cwd ?? "Choose the folder Claude works in"}
          className={cn(
            inline
              ? // A composer toolbar chip: 28px, 13px, muted until hovered (like the model and effort chips).
                "inline-flex h-7 min-w-0 max-w-[200px] shrink-0 items-center gap-1.5 rounded-[6px] px-2 text-[13px] font-[440] text-muted-foreground hover:bg-accent hover:text-foreground data-[popup-open]:bg-accent data-[popup-open]:text-foreground"
              : cn(mobile ? "h-10 text-[14px]" : "h-7", "oc-row -ml-1.5 flex min-w-0 items-center gap-1.5 rounded-[6px] px-1.5 font-medium text-foreground"),
            "outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring",
          )}
        >
          {cwd ? <ProjectAvatar name={name} /> : <EmptyAvatar />}
          <span className="truncate">{name}</span>
          <Icon name="chevron-down" className="shrink-0 text-icon-muted" />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" side={inline ? "top" : undefined} sideOffset={inline ? 8 : undefined} className="w-72 max-w-[calc(100vw-16px)]">
          {recent.length > 0 && (
            <DropdownMenuGroup>
              <DropdownMenuLabel>Recent projects</DropdownMenuLabel>
              {recent.map((r) => (
                <DropdownMenuItem key={r} className={item} onClick={() => onPick(r)}>
                  <ProjectAvatar name={base(r)} />
                  <span className="min-w-0 flex-1 truncate">{base(r)}</span>
                  <span className="max-w-32 truncate text-[11px] text-muted-foreground">{r}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          )}
          {recent.length > 0 && <DropdownMenuSeparator />}
          <DropdownMenuItem className={item} onClick={onBrowse}>
            <Icon name="folder-add-left" /> Open folder…
          </DropdownMenuItem>
          {cwd && (
            <DropdownMenuItem className={item} onClick={onNone}>
              <Icon name="close" /> No project
            </DropdownMenuItem>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
  );
  if (inline) return menu;
  return <div className={cn("flex items-center justify-between gap-4 px-3 pt-2 text-[13px] leading-4", mobile && "gap-3 pt-1")}>{menu}</div>;
}
