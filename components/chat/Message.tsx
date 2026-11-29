"use client";

import type { ReactNode } from "react";
import type { ChatMessage, ToolCall } from "@/shared/types";
import { CopyButton } from "@/components/CopyButton";
import { Icon } from "@/components/Icon";
import { Markdown } from "@/components/Markdown";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ContextGroup, ToolCard, isContextTool } from "./ToolCard";
import { Spinner } from "./Spinner";
import "./chat.css";

interface Props {
  message: ChatMessage;
  isLast: boolean;
  running: boolean;
  onRegenerate: () => void;
  onAllow: (t: ToolCall) => void;
  onReject: (t: ToolCall) => void;
}

/** Consecutive read/search tools fold into one group; everything else stays its own row. */
function groupTools(tools: ToolCall[]): (ToolCall | ToolCall[])[] {
  const out: (ToolCall | ToolCall[])[] = [];
  for (const t of tools) {
    const last = out[out.length - 1];
    if (isContextTool(t) && Array.isArray(last)) last.push(t);
    else if (isContextTool(t)) out.push([t]);
    else out.push(t);
  }
  // A group of one reads better as the plain tool row.
  return out.map((x) => (Array.isArray(x) && x.length === 1 ? x[0] : x));
}

/** The faint "Thinking" / "Working" line with opencode's radar spinner. */
function Activity({ label }: { label: string }) {
  return (
    <div className="flex min-h-5 items-center gap-2 text-[14px] font-[530] leading-5 text-faint">
      <Spinner />
      <span className="oc-shimmer">{label}</span>
    </div>
  );
}

/** opencode's small ghost-muted IconButton (20px, 14px glyph) for the copy/retry actions under messages. */
const ACTION = "h-5 min-w-5 rounded-[4px] px-0 text-icon-muted hover:text-icon active:bg-pressed";

function ActionButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            onClick={onClick}
            aria-label={label}
            className="flex size-5 items-center justify-center rounded-[4px] text-icon-muted outline-none pointer-coarse:size-9 transition-colors hover:bg-accent hover:text-icon active:bg-pressed focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** opencode-style turn: the user's prompt in a soft bubble on the right, the reply as plain prose with compact tool rows. */
export function Message({ message: m, isLast, running, onRegenerate, onAllow, onReject }: Props) {
  if (m.role === "user") {
    return (
      <div className="oc-reveal-host flex w-full flex-col items-end">
        <div className="ms-auto flex w-fit max-w-[min(82%,64ch)] flex-col items-end max-md:max-w-[85%]">
          <div className="inline-block select-text overflow-hidden whitespace-pre-wrap break-words rounded-[10px] bg-layer-2 px-3 py-2 text-[14px] leading-[150%] text-foreground [unicode-bidi:plaintext] max-md:[overflow-wrap:anywhere] max-md:rounded-2xl max-md:px-3.5 max-md:py-2.5 max-md:text-[15px]">
            {m.text}
          </div>
        </div>
        <div className="oc-reveal mt-2 flex h-5 items-center justify-end gap-2 pointer-coarse:mt-1 pointer-coarse:h-9">
          <CopyButton text={m.text} className={ACTION} />
        </div>
      </div>
    );
  }

  const streaming = running && isLast;
  const items = groupTools(m.tools);
  const canAct = !running;

  return (
    <div className="oc-reveal-host flex w-full min-w-0 flex-col">
      {items.length > 0 && (
        <div className="flex flex-col">
          {items.map((x) =>
            Array.isArray(x) ? (
              <ContextGroup key={x[0].id} tools={x} running={streaming} canAct={canAct} onAllow={onAllow} onReject={onReject} />
            ) : (
              <ToolCard key={x.id} tool={x} running={streaming} canAct={canAct} onAllow={onAllow} onReject={onReject} />
            ),
          )}
        </div>
      )}

      {m.text ? (
        <div className={items.length ? "mt-6" : undefined}>
          <Markdown>{m.text}</Markdown>
        </div>
      ) : streaming ? (
        <div className={items.length ? "mt-3" : undefined}>
          <Activity label="Thinking" />
        </div>
      ) : null}

      {m.text && streaming && (
        <div className="mt-3">
          <Activity label="Working" />
        </div>
      )}

      {/* opencode keeps the latest reply's actions shown; earlier replies reveal theirs on hover. */}
      {m.text && !streaming && (
        <div className={`${isLast ? "" : "oc-reveal "}-ml-0.5 mt-2 flex h-5 items-center gap-1 pointer-coarse:-ml-2 pointer-coarse:mt-1 pointer-coarse:h-9`}>
          <CopyButton text={m.text} className={ACTION} />
          {isLast && (
            <ActionButton label="Retry" onClick={onRegenerate}>
              <Icon name="refresh" size={14} />
            </ActionButton>
          )}
        </div>
      )}
    </div>
  );
}
