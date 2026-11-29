"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/lib/utils";

const DURATION = 240;
/** How far (px) a swipe has to travel before letting go closes the drawer. */
const CLOSE_AT = 72;

/**
 * Phone drawer modelled on opencode's mobile-drawer: a scrim plus a panel that slides in from the left (session list)
 * or up from the bottom (side panel). Tap the scrim, press Escape, or swipe the panel back out to close. The page
 * behind is scroll-locked while it is open. Stays mounted for the closing animation.
 */
export function MobileDrawer({
  open,
  onOpenChange,
  side,
  label,
  className,
  children,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  side: "left" | "bottom";
  label: string;
  className?: string;
  children: React.ReactNode;
}) {
  const [present, setPresent] = useState(open);
  const [shown, setShown] = useState(false);
  const [drag, setDrag] = useState(0);
  const [dragging, setDragging] = useState(false);
  const panel = useRef<HTMLDivElement>(null);
  const gesture = useRef<{ x: number; y: number; t: number; axis: "x" | "y" | null; fromHandle: boolean } | null>(null);
  const close = useRef(onOpenChange);
  useEffect(() => {
    close.current = onOpenChange;
  }, [onOpenChange]);

  // Mount, then slide in on the next frame; slide out, then unmount.
  useEffect(() => {
    if (open) {
      setPresent(true);
      let r2 = 0;
      const r1 = requestAnimationFrame(() => {
        r2 = requestAnimationFrame(() => setShown(true));
      });
      return () => {
        cancelAnimationFrame(r1);
        cancelAnimationFrame(r2);
      };
    }
    setShown(false);
    setDrag(0);
    const t = setTimeout(() => setPresent(false), DURATION);
    return () => clearTimeout(t);
  }, [open]);

  // Escape closes; focus moves into the drawer and back to where it came from.
  useEffect(() => {
    if (!open) return;
    const before = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) close.current(false);
    };
    window.addEventListener("keydown", onKey);
    const f = requestAnimationFrame(() => {
      if (panel.current && !panel.current.contains(document.activeElement)) panel.current.focus({ preventScroll: true });
    });
    return () => {
      window.removeEventListener("keydown", onKey);
      cancelAnimationFrame(f);
      before?.focus?.({ preventScroll: true });
    };
  }, [open]);

  // Scroll lock for the page behind.
  useEffect(() => {
    if (!open) return;
    const b = document.body.style;
    const prev = { overflow: b.overflow, overscroll: b.overscrollBehavior };
    b.overflow = "hidden";
    b.overscrollBehavior = "none";
    return () => {
      b.overflow = prev.overflow;
      b.overscrollBehavior = prev.overscroll;
    };
  }, [open]);

  if (!present || typeof document === "undefined") return null;

  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.touches[0];
    const fromHandle = !!(e.target as HTMLElement).closest("[data-drawer-handle]");
    gesture.current = { x: t.clientX, y: t.clientY, t: Date.now(), axis: null, fromHandle };
  };
  const onTouchMove = (e: React.TouchEvent) => {
    const g = gesture.current;
    if (!g) return;
    const t = e.touches[0];
    const dx = t.clientX - g.x;
    const dy = t.clientY - g.y;
    if (!g.axis) {
      if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;
      g.axis = Math.abs(dx) > Math.abs(dy) ? "x" : "y";
    }
    if (side === "left" && g.axis === "x") {
      setDragging(true);
      setDrag(Math.min(0, dx));
    } else if (side === "bottom" && g.axis === "y" && g.fromHandle) {
      setDragging(true);
      setDrag(Math.max(0, dy));
    }
  };
  const onTouchEnd = () => {
    const g = gesture.current;
    gesture.current = null;
    if (!dragging || !g) return;
    setDragging(false);
    const dist = Math.abs(drag);
    const fast = dist > 24 && dist / Math.max(1, Date.now() - g.t) > 0.5;
    if (dist > CLOSE_AT || fast) onOpenChange(false);
    else setDrag(0);
  };

  const transform = side === "left" ? (shown ? `translateX(${drag}px)` : "translateX(-100%)") : shown ? `translateY(${drag}px)` : "translateY(100%)";

  return createPortal(
    <>
      <div className="m-drawer-scrim" data-open={shown || undefined} aria-hidden onClick={() => onOpenChange(false)} />
      <div
        ref={panel}
        role="dialog"
        aria-modal="true"
        aria-label={label}
        tabIndex={-1}
        data-side={side}
        data-dragging={dragging || undefined}
        style={{ transform }}
        className={cn("m-drawer text-foreground", className)}
        onTouchStart={onTouchStart}
        onTouchMove={onTouchMove}
        onTouchEnd={onTouchEnd}
        onTouchCancel={onTouchEnd}
      >
        {side === "bottom" && (
          <div className="m-drawer-handle" data-drawer-handle aria-hidden>
            <span />
          </div>
        )}
        {children}
      </div>
    </>,
    document.body,
  );
}
