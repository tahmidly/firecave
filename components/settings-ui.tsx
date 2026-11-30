"use client";

import { useState } from "react";
import { Icon } from "@/components/Icon";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useIsMobile } from "@/lib/use-mobile";
import { cn } from "@/lib/utils";

/*
 * Settings primitives modelled on opencode's settings surface (packages/app/src/settings/settings.css):
 * a sticky page header with a fade, 32px-spaced sections, 13px/530 section titles, and lists on a hairline-ringed
 * layer-1 card whose rows are separated by 0.5px rules.
 *
 * Phones (below md / 768px, the useIsMobile breakpoint): rows drop their control under the text when it doesn't fit,
 * buttons and fields grow to 36px with 44px hit areas, selects open as bottom sheets and dialogs dock to the bottom
 * edge (SHEET). Nothing here changes from md up.
 */

/** Bigger switches (32×20) with a 44px hit area; applied by the phone settings screen and by SHEET. */
export const TOUCH_SWITCHES = cn(
  "[&_[data-slot=switch]]:h-5 [&_[data-slot=switch]]:w-8",
  "[&_[data-slot=switch]]:before:absolute [&_[data-slot=switch]]:before:-inset-x-2.5 [&_[data-slot=switch]]:before:-inset-y-3 [&_[data-slot=switch]]:before:content-['']",
  "[&_[data-slot=switch-thumb]]:size-4 [&_[data-slot=switch-thumb][data-checked]]:translate-x-3",
);

/**
 * Turns a centred ui/dialog DialogContent into a bottom sheet on phones: full width, docked to the bottom above the
 * safe-area inset, rounded top corners, scrolling when taller than the screen. No effect from md (768px) up.
 */
export const SHEET = cn(
  "max-md:top-auto! max-md:bottom-0! max-md:left-0! max-md:w-full! max-md:max-w-none! max-md:translate-x-0! max-md:translate-y-0!",
  "max-md:max-h-[calc(100dvh-48px)] max-md:overflow-y-auto max-md:rounded-b-none! max-md:rounded-t-[16px]! max-md:pb-[calc(16px+env(safe-area-inset-bottom))]",
  "max-md:data-open:zoom-in-100 max-md:data-open:slide-in-from-bottom-8 max-md:data-closed:zoom-out-100 max-md:data-closed:slide-out-to-bottom-8",
  "max-md:[&_[data-slot=switch]]:h-5 max-md:[&_[data-slot=switch]]:w-8",
  "max-md:[&_[data-slot=switch]]:before:absolute max-md:[&_[data-slot=switch]]:before:-inset-x-2.5 max-md:[&_[data-slot=switch]]:before:-inset-y-3 max-md:[&_[data-slot=switch]]:before:content-['']",
  "max-md:[&_[data-slot=switch-thumb]]:size-4 max-md:[&_[data-slot=switch-thumb][data-checked]]:translate-x-3",
);

/** Extends a control's hit area to 44px tall on phones without changing its visible size. */
const HIT = "max-md:relative max-md:before:absolute max-md:before:inset-x-0 max-md:before:-inset-y-1 max-md:before:content-['']";

/** Sticky page header: 15px semibold title, muted description, optional actions on the right and an extra row below. */
export function SettingsHeader({
  title,
  description,
  actions,
  children,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  actions?: React.ReactNode;
  children?: React.ReactNode;
}) {
  return (
    <div
      className={cn(
        "sticky top-12 z-10 bg-background px-4 pt-6 @min-[800px]:top-0 @min-[800px]:px-0 @min-[800px]:pt-12",
        // Phones: the page bar already names the page, so the title is visually hidden, and a header without a
        // toolbar scrolls away with the page instead of holding screen height.
        "max-md:pt-4",
        !children && "max-md:relative max-md:top-0 max-md:z-0",
        !description && !actions && !children && "max-md:pt-0",
      )}
    >
      <div className="flex w-full items-center justify-between gap-4">
        <div className="flex min-w-0 flex-col gap-1">
          <h2 className="text-[15px] font-semibold leading-6 text-foreground max-md:sr-only">{title}</h2>
          {description && <span className="text-[13px] leading-5 text-muted-foreground">{description}</span>}
        </div>
        {actions && <div className="flex h-6 shrink-0 items-center gap-2 self-start max-md:-my-1.5 max-md:h-auto">{actions}</div>}
      </div>
      {/* pb keeps the controls' bottom edge (shadow ring) clear of the fade below. */}
      {children && <div className="mt-4 pb-3 max-md:mt-3">{children}</div>}
      {/* 24px fade under the header so scrolled content slides beneath it. */}
      <div aria-hidden className={cn("pointer-events-none absolute inset-x-0 top-full h-6 bg-linear-to-b from-background to-transparent", !children && "max-md:hidden")} />
    </div>
  );
}

