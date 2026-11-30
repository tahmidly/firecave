"use client";

import { useEffect, useRef, useState, type ReactNode, type RefObject } from "react";
import type { IssueTag, ProviderId, ProviderStatus } from "@/shared/types";
import { Ticket } from "lucide-react";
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
import { ModelPicker } from "./ModelPicker";
import { SlashMenu, matchCommands, type SlashCommand } from "./SlashMenu";
import "./chat.css";

export const MODELS = [
  { id: "default", label: "Default", hint: "Your Claude Code default" },
  { id: "fable", label: "Fable 5.2", hint: "For your toughest challenges" },
  { id: "opus", label: "Opus 5.5", hint: "For complex work and everyday tasks" },
  { id: "sonnet", label: "Sonnet 5.5", hint: "Most efficient for simpler tasks" },
  { id: "haiku", label: "Haiku 5.5", hint: "Fastest for quick answers" },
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
  { id: "default", label: "Auto", short: "Auto", hint: "Model decides" },
  { id: "low", label: "Low", short: "Low", hint: "Fastest" },
  { id: "medium", label: "Medium", short: "Med", hint: "" },
  { id: "high", label: "High", short: "High", hint: "" },
  { id: "xhigh", label: "Extra high", short: "XHigh", hint: "" },
  { id: "max", label: "Max", short: "Max", hint: "Deepest thinking" },
];

export const PERMISSION_MODES = [
  { id: "auto", label: "Auto", hint: "Edits and commands run on their own; risky actions ask" },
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
  /** "+" menu: attach files (as @mentions) and open a shell. Commands / Context are handled here. */
  onAttach?: () => void;
  onShell?: () => void;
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
  /** Subagents: "off", "auto" or a count ("2"…"5"). Claude is told to split the work across that many parallel subagents. */
  subagents?: string;
  onSubagents?: (v: string) => void;
  /** Project switcher chip, shown in the toolbar after the model and effort (Code mode). */
  project?: React.ReactNode;
  /** Claude Code fast mode for this session. */
  fast?: boolean;
  onFast?: (v: boolean) => void;
  /** Why fast mode is unavailable (from the CLI), shown under the toggle. */
  fastNote?: string;
  /** Row under the input box (computer · project · branch). */
  footer?: React.ReactNode;
  /** Images attached to the next message (shown as thumbnails above the text). */
  images?: ComposerImage[];
  /** Add images: paste, drop, or "+" → Attach image. Unset = images not supported (e.g. not Claude Code). */
  onAddImages?: (files: File[]) => Promise<number> | number | void;
  onRemoveImage?: (id: string) => void;
  /** A ticket attached to the next message (from Tasks): shown as a tag; the full ticket goes to the agent on send. */
  issue?: IssueTag | null;
  onRemoveIssue?: () => void;
  /** Slash commands for the "/" menu (from the agent CLI). */
  commands?: SlashCommand[];
}

/** The ticket tag: tracker mark, key and title, like a link card in the box. */
export function IssueTagChip({ issue, onRemove, className }: { issue: IssueTag; onRemove?: () => void; className?: string }) {
  return (
    <span
      title={`${issue.key} · ${issue.title}\n${issue.url}`}
      className={cn(
        "inline-flex h-7 max-w-full min-w-0 items-center gap-1.5 rounded-[8px] bg-layer-1 ps-2 text-[12px] leading-4 text-foreground shadow-[inset_0_0_0_0.5px_var(--border-strong)] dark:bg-layer-2",
        onRemove ? "pe-1" : "pe-2.5",
        className,
      )}
    >
      <Ticket className="size-3.5 shrink-0 text-[#2684ff]" strokeWidth={2} aria-hidden />
      <span className="shrink-0 font-mono text-[11px] font-medium text-muted-foreground">{issue.key}</span>
      <span className="min-w-0 truncate">{issue.title}</span>
      {onRemove && (
        <button
          type="button"
          aria-label={`Remove ${issue.key}`}
          onClick={onRemove}
          className="ms-0.5 flex size-5 shrink-0 items-center justify-center rounded-[5px] text-icon-muted outline-none hover:bg-accent hover:text-icon focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Icon name="close" size={12} />
        </button>
      )}
    </span>
  );
}

