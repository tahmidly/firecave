import { forwardRef } from "react";
import { cn } from "@/lib/utils";

type Size = "small" | "normal" | "large";
type Variant = "ghost-muted" | "ghost" | "neutral";

const SIZE: Record<Size, string> = {
  small: "size-5 rounded-[4px]",
  normal: "size-6 rounded-[6px]",
  large: "size-7 rounded-[6px]",
};

const VARIANT: Record<Variant, string> = {
  // opencode icon-button-v2 "ghost-muted": muted icon, hover tint, pressed tint plus the base icon colour.
  "ghost-muted":
    "text-icon-muted hover:bg-accent active:bg-pressed active:text-icon aria-expanded:bg-pressed aria-expanded:text-icon aria-pressed:bg-pressed aria-pressed:text-icon data-[popup-open]:bg-pressed data-[popup-open]:text-icon",
  ghost: "text-foreground hover:bg-accent active:bg-pressed aria-expanded:bg-pressed data-[popup-open]:bg-pressed",
  neutral:
    "bg-btn-neutral text-foreground shadow-btn hover:[background-image:linear-gradient(var(--accent),var(--accent))] active:[background-image:linear-gradient(var(--pressed),var(--pressed))]",
};

export interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  size?: Size;
  variant?: Variant;
}

/** opencode's icon button: a square ghost button that tints on hover and press. */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { size = "large", variant = "ghost-muted", className, type = "button", ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(
        "inline-flex shrink-0 items-center justify-center outline-none select-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-50 [-webkit-app-region:no-drag]",
        SIZE[size],
        VARIANT[variant],
        className,
      )}
      {...props}
    />
  );
});
