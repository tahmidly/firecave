"use client";

import "@xterm/xterm/css/xterm.css";
import { useEffect, useRef, useState } from "react";
import type { ITheme, Terminal } from "@xterm/xterm";
import type { FitAddon } from "@xterm/addon-fit";
import { getApi } from "@/lib/transport";
import { Icon } from "@/components/Icon";
import { IconButton } from "@/components/shell/IconButton";
import { cn } from "@/lib/utils";

const FONT = '"IBM Plex Mono", "OpenMono", ui-monospace, Menlo, Consolas, monospace';

/** ANSI colours readable on each theme's panel background. */
const ANSI_DARK: ITheme = {
  black: "#2a2a2a", red: "#f87171", green: "#4ade80", yellow: "#facc15", blue: "#60a5fa", magenta: "#c084fc", cyan: "#22d3ee", white: "#d4d4d4",
  brightBlack: "#737373", brightRed: "#fca5a5", brightGreen: "#86efac", brightYellow: "#fde047", brightBlue: "#93c5fd", brightMagenta: "#d8b4fe", brightCyan: "#67e8f9", brightWhite: "#fafafa",
};
const ANSI_LIGHT: ITheme = {
  black: "#161616", red: "#c62828", green: "#2e7d32", yellow: "#9a6700", blue: "#1d4ed8", magenta: "#8e24aa", cyan: "#00838f", white: "#5c5c5c",
  brightBlack: "#737373", brightRed: "#dc2626", brightGreen: "#16a34a", brightYellow: "#b45309", brightBlue: "#2563eb", brightMagenta: "#9333ea", brightCyan: "#0891b2", brightWhite: "#161616",
};

function readTheme(): ITheme {
  const root = document.documentElement;
  const css = getComputedStyle(root);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  const dark = root.classList.contains("dark");
  const background = v("--background", dark ? "#161616" : "#ffffff");
  const foreground = v("--foreground", dark ? "#fafafa" : "#161616");
  const primary = v("--primary", "#3b5cf6");
  const selection = /^#[0-9a-f]{6}$/i.test(primary) ? `${primary}4d` : dark ? "#ffffff33" : "#0000002a";
  return {
    ...(dark ? ANSI_DARK : ANSI_LIGHT),
    background,
    foreground,
    cursor: foreground,
    cursorAccent: background,
    selectionBackground: selection,
    selectionInactiveBackground: dark ? "#ffffff1f" : "#00000014",
    scrollbarSliderBackground: dark ? "#ffffff1f" : "#0000001f",
    scrollbarSliderHoverBackground: dark ? "#ffffff33" : "#00000033",
    scrollbarSliderActiveBackground: dark ? "#ffffff47" : "#00000047",
  };
}

function folderName(cwd: string | null): string {
  if (!cwd) return "~";
  return cwd.split(/[\\/]/).filter(Boolean).pop() ?? cwd;
}

