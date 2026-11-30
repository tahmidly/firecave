"use client"

import { Toggle as TogglePrimitive } from "@base-ui/react/toggle"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

/** Orca's toggle (default / outline / segmented / chip). Base UI marks the pressed state with data-pressed. */
const toggleVariants = cva(
  "inline-flex items-center justify-center gap-2 rounded-md text-[13px] font-medium whitespace-nowrap transition-[color,background-color,box-shadow] outline-none hover:bg-muted hover:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 data-pressed:bg-accent data-pressed:text-accent-foreground [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: "bg-transparent",
        outline: "border border-input bg-transparent shadow-xs hover:bg-accent hover:text-accent-foreground",
        segmented:
          "bg-transparent text-muted-foreground hover:bg-transparent hover:text-foreground data-pressed:bg-foreground/12 data-pressed:text-foreground dark:data-pressed:bg-accent",
        chip: "border border-input bg-transparent text-muted-foreground hover:bg-foreground/6 hover:text-foreground data-pressed:border-transparent data-pressed:bg-foreground/12 data-pressed:text-foreground dark:hover:bg-accent/50 dark:data-pressed:bg-accent",
      },
      size: {
        default: "h-8 min-w-8 px-2",
        xs: "h-6 min-w-6 px-2 text-xs",
        sm: "h-7 min-w-7 px-1.5",
        lg: "h-9 min-w-9 px-2.5",
      },
    },
    defaultVariants: { variant: "default", size: "default" },
  }
)

function Toggle({ className, variant, size, ...props }: TogglePrimitive.Props & VariantProps<typeof toggleVariants>) {
  return <TogglePrimitive data-slot="toggle" className={cn(toggleVariants({ variant, size, className }))} {...props} />
}

export { Toggle, toggleVariants }
