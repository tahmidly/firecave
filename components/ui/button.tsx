import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "cn"

/* opencode button-v2: 28px rows, 6px radius, weight 530, and hover/pressed shown as a tint laid over the surface. */
const HOVER = "hover:[background-image:linear-gradient(var(--accent),var(--accent))]"
const PRESS = "active:[background-image:linear-gradient(var(--pressed),var(--pressed))] aria-expanded:[background-image:linear-gradient(var(--pressed),var(--pressed))]"
const CONTRAST_BG = "[background-image:linear-gradient(180deg,#ffffff33_0%,#ffffff00_100%),linear-gradient(var(--contrast),var(--contrast))]"
const CONTRAST_HOVER = "hover:[background-image:linear-gradient(var(--contrast-hover),var(--contrast-hover)),linear-gradient(180deg,#ffffff33_0%,#ffffff00_100%),linear-gradient(var(--contrast),var(--contrast))]"
const ACCENT_BG = "[background-image:linear-gradient(180deg,#ffffff33_0%,#ffffff00_100%),linear-gradient(var(--primary),var(--primary))]"
const ACCENT_HOVER = "hover:[background-image:linear-gradient(#ffffff1f,#ffffff1f),linear-gradient(180deg,#ffffff33_0%,#ffffff00_100%),linear-gradient(var(--primary),var(--primary))]"

const buttonVariants = cva(
  "group/button relative inline-flex shrink-0 items-center justify-center rounded-[6px] border border-transparent bg-clip-padding text-[13px] leading-5 font-medium tracking-[-0.04px] whitespace-nowrap tabular-nums antialiased outline-none select-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 aria-invalid:shadow-[0_0_0_1px_var(--destructive)] [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        default: `text-contrast-foreground shadow-btn-contrast [text-shadow:0_0.5px_0.5px_#0000004d] ${CONTRAST_BG} ${CONTRAST_HOVER}`,
        accent: `text-primary-foreground shadow-btn-contrast [text-shadow:0_0.5px_0.5px_#0000004d] ${ACCENT_BG} ${ACCENT_HOVER}`,
        outline: `bg-transparent text-foreground shadow-[inset_0_0_0_1px_var(--border-muted)] hover:bg-accent active:bg-pressed aria-expanded:bg-pressed`,
        secondary: `bg-btn-neutral text-foreground shadow-btn ${HOVER} ${PRESS}`,
        ghost: "text-foreground hover:bg-accent active:bg-pressed aria-expanded:bg-pressed",
        destructive: `bg-btn-neutral text-destructive shadow-btn ${HOVER} ${PRESS}`,
        link: "text-link underline-offset-4 hover:text-[var(--link-hover)] hover:underline",
      },
      size: {
        default:
          "h-7 gap-1.5 px-[11px] has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
        xs: "h-5 gap-1 rounded-[4px] px-1.5 text-xs has-data-[icon=inline-end]:pr-1 has-data-[icon=inline-start]:pl-1 [&_svg:not([class*='size-'])]:size-3",
        sm: "h-6 gap-1 rounded-[4px] px-[9px] has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
        lg: "h-8 gap-1.5 px-[15px] has-data-[icon=inline-end]:pr-3 has-data-[icon=inline-start]:pl-3",
        icon: "size-7",
        "icon-xs":
          "size-5 rounded-[4px] [&_svg:not([class*='size-'])]:size-3.5",
        "icon-sm":
          "size-6",
        "icon-lg": "size-8",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  }
)

function Button({
  className,
  variant = "default",
  size = "default",
  ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
  return (
    <ButtonPrimitive
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
