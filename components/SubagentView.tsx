"use client";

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

/** A subagent opened in its own tab: header like a session, then its task, live steps and result. */
export function SubagentView({ parent, tool, running, onBack }: { parent: Conversation; tool: ToolCall; running: boolean; onBack: () => void }) {
  const { title, kind } = subagentInfo(tool);
  const project = parent.cwd ? folderName(parent.cwd) : null;
  const state = tool.isError ? "error" : tool.result !== undefined ? "done" : running ? "running" : "done";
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
          ) : (
            <>
              <Icon name="check" size={12} /> Done
            </>
          )}
        </span>
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto max-w-[744px] px-6 pt-4 pb-10">
          <AgentDetails t={tool} />
        </div>
      </div>
    </div>
  );
}