/** An image waiting to be sent: a small preview for the thumbnail. */
export interface ComposerImage {
  id: string;
  name: string;
  preview: string;
}

/** "[Image #3]" in the text: the reference to the third attached image (split keeps it as its own part). */
export const IMAGE_TOKEN = /(\[Image #\d+\])/;

/** Image files out of a paste / drop / file picker. */
const imageFiles = (list: FileList | File[] | null | undefined) => [...(list ?? [])].filter((f) => /^image\/(png|jpe?g|gif|webp)$/i.test(f.type));

/** Orca's attachment strip: 56px thumbnails with a remove button and their "#n" (the number used in the message). */
function ImageStrip({ images, onRemove }: { images: ComposerImage[]; onRemove?: (id: string) => void }) {
  if (!images.length) return null;
  return (
    <div className="flex flex-col gap-2 px-3 pt-3">
    <div className="flex flex-wrap gap-2">
      {images.map((im, i) => (
        <div key={im.id} className="group/img relative size-14 shrink-0 overflow-hidden rounded-[8px] bg-layer-1 shadow-[inset_0_0_0_0.5px_var(--border-muted)]" title={im.name}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={im.preview} alt={`Image #${i + 1}`} className="size-full object-cover" />
          <span aria-hidden className="pointer-events-none absolute bottom-0.5 left-0.5 rounded-full bg-background/85 px-1 text-[10px] font-medium leading-4 text-foreground tabular-nums">#{i + 1}</span>
          {onRemove && (
            <button
              type="button"
              aria-label={`Remove image #${i + 1}`}
              onClick={() => onRemove(im.id)}
              className="absolute top-0.5 right-0.5 flex size-5 items-center justify-center rounded-full bg-background/90 text-foreground shadow-[0_0_0_0.5px_var(--border-strong)] outline-none hover:bg-background focus-visible:ring-2 focus-visible:ring-ring"
            >
              <Icon name="close" size={12} />
            </button>
          )}
        </div>
      ))}
    </div>
    </div>
  );
}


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

type AddKind = "image" | "attach" | "commands" | "context" | "shell";
const ADD_ITEMS: { id: AddKind; icon: IconName; label: string; shortcut: string }[] = [
  { id: "image", icon: "photo", label: "Attach image", shortcut: "Ctrl V" },
  { id: "attach", icon: "file-document", label: "Attach files", shortcut: "Ctrl U" },
  { id: "commands", icon: "prompt", label: "Commands", shortcut: "/" },
  { id: "context", icon: "file-document", label: "Context", shortcut: "@" },
  { id: "shell", icon: "terminal", label: "Shell", shortcut: "" },
];

/** Run a "+" menu item. Commands and Context type their trigger character into the box. */
function runAdd(kind: AddKind, p: Props, ta: HTMLTextAreaElement | null) {
  if (kind === "attach") return p.onAttach?.();
  if (kind === "shell") return p.onShell?.();
  const ch = kind === "commands" ? "/" : "@";
  // "/" starts the message; "@" goes at the end, after a space.
  const next = kind === "commands" ? (p.value.startsWith("/") ? p.value : `/${p.value}`) : `${p.value}${p.value && !/\s$/.test(p.value) ? " " : ""}${ch}`;
  p.onChange(next);
  requestAnimationFrame(() => {
    ta?.focus();
    const pos = kind === "commands" ? 1 : next.length;
    ta?.setSelectionRange(pos, pos);
  });
}

const addEnabled = (kind: AddKind, p: Props) => (kind === "image" ? !!p.onAddImages : kind === "attach" ? !!p.onAttach : kind === "shell" ? !!p.onShell : true);

export function Composer(p: Props) {
  const ref = useRef<HTMLTextAreaElement>(null);
  /** Hidden picker behind "+" → Attach image. */
  const fileRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const images = p.images ?? [];
  const mirrorRef = useRef<HTMLDivElement>(null);

  // "/" menu: open while the box holds just "/word" (the command being typed), until Esc or a pick.
  const [slashCursor, setSlashCursor] = useState(0);
  const [slashDismissed, setSlashDismissed] = useState<string | null>(null);
  const slashQuery = /^\/([\w:.-]*)$/.exec(p.value)?.[1];
  const slashItems = slashQuery !== undefined && p.commands?.length && slashDismissed !== p.value ? matchCommands(p.commands, slashQuery) : [];
  const slashOpen = slashItems.length > 0;
  useEffect(() => setSlashCursor(0), [slashQuery]);
  const pickCommand = (c: SlashCommand) => {
    p.onChange(`/${c.name} `);
    setSlashDismissed(`/${c.name} `);
    requestAnimationFrame(() => {
      const ta = ref.current;
      ta?.focus();
      ta?.setSelectionRange(c.name.length + 2, c.name.length + 2);
    });
  };
  /** Keys for the "/" menu; true when the key was used. */
  const slashKey = (e: React.KeyboardEvent<HTMLTextAreaElement>): boolean => {
    if (!slashOpen) return false;
    if (e.key === "ArrowDown") setSlashCursor((c) => (c + 1) % slashItems.length);
    else if (e.key === "ArrowUp") setSlashCursor((c) => (c - 1 + slashItems.length) % slashItems.length);
    else if ((e.key === "Enter" && !e.shiftKey) || e.key === "Tab") pickCommand(slashItems[Math.min(slashCursor, slashItems.length - 1)]);
    else if (e.key === "Escape") setSlashDismissed(p.value);
    else return false;
    e.preventDefault();
    return true;
  };

  /** Attach images and put their "[Image #n]" pills at the caret (Orca puts the pill where you paste). */
  async function addImages(files: File[]) {
    if (!p.onAddImages) return;
    const before = images.length;
    const ta = ref.current;
    const at = ta && document.activeElement === ta ? ta.selectionStart : p.value.length;
    const added = Number((await p.onAddImages(files)) ?? 0);
    if (!added) return;
    const tokens = Array.from({ length: added }, (_, i) => `[Image #${before + i + 1}]`).join(" ");
    const v = p.value;
    const left = v.slice(0, at);
    const right = v.slice(at);
    const insert = `${left && !/\s$/.test(left) ? " " : ""}${tokens}${right.startsWith(" ") ? "" : " "}`;
    p.onChange(left + insert + right);
    requestAnimationFrame(() => {
      ta?.focus();
      const pos = left.length + insert.length;
      ta?.setSelectionRange(pos, pos);
    });
  }

  /** Remove an image: its pill leaves the text and the later images' pills renumber (#3 becomes #2). */
  function removeImage(id: string) {
    const n = images.findIndex((x) => x.id === id) + 1;
    if (n > 0) {
      const next = p.value
        .split(`[Image #${n}]`)
        .join("")
        .replace(/ {2,}/g, " ")
        .replace(/\[Image #(\d+)\]/g, (m, k: string) => (Number(k) > n ? `[Image #${Number(k) - 1}]` : m));
      p.onChange(next.trimStart());
    }
    p.onRemoveImage?.(id);
  }
  // Ctrl/Cmd+U: attach files (the "+" menu shortcut).
  const attach = p.onAttach;
  useEffect(() => {
    if (!attach) return;
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "u") {
        e.preventDefault();
        attach();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [attach]);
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

  const canSend = !p.disabled && (!!p.value.trim() || images.length > 0 || !!p.issue);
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
    <div className={cn("relative mx-auto w-full max-w-[744px] px-3 pb-3", p.className)}>
      {slashOpen && (
        <div className="absolute inset-x-3 bottom-full">
          <SlashMenu items={slashItems} cursor={slashCursor} onPick={pickCommand} onHover={setSlashCursor} />
        </div>
      )}
      <form
        className="oc-composer group/composer relative w-full overflow-clip rounded-xl bg-background shadow-raised dark:bg-layer-1"
        onSubmit={(e) => {
          e.preventDefault();
          if (canSend) p.onSend();
        }}
        onMouseDown={(e) => {
          // Clicking the composer's empty space puts the caret in the editor, as opencode does.
          if (e.target === e.currentTarget) {
            e.preventDefault();
            ref.current?.focus();
          }
        }}
        onDragOver={(e) => {
          if (!p.onAddImages || ![...e.dataTransfer.items].some((it) => it.kind === "file" && it.type.startsWith("image/"))) return;
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={(e) => {
          setDragging(false);
          const files = imageFiles(e.dataTransfer.files);
          if (!p.onAddImages || !files.length) return;
          e.preventDefault();
          void addImages(files);
        }}
      >
        {dragging && (
          <div className="pointer-events-none absolute inset-0 z-20 flex items-center justify-center rounded-[inherit] bg-background/85 text-[13px] text-muted-foreground shadow-[inset_0_0_0_1.5px_var(--primary)]">
            Drop images to attach
          </div>
        )}
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/gif,image/webp"
          multiple
          hidden
          onChange={(e) => {
            const files = imageFiles(e.target.files);
            if (files.length) void addImages(files);
            e.target.value = "";
          }}
        />
        {p.issue && (
          <div className="flex px-3 pt-3">
            <IssueTagChip issue={p.issue} onRemove={p.onRemoveIssue} />
          </div>
        )}
        <ImageStrip images={images} onRemove={p.onRemoveImage ? removeImage : undefined} />
        {/* Image references live in the text, like Orca's pills: "[Image #n]" tokens, painted as pills by a mirror
            layer behind the (transparent) textarea, so they can be typed around, moved or deleted like words. */}
        <div className="relative">
        <div
          ref={mirrorRef}
          aria-hidden
          className="pointer-events-none absolute inset-0 overflow-hidden pb-2 pe-3 ps-4 pt-4 text-[13px] font-[440] leading-5 whitespace-pre-wrap break-words text-transparent"
        >
          {p.value.split(IMAGE_TOKEN).map((part, i) =>
            i % 2 === 1 ? (
              <span key={i} className="rounded-[5px] bg-secondary shadow-[0_0_0_2px_var(--secondary),0_0_0_2.5px_var(--border-strong)]">
                {part}
              </span>
            ) : (
              <span key={i}>{part}</span>
            ),
          )}
        </div>
        <textarea
          ref={ref}
          value={p.value}
          onChange={(e) => p.onChange(e.target.value)}
          onScroll={(e) => {
            if (mirrorRef.current) mirrorRef.current.scrollTop = e.currentTarget.scrollTop;
          }}
          onPaste={(e) => {
            const files = imageFiles(e.clipboardData?.files);
            if (!p.onAddImages || !files.length) return;
            e.preventDefault();
            void addImages(files);
          }}
          onKeyDown={(e) => {
            if (!e.nativeEvent.isComposing && slashKey(e)) return;
            // On touch devices Enter is a newline (the soft keyboard has no Shift+Enter); send with the button.
            if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !touch) {
              e.preventDefault();
              if (canSend) p.onSend();
            }
          }}
          rows={1}
          disabled={p.disabled}
          placeholder={p.issue && !p.placeholder ? `Add instructions for ${p.issue.key} (optional), then send` : (p.placeholder ?? PLACEHOLDER)}
          className="relative z-10 block max-h-60 min-h-11 w-full resize-none bg-transparent pb-2 pe-3 ps-4 pt-4 text-[13px] font-[440] leading-5 text-foreground outline-none placeholder:text-faint disabled:opacity-60"
        />
        </div>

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
                    <DropdownMenuItem key={it.label} disabled={!addEnabled(it.id, p)} onClick={() => (it.id === "image" ? fileRef.current?.click() : runAdd(it.id, p, ref.current))}>
                      <Icon name={it.icon} className="text-icon-muted" />
                      {it.label}
                      {it.shortcut && <DropdownMenuShortcut>{it.shortcut}</DropdownMenuShortcut>}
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
              {/* Permission mode lives in Settings → Preferences. Model, effort and speed share one picker. */}

              {p.onSubagents && (() => {
                // A simple on/off: on, Claude splits independent work across parallel subagents (shown as workers
                // under the session in the sidebar).
                const on = !!p.subagents && p.subagents !== "off";
                return (
                  <TipChip tip={on ? "Subagents on: Claude splits the work across parallel subagents" : "Subagents off: one agent does the work"}>
                    <TooltipTrigger
                      render={
                        <button
                          type="button"
                          role="switch"
                          aria-checked={on}
                          aria-label="Subagents"
                          onClick={() => p.onSubagents?.(on ? "off" : "auto")}
                          className={cn(chip, on && "bg-accent text-foreground")}
                        />
                      }
                    >
                      <Icon name="sessions-stack" className="shrink-0" />
                      <span className="truncate leading-5">Subagents</span>
                      <span
                        aria-hidden
                        className={cn(
                          "ms-1 inline-flex h-4 w-6 shrink-0 items-center rounded-[4px] p-0.5 transition-colors",
                          on ? "bg-primary shadow-[var(--elev-switch-on)]" : "bg-layer-4 shadow-[var(--elev-switch-off)]",
                        )}
                      >
                        <span className={cn("block size-3 rounded-[2px] bg-white shadow-[0_0.5px_0.5px_#00000066] transition-transform", on ? "translate-x-2" : "translate-x-0")} />
                      </span>
                    </TooltipTrigger>
                  </TipChip>
                );
              })()}

              {p.mode === "code" && p.project}
            </div>
          </div>

          {/* Actions */}
          <div className="flex shrink-0 items-center gap-1">
            {/* Orca's right cluster: model · effort, usage, round send. */}
            <ModelPicker
              chipClassName={chip}
              groups={(usable.length ? usable : [{ id: "claude" as ProviderId, name: "Claude Code", loggedIn: true, installed: true } as ProviderStatus]).map((prov) => ({
                provider: prov.id,
                name: modelsFor(prov.id).name,
                signedIn: !!prov.loggedIn,
                models: modelsFor(prov.id).models,
              }))}
              provider={p.provider}
              model={model?.id ?? p.model}
              onModel={p.onModel}
              efforts={EFFORTS}
              effort={p.effort}
              onEffort={p.onEffort}
              fast={p.fast}
              onFast={p.onFast}
              fastNote={p.fastNote}
            />
            {p.extra}
            {p.limit && <LimitReadout limit={p.limit} className="me-1" />}
            {p.running && !canSend ? (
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
      {p.footer}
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
          if (canSend) p.onSend();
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
              if (canSend) p.onSend();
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
            {p.running && !canSend ? (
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
            <SheetOption
              key={it.label}
              icon={it.icon}
              label={it.label}
              disabled={!addEnabled(it.id, p)}
              onSelect={() => {
                close();
                runAdd(it.id, p, taRef.current);
              }}
            />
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

        {p.provider === "claude" && p.onFast && (
          <SheetSection label="Speed">
            <SheetOption
              label="Fast"
              hint={(p.fast && p.fastNote) || "Faster output on supported models (uses extra usage)"}
              selected={!!p.fast}
              onSelect={() => p.onFast?.(!p.fast)}
            />
          </SheetSection>
        )}

      </BottomSheet>
    </div>
  );
}
