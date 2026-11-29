import * as React from "react"
import { cn } from "cn"

function Textarea({ className, ...props }: React.ComponentProps<"textarea">) {
  return (
    <textarea
      data-slot="textarea"
      className={cn(
        "flex field-sizing-content min-h-16 w-full rounded-[6px] bg-background px-3 py-1.5 text-[14px] shadow-input transition-shadow outline-none placeholder:text-faint focus-visible:shadow-[0_0_0_3px_color-mix(in_srgb,var(--ring)_25%,transparent),0_0_0_1px_var(--ring)] disabled:cursor-not-allowed disabled:opacity-50 aria-invalid:shadow-[0_0_0_1px_var(--destructive)] md:text-[13px]",
        className
      )}
      {...props}
    />
  )
}

export { Textarea }
