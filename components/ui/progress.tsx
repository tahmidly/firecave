"use client"

import { Progress as ProgressPrimitive } from "@base-ui/react/progress"
import { cn } from "cn"

/** Orca's progress bar: pill track (8px; set the height on className, e.g. h-1.5) at 20% primary with a solid primary fill. `value` is 0–100. */
function Progress({ className, value, ...props }: Omit<ProgressPrimitive.Root.Props, "value"> & { value?: number | null }) {
  return (
    <ProgressPrimitive.Root data-slot="progress" value={value ?? null} className={cn("h-2 w-full", className)} {...props}>
      <ProgressPrimitive.Track className="relative h-full w-full overflow-hidden rounded-full bg-primary/20">
        <ProgressPrimitive.Indicator className="h-full bg-primary transition-[width] duration-300" />
      </ProgressPrimitive.Track>
    </ProgressPrimitive.Root>
  )
}

export { Progress }
