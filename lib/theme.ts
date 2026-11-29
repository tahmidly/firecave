"use client";

import { useCallback, useEffect, useState } from "react";
import { getApi } from "@/lib/transport";
import { emitLocalChange, onCloudApplied } from "@/lib/cloud-events";

export type Theme = "dark" | "light";
export type Accent = "fire" | "purple";
const KEY = "localclaw.theme";

function applyClass(t: Theme) {
  document.documentElement.classList.toggle("dark", t === "dark");
  void getApi()?.setWindowTheme?.(t === "dark");
}

export function useTheme() {
  const [theme, setTheme] = useState<Theme>("dark");
  const [accent, setAccentState] = useState<Accent>("fire");

  useEffect(() => {
    const dark = document.documentElement.classList.contains("dark");
    setTheme(dark ? "dark" : "light");
    setAccentState(document.documentElement.getAttribute("data-accent") === "purple" ? "purple" : "fire");
    void getApi()?.setWindowTheme?.(dark);
    // Zooming (Ctrl +/−) resizes the page: re-send so the native window controls rescale with it.
    let t: ReturnType<typeof setTimeout> | undefined;
    const onResize = () => {
      clearTimeout(t);
      t = setTimeout(() => void getApi()?.setWindowTheme?.(document.documentElement.classList.contains("dark")), 150);
    };
    window.addEventListener("resize", onResize);
    // Dim the native window controls while a dialog's scrim is showing, so they don't stay bright above it.
    let dimmed = false;
    const mo = new MutationObserver(() => {
      const now = !!document.querySelector('[data-slot="dialog-overlay"]:not([data-closed])');
      if (now === dimmed) return;
      dimmed = now;
      void getApi()?.setWindowTheme?.(document.documentElement.classList.contains("dark"), now);
    });
    mo.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-closed", "data-open"] });
    return () => {
      clearTimeout(t);
      window.removeEventListener("resize", onResize);
      mo.disconnect();
    };
  }, []);

  // Cloud sync wrote a theme picked on another computer: show it, without announcing it as a local change.
  useEffect(
    () =>
      onCloudApplied(() => {
        let t: string | null = null;
        try {
          t = localStorage.getItem(KEY);
        } catch {
          return;
        }
        if (t !== "dark" && t !== "light") return;
        if (document.documentElement.classList.contains("dark") !== (t === "dark")) applyClass(t);
        setTheme(t);
      }),
    [],
  );

  const apply = useCallback((t: Theme) => {
    applyClass(t);
    try {
      localStorage.setItem(KEY, t);
    } catch {
      /* storage unavailable */
    }
    setTheme(t);
    emitLocalChange();
  }, []);

  const setAccent = useCallback((a: Accent) => {
    document.documentElement.setAttribute("data-accent", a);
    try {
      localStorage.setItem("localclaw.accent", a);
    } catch {
      /* storage unavailable */
    }
    setAccentState(a);
  }, []);

  return { theme, setTheme: apply, toggle: () => apply(theme === "dark" ? "light" : "dark"), accent, setAccent };
}
