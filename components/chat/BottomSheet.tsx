"use client";

import type { ReactNode } from "react";
import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { Icon, type IconName } from "@/components/Icon";
import { cn } from "@/lib/utils";

/** Phone menu: a full-width sheet that slides up from the bottom, with 44px rows and safe-area padding. */
export function BottomSheet({
  open,
  onOpenChange,
  title,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  children: ReactNode;
}) {
  return (
    <DialogPrimitive.Root open={open} onOpenChange={(o) => onOpenChange(o)}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Backdrop className="fixed inset-0 isolate z-50 bg-black/55 duration-150 data-open:animate-in data-open:fade-in-0 data-closed:animate-out data-closed:fade-out-0" />
        <DialogPrimitive.Popup className="fixed inset-x-0 bottom-0 z-50 flex max-h-[85dvh] flex-col overflow-hidden rounded-t-2xl border-t border-menu-border bg-popover text-popover-foreground shadow-[0_-12px_40px_rgba(0,0,0,0.18)] outline-none duration-200 data-open:animate-in data-open:slide-in-from-bottom data-closed:animate-out data-closed:slide-out-to-bottom">
          <div className="flex shrink-0 flex-col items-center px-4 pt-2">
            <span className="h-1 w-9 rounded-full bg-foreground/15" aria-hidden="true" />
            <div className="flex h-11 w-full items-center justify-between">
              <DialogPrimitive.Title className="text-[15px] font-semibold text-foreground">{title}</DialogPrimitive.Title>
              <DialogPrimitive.Close
                aria-label="Close"
                className="-me-2 flex size-10 items-center justify-center rounded-full text-faint outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Icon name="close" />
              </DialogPrimitive.Close>
            </div>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-2 pb-[max(12px,env(safe-area-inset-bottom))]">{children}</div>
        </DialogPrimitive.Popup>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/** A labelled group of rows inside a sheet. */
export function SheetSection({ label, aside, children }: { label: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <div className="flex flex-col py-1" role="group" aria-label={label}>
      <div className="flex h-8 items-center justify-between px-3 text-[12px] font-[530] uppercase tracking-[0.04em] text-faint">
        <span>{label}</span>
        {aside}
      </div>
      {children}
    </div>
  );
}

/** One 44px sheet row: optional icon, title + hint, and a check when selected. */
export function SheetOption({
  label,
  hint,
  icon,
  selected,
  disabled,
  trailing,
  onSelect,
}: {
  label: ReactNode;
  hint?: ReactNode;
  icon?: IconName;
  selected?: boolean;
  disabled?: boolean;
  trailing?: ReactNode;
  onSelect: () => void;
}) {
  return (
    <button
      type="button"
      role={selected === undefined ? undefined : "menuitemradio"}
      aria-checked={selected}
      disabled={disabled}
      onClick={onSelect}
      className={cn(
        "flex min-h-11 w-full min-w-0 items-center gap-3 rounded-[8px] px-3 py-1.5 text-left text-[15px] leading-5 outline-none transition-colors active:bg-accent focus-visible:bg-accent disabled:opacity-50",
        selected && "bg-accent/60",
      )}
    >
      {icon && <Icon name={icon} className="shrink-0 text-faint" />}
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-foreground">{label}</span>
        {hint && <span className="truncate text-[13px] text-faint">{hint}</span>}
      </span>
      {trailing}
      {selected && <Icon name="check" className="shrink-0 text-foreground" />}
    </button>
  );
}
