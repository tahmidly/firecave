"use client";

import { ContextMenu as ContextMenuPrimitive } from "@base-ui/react/context-menu";
import { cn } from "@/lib/utils";

/**
 * Right-click menu in opencode's menu style. Use DropdownMenuItem / DropdownMenuSeparator from
 * components/ui/dropdown-menu inside it: they are the same Base UI menu parts.
 */
export function ContextMenu({ menu, children, className }: { menu: React.ReactNode; children: React.ReactNode; className?: string }) {
  return (
    <ContextMenuPrimitive.Root>
      <ContextMenuPrimitive.Trigger className={cn("contents", className)}>{children}</ContextMenuPrimitive.Trigger>
      <ContextMenuPrimitive.Portal>
        <ContextMenuPrimitive.Positioner className="isolate z-50 outline-none">
          <ContextMenuPrimitive.Popup className="z-50 max-h-(--available-height) min-w-44 origin-(--transform-origin) overflow-y-auto rounded-[6px] bg-popover p-0.5 text-popover-foreground shadow-floating outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95">
            {menu}
          </ContextMenuPrimitive.Popup>
        </ContextMenuPrimitive.Positioner>
      </ContextMenuPrimitive.Portal>
    </ContextMenuPrimitive.Root>
  );
}
