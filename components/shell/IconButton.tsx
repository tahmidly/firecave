import { forwardRef } from "react";
import { cn } from "@/lib/utils";

type Size = "small" | "normal" | "large";
type Variant = "ghost-muted" | "ghost" | "neutral";

const SIZE: Record<Size, string> = {
  small: "size-5 rounded-[5px]",
  normal: "size-6 rounded-md",
  large: "size-7 rounded-md",
};

const VARIANT: Record<Variant, string> = {
  // Orca's ghost icon button: muted glyph that turns foreground on an accent fill; open/pressed stays filled.
  "ghost-muted":
    "text-muted-foreground transition-colors hover:bg-accent hover:text-foreground active:bg-pressed aria-expanded:bg-accent aria-expanded:text-foreground aria-pressed:bg-accent aria-pressed:text-foreground data-[popup-open]:bg-accent data-[popup-open]:text-foreground",
  ghost: "text-foreground transition-colors hover:bg-accent active:bg-pressed aria-expanded:bg-accent data-[popup-open]:bg-accent",
  // Orca's outline: bordered, shadow-xs.
  neutral:
    "border border-border bg-background text-foreground shadow-xs hover:bg-accent dark:border-input dark:bg-input/30 dark:hover:bg-input/50",
};

export interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  size?: Size;
  variant?: Variant;
}

/** Orca's icon button: a square ghost button that fills with the accent on hover and while its menu is open. */
export const IconButton = forwardRef<HTMLButtonElement, IconButtonProps>(function IconButton(
  { size = "large", variant = "ghost-muted", className, type = "button", ...props },
  ref,
) {
  return (
    <button
      ref={ref}
      type={type}
      className={cn(
        "inline-flex shrink-0 items-center justify-center outline-none select-none focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 [-webkit-app-region:no-drag]",
        SIZE[size],
        VARIANT[variant],
        className,
      )}
      {...props}
    />
  );
});
