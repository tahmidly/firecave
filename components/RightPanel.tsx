"use client";

import { getApi } from "@/lib/transport";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, File as FileIcon, Folder, FilePen, Terminal, CheckCircle2, XCircle } from "lucide-react";
import type { Conversation, FsEntry, FsFile, ToolCall } from "@/shared/types";
import { Icon, type IconName } from "@/components/Icon";
import { Keybind } from "@/components/shell/Hint";
import { IconButton } from "@/components/shell/IconButton";
import { cn } from "@/lib/utils";
import { BrowserView, type BrowserPage } from "@/components/BrowserView";
import { TerminalView } from "@/components/TerminalView";

/** Claude plan usage windows from the CLI (utilization 0–1, resetsAt in Unix seconds). */
export interface PlanLimits {
  at: number;
  status?: string;
  windows: Record<string, { utilization?: number; resetsAt?: number; status?: string }>;
}

export type PanelTab = "files" | "changes" | "activity" | "context" | "browser" | "terminal";
type Tab = PanelTab;

const EDIT_TOOLS = new Set(["Edit", "MultiEdit", "Write", "NotebookEdit"]);

function parseInput(t: ToolCall): Record<string, unknown> {
  try {
    return JSON.parse(t.input) as Record<string, unknown>;
  } catch {
    return {};
  }
}

interface Change {
  path: string;
  calls: { id: string; tool: string; removed: string; added: string; error: boolean }[];
}

function collectChanges(conv: Conversation): Change[] {
  const byPath = new Map<string, Change>();
  for (const m of conv.messages) {
    for (const t of m.tools) {
      if (!EDIT_TOOLS.has(t.name)) continue;
      const inp = parseInput(t);
      const p = String(inp.file_path ?? inp.notebook_path ?? "");
      if (!p) continue;
      let removed = "";
      let added = "";
      if (t.name === "Write") added = String(inp.content ?? "");
      else if (t.name === "Edit") {
        removed = String(inp.old_string ?? "");
        added = String(inp.new_string ?? "");
      } else if (t.name === "MultiEdit" && Array.isArray(inp.edits)) {
        const e = inp.edits as { old_string?: string; new_string?: string }[];
        removed = e.map((x) => x.old_string ?? "").join("\n…\n");
        added = e.map((x) => x.new_string ?? "").join("\n…\n");
      }
      const ch = byPath.get(p) ?? { path: p, calls: [] };
      ch.calls.push({ id: t.id, tool: t.name, removed, added, error: !!t.isError || t.denied?.state === "pending" });
      byPath.set(p, ch);
    }
  }
  return [...byPath.values()];
}

function Tree({ root, rel, depth, onOpen, openPath, mobile }: { root: string; rel: string; depth: number; onOpen: (e: FsEntry) => void; openPath: string | null; mobile?: boolean }) {
  const [entries, setEntries] = useState<FsEntry[] | null>(null);
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    let off = false;
    getApi()
      ?.fsList(root, rel)
      .then((e) => !off && setEntries(e))
      .catch((e: Error) => !off && setErr(e.message));
    return () => {
      off = true;
    };
  }, [root, rel]);

  if (err) return <div className="px-2 py-1 text-[13px] text-destructive">{err}</div>;
  if (!entries) return <div className="px-2 py-1 text-[13px] text-faint">Loading…</div>;
  return (
    <ul>
      {entries.map((e) => (
        <li key={e.rel}>
          <button
            onClick={() => (e.isDir ? setExpanded((x) => ({ ...x, [e.rel]: !x[e.rel] })) : onOpen(e))}
            style={{ paddingLeft: 6 + depth * 12 }}
            data-state={openPath === e.rel ? "pressed" : undefined}
            className={cn("oc-row flex w-full items-center gap-1.5 rounded-[4px] pr-1.5 text-left leading-4 outline-none", mobile ? "h-10 text-[14px]" : "h-6 text-[13px]", " focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring", openPath === e.rel ? "text-foreground" : "text-muted-foreground hover:text-foreground")}
          >
            {e.isDir ? expanded[e.rel] ? <ChevronDown size={14} className="shrink-0 text-icon-muted" /> : <ChevronRight size={14} className="shrink-0 text-icon-muted" /> : <span className="w-3.5 shrink-0" />}
            {e.isDir ? <Folder size={14} className="shrink-0 text-icon-muted" /> : <FileIcon size={14} className="shrink-0 text-icon-faint" />}
            <span className="truncate">{e.name}</span>
          </button>
          {e.isDir && expanded[e.rel] && <Tree root={root} rel={e.rel} depth={depth + 1} onOpen={onOpen} openPath={openPath} mobile={mobile} />}
        </li>
      ))}
    </ul>
  );
}