/** Page body: sections stacked 32px apart. */
export function SettingsBody({ children, sectioned, className }: { children: React.ReactNode; sectioned?: boolean; className?: string }) {
  return (
    <div
      className={cn(
        "flex w-full flex-col gap-8 px-4 pb-20 @min-[800px]:px-0",
        sectioned ? "pt-8" : "pt-6",
        "max-md:gap-7 max-md:pb-[calc(48px+env(safe-area-inset-bottom))] max-md:pt-5",
        className,
      )}
    >
      {children}
    </div>
  );
}

/** A titled group of settings. */
export function Section({ title, action, children, className, searchId }: { title?: React.ReactNode; action?: React.ReactNode; children: React.ReactNode; className?: string; searchId?: string }) {
  return (
    <section data-search-id={searchId} className={cn("flex min-w-0 flex-col gap-4", className)}>
      {(title || action) && (
        <div className="flex min-h-5 items-center justify-between gap-4">
          {title && <h3 className="min-w-0 text-[13px] font-medium leading-5 text-foreground">{title}</h3>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

/** The rounded list that holds rows. `catalog` tightens rows like opencode's provider and extension lists. */
export function List({ children, variant, className }: { children: React.ReactNode; variant?: "catalog"; className?: string }) {
  return (
    <div
      data-variant={variant}
      className={cn(
        "group/list min-w-0 rounded-[8px] bg-layer-1 shadow-[inset_0_0_0_0.5px_var(--border)]",
        variant === "catalog" ? "px-4" : "px-5 max-md:px-4",
        className,
      )}
    >
      {children}
    </div>
  );
}

/**
 * opencode settings row: title and description on the left, control on the right, a hairline between rows.
 * On phones the control stays beside the text while the text keeps ~200px (switches, short values); wider controls
 * (selects, button pairs, fields) drop below it, right-aligned, and fields stretch to the full width.
 */
export function Row({
  title,
  description,
  children,
  className,
  align,
  searchId,
}: {
  title: React.ReactNode;
  description?: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
  align?: "start";
  /** Lets settings search scroll to and flash this row. */
  searchId?: string;
}) {
  return (
    <div
      data-search-id={searchId}
      className={cn(
        "relative isolate flex flex-wrap items-center gap-4 border-b-[0.5px] border-border py-5 last:border-b-0 group-data-[variant=catalog]/list:py-4 md:flex-nowrap",
        "max-md:gap-y-3 max-md:py-4",
        align === "start" && "items-start",
        className,
      )}
    >
      <span aria-hidden data-slot="flash" className="pointer-events-none absolute inset-y-0 -inset-x-5 -z-10 rounded-[6px] bg-layer-2 opacity-0 max-md:-inset-x-4" />
      <div className="flex min-w-0 flex-[999_1_200px] flex-col gap-2 md:flex-1">
        <div className="text-[13px] font-medium leading-5 tracking-[-0.04px] text-foreground">{title}</div>
        {description && <div className="-my-[3.5px] break-words text-[13px] leading-5 text-muted-foreground">{description}</div>}
      </div>
      {children && (
        <div className="flex min-w-0 max-w-full shrink-0 grow flex-wrap items-center justify-end gap-1.5 max-md:empty:hidden md:w-auto md:grow-0 md:flex-nowrap">{children}</div>
      )}
    </div>
  );
}

/** A titled group of rows (Section + List). Kept for the Providers / Extensions / Pairing cards. */
export function Card({ title, action, children, variant, searchId }: { title?: string; action?: React.ReactNode; children: React.ReactNode; variant?: "catalog"; searchId?: string }) {
  return (
    <Section title={title} action={action} searchId={searchId}>
      <List variant={variant}>{children}</List>
    </Section>
  );
}

/** Small uppercase-free tag shown next to a row title (opencode's provider / extension tags). */
export function Tag({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <span className={cn("inline-flex h-5 shrink-0 items-center rounded-full border border-border px-2 text-[11px] font-medium leading-4 text-muted-foreground", className)}>
      {children}
    </span>
  );
}

/** Segmented choice, opencode style (raised selected option on a sunken track). Scrolls sideways rather than overflow. */
export function Segmented<T extends string>({ value, options, onChange, disabled }: { value: T; options: { id: T; label: string }[]; onChange: (v: T) => void; disabled?: boolean }) {
  return (
    <div className="flex h-8 max-w-full items-center overflow-x-auto rounded-lg bg-muted p-[3px] [scrollbar-width:none] max-md:h-10 [&::-webkit-scrollbar]:hidden">
      {options.map((o) => (
        <button
          key={o.id}
          type="button"
          disabled={disabled}
          onClick={() => onChange(o.id)}
          className={cn(
            "h-full shrink-0 rounded-md border border-transparent px-2.5 text-[13px] font-medium transition-all disabled:opacity-50 max-md:px-3",
            value === o.id ? "bg-background text-foreground shadow-sm dark:border-input dark:bg-input/30" : "text-foreground/60 hover:text-foreground dark:text-muted-foreground dark:hover:text-foreground",
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** Text field matching opencode's text-input-v2. */
/** Text input. size "form" is the taller 36px field used in add/connect forms; default stays compact for inline rows. */
export function Field({ className, size, ...props }: Omit<React.InputHTMLAttributes<HTMLInputElement>, "size"> & { size?: "form" }) {
  return (
    <input
      {...props}
      className={cn(
        size === "form" ? "h-9 px-3 max-md:h-10" : "h-8 px-2.5 max-md:h-9",
        "touch-input min-w-0 rounded-md border border-input bg-transparent text-[13px] text-foreground shadow-xs outline-none transition-[color,box-shadow] placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:bg-input/30",
        className,
      )}
    />
  );
}

/** Multi-line variant of Field. */
export function TextArea({ className, ...props }: React.TextareaHTMLAttributes<HTMLTextAreaElement>) {
  return (
    <textarea
      {...props}
      className={cn(
        "touch-input min-w-0 rounded-md border border-input bg-transparent text-[13px] text-foreground shadow-xs outline-none transition-[color,box-shadow] placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:bg-input/30 resize-none px-3 py-2 leading-5",
        className,
      )}
    />
  );
}

type BtnVariant = "neutral" | "ghost" | "ghost-muted" | "outline" | "danger" | "ghost-danger" | "primary";

/** Orca's button: 32px (normal) or 28px (small), 8px radius; neutral/outline are bordered, primary is solid, danger is red. */
export function Btn({
  className,
  variant = "neutral",
  size = "normal",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: "small" | "normal" }) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        "inline-flex shrink-0 items-center justify-center gap-1.5 whitespace-nowrap rounded-md border border-transparent text-[13px] font-medium leading-5 outline-none transition-[background-color,border-color,color,opacity] focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50",
        size === "normal" ? "h-8 px-3 max-md:h-9" : "h-7 px-2.5 text-[12px] max-md:h-8",
        HIT,
        variant === "neutral" && `text-foreground border border-border bg-background shadow-xs hover:border-muted-foreground/35 hover:bg-accent dark:border-input dark:bg-input/30 dark:hover:bg-input/50`,
        variant === "danger" && "bg-destructive text-white hover:bg-destructive/90 dark:bg-destructive/60",
        variant === "outline" && `text-foreground border border-border bg-background shadow-xs hover:border-muted-foreground/35 hover:bg-accent dark:border-input dark:bg-input/30 dark:hover:bg-input/50`,
        variant === "ghost" && "text-foreground hover:bg-accent dark:hover:bg-accent/50",
        variant === "ghost-muted" && "text-muted-foreground hover:bg-accent hover:text-foreground dark:hover:bg-accent/50",
        variant === "ghost-danger" && "text-muted-foreground hover:bg-accent hover:text-destructive dark:hover:bg-accent/50",
        variant === "primary" && "bg-primary text-primary-foreground hover:bg-primary/90",
        className,
      )}
    />
  );
}

/** Square ghost icon button (opencode icon-button-v2, ghost-muted). 36px on phones. */
export function IconBtn({ className, label, ...props }: React.ButtonHTMLAttributes<HTMLButtonElement> & { label: string }) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      {...props}
      className={cn(
        "flex size-7 shrink-0 items-center justify-center rounded-md text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50",
        "max-md:size-9",
        className,
      )}
    />
  );
}

/** Phone picker: a bottom sheet with one 48px row per option, the current one checked. */
function SelectSheet({
  open,
  onOpenChange,
  label,
  value,
  options,
  onChange,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  label?: string;
  value: string;
  options: { id: string; label: string; icon?: React.ReactNode }[];
  onChange: (v: string) => void;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent showCloseButton={false} className={cn(SHEET, "gap-2 px-2 pt-2")}>
        <div aria-hidden className="mx-auto h-1 w-9 shrink-0 rounded-full bg-layer-4" />
        <DialogTitle className={cn("px-3 pb-1 pt-1 text-[13px] font-medium text-muted-foreground", !label && "sr-only")}>{label || "Choose an option"}</DialogTitle>
        <div role="listbox" aria-label={label} className="flex flex-col">
          {options.map((o) => {
            const selected = o.id === value;
            return (
              <button
                key={o.id}
                type="button"
                role="option"
                aria-selected={selected}
                onClick={() => {
                  onChange(o.id);
                  onOpenChange(false);
                }}
                className={cn(
                  "flex h-12 w-full shrink-0 items-center gap-3 rounded-[8px] px-3 text-left text-[15px] text-foreground outline-none active:bg-accent focus-visible:bg-accent",
                  selected && "font-medium",
                )}
              >
                {o.icon}
                <span className="min-w-0 flex-1 truncate">{o.label}</span>
                {selected && <Icon name="check" className="shrink-0 text-foreground" />}
              </button>
            );
          })}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** opencode select-v2: input-like trigger (28px, raised hairline) that opens a floating radio menu (a bottom sheet on phones). */
export function Select({
  value,
  options,
  onChange,
  disabled,
  label,
  className,
  size,
}: {
  value: string;
  options: { id: string; label: string; icon?: React.ReactNode }[];
  onChange: (v: string) => void;
  disabled?: boolean;
  label?: string;
  className?: string;
  /** "form": full-width 36px trigger matching Field size="form", menu as wide as the trigger */
  size?: "form";
}) {
  const mobile = useIsMobile();
  const [sheet, setSheet] = useState(false);
  const current = options.find((o) => o.id === value) ?? options[0];
  const trigger = cn(
    "group/sel flex max-w-full min-w-0 items-center gap-2 rounded-md border border-input bg-transparent text-left text-[13px] text-foreground shadow-xs outline-none transition-[color,box-shadow,background-color] hover:bg-accent/60 focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:opacity-50 data-[popup-open]:bg-accent dark:bg-input/30 dark:hover:bg-input/50",
    size === "form" ? "h-9 w-full pl-3 pr-2.5" : "h-8 pl-3 pr-2",
    className,
  );
  const inner = (
    <>
      {current?.icon}
      <span className="min-w-0 flex-1 truncate">{current?.label}</span>
      <Icon name="chevron-down" className="text-faint transition-transform group-data-[popup-open]/sel:rotate-180" />
    </>
  );

  if (mobile)
    return (
      <>
        <button
          type="button"
          disabled={disabled}
          aria-label={label}
          aria-haspopup="listbox"
          aria-expanded={sheet}
          data-popup-open={sheet ? "" : undefined}
          onClick={() => setSheet(true)}
          className={cn(trigger, size === "form" ? "h-10" : "h-9 pl-3 pr-2", HIT)}
        >
          {inner}
        </button>
        <SelectSheet open={sheet} onOpenChange={setSheet} label={label} value={value} options={options} onChange={onChange} />
      </>
    );

  return (
    <DropdownMenu>
      <DropdownMenuTrigger disabled={disabled} aria-label={label} className={trigger}>
        {inner}
      </DropdownMenuTrigger>
      <MenuSurface className={size === "form" ? "w-(--anchor-width)" : undefined} align={size === "form" ? "start" : undefined}>
        <DropdownMenuRadioGroup value={value} onValueChange={(v) => onChange(String(v))}>
          {options.map((o) => (
            <DropdownMenuRadioItem key={o.id} value={o.id} className={cn("text-[13px]", size === "form" && "gap-2")}>
              {o.icon}
              {o.label}
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </MenuSurface>
    </DropdownMenu>
  );
}

/** Floating menu surface shared by selects: the dropdown's Orca menu panel. */
export function MenuSurface({ children, className, align = "end" }: { children: React.ReactNode; className?: string; align?: "start" | "end" }) {
  return (
    <DropdownMenuContent align={align} sideOffset={6} className={cn("min-w-40", className)}>
      {children}
    </DropdownMenuContent>
  );
}

/** Settings → link in a description (accent coloured, like opencode's settings-link). */
export function SettingsLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="text-primary hover:underline">
      {children}
    </a>
  );
}

/** Centered empty state used inside lists. */
export function Empty({ children }: { children: React.ReactNode }) {
  return <div className="py-5 text-[13px] leading-5 text-muted-foreground">{children}</div>;
}

/** Muted footnote under a page's sections. */
export function Note({ children, icon }: { children: React.ReactNode; icon?: React.ReactNode }) {
  return (
    <div className="flex gap-2 text-[13px] leading-5 text-muted-foreground">
      {icon && <span className="mt-0.5 shrink-0">{icon}</span>}
      <div className="min-w-0 space-y-1.5">{children}</div>
    </div>
  );
}
