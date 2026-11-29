"use client";

import { getApi } from "@/lib/transport";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, File as FileIcon, Folder, FilePen, Terminal, CheckCircle2, XCircle } from "lucide-react";
import type { Conversation, FsEntry, FsFile, ToolCall } from "@/shared/types";
import { Icon, type IconName } from "@/components/Icon";
import { Keybind } from "@/components/shell/Hint";
import { IconButton } from "@/components/shell/IconButton";
import { cn } from "@/lib/utils";
import { BrowserView } from "@/components/BrowserView";

export type PanelTab = "files" | "changes" | "activity" | "context" | "browser";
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
}: {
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
    activity: { label: "Terminal", icon: "terminal", keys: "T" },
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
      else if (k === "t") openKind("activity");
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

  return (
    <aside
      data-slot="side-panel"
      style={mobile ? undefined : { width }}
      className={mobile ? "flex min-h-0 w-full flex-1 flex-col overflow-hidden" : "hidden shrink-0 flex-col overflow-hidden rounded-[10px] bg-background shadow-raised lg:flex"}
    >
      <div data-drawer-handle={mobile || undefined} className={cn("flex shrink-0 items-center gap-1.5 border-b border-border-muted", mobile ? "h-12 pr-1 pl-2" : "h-11 px-2")}>
        <div className={cn("flex items-center gap-1.5", mobile && "no-scrollbar min-w-0 flex-1 overflow-x-auto")}>
        {tabs.map((k, i) => (
          <div
            key={i}
            onClick={() => setCurrent(i)}
            role="tab"
            aria-selected={i === current}
            data-state={i === current ? "pressed" : undefined}
            onAuxClick={(e) => {
              if (e.button !== 1) return;
              e.preventDefault();
              close(i);
            }}
            className={cn(
              "oc-row group flex min-w-0 max-w-40 items-center gap-1.5 rounded-[6px] pl-1.5 pr-1 font-medium",
              mobile ? "h-10 shrink-0 pl-2.5 text-[14px]" : "h-7 text-[13px]",
              i === current ? "text-foreground" : "text-faint hover:text-foreground",
            )}
          >
            {k !== "new" && <Icon name={kinds[k].icon} className="shrink-0" />}
            <span className="truncate">{k === "new" ? "New tab" : kinds[k].label}</span>
            <IconButton
              size="small"
              aria-label="Close tab"
              onClick={(e) => {
                e.stopPropagation();
                close(i);
              }}
              className={cn(mobile ? "size-8" : i !== current && "opacity-0 group-hover:opacity-100 focus-visible:opacity-100")}
            >
              <Icon name="close" size={14} />
            </IconButton>
          </div>
        ))}
        <IconButton
          aria-label="New tab"
          className={cn(mobile && "size-10")}
          onClick={() => {
            setTabs((t) => [...t, "new"]);
            setCurrent(tabs.length);
          }}
        >
          <Icon name="plus" />
        </IconButton>
        </div>
        {mobile ? (
          <IconButton aria-label="Close panel" onClick={onClose} className="ml-auto size-10">
            <Icon name="close" size={20} />
          </IconButton>
        ) : (
          <IconButton aria-label="Hide panel" onClick={onClose} className="ml-auto">
            <Icon name="layout-right-full" />
          </IconButton>
        )}
      </div>
      {tab === "new" && (
        // opencode's new-tab launcher (side-region.tsx LauncherRow): 41px rows, hairline border, layer-01 fill.
        <div className="min-h-0 flex-1 overflow-y-auto px-6">
          <div className="mx-auto flex max-w-[560px] flex-col gap-3 pt-12 pb-10">
            {(["changes", "browser", "activity", "files", ...(mobile ? ["context"] : [])] as Tab[]).map((k) => (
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
          <BrowserView mobile={mobile} />
        </div>
      )}
      <div className={cn("min-h-0 flex-1 overflow-y-auto p-2", mobile && "overscroll-contain", (tab === "new" || tab === "browser") && "hidden")}>
        {tab === "context" && <ContextView conv={conv} />}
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

/** opencode-style context sheet: label over value, one per line. */
function ContextView({ conv }: { conv: Conversation }) {
  const st = conv.stats;
  const n = (v?: number) => (v === undefined ? "—" : v.toLocaleString());
  const users = conv.messages.filter((m) => m.role === "user").length;
  const assistants = conv.messages.filter((m) => m.role === "assistant").length;
  const tools = conv.messages.reduce((a, m) => a + m.tools.length, 0);
  const pct = st?.contextWindow ? Math.round((st.tokens / st.contextWindow) * 100) : undefined;
  const rows: [string, string][] = [
    ["Session", conv.title],
    ["Messages", n(conv.messages.length)],
    ["Provider", "Claude Code"],
    ["Model", st?.model ?? (conv.model === "default" ? "Default" : conv.model)],
    ["Context Limit", n(st?.contextWindow)],
    ["Total Tokens", n(st?.tokens)],
    ["Usage", pct === undefined ? "—" : `${pct}%`],
    ["Input Tokens", n(st?.input)],
    ["Output Tokens", n(st?.output)],
    ["Cache Tokens (read/write)", st ? `${n(st.cacheRead)} / ${n(st.cacheWrite)}` : "—"],
    ["User Messages", n(users)],
    ["Assistant Messages", n(assistants)],
    ["Tool Calls", n(tools)],
    ["Total Cost", st ? `${st.cost.toFixed(2)}` : "—"],
    ["Session Created", st?.createdAt ? new Date(st.createdAt).toLocaleString() : "—"],
    ["Last Activity", new Date(conv.updatedAt).toLocaleString()],
  ];
  return (
    <div className="flex flex-col gap-4 px-3 py-3">
      {rows.map(([k, v]) => (
        <div key={k}>
          <div className="text-[13px] leading-5 text-faint">{k}</div>
          <div className="text-[14px] leading-5 font-medium break-words">{v}</div>
        </div>
      ))}
      <p className="text-[12px] leading-4 text-faint">Figures come from the Claude Code CLI after each reply. On a subscription, cost is what the same usage would cost on the API.</p>
    </div>
  );
}