export function RightPanel({
  conv,
  running,
  onClose,
  width = 320,
  request,
  mobile = false,
  maxWidth,
}: {
  maxWidth?: string;
  /** Accepted for compatibility; plan limits now show by the composer. */
  limits?: PlanLimits | null;
  conv: Conversation;
  running: boolean;
  onClose: () => void;
  width?: number;
  /** Open (or switch to) a tab, e.g. Context when the usage readout is clicked. */
  request?: { kind: PanelTab; n: number } | null;
  /** Phone layout: fills the bottom sheet, touch-sized tabs and rows, a close button, no keybind hints. */
  mobile?: boolean;
}) {
  const [file, setFile] = useState<FsFile | null>(null);
  const [fileErr, setFileErr] = useState<string | null>(null);
  const [treeKey, setTreeKey] = useState(0);

  const changes = useMemo(() => collectChanges(conv), [conv]);
  const commands = useMemo(
    () => conv.messages.flatMap((m) => m.tools).filter((t) => t.name === "Bash" || t.name === "PowerShell"),
    [conv],
  );

  // Refresh the tree when a run finishes (files may have changed).
  useEffect(() => {
    if (!running) setTreeKey((k) => k + 1);
  }, [running]);

  const open = useCallback(
    async (e: FsEntry) => {
      if (!conv.cwd) return;
      setFileErr(null);
      try {
        setFile(await getApi()!.fsRead(conv.cwd, e.rel));
      } catch (x) {
        setFile(null);
        setFileErr(x instanceof Error ? x.message : String(x));
      }
    },
    [conv.cwd],
  );

  const kinds: Record<Tab, { label: string; icon: IconName; keys: string }> = {
    changes: { label: changes.length ? `Review (${changes.length})` : "Review", icon: "review", keys: "R" },
    terminal: { label: "Terminal", icon: "terminal", keys: "T" },
    activity: { label: "Commands", icon: "terminal", keys: "" },
    browser: { label: "Browser", icon: "globe", keys: "B" },
    files: { label: "Open file", icon: "folder", keys: "P" },
    context: { label: "Context", icon: "status", keys: "C" },
  };

  // opencode-style panel: a strip of tabs; a fresh tab shows a launcher for Review, Terminal and Open file.
  const [tabs, setTabs] = useState<(Tab | "new")[]>(["new"]);
  const [current, setCurrent] = useState(0);
  const tab = tabs[current] ?? "new";
  const openKind = useCallback(
    (k: Tab) => {
      setTabs((t) => {
        const existing = t.indexOf(k);
        if (existing >= 0) {
          setCurrent(existing);
          return t;
        }
        const next = [...t];
        next[current] = k;
        return next;
      });
    },
    [current],
  );

  useEffect(() => {
    if (request) openKind(request.kind);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [request]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey && e.altKey)) return;
      const k = e.key.toLowerCase();
      if (k === "r") openKind("changes");
      else if (k === "t") openKind("terminal");
      else if (k === "p") openKind("files");
      else if (k === "b") openKind("browser");
      else if (k === "c") openKind("context");
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [openKind]);

  // Closing the last tab closes the panel (opencode); it reopens with a fresh New tab.
  const close = (i: number) => {
    if (tabs.length <= 1) {
      setTabs(["new"]);
      setCurrent(0);
      onClose();
      return;
    }
    setTabs((t) => t.filter((_, j) => j !== i));
    setCurrent((c) => Math.max(0, c >= i ? c - 1 : c));
  };

  // The browser tab is labelled with its page's title and favicon, as in opencode.
  const [page, setPage] = useState<BrowserPage | null>(null);
  const usage = conv.stats?.contextWindow ? Math.round((conv.stats.tokens / conv.stats.contextWindow) * 100) : 0;

  const tabLabel = (k: Tab | "new") => {
    if (k === "new") return <span className="min-w-0 truncate">New tab</span>;
    if (k === "context")
      return (
        <span className="flex min-w-0 items-center gap-2">
          <UsageRing percent={usage} />
          <span className="min-w-0 truncate">{kinds.context.label}</span>
        </span>
      );
    if (k === "browser")
      return (
        <span className="flex min-w-0 items-center gap-1.5">
          {page?.favicon ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={page.favicon} alt="" className="pointer-events-none size-4 shrink-0 object-contain" />
          ) : (
            <Icon name="globe" className="shrink-0" />
          )}
          <span className="max-w-40 min-w-0 truncate">{page?.title || kinds.browser.label}</span>
        </span>
      );
    return (
      <span className="flex min-w-0 items-center gap-2">
        <Icon name={kinds[k].icon} className="shrink-0" />
        <span className="min-w-0 truncate">{kinds[k].label}</span>
      </span>
    );
  };

  return (
    <aside
      data-slot="side-panel"
      style={mobile ? undefined : { width, maxWidth }}
      className={mobile ? "flex min-h-0 w-full flex-1 flex-col overflow-hidden" : "hidden shrink-0 flex-col overflow-hidden rounded-[10px] bg-background shadow-raised lg:flex"}
    >
      {/* opencode session-review-v2-tabs-bar: 48px strip, 12px start inset, 8px gaps, 0.5px border-base divider. */}
      <div data-drawer-handle={mobile || undefined} className={cn("flex shrink-0 items-center gap-2 border-b-[0.5px] border-border pl-3", mobile ? "h-14 pr-1" : "h-12 pr-3")}>
        <div role="tablist" className="no-scrollbar flex h-full min-w-0 flex-1 items-center gap-2 overflow-x-auto">
          {tabs.map((k, i) => {
            const active = i === current;
            return (
              <div
                key={i}
                onClick={() => setCurrent(i)}
                role="tab"
                aria-selected={active}
                data-state={active ? "pressed" : undefined}
                title={k === "browser" ? (page?.title ?? kinds.browser.label) : undefined}
                onAuxClick={(e) => {
                  if (e.button !== 1) return;
                  e.preventDefault();
                  close(i);
                }}
                // opencode tabs-trigger-wrapper (side panel): 28px pill, 10px start / 4px end padding, 6px radius,
                // 13px/16px weight 440, muted until selected, selected fill bg-layer-02.
                className={cn(
                  "group flex cursor-default items-center gap-2 rounded-[6px] pr-1 pl-2.5 font-[440] tracking-[-0.04px] whitespace-nowrap select-none transition-colors duration-[120ms]",
                  // Like browser tabs: natural width while they fit, then the longest titles truncate first.
                  mobile ? "h-10 shrink-0 text-[14px] leading-5" : "h-7 min-w-[72px] max-w-max flex-[1_1_0] text-[13px] leading-4",
                  active ? "bg-layer-2 text-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                {tabLabel(k)}
                <IconButton
                  size="small"
                  aria-label="Close tab"
                  onClick={(e) => {
                    e.stopPropagation();
                    close(i);
                  }}
                  className={cn(mobile ? "size-8" : !active && "opacity-0 group-hover:opacity-100 focus-visible:opacity-100")}
                >
                  <Icon name="close" />
                </IconButton>
              </div>
            );
          })}
          <div className="sticky end-0 z-10 flex h-full shrink-0 items-center bg-background">
            <IconButton
              aria-label="New tab"
              title="New tab"
              className={cn(mobile && "size-10")}
              onClick={() => {
                setTabs((t) => [...t, "new"]);
                setCurrent(tabs.length);
              }}
            >
              <Icon name="plus" />
            </IconButton>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {mobile ? (
            <IconButton aria-label="Close panel" onClick={onClose} className="size-10">
              <Icon name="close" size={20} />
            </IconButton>
          ) : (
            <IconButton aria-label="Hide panel" title="Hide panel" onClick={onClose}>
              <Icon name="layout-right-full" />
            </IconButton>
          )}
        </div>
      </div>
      {tab === "new" && (
        // opencode's new-tab launcher (side-region.tsx LauncherRow): 41px rows, hairline border, layer-01 fill.
        <div className="min-h-0 flex-1 overflow-y-auto px-6">
          <div className="mx-auto flex max-w-[560px] flex-col gap-3 pt-12 pb-10">
            {(["changes", "browser", "terminal", "files", ...(mobile ? ["activity", "context"] : [])] as Tab[]).map((k) => (
              <button
                key={k}
                type="button"
                onClick={() => openKind(k)}
                className={cn(
                  "flex w-full items-center justify-between gap-4 rounded-[8px] border-[0.5px] border-border bg-layer-1 px-3.5 text-start outline-none transition-colors hover:bg-layer-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring",
                  mobile ? "h-12" : "h-[41px]",
                )}
              >
                <span className="flex min-w-0 items-center gap-2 text-[13px] font-[440] leading-4 tracking-[-0.04px]">
                  <Icon name={kinds[k].icon} className="text-icon-muted" />
                  <span className="shrink-0 text-foreground">{kinds[k].label}</span>
                </span>
                {!mobile && (
                  <span className="inline-flex shrink-0 items-center gap-0.5 tabular-nums">
                    {["Ctrl", "Alt", kinds[k].keys].map((key) => (
                      <span key={key} className="flex h-3.5 min-w-3.5 items-center justify-center rounded-[2px] bg-layer-3 px-1 text-[10px] font-medium leading-none tracking-[0.02em] text-muted-foreground uppercase">
                        {key}
                      </span>
                    ))}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
      )}
      {tab === "browser" && (
        <div className="flex min-h-0 flex-1 flex-col">
          <BrowserView mobile={mobile} onTitle={setPage} />
        </div>
      )}
      {/* The shell keeps running while you look at other tabs; it ends when its tab is closed. */}
      {tabs.includes("terminal") && (
        <div className={cn("min-h-0 flex-1 flex-col", tab === "terminal" ? "flex" : "hidden")}>
          <TerminalView cwd={conv.cwd} mobile={mobile} />
        </div>
      )}
      {tab === "context" && (
        <div data-scrollable className={cn("min-h-0 flex-1 overflow-y-auto", mobile && "overscroll-contain")}>
          <ContextView conv={conv} />
        </div>
      )}
      <div className={cn("min-h-0 flex-1 overflow-y-auto p-2", mobile && "overscroll-contain", (tab === "new" || tab === "browser" || tab === "context" || tab === "terminal") && "hidden")}>
        {tab === "files" &&
          (conv.cwd ? (
            <>
              <Tree key={treeKey} root={conv.cwd} rel="" depth={0} onOpen={open} openPath={file?.rel ?? null} mobile={mobile} />
              {fileErr && <p className="mt-2 text-xs text-destructive">{fileErr}</p>}
              {file && (
                <div className="mt-3 overflow-hidden rounded-[8px] bg-background shadow-raised">
                  <div className="truncate border-b border-border-muted bg-layer-1 px-2.5 py-1.5 font-mono text-xs text-muted-foreground">{file.rel}</div>
                  {file.binary ? (
                    <p className="p-2.5 text-[13px] text-faint">Binary file — no preview.</p>
                  ) : (
                    <pre className="max-h-96 overflow-auto p-2.5 font-mono text-xs leading-[18px]">{file.content}{file.truncated ? "\n… (truncated)" : ""}</pre>
                  )}
                </div>
              )}
            </>
          ) : (
            <p className="px-2 py-1.5 text-[13px] leading-5 text-faint">Select a project folder to browse its files.</p>
          ))}

        {tab === "changes" &&
          (changes.length === 0 ? (
            <p className="px-2 py-1.5 text-[13px] leading-5 text-faint">No file changes in this conversation yet.</p>
          ) : (
            changes.map((c) => (
              <details key={c.path} className="mb-2 overflow-hidden rounded-[8px] bg-background shadow-raised" open>
                <summary className={cn("flex cursor-default items-center gap-1.5 px-2.5 text-[13px] hover:bg-accent", mobile ? "h-11" : "h-8")}>
                  <FilePen size={14} className="shrink-0 text-icon-muted" />
                  <span className="truncate font-mono" title={c.path}>
                    {c.path.split(/[\\/]/).slice(-2).join("/")}
                  </span>
                  <span className="ml-auto text-[12px] text-faint">{c.calls.length}×</span>
                </summary>
                {c.calls.map((x) => (
                  <pre key={x.id} className="max-h-60 overflow-auto border-t border-border-muted py-1 font-mono text-[12px] leading-[18px]">
                    {x.removed && <span className="block whitespace-pre-wrap bg-[var(--diff-del-bg)] px-2.5 text-[var(--diff-del-fg)]">{x.removed.split("\n").map((l) => `- ${l}`).join("\n")}</span>}
                    {x.added && <span className="block whitespace-pre-wrap bg-[var(--diff-add-bg)] px-2.5 text-[var(--diff-add-fg)]">{x.added.split("\n").map((l) => `+ ${l}`).join("\n")}</span>}
                  </pre>
                ))}
              </details>
            ))
          ))}

        {tab === "activity" &&
          (commands.length === 0 ? (
            <p className="px-2 py-1.5 text-[13px] leading-5 text-faint">No commands run yet. Terminal activity from Claude appears here.</p>
          ) : (
            commands.map((t) => {
              const inp = parseInput(t);
              return (
                <div key={t.id} className="mb-2 overflow-hidden rounded-[8px] bg-background text-xs shadow-raised">
                  <div className="flex items-start gap-1.5 px-2.5 py-1.5 font-mono">
                    <Terminal size={14} className="shrink-0 text-icon-muted" />
                    <span className="whitespace-pre-wrap break-all">{String(inp.command ?? t.input)}</span>
                    {t.result !== undefined && (t.isError ? <XCircle size={12} className="ml-auto shrink-0 text-destructive" /> : <CheckCircle2 size={12} className="ml-auto shrink-0 text-success" />)}
                  </div>
                  {t.denied?.state === "pending" && <div className="border-t border-border-muted bg-warning-bg px-2.5 py-1.5 text-warning">Waiting for approval in chat</div>}
                  {t.result && <pre className="max-h-40 overflow-auto whitespace-pre-wrap border-t border-border-muted bg-layer-1 px-2.5 py-1.5 font-mono text-muted-foreground">{t.result}</pre>}
                </div>
              );
            })
          ))}
      </div>
    </aside>
  );
}

/** opencode ProgressCircle "indicator" as drawn in the Context tab: 16px, 2px stroke, layer-04 track, icon-base arc. */
function UsageRing({ percent }: { percent: number }) {
  const r = 7;
  const c = 2 * Math.PI * r;
  const p = Math.max(0, Math.min(100, percent || 0));
  return (
    <svg width={16} height={16} viewBox="0 0 16 16" fill="none" aria-hidden className="block shrink-0 -rotate-90">
      <circle cx={8} cy={8} r={r} strokeWidth={2} stroke="var(--layer-4)" />
      <circle cx={8} cy={8} r={r} strokeWidth={2} stroke="var(--icon)" strokeDasharray={c} strokeDashoffset={c * (1 - p / 100)} className="transition-[stroke-dashoffset] duration-[350ms]" />
    </svg>
  );
}

// opencode's context formatter: luxon DATETIME_MED fields ("Nov 29, 2026, 11:33 PM") and USD currency.
const DATE_TIME = new Intl.DateTimeFormat(undefined, { year: "numeric", month: "short", day: "numeric", hour: "numeric", minute: "numeric" });
const USD = new Intl.NumberFormat(undefined, { style: "currency", currency: "USD" });

/** opencode gui-plugins/context/tab.tsx: one Stat per line, 13px label (text-weak) over 13px medium value. */
function ContextView({ conv }: { conv: Conversation }) {
  const st = conv.stats;
  const n = (v?: number) => (v === undefined ? "—" : v.toLocaleString());
  const time = (v?: number) => (v ? DATE_TIME.format(v) : "—");
  const users = conv.messages.filter((m) => m.role === "user").length;
  const assistants = conv.messages.filter((m) => m.role === "assistant").length;
  const pct = st?.contextWindow ? Math.round((st.tokens / st.contextWindow) * 100) : undefined;
  const rows: [string, string][] = [
    ["Session", conv.title],
    ["Messages", n(conv.messages.length)],
    ["Provider", "Claude Code"],
    ["Model", st?.model ?? (conv.model === "default" ? "Default" : conv.model)],
    ["Context Limit", n(st?.contextWindow)],
    ["Total Tokens", n(st?.tokens)],
    ["Usage", pct === undefined ? "—" : `${pct.toLocaleString()}%`],
    ["Input Tokens", n(st?.input)],
    ["Output Tokens", n(st?.output)],
    // The Claude CLI folds thinking into output tokens and reports no separate count.
    ["Reasoning Tokens", "—"],
    ["Cache Tokens (read/write)", `${n(st?.cacheRead)} / ${n(st?.cacheWrite)}`],
    ["User Messages", n(users)],
    ["Assistant Messages", n(assistants)],
    ["Total Cost", st ? USD.format(st.cost) : "—"],
    ["Session Created", time(st?.createdAt)],
    ["Last Activity", time(conv.updatedAt)],
  ];
  return (
    <div data-slot="session-usage-content" className="flex flex-col gap-6 px-4 pt-4 pb-6 md:gap-10 md:px-6 md:pb-10">
      <div className="grid grid-cols-1 gap-4">
        {rows.map(([k, v]) => (
          <div key={k} className="flex flex-col gap-1">
            <div className="text-[13px] leading-[1.5] text-muted-foreground">{k}</div>
            <div className="text-[13px] leading-[1.5] font-medium break-words text-foreground">{v}</div>
          </div>
        ))}
      </div>
      <p className="text-[12px] leading-4 text-faint">Figures come from the Claude Code CLI after each reply. On a subscription, cost is what the same usage would cost on the API.</p>
    </div>
  );
}
