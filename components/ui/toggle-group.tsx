"use client"

import { ToggleGroup as ToggleGroupPrimitive } from "@base-ui/react/toggle-group"
import { cn } from "cn"

/** Orca's segmented group: a muted track holding Toggle items (use <Toggle variant="segmented" size="xs">). */
function ToggleGroup({ className, ...props }: ToggleGroupPrimitive.Props) {
  return (
    <ToggleGroupPrimitive
      data-slot="toggle-group"
      className={cn("inline-flex w-fit items-center gap-0.5 rounded-md bg-muted/60 p-0.5", className)}
      {...props}
    />
  )
}

export { ToggleGroup }
