"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import type { ProviderId, ProviderStatus } from "@/shared/types";
import { Icon, type IconName } from "@/components/Icon";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";
import { useIsMobile, useIsTouch } from "@/lib/use-mobile";
import { BottomSheet, SheetOption, SheetSection } from "./BottomSheet";
import "./chat.css";

export const MODELS = [
  { id: "default", label: "Default", hint: "Your Claude Code default" },
  { id: "fable", label: "Fable", hint: "Newest frontier model" },
  { id: "opus", label: "Opus", hint: "Most capable" },
  { id: "sonnet", label: "Sonnet", hint: "Fast and balanced" },
  { id: "haiku", label: "Haiku", hint: "Quickest, lightest" },
];

export const GEMINI_MODELS = [
  { id: "default", label: "Default", hint: "Your Gemini CLI default" },
  { id: "pro", label: "Pro", hint: "Most capable" },
  { id: "flash", label: "Flash", hint: "Fast and balanced" },
  { id: "flash-lite", label: "Flash Lite", hint: "Quickest, lightest" },
];

export const PROVIDER_MODELS: Record<string, { name: string; models: { id: string; label: string; hint: string }[] }> = {
  claude: { name: "Claude", models: MODELS },
  gemini: { name: "Gemini", models: GEMINI_MODELS },
};

export const EFFORTS = [
  { id: "default", label: "Auto", hint: "Model decides" },
  { id: "low", label: "Low", hint: "Fastest" },
  { id: "medium", label: "Medium", hint: "" },
  { id: "high", label: "High", hint: "" },
  { id: "xhigh", label: "Extra high", hint: "" },
  { id: "max", label: "Max", hint: "Deepest thinking" },
];

export const PERMISSION_MODES = [
  { id: "acceptEdits", label: "Auto-accept edits", hint: "Ask before commands" },
  { id: "default", label: "Ask every time", hint: "Edits and commands" },
  { id: "plan", label: "Plan only", hint: "No changes made" },
];

interface Props {
  value: string;
  onChange: (v: string) => void;
  onSend: () => void;
  onStop: () => void;
  running: boolean;
  disabled: boolean;
  placeholder?: string;
  cwd: string | null;
  onPickFolder: () => void;
  model: string;
  onModel: (m: string, provider: ProviderId) => void;
  provider: ProviderId;
  providers: ProviderStatus[];
  /** Providers switched on in Settings → Providers (Claude is always on). */
  enabled: ProviderId[];
  permission: string;
  onPermission: (p: string) => void;
  mode: "chat" | "code";
  onMode?: (m: "chat" | "code") => void;
  effort: string;
  onEffort: (e: string) => void;
  className?: string;
  /** Rendered in the toolbar just before the send button (usage gauge). */
  extra?: React.ReactNode;
  /** Plan usage window (Claude Code's 5-hour limit), shown as a small ring + percentage left of send/stop. */
  limit?: Limit | null;
  /** Parallel agents: how many separate sessions one prompt starts (1 = normal). */
  agents?: number;
  onAgents?: (n: number) => void;
  /** Give each extra agent its own git worktree so they don't edit the same files. */
  worktrees?: boolean;
  onWorktrees?: (v: boolean) => void;
}

const AGENT_COUNTS = [1, 2, 3, 4];

/** opencode's composer placeholder copy. */
const PLACEHOLDER = "Ask anything, / for commands, @ for context…";

/** opencode's ghost-muted toolbar chip: 28px tall, muted text, a soft overlay on hover or while its menu is open. */
const chip =
  "inline-flex h-7 min-w-0 shrink-0 items-center gap-1.5 rounded-[6px] px-2 text-[13px] font-[440] leading-4 tracking-[-0.04px] text-muted-foreground outline-none transition-[background-color,color,opacity] hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring data-[popup-open]:bg-accent data-[popup-open]:text-foreground";

const Chevron = () => (
  <span className="-ml-0.5 -mr-1 flex shrink-0 text-faint">
    <Icon name="chevron-down" />
  </span>
);

/** A radio list item with a title and an optional muted hint, as in opencode's pickers. */
function Option({ label, hint }: { label: string; hint?: string }) {
  return (
    <div className="flex min-w-0 flex-col py-0.5">
      <span className="truncate">{label}</span>
      {hint && <span className="truncate text-[12px] text-faint">{hint}</span>}
    </div>
  );
}

