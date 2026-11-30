"use client";

import type { ReactElement } from "react";
import { FolderOpen, Globe, Plus } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

export type AddProjectKind = "browse" | "clone" | "create";

/** Orca's "Add project" menu: open an existing folder, clone a repository, or create a new project. */
export function AddProjectMenu({ trigger, onPick, align = "end" }: { trigger: ReactElement; onPick: (kind: AddProjectKind) => void; align?: "start" | "end" }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={trigger} />
      <DropdownMenuContent align={align} className="w-60">
        <DropdownMenuItem onClick={() => onPick("browse")}>
          <FolderOpen className="size-4 text-icon-muted" /> Browse folder…
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onPick("clone")}>
          <Globe className="size-4 text-icon-muted" /> Clone from URL…
        </DropdownMenuItem>
        <DropdownMenuItem onClick={() => onPick("create")}>
          <Plus className="size-4 text-icon-muted" /> Create new project…
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
