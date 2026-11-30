"use client";

import type { ReactNode } from "react";
import type { ChatMessage, ToolCall } from "@/shared/types";
import { CopyButton } from "@/components/CopyButton";
import { useEffect, useState } from "react";
import { Brain, ChevronRight, Clock, RotateCcw, Image as ImageIcon } from "lucide-react";
import { Markdown } from "@/components/Markdown";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { ContextGroup, ToolCard, isContextTool } from "./ToolCard";
import { Spinner } from "./Spinner";
import { IssueTagChip } from "./Composer";
import "./chat.css";

interface Props {
  message: ChatMessage;
  isLast: boolean;
  /** Sent while Claude was busy: waits in the live session until the current reply ends. */
  queued?: boolean;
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

/** The faint "Thinking" / "Working" line: Orca's working row, a small spinner and a shimmering label. */
function Activity({ label }: { label: string }) {
  return (
    <div className="flex min-h-6.5 items-center gap-2 text-[14px] leading-5 text-[var(--chat-foreground-faint)]">
      <Spinner />
      <span className="oc-shimmer">{label}</span>
    </div>
  );
}

/** "8s", "1m 12s" */
function duration(ms: number): string {
  const s = Math.max(1, Math.round(ms / 1000));
  return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`;
}

/**
 * Orca's turn block: one line ("Working…" while it runs, "Worked for 24s · 12 steps" after) with an arrow that unfolds
 * the work — Claude's thinking ("Thought for 21s") and every step. Approvals waiting on you always stay visible.
 */
function WorkBlock({
  m,
  items,
  streaming,
  canAct,
  hasText,
  onAllow,
  onReject,
}: {
  m: ChatMessage;
  items: (ToolCall | ToolCall[])[];
  streaming: boolean;
  canAct: boolean;
  hasText: boolean;
  onAllow: (t: ToolCall) => void;
  onReject: (t: ToolCall) => void;
}) {
  const [open, setOpen] = useState(false);
  const [thoughtOpen, setThoughtOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!streaming) return;
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, [streaming]);

  const steps = m.tools.length;
  const thinking = m.thinking?.trim();
  if (!streaming && !steps && !thinking) return null;

  const started = m.startedAt;
  const elapsed = started ? (streaming ? now : (m.endedAt ?? now)) - started : 0;
  const last = m.tools[m.tools.length - 1];
  const phase = !steps && !hasText ? "Thinking" : "Working";
  const label = streaming ? phase : started && elapsed > 0 ? `Worked for ${duration(elapsed)}` : "Worked";
  const waiting = m.tools.filter((t) => t.denied?.state === "pending");

  return (
    <div className="flex flex-col">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="group/work flex min-h-7 w-fit max-w-full items-center gap-2 rounded-md text-[14px] leading-5 text-[var(--chat-foreground-faint)] outline-none hover:text-[var(--chat-foreground)] focus-visible:ring-2 focus-visible:ring-ring"
      >
        {streaming ? <Spinner /> : null}
        <span className={streaming ? "oc-shimmer" : undefined}>{label}</span>
        {streaming && started && elapsed >= 1000 && <span className="tabular-nums">{duration(elapsed)}</span>}
        {steps > 0 && (
          <span className="tabular-nums">
            · {steps} step{steps === 1 ? "" : "s"}
          </span>
        )}
        <ChevronRight className={`size-3.5 shrink-0 transition-transform ${open ? "rotate-90" : ""}`} strokeWidth={2} />
      </button>
      {/* While it runs and is folded, the latest step peeks out under the line. */}
      {streaming && !open && last && (
        <div className="ms-5 truncate text-[12px] leading-5 text-[var(--chat-foreground-faint)] opacity-80">{last.name}</div>
      )}

      {open && (
        <div className="mt-1 ms-1.5 flex flex-col gap-px border-s border-[var(--border-muted)] ps-3">
          {thinking && (
            <div className="mb-1">
              <button
                type="button"
                aria-expanded={thoughtOpen}
                onClick={() => setThoughtOpen((o) => !o)}
                className="flex min-h-6.5 items-center gap-1.5 text-[13px] text-[var(--chat-foreground-faint)] outline-none hover:text-[var(--chat-foreground)]"
              >
                <Brain className="size-3.5" strokeWidth={1.75} />
                {m.thinkingMs ? `Thought for ${duration(m.thinkingMs)}` : streaming ? "Thinking" : "Thoughts"}
                <ChevronRight className={`size-3.5 transition-transform ${thoughtOpen ? "rotate-90" : ""}`} strokeWidth={2} />
              </button>
              {thoughtOpen && (
                <div className="max-h-80 overflow-y-auto whitespace-pre-wrap py-1 ps-5 text-[13px] leading-relaxed text-[var(--chat-foreground-faint)]">{thinking}</div>
              )}
            </div>
          )}
          {items.map((x) =>
            Array.isArray(x) ? (
              <ContextGroup key={x[0].id} tools={x} running={streaming} canAct={canAct} onAllow={onAllow} onReject={onReject} />
            ) : (
              <ToolCard key={x.id} tool={x} running={streaming} canAct={canAct} onAllow={onAllow} onReject={onReject} />
            ),
          )}
        </div>
      )}

      {!open && waiting.length > 0 && (
        <div className="mt-1 flex flex-col gap-px">
          {waiting.map((t) => (
            <ToolCard key={t.id} tool={t} running={streaming} canAct={canAct} onAllow={onAllow} onReject={onReject} />
          ))}
        </div>
      )}
    </div>
  );
}

/** Orca's message actions: 24px ghost squares in the faint chat colour (copy, retry). */
const ACTION = "h-6 min-w-6 rounded-md px-0";

function ActionButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <Tooltip>
      <TooltipTrigger
        render={
          <button
            type="button"
            onClick={onClick}
            aria-label={label}
            className="flex size-6 items-center justify-center rounded-md text-[var(--chat-foreground-faint)] outline-none pointer-coarse:size-9 transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
          />
        }
      >
        {children}
      </TooltipTrigger>
      <TooltipContent>{label}</TooltipContent>
    </Tooltip>
  );
}

/** Orca-style turn: the user's prompt in a bordered bubble on the right, the reply as plain prose with tool lines. */
export function Message({ message: m, isLast, running, queued, onRegenerate, onAllow, onReject }: Props) {
  if (m.role === "user") {
    return (
      <div className="oc-reveal-host flex w-full flex-col items-end gap-0.5">
        <div className="ms-auto flex w-fit min-w-0 max-w-[80%] flex-col items-end gap-1.5 max-md:max-w-[85%]">
          {m.issue && (
            <a href={m.issue.url} target="_blank" rel="noreferrer" className="max-w-full rounded-[8px] outline-none hover:opacity-80 focus-visible:ring-2 focus-visible:ring-ring">
              <IssueTagChip issue={m.issue} />
            </a>
          )}
          {m.images && m.images.length > 0 && (
            <div className="flex flex-wrap justify-end gap-1.5">
              {m.images.map((src, i) => (
                <a key={i} href={src} target="_blank" rel="noreferrer" className="group/img relative block overflow-hidden rounded-[10px] shadow-[inset_0_0_0_0.5px_var(--border-muted)]" title={`Image #${i + 1}`}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={src} alt={`Image #${i + 1}`} className="block max-h-40 max-w-[220px] object-cover" />
                  <span className="absolute bottom-1 left-1 rounded-[4px] bg-black/60 px-1 text-[10px] font-medium leading-4 text-white">Image #{i + 1}</span>
                </a>
              ))}
            </div>
          )}
          {m.text && (
          <div className="inline-block min-w-0 select-text overflow-hidden whitespace-pre-wrap break-words rounded-xl border border-[var(--chat-user-border)] bg-[var(--chat-user-surface)] px-3.5 py-2.5 text-[14px] leading-relaxed text-[var(--chat-foreground-strong)] [unicode-bidi:plaintext] max-md:[overflow-wrap:anywhere] max-md:text-[15px]">
            {m.images?.length
              ? m.text.split(/(\[Image #\d+\])/).map((part, i) =>
                  i % 2 === 1 ? (
                    <span key={i} className="mx-px inline-flex items-center gap-1 rounded-[5px] border border-[var(--border-strong)] bg-secondary px-1.5 align-baseline text-[12px] leading-[18px] text-muted-foreground">
                      <ImageIcon className="size-3 shrink-0" aria-hidden />
                      {part.slice(1, -1)}
                    </span>
                  ) : (
                    part
                  ),
                )
              : m.text}
          </div>
          )}
        </div>
        <div className="oc-reveal flex h-6 items-center justify-end gap-1 pointer-coarse:h-9">
          <CopyButton text={m.text} className={ACTION} />
        </div>
      </div>
    );
  }

  const streaming = running;
  const items = groupTools(m.tools);
  const canAct = !running;

  return (
    <div className="oc-reveal-host flex w-full min-w-0 flex-col text-[14px] leading-relaxed text-[var(--chat-foreground)]">
      {queued ? (
        <div className="flex min-h-7 items-center gap-2 text-[14px] leading-5 text-[var(--chat-foreground-faint)]">
          <Clock className="size-3.5" strokeWidth={1.75} />
          Queued: Claude answers this after the current reply
        </div>
      ) : (
        <WorkBlock m={m} items={items} streaming={streaming} canAct={canAct} hasText={!!m.text} onAllow={onAllow} onReject={onReject} />
      )}

      {m.text && (
        <div className={items.length || streaming || m.thinking ? "mt-3" : undefined}>
          <Markdown>{m.text}</Markdown>
        </div>
      )}

      {/* opencode keeps the latest reply's actions shown; earlier replies reveal theirs on hover. */}
      {m.text && !streaming && (
        <div className={`${isLast ? "" : "oc-reveal "}-ml-1 mt-1.5 flex h-6 w-fit select-none items-center gap-0.5 pointer-coarse:-ml-2 pointer-coarse:mt-1 pointer-coarse:h-9`}>
          <CopyButton text={m.text} className={ACTION} />
          {isLast && (
            <ActionButton label="Retry" onClick={onRegenerate}>
              <RotateCcw className="size-3.5" />
            </ActionButton>
          )}
        </div>
      )}
    </div>
  );
}
