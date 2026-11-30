import { cn } from "@/lib/utils";

/**
 * Orca's settings badge (SettingsFormControls.SettingsBadge, MIT): a small rounded-full pill.
 * neutral: a quiet outline; accent: tinted with the foreground; muted: greyed; warning / success: status colours.
 */
export function SettingsBadge({
  tone = "neutral",
  children,
  className,
  title,
}: {
  tone?: "neutral" | "accent" | "muted" | "warning" | "success";
  children: React.ReactNode;
  className?: string;
  title?: string;
}) {
  return (
    <span
      title={title}
      className={cn(
        "inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] leading-3 font-medium whitespace-nowrap",
        tone === "accent"
          ? "border-foreground/20 bg-foreground/10 text-foreground"
          : tone === "muted"
            ? "border-border/40 bg-muted/30 text-muted-foreground"
            : tone === "warning"
              ? "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
              : tone === "success"
                ? "border-success/40 bg-success/10 text-success"
                : "border-border bg-background/50 text-foreground/80",
        className,
      )}
    >
      {children}
    </span>
  );
}

/** Orca's agent / integration icon tile: 28px, rounded, hairline border. */
export function IconTile({ children, dim, className }: { children: React.ReactNode; dim?: boolean; className?: string }) {
  return (
    <span className={cn("flex size-7 shrink-0 items-center justify-center rounded-md border border-border-muted bg-background/50", dim && "opacity-45", className)}>
      {children}
    </span>
  );
}
