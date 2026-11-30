import * as React from "react"
import { cn } from "cn"

/** Orca's key cap (ShortcutKeyCombo): small bordered chip on a secondary fill. */
function Kbd({ className, ...props }: React.ComponentProps<"kbd">) {
  return (
    <kbd
      data-slot="kbd"
      className={cn(
        "inline-flex min-w-6 items-center justify-center rounded border border-border/80 bg-secondary/70 px-1.5 py-0.5 font-sans text-xs font-medium text-muted-foreground shadow-sm",
        className
      )}
      {...props}
    />
  )
}

/** A key combination, e.g. <ShortcutKeyCombo keys={["Ctrl", "K"]} />. */
function ShortcutKeyCombo({ keys, className }: { keys: string[]; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1", className)}>
      {keys.map((k, i) => (
        <Kbd key={`${k}-${i}`}>{k}</Kbd>
      ))}
    </span>
  )
}

export { Kbd, ShortcutKeyCombo }