function TipChip({ tip, children }: { tip: ReactNode; children: ReactNode }) {
  return (
    <Tooltip>
      {children}
      <TooltipContent>{tip}</TooltipContent>
    </Tooltip>
  );
}

type LimitWindow = { label: string; pct: number; resets: string };
type Limit = { pct: number; label: string; resets: string; windows?: LimitWindow[]; updated?: string };

// opencode's black-and-white look: the used share is drawn in the text colour; red only when nearly out.
const toneText = (pct: number) => (pct >= 90 ? "text-destructive" : undefined);
const toneBar = (pct: number) => (pct >= 90 ? "bg-destructive" : "bg-foreground");

/**
 * The plan-limit readout: a 14px ring with the 5-hour share drawn, then "{pct}%". Click it for a card with every
 * window (5-hour and weekly), each with a bar in Firecave's accent and when it resets.
 */
function LimitReadout({ limit, className }: { limit: Limit; className?: string }) {
  const pct = Math.max(0, Math.min(100, Math.round(limit.pct)));
  const r = 5.5;
  const c = 2 * Math.PI * r;
  const windows = limit.windows?.length ? limit.windows : [{ label: limit.label || "5-hour limit", pct: limit.pct, resets: limit.resets }];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger
        aria-label={`Plan usage: ${limit.label || "5-hour limit"} ${pct}% used`}
        className={cn(
          "inline-flex h-7 shrink-0 items-center gap-1 rounded-[6px] px-1.5 text-[12px] leading-4 text-muted-foreground tabular-nums outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring data-[popup-open]:bg-accent data-[popup-open]:text-foreground",
          className,
        )}
      >
        <svg viewBox="0 0 14 14" className="size-3.5 shrink-0 -rotate-90" aria-hidden>
          <circle cx="7" cy="7" r={r} fill="none" stroke="var(--border-strong)" strokeWidth="1.5" />
          {pct > 0 && (
            <circle cx="7" cy="7" r={r} fill="none" stroke="currentColor" className={toneText(pct) ?? "text-foreground"} strokeWidth="1.5" strokeDasharray={`${(pct / 100) * c} ${c}`} strokeLinecap="round" />
          )}
        </svg>
        <span className={toneText(pct)}>{pct}%</span>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" side="top" sideOffset={8} className="w-80 p-0">
        <div className="flex flex-col gap-3.5 px-4 py-3.5">
          {windows.map((w) => {
            const v = Math.max(0, Math.min(100, Math.round(w.pct)));
            return (
              <div key={w.label} className="flex flex-col gap-1.5">
                <div className="flex items-baseline justify-between gap-2 text-[13px] leading-5">
                  <span className="font-[530] text-foreground">{w.label}</span>
                  <span className={cn("tabular-nums text-muted-foreground", toneText(v))}>{v}%</span>
                </div>
                <div className="h-1 overflow-hidden rounded-full bg-layer-3">
                  <div className={cn("h-full rounded-full transition-[width]", toneBar(v))} style={{ width: `${v}%` }} />
                </div>
                {w.resets && <span className="text-[12px] leading-4 text-faint">{w.resets}</span>}
              </div>
            );
          })}
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const ADD_ITEMS: { icon: IconName; label: string; shortcut: string }[] = [
  { icon: "photo", label: "Attach files", shortcut: "Ctrl U" },
  { icon: "prompt", label: "Commands", shortcut: "/" },
  { icon: "file-document", label: "Context", shortcut: "@" },
  { icon: "terminal", label: "Shell", shortcut: "!" },
];

export function Composer(p: Props) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const mobile = useIsMobile();
  const touch = useIsTouch();
  // Phones: 1 to 6 lines of 24px text plus padding; desktop: up to ~10 lines.
  const maxHeight = mobile ? 160 : 240;

  // Auto-grow; re-measure when the width changes (wrapping changes the height).
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => {
      el.style.height = "auto";
      el.style.height = Math.min(el.scrollHeight, maxHeight) + "px";
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [p.value, maxHeight]);

  const canSend = !p.disabled && !!p.value.trim();
  /** Built-in CLIs have fixed model lists; API providers list the model ids the user entered. */
  const modelsFor = (id: ProviderId) => {
    if (PROVIDER_MODELS[id]) return PROVIDER_MODELS[id];
    const st = p.providers.find((x) => x.id === id);
    return { name: st?.name ?? "API", models: (st?.models ?? []).map((m) => ({ id: m, label: m, hint: "Chat only · your API key" })) };
  };
  const pm = modelsFor(p.provider);
  const model = pm.models.find((m) => m.id === p.model) ?? pm.models[0];
  const usable = p.providers.filter((x) => x.installed && (x.id === "claude" || x.kind === "api" || p.enabled.includes(x.id)));
  const effort = EFFORTS.find((e) => e.id === p.effort) ?? EFFORTS[0];
  const perm = PERMISSION_MODES.find((m) => m.id === p.permission) ?? PERMISSION_MODES[0];

  if (mobile)
    return (
      <MobileComposer
        p={p}
        taRef={ref}
        touch={touch}
        canSend={canSend}
        modelsFor={modelsFor}
        usable={usable}
        modelLabel={model?.label ?? "Select model"}
        providerName={pm.name}
        effortLabel={effort.label}
        permLabel={perm.label}
      />
    );

  return (
    <div className={cn("mx-auto w-full max-w-[744px] px-3 pb-3", p.className)}>
      <form
        className="oc-composer group/composer relative w-full overflow-clip rounded-xl bg-background shadow-raised dark:bg-layer-1"
        onSubmit={(e) => {
          e.preventDefault();
          if (canSend && !p.running) p.onSend();
        }}
        onMouseDown={(e) => {
          // Clicking the composer's empty space puts the caret in the editor, as opencode does.
          if (e.target === e.currentTarget) {
            e.preventDefault();
            ref.current?.focus();
          }
        }}
      >
        <textarea
          ref={ref}
          value={p.value}
          onChange={(e) => p.onChange(e.target.value)}
          onKeyDown={(e) => {
            // On touch devices Enter is a newline (the soft keyboard has no Shift+Enter); send with the button.
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !touch) {
              e.preventDefault();
              if (canSend && !p.running) p.onSend();
            }
          }}
          rows={1}
          disabled={p.disabled}
          placeholder={p.placeholder ?? PLACEHOLDER}
          className="relative z-10 block max-h-60 min-h-11 w-full resize-none bg-transparent pb-2 pe-3 ps-4 pt-4 text-[13px] font-[440] leading-5 text-foreground outline-none placeholder:text-faint disabled:opacity-60"
        />

        <div className="flex h-11 shrink-0 items-center px-2">
          {/* Add menu */}
          <div className="flex shrink-0 items-center">
            <DropdownMenu>
              <TipChip tip="Add">
                <TooltipTrigger render={<DropdownMenuTrigger className={cn(chip, "w-7 justify-center px-0")} aria-label="Add" />}>
                  <Icon name="plus" />
                </TooltipTrigger>
              </TipChip>
              <DropdownMenuContent align="start" side="top" sideOffset={8} className="w-60">
                <DropdownMenuGroup>
                  {ADD_ITEMS.map((it) => (
                    <DropdownMenuItem key={it.label} disabled>
                      <Icon name={it.icon} className="text-faint" />
                      {it.label}
                      <DropdownMenuShortcut>{it.shortcut}</DropdownMenuShortcut>
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuItem disabled={p.mode === "chat"} onClick={() => p.onPickFolder()}>
                    <Icon name="folder" className="text-faint" />
                    Project folder…
                  </DropdownMenuItem>
                </DropdownMenuGroup>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>

          {/* Selectors: agent-like permission mode, model, thinking variant, project. */}
          <div className="oc-composer-controls me-3 ms-1 h-full min-w-0 flex-1 overflow-x-auto overscroll-x-contain">
            <div className="flex h-full w-max min-w-full items-center gap-0.5">
              {p.mode === "code" && (
                <DropdownMenu>
                  <TipChip tip="Choose permission mode">
                    <TooltipTrigger render={<DropdownMenuTrigger className={cn(chip, "max-w-[220px]")} />}>
                      <span className="truncate leading-5">{perm.label}</span>
                      <Chevron />
                    </TooltipTrigger>
                  </TipChip>
                  <DropdownMenuContent align="start" side="top" sideOffset={8} className="w-60">
                    <DropdownMenuGroup>
                      <DropdownMenuLabel>Permissions</DropdownMenuLabel>
                      <DropdownMenuRadioGroup value={p.permission} onValueChange={p.onPermission}>
                        {PERMISSION_MODES.map((m) => (
                          <DropdownMenuRadioItem key={m.id} value={m.id}>
                            <Option label={m.label} hint={m.hint} />
                          </DropdownMenuRadioItem>
                        ))}
                      </DropdownMenuRadioGroup>
                    </DropdownMenuGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}

              <DropdownMenu>
                <TipChip tip="Choose model">
                  <TooltipTrigger render={<DropdownMenuTrigger className={cn(chip, "max-w-[280px] justify-start")} />}>
                    <span className="flex min-w-0 whitespace-nowrap leading-4">
                      <bdi className="min-w-0 shrink-[2] truncate text-faint">{pm.name}</bdi>
                      <span className="oc-slash" aria-hidden="true" />
                      <bdi className="min-w-0 truncate">{model?.label ?? "Select model"}</bdi>
                    </span>
                    <Chevron />
                  </TooltipTrigger>
                </TipChip>
                <DropdownMenuContent align="start" side="top" sideOffset={8} className="max-h-[min(420px,var(--available-height))] w-64">
                  {(usable.length ? usable : [{ id: "claude" as ProviderId, name: "Claude Code", loggedIn: true, installed: true }]).map((prov) => (
                    <DropdownMenuGroup key={prov.id}>
                      <DropdownMenuLabel className="flex items-center justify-between">
                        {modelsFor(prov.id).name}
                        {!prov.loggedIn && <span className="text-[11px] font-normal text-warning">not signed in</span>}
                      </DropdownMenuLabel>
                      <DropdownMenuRadioGroup value={p.provider === prov.id ? p.model : ""} onValueChange={(v) => p.onModel(v, prov.id)}>
                        {modelsFor(prov.id).models.map((m) => (
                          <DropdownMenuRadioItem key={prov.id + m.id} value={m.id}>
                            <Option label={m.label} hint={m.hint} />
                          </DropdownMenuRadioItem>
                        ))}
                      </DropdownMenuRadioGroup>
                    </DropdownMenuGroup>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>

              {p.provider === "claude" && (
                <DropdownMenu>
                  <TipChip tip="Choose thinking effort">
                    <TooltipTrigger render={<DropdownMenuTrigger className={cn(chip, p.effort === "default" && "oc-variant-default")} />}>
                      <span className="truncate leading-5">{effort.label}</span>
                      <Chevron />
                    </TooltipTrigger>
                  </TipChip>
                  <DropdownMenuContent align="start" side="top" sideOffset={8} className="w-52">
                    <DropdownMenuGroup>
                      <DropdownMenuLabel>Thinking effort</DropdownMenuLabel>
                      <DropdownMenuRadioGroup value={p.effort} onValueChange={p.onEffort}>
                        {EFFORTS.map((e) => (
                          <DropdownMenuRadioItem key={e.id} value={e.id}>
                            <Option label={e.label} hint={e.hint} />
                          </DropdownMenuRadioItem>
                        ))}
                      </DropdownMenuRadioGroup>
                    </DropdownMenuGroup>
                  </DropdownMenuContent>
                </DropdownMenu>
              )}

              {p.onAgents && (
                <DropdownMenu>
                  <TipChip tip="Run several agents on the same prompt, each in its own session">
                    <TooltipTrigger render={<DropdownMenuTrigger className={cn(chip, (p.agents ?? 1) > 1 && "text-foreground")} />}>
                      <Icon name="sessions-stack" className="shrink-0" />
                      <span className="truncate leading-5">{(p.agents ?? 1) === 1 ? "1 agent" : `${p.agents} agents`}</span>
                      <Chevron />
                    </TooltipTrigger>
                  </TipChip>
                  <DropdownMenuContent align="start" side="top" sideOffset={8} className="w-64">
                    <DropdownMenuGroup>
                      <DropdownMenuLabel>Parallel agents</DropdownMenuLabel>
                      <DropdownMenuRadioGroup value={String(p.agents ?? 1)} onValueChange={(v) => p.onAgents?.(Number(v))}>
                        {AGENT_COUNTS.map((n) => (
                          <DropdownMenuRadioItem key={n} value={String(n)}>
                            <Option label={n === 1 ? "1 agent" : `${n} agents`} hint={n === 1 ? "One session" : `${n} sessions work on the same prompt at once`} />
                          </DropdownMenuRadioItem>
                        ))}
                      </DropdownMenuRadioGroup>
                    </DropdownMenuGroup>
                    {p.onWorktrees && p.mode === "code" && (
                      <>
                        <DropdownMenuSeparator />
                        <DropdownMenuItem closeOnClick={false} onClick={() => p.onWorktrees?.(!p.worktrees)}>
                          <Icon name={p.worktrees ? "check" : "outline-worktree"} className="text-icon-muted" />
                          <Option label="Separate git worktrees" hint="Each extra agent gets its own copy and branch" />
                        </DropdownMenuItem>
                      </>
                    )}
                  </DropdownMenuContent>
                </DropdownMenu>
              )}

              {p.mode === "code" && (
                <TipChip tip={p.cwd ?? "Choose the folder Claude works in"}>
                  <TooltipTrigger render={<button type="button" onClick={p.onPickFolder} className={cn(chip, "max-w-[200px]", p.cwd && "text-foreground")} />}>
                    <Icon name="folder" className={cn("shrink-0", p.cwd ? "text-muted-foreground" : "text-faint")} />
                    <span className="truncate leading-5">{p.cwd ? p.cwd.split(/[\\/]/).pop() : "Select project"}</span>
                  </TooltipTrigger>
                </TipChip>
              )}
            </div>
          </div>

          {/* Actions */}
          <div className="flex shrink-0 items-center gap-1">
            {p.extra}
            {p.limit && <LimitReadout limit={p.limit} className="me-1" />}
            {p.running ? (
              <TipChip tip="Stop">
                <TooltipTrigger
                  render={<button type="button" className="btn-submit flex size-7 items-center justify-center rounded-md p-[6px] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2" onClick={p.onStop} aria-label="Stop" />}
                >
                  <Icon name="stop" />
                </TooltipTrigger>
              </TipChip>
            ) : (
              <TipChip tip="Send">
                <TooltipTrigger
                  render={
                    <button
                      type="submit"
                      className="btn-submit flex size-7 items-center justify-center rounded-md p-[6px] outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                      disabled={!canSend}
                      aria-label="Send"
                    />
                  }
                >
                  <Icon name="arrow-up" />
                </TooltipTrigger>
              </TipChip>
            )}
          </div>
        </div>
      </form>
    </div>
  );
}

type ModelList = { name: string; models: { id: string; label: string; hint: string }[] };

/**
 * Phone composer, after opencode's touch composer: a full-width editor with 16px text that grows 1→6 lines,
 * then one compact row — "+" menu, a single settings chip (permissions, model, effort, project) and a 40px round send/stop.
 * Every menu opens as a bottom sheet.
 */
function MobileComposer({
  p,
  taRef,
  touch,
  canSend,
  modelsFor,
  usable,
  modelLabel,
  providerName,
  effortLabel,
  permLabel,
}: {
  p: Props;
  taRef: RefObject<HTMLTextAreaElement | null>;
  touch: boolean;
  canSend: boolean;
  modelsFor: (id: ProviderId) => ModelList;
  usable: ProviderStatus[];
  modelLabel: string;
  providerName: string;
  effortLabel: string;
  permLabel: string;
}) {
  const [sheet, setSheet] = useState<null | "add" | "settings">(null);
  const close = () => setSheet(null);
  const folder = p.cwd ? (p.cwd.split(/[\/]/).pop() ?? p.cwd) : null;
  const providers = usable.length ? usable : [{ id: "claude" as ProviderId, name: "Claude Code", loggedIn: true, installed: true } as ProviderStatus];

  // Compact summary on the chip: model, then effort and project when they say something.
  const summary = [p.provider === "claude" ? modelLabel : `${providerName} / ${modelLabel}`, p.provider === "claude" && p.effort !== "default" ? effortLabel : null, p.mode === "code" ? (folder ?? "No project") : null].filter(Boolean);

  const pickFolder = () => {
    close();
    p.onPickFolder();
  };

  return (
    <div className={cn("w-full px-2 pb-[max(8px,env(safe-area-inset-bottom))]", p.className)}>
      <form
        className="oc-composer relative w-full overflow-clip rounded-2xl bg-background shadow-raised dark:bg-layer-1"
        onSubmit={(e) => {
          e.preventDefault();
          if (canSend && !p.running) p.onSend();
        }}
      >
        <textarea
          ref={taRef}
          value={p.value}
          onChange={(e) => p.onChange(e.target.value)}
          onKeyDown={(e) => {
            // A hardware keyboard on a narrow window keeps Enter-to-send; soft keyboards get a newline.
            if (!touch && e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault();
              if (canSend && !p.running) p.onSend();
            }
          }}
          rows={1}
          enterKeyHint={touch ? "enter" : "send"}
          disabled={p.disabled}
          placeholder={p.placeholder ?? PLACEHOLDER}
          className="touch-input relative z-10 block max-h-40 w-full resize-none bg-transparent px-4 pb-1 pt-3 text-[16px] font-[440] leading-6 text-foreground outline-none placeholder:text-faint disabled:opacity-60"
        />

        <div className="flex h-12 min-w-0 items-center gap-1 px-1.5 pb-1">
          <button
            type="button"
            aria-label="Add"
            onClick={() => setSheet("add")}
            className="flex size-10 shrink-0 items-center justify-center rounded-full text-muted-foreground outline-none active:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
          >
            <Icon name="plus" size={18} />
          </button>

          <button
            type="button"
            aria-label="Session settings"
            aria-haspopup="dialog"
            onClick={() => setSheet("settings")}
            className={cn(
              "flex h-9 min-w-0 shrink items-center gap-1.5 rounded-full px-3 text-[14px] font-[440] text-muted-foreground outline-none active:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
              sheet === "settings" && "bg-accent text-foreground",
            )}
          >
            <Icon name="sliders" className="shrink-0 text-faint" />
            <span className="min-w-0 truncate">{summary.join(" · ")}</span>
            <Icon name="chevron-down" size={14} className="shrink-0 text-faint" />
          </button>

          <div className="ms-auto flex shrink-0 items-center gap-1">
            {p.extra}
            {p.limit && <LimitReadout limit={p.limit} />}
            {p.running ? (
              <button
                type="button"
                onClick={p.onStop}
                aria-label="Stop"
                className="btn-submit flex size-10 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <Icon name="stop" size={18} />
              </button>
            ) : (
              <button
                type="submit"
                disabled={!canSend}
                aria-label="Send"
                className="btn-submit flex size-10 items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <Icon name="arrow-up" size={18} />
              </button>
            )}
          </div>
        </div>
      </form>

      <BottomSheet open={sheet === "add"} onOpenChange={(o) => !o && close()} title="Add">
        <SheetSection label="Attach">
          {ADD_ITEMS.map((it) => (
            <SheetOption key={it.label} icon={it.icon} label={it.label} disabled onSelect={close} />
          ))}
        </SheetSection>
        {p.mode === "code" && (
          <SheetSection label="Project">
            <SheetOption icon="folder" label="Project folder…" hint={p.cwd ?? undefined} onSelect={pickFolder} />
          </SheetSection>
        )}
      </BottomSheet>

      <BottomSheet open={sheet === "settings"} onOpenChange={(o) => !o && close()} title="Session">
        {p.mode === "code" && (
          <SheetSection label="Project">
            <SheetOption
              icon="folder"
              label={folder ?? "Select project"}
              hint={p.cwd ?? "Choose the folder Claude works in"}
              trailing={<Icon name="chevron-right" className="shrink-0 text-faint" />}
              onSelect={pickFolder}
            />
          </SheetSection>
        )}

        {p.mode === "code" && (
          <SheetSection label={`Permissions · ${permLabel}`}>
            {PERMISSION_MODES.map((m) => (
              <SheetOption key={m.id} label={m.label} hint={m.hint} selected={p.permission === m.id} onSelect={() => p.onPermission(m.id)} />
            ))}
          </SheetSection>
        )}

        {providers.map((prov) => {
          const list = modelsFor(prov.id);
          return (
            <SheetSection
              key={prov.id}
              label={`Model · ${list.name}`}
              aside={!prov.loggedIn ? <span className="normal-case tracking-normal text-warning">not signed in</span> : undefined}
            >
              {list.models.map((m) => (
                <SheetOption
                  key={prov.id + m.id}
                  label={m.label}
                  hint={m.hint}
                  selected={p.provider === prov.id && p.model === m.id}
                  onSelect={() => {
                    p.onModel(m.id, prov.id);
                    close();
                  }}
                />
              ))}
            </SheetSection>
          );
        })}

        {p.provider === "claude" && (
          <SheetSection label={`Thinking effort · ${effortLabel}`}>
            {EFFORTS.map((e) => (
              <SheetOption key={e.id} label={e.label} hint={e.hint || undefined} selected={p.effort === e.id} onSelect={() => p.onEffort(e.id)} />
            ))}
          </SheetSection>
        )}

        {p.onAgents && (
          <SheetSection label={`Parallel agents · ${p.agents ?? 1}`}>
            {AGENT_COUNTS.map((n) => (
              <SheetOption key={n} label={n === 1 ? "1 agent" : `${n} agents`} selected={(p.agents ?? 1) === n} onSelect={() => p.onAgents?.(n)} />
            ))}
          </SheetSection>
        )}
      </BottomSheet>
    </div>
  );
}