/** An interactive shell (desktop only) running in the session's project folder. */
export function TerminalView({
  cwd,
  mobile,
  agent,
  agentName,
  bare,
  onExit,
}: {
  cwd: string | null;
  mobile?: boolean;
  /** Start this detected agent CLI (agentsStatus id) in the shell. */
  agent?: string;
  agentName?: string;
  /** No header strip (the caller draws its own). */
  bare?: boolean;
  onExit?: (code: number | null) => void;
}) {
  const onExitRef = useRef(onExit);
  onExitRef.current = onExit;
  const hostRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const restartRef = useRef<(() => void) | null>(null);
  const [supported, setSupported] = useState<boolean | null>(null);
  const [exited, setExited] = useState(false);

  useEffect(() => {
    const api = getApi();
    setSupported(!!(api?.terminalCreate && api.onTerminalData && api.onTerminalExit));
  }, []);

  useEffect(() => {
    const api = getApi();
    const host = hostRef.current;
    if (!supported || !api?.terminalCreate || !host) return;

    let disposed = false;
    let term: Terminal | null = null;
    let fit: FitAddon | null = null;
    let id: string | null = null;
    /** Output that arrives while terminalCreate is still resolving (we do not know the id yet). */
    let creating = false;
    const pending = new Map<string, string[]>();
    const cleanups: (() => void)[] = [];

    const kill = () => {
      if (id) void api.terminalKill?.(id).catch(() => {});
      id = null;
    };

    const start = async () => {
      if (!term || disposed) return;
      kill();
      term.reset();
      setExited(false);
      creating = true;
      pending.clear();
      try {
        const newId = await api.terminalCreate!({ cwd, cols: term.cols, rows: term.rows, ...(agent ? { agent } : {}) });
        if (disposed) {
          void api.terminalKill?.(newId).catch(() => {});
          return;
        }
        id = newId;
        for (const chunk of pending.get(newId) ?? []) term.write(chunk);
      } catch (err) {
        const msg = err instanceof Error ? err.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") : String(err);
        term.write(`\x1b[31m${msg}\x1b[0m\r\n`);
        setExited(true);
      } finally {
        creating = false;
        pending.clear();
      }
    };
    restartRef.current = () => {
      void start();
      term?.focus();
    };

    void (async () => {
      const [{ Terminal }, { FitAddon }] = await Promise.all([import("@xterm/xterm"), import("@xterm/addon-fit")]);
      const fontSize = mobile ? 12 : 13;
      // xterm measures the cell size once at open; make sure the font is there first.
      try {
        await document.fonts.load(`${fontSize}px "IBM Plex Mono"`);
      } catch {
        /* fall back to whatever is available */
      }
      if (disposed) return;

      term = new Terminal({
        fontFamily: FONT,
        fontSize,
        lineHeight: 1.2,
        cursorBlink: true,
        allowProposedApi: false,
        scrollback: 5000,
        theme: readTheme(),
        ...(api.platform === "win32" ? { windowsPty: { backend: "conpty" as const } } : {}),
      });
      termRef.current = term;
      fit = new FitAddon();
      term.loadAddon(fit);
      term.open(host);
      try {
        fit.fit();
      } catch {
        /* hidden container */
      }

      cleanups.push(
        api.onTerminalData!((m) => {
          if (m.id === id) term?.write(m.data);
          else if (creating) {
            const list = pending.get(m.id) ?? [];
            list.push(m.data);
            pending.set(m.id, list);
          }
        }),
        api.onTerminalExit!((m) => {
          if (m.id !== id) return;
          id = null;
          term?.write(`\r\n\x1b[90m[process exited${m.code != null ? ` with code ${m.code}` : ""}]\x1b[0m\r\n`);
          setExited(true);
          onExitRef.current?.(m.code);
        }),
      );
      const onData = term.onData((d) => {
        if (id) void api.terminalWrite?.(id, d).catch(() => {});
      });
      const onResize = term.onResize(({ cols, rows }) => {
        if (id) void api.terminalResize?.(id, cols, rows).catch(() => {});
      });
      cleanups.push(() => onData.dispose(), () => onResize.dispose());

      let frame = 0;
      const ro = new ResizeObserver(() => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          if (!host.clientWidth || !host.clientHeight) return;
          try {
            fit?.fit();
          } catch {
            /* not measurable yet */
          }
        });
      });
      ro.observe(host);
      cleanups.push(() => {
        cancelAnimationFrame(frame);
        ro.disconnect();
      });

      // Follow the app theme (the `dark` class on <html>).
      const mo = new MutationObserver(() => {
        if (term) term.options.theme = readTheme();
      });
      mo.observe(document.documentElement, { attributes: true, attributeFilter: ["class", "style", "data-theme"] });
      cleanups.push(() => mo.disconnect());

      await start();
      if (!disposed && !mobile) term?.focus();
    })();

    return () => {
      disposed = true;
      restartRef.current = null;
      kill();
      for (const fn of cleanups.splice(0)) fn();
      term?.dispose();
      term = null;
      termRef.current = null;
    };
  }, [supported, cwd, mobile, agent]);

  if (supported === false) {
    return (
      <div className="flex h-full min-h-0 flex-col items-center justify-center gap-2 bg-background p-6 text-center text-[13px] text-muted-foreground">
        <Icon name="terminal" size={20} />
        <p>The terminal is available in the desktop app.</p>
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-background text-[13px]">
      {!bare && (
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-border px-3">
        <Icon name="terminal" size={14} className="shrink-0 text-icon-muted" />
        <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-muted-foreground" title={cwd ?? "Home folder"}>
          {agentName ? `${agentName} · ${folderName(cwd)}` : folderName(cwd)}
        </span>
        {exited && <span className="shrink-0 text-[12px] text-muted-foreground">exited</span>}
        <IconButton size="normal" title="Restart terminal" aria-label="Restart terminal" onClick={() => restartRef.current?.()}>
          <Icon name="refresh" size={14} />
        </IconButton>
        <IconButton
          size="normal"
          title="Clear"
          aria-label="Clear terminal"
          onClick={() => {
            termRef.current?.clear();
            termRef.current?.focus();
          }}
        >
          <Icon name="trash" size={14} />
        </IconButton>
      </div>
      )}
      <div className={cn("relative min-h-0 flex-1", mobile ? "px-1.5 pt-1.5" : "px-2 pt-2")}>
        <div ref={hostRef} className="size-full overflow-hidden" />
      </div>
    </div>
  );
}
