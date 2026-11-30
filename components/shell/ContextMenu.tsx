"use client";

import { ContextMenu as ContextMenuPrimitive } from "@base-ui/react/context-menu";
import { cn } from "@/lib/utils";

/**
 * Right-click menu in opencode's menu style. Use DropdownMenuItem / DropdownMenuSeparator from
 * components/ui/dropdown-menu inside it: they are the same Base UI menu parts.
 */
export function ContextMenu({ menu, children, className }: { menu: React.ReactNode; children: React.ReactNode; className?: string }) {
  if (!menu) return <>{children}</>;
  return (
    <ContextMenuPrimitive.Root>
      <ContextMenuPrimitive.Trigger className={cn("contents", className)}>{children}</ContextMenuPrimitive.Trigger>
      <ContextMenuPrimitive.Portal>
        <ContextMenuPrimitive.Positioner className="isolate z-50 outline-none">
          <ContextMenuPrimitive.Popup className="z-50 max-h-(--available-height) w-max max-w-[min(360px,calc(100vw-16px))] min-w-44 origin-(--transform-origin) overflow-y-auto rounded-[12px] border border-menu-border bg-popover p-[6px] text-popover-foreground shadow-[0_1px_2px_rgba(0,0,0,0.04),0_8px_24px_rgba(0,0,0,0.08)] dark:shadow-[0_12px_32px_rgba(0,0,0,0.45)] outline-none data-open:animate-in data-open:fade-in-0 data-open:zoom-in-95 data-closed:animate-out data-closed:fade-out-0 data-closed:zoom-out-95">
            {menu}
          </ContextMenuPrimitive.Popup>
        </ContextMenuPrimitive.Positioner>
      </ContextMenuPrimitive.Portal>
    </ContextMenuPrimitive.Root>
  );
}
