"use client";

import { useState } from "react";

import type { Conversation, ToolCall } from "@/shared/types";
import { Icon } from "@/components/Icon";
import { AgentDetails } from "@/components/chat/ToolCard";
import { EmptyAvatar, ProjectAvatar, folderName } from "@/components/shell/ProjectAvatar";

/** Description and type of an Agent / Task tool call. */
export function subagentInfo(t: ToolCall): { title: string; kind?: string } {
  let inp: { description?: string; subagent_type?: string; prompt?: string } = {};
  try {
    inp = JSON.parse(t.input) as typeof inp;
  } catch {
    /* partial input */
  }
  return { title: (inp.description || inp.prompt || "Subagent").trim().split(/\r?\n/)[0].slice(0, 80), kind: inp.subagent_type };
}

/**
 * A subagent's state. A background one returns "Async agent launched…" as its tool result straight away; its real
 * report arrives later (Claude Code's <task-notification>, kept in `bg`), so until then it is still working.
 */
export function workerState(t: ToolCall): { state: "running" | "done" | "error" | "stopped"; background: boolean; agentId?: string; report?: string } {
  // Newer Claude Code: a foreground subagent hands its report back separately; the result only points to it.
  if (typeof t.result === "string" && /report was delivered to you as a message from/i.test(t.result)) {
    const agentId = /message from "([\w-]+)"/.exec(t.result)?.[1];
    return { state: t.isError ? "error" : "done", background: false, agentId, report: t.handback ?? t.bg?.result ?? t.subText };
  }
  const launch = typeof t.result === "string" && /^\s*Async agent launched/i.test(t.result);
  if (launch) {
    const agentId = /agentId:\s*([\w-]+)/.exec(t.result ?? "")?.[1];
    const st = t.bg?.status?.toLowerCase();
    const state = !st ? "running" : st === "completed" ? "done" : st === "killed" || st === "stopped" ? "stopped" : st === "failed" ? "error" : "done";
    return { state, background: true, agentId, report: t.bg?.result ?? (state === "running" ? undefined : t.subText) };
  }
  return { state: t.isError ? "error" : t.result !== undefined ? "done" : "running", background: false, report: t.handback ?? t.result };
}

/** A subagent opened in its own tab: header like a session, then its task, live steps and result. */
export function SubagentView({
  parent,
  tool,
  running,
  onBack,
  onMessage,
  onStop,
  onRemove,
}: {
  parent: Conversation;
  tool: ToolCall;
  running: boolean;
  onBack: () => void;
  /** Send this worker a message (relayed by the main session). */
  onMessage?: (text: string) => void;
  onStop?: () => void;
  onRemove?: () => void;
}) {
  const { title, kind } = subagentInfo(tool);
  const project = parent.cwd ? folderName(parent.cwd) : null;
  const w = workerState(tool);
  const state = w.state === "running" && !w.background && !running ? "done" : w.state;
  // The tool shown in the details: the real report as its result (never the "Async agent launched…" notice).
  const shown: ToolCall = { ...tool, result: w.report };
  const [draft, setDraft] = useState("");
  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <header className="flex h-12 shrink-0 items-center gap-1 pr-3 pl-2.5 text-[13px] leading-4 tracking-[-0.04px]">
        <span className="flex h-7 shrink-0 items-center gap-2 rounded-[6px] px-1.5 text-muted-foreground">
          {project ? <ProjectAvatar name={project} /> : <EmptyAvatar />}
          <span>{project ?? "No project"}</span>
        </span>
        <span className="shrink-0 text-faint" aria-hidden>
          /
        </span>
        <button type="button" onClick={onBack} className="h-7 max-w-[30%] truncate rounded-[6px] px-1.5 text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:outline-ring" title="Back to the session">
          {parent.title}
        </button>
        <span className="shrink-0 text-faint" aria-hidden>
          /
        </span>
        <span className="flex min-w-0 items-center gap-2 px-1 font-medium text-foreground">
          <Icon name="task" size={14} className="shrink-0 text-icon-muted" />
          <span className="truncate">{title}</span>
        </span>
        <span className="ml-auto flex shrink-0 items-center gap-2 text-[12px] text-muted-foreground">
          {kind && kind !== "general-purpose" && <span className="rounded-md border border-border px-1.5 py-0.5 font-mono text-[11px]">{kind}</span>}
          {state === "running" ? (
            <>
              <span className="oc-activity" /> Working
            </>
          ) : state === "error" ? (
            <span className="text-destructive">Failed</span>
          ) : state === "stopped" ? (
            <span>Stopped</span>
          ) : (
            <>
              <Icon name="check" size={12} /> Done
            </>
          )}
        </span>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[744px] px-6 pt-4 pb-10">
          <AgentDetails t={shown} />
        </div>
      </div>
      {/* Worker controls: message it (the main session relays it), stop it, or remove it from the list. */}
      {(onMessage || onStop || onRemove) && (
        <div className="mx-auto w-full max-w-[744px] shrink-0 px-6 pb-4">
          {onMessage && state === "running" && w.agentId && (
            <form
              className="flex items-end gap-2 rounded-xl bg-background p-2 shadow-raised dark:bg-layer-1"
              onSubmit={(e) => {
                e.preventDefault();
                if (!draft.trim()) return;
                onMessage(draft.trim());
                setDraft("");
              }}
            >
              <textarea
                value={draft}
                onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                    e.preventDefault();
                    e.currentTarget.form?.requestSubmit();
                  }
                }}
                rows={1}
                placeholder={`Message ${title}…`}
                className="max-h-40 min-h-9 flex-1 resize-none bg-transparent px-2 py-2 text-[13px] leading-5 text-foreground outline-none placeholder:text-faint"
              />
              <button
                type="submit"
                disabled={!draft.trim()}
                aria-label="Send to this agent"
                className="btn-submit flex size-7 shrink-0 items-center justify-center rounded-md p-[6px] outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Icon name="arrow-up" />
              </button>
            </form>
          )}
          <div className="mt-2 flex items-center gap-2 text-[12px] text-muted-foreground">
            {state === "running" && w.background && !w.agentId && <span>Starting…</span>}
            {state === "running" && w.agentId && <span>Messages go through the main session, which forwards them to this agent.</span>}
            <span className="flex-1" />
            {onStop && state === "running" && w.background && w.agentId && (
              <button type="button" onClick={onStop} className="h-7 rounded-md px-2.5 text-destructive outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring">
                Stop agent
              </button>
            )}
            {onRemove && (
              <button type="button" onClick={onRemove} className="h-7 rounded-md px-2.5 outline-none hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
                Remove from list
              </button>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
