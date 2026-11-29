"use client";

import { useCallback, useEffect, useState } from "react";

/** Width that persists per device and can be dragged between min and max. */
export function usePaneWidth(key: string, initial: number, min: number, max: number) {
  const [width, setWidth] = useState(initial);
  useEffect(() => {
    try {
      const v = Number(localStorage.getItem(key));
      if (v >= min && v <= max) setWidth(v);
    } catch {
      /* ignore */
    }
  }, [key, min, max]);
  const set = useCallback(
    (w: number) => {
      const v = Math.round(Math.min(max, Math.max(min, w)));
      setWidth(v);
      try {
        localStorage.setItem(key, String(v));
      } catch {
        /* ignore */
      }
    },
    [key, min, max],
  );
  return [width, set] as const;
}

/**
 * Drag strip on a pane edge, opencode style: an 8px hit area whose centred pill fades in after a short hover delay and
 * darkens while dragging. Double-click restores the default width when one is given.
 * side="right" grows the pane when dragged right (left sidebar); side="left" grows it when dragged left (right panel).
 */
export function ResizeHandle({ width, onWidth, side, defaultWidth, className }: { width: number; onWidth: (w: number) => void; side: "left" | "right"; defaultWidth?: number; className?: string }) {
  const [drag, setDrag] = useState(false);
  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize"
      data-dragging={drag || undefined}
      onDoubleClick={() => defaultWidth && onWidth(defaultWidth)}
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        const startX = e.clientX;
        const startW = width;
        setDrag(true);
        const move = (ev: PointerEvent) => onWidth(startW + (side === "right" ? ev.clientX - startX : startX - ev.clientX));
        const up = () => {
          setDrag(false);
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", up);
          document.body.style.cursor = "";
          document.body.style.userSelect = "";
        };
        document.body.style.cursor = "col-resize";
        document.body.style.userSelect = "none";
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", up);
      }}
      className={"group relative z-10 hidden w-2 shrink-0 cursor-col-resize [-webkit-app-region:no-drag] md:block " + (className ?? "-mx-1")}
    >
      <div
        className={
          "pointer-events-none absolute top-1/2 left-1/2 h-10 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full transition-[opacity,background-color] " +
          (drag
            ? "bg-icon opacity-100 duration-150"
            : "bg-icon-muted opacity-0 duration-[110ms] group-hover:opacity-100 group-hover:delay-200 group-hover:duration-150")
        }
      />
    </div>
  );
}
