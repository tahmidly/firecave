"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Copy, ExternalLink, FolderOpen, Laptop, MessagesSquare, Moon, RefreshCw, SquareTerminal, Sun } from "lucide-react";
import type { AgentInfo, Settings } from "@/shared/types";
import { Logo } from "@/components/Logo";
import { AgentIcon } from "@/components/settings/agent-icons";
import { useLocalSetting } from "@/components/settings/local";
import { CHAT_AGENTS } from "@/components/settings/pages";
import { Btn } from "@/components/settings-ui";
import { getApi } from "@/lib/transport";
import { cn } from "@/lib/utils";

type Theme = "dark" | "light";
type Scheme = "system" | Theme;

interface Props {
  settings: Settings;
  onSetting: (key: string, value: string) => void;
  theme: Theme;
  onTheme: (t: Theme) => void;
  /** Called after onboardingDone=1 has been written (finished or skipped). */
  onDone: () => void;
}

const STEPS = ["welcome", "agent", "surface", "theme", "done"] as const;
type Step = (typeof STEPS)[number];

/** Card-style choice (agent, surface, theme): 0.5px ring, pressed tint when selected, check on the right. */
function Choice({
  selected,
  disabled,
  onClick,
  icon,
  title,
  meta,
  badge,
  className,
}: {
  selected: boolean;
  disabled?: boolean;
  onClick: () => void;
  icon: React.ReactNode;
  title: React.ReactNode;
  meta?: React.ReactNode;
  badge?: React.ReactNode;
  className?: string;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      disabled={disabled}
      onClick={onClick}
      className={cn(
        "flex w-full items-center gap-3 rounded-[8px] px-3 py-2.5 text-left outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-45",
        selected ? "bg-layer-2 shadow-[inset_0_0_0_1px_var(--border-strong)]" : "shadow-[inset_0_0_0_0.5px_var(--border)] hover:bg-accent",
        className,
      )}
    >
      <span className="flex size-5 shrink-0 items-center justify-center text-muted-foreground">{icon}</span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex min-w-0 items-center gap-2 text-[13px] font-medium leading-5 text-foreground">
          <span className="truncate">{title}</span>
          {badge}
        </span>
        {meta && <span className="truncate text-[12px] leading-4 text-muted-foreground">{meta}</span>}
      </span>
      <span className="flex size-4 shrink-0 items-center justify-center">{selected && <Check className="size-4 text-foreground" />}</span>
    </button>
  );
}

function Badge({ children, tone }: { children: React.ReactNode; tone?: "accent" }) {
  return (
    <span className={cn("shrink-0 rounded-[4px] px-1.5 text-[11px] font-normal leading-[18px]", tone === "accent" ? "bg-primary/15 text-foreground" : "bg-layer-2 text-muted-foreground")}>
      {children}
    </span>
  );
}

function CopyLine({ text }: { text: string }) {
  const [copied, setCopied] = useState(false);
  const t = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(t.current), []);
  return (
    <div className="flex items-center gap-1 rounded-[6px] bg-layer-2 py-1 pl-2.5 pr-1 shadow-[inset_0_0_0_0.5px_var(--border)]">
      <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono text-[12px] leading-5 text-foreground">{text}</code>
      <button
        type="button"
        aria-label={copied ? "Copied" : "Copy install command"}
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(text);
            setCopied(true);
            clearTimeout(t.current);
            t.current = setTimeout(() => setCopied(false), 1500);
          } catch {
            /* clipboard unavailable */
          }
        }}
        className="flex size-6 shrink-0 items-center justify-center rounded-[4px] text-icon-muted hover:bg-accent hover:text-icon"
      >
        {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
      </button>
    </div>
  );
}

/** Installed agent CLIs first (chat-capable before terminal-only), then everything else. */
function useDetectedAgents() {
  const [agents, setAgents] = useState<AgentInfo[] | null>(null);
  const [loading, setLoading] = useState(false);
  const load = useCallback(async (refresh: boolean) => {
    const api = getApi();
    setLoading(true);
    try {
      if (api?.agentsStatus) setAgents(await api.agentsStatus(refresh).catch(() => []));
      else {
        // Paired devices: the CLI providers stand in for the agent list.
        const ps = (await api?.providersStatus().catch(() => [])) ?? [];
        setAgents(
          ps
            .filter((p) => p.kind !== "api")
            .map((p) => ({ id: p.id, name: p.name, installed: p.installed, version: p.version, path: p.path, chat: true, terminal: true, usable: CHAT_AGENTS.has(p.id) })),
        );
      }
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void load(true);
  }, [load]);
  return { agents, loading, refresh: () => load(true) };
}

/**
 * First-run setup (Orca-style): welcome, default agent (from the CLIs detected on this computer), chat or terminal,
 * theme and default project folder. Finishing or skipping writes onboardingDone=1.
 */
export function Onboarding({ settings, onSetting, theme, onTheme, onDone }: Props) {
  const [step, setStep] = useState<Step>("welcome");
  const idx = STEPS.indexOf(step);
  const { agents, loading, refresh } = useDetectedAgents();
  const [showMore, setShowMore] = useState(false);
  const [agent, setAgent] = useState(settings.defaultAgent || "");
  const [surface, setSurface] = useState<"chat" | "terminal">(settings.agentSurface === "terminal" ? "terminal" : "chat");
  const [scheme, setScheme] = useLocalSetting("colorScheme", theme as string);
  const [folder, setFolder] = useState(settings.defaultDir || "");
  const desktop = !!getApi()?.selectFiles;

  const installed = (agents ?? []).filter((a) => a.installed).sort((a, b) => Number(CHAT_AGENTS.has(b.id)) - Number(CHAT_AGENTS.has(a.id)) || a.name.localeCompare(b.name));
  const missing = (agents ?? []).filter((a) => !a.installed).sort((a, b) => Number(!!b.recommended) - Number(!!a.recommended) || a.name.localeCompare(b.name));

  // Pick a sensible default once detection finishes: the saved one if still installed, else Claude Code, else the first.
  useEffect(() => {
    if (!agents) return;
    if (agent && installed.some((a) => a.id === agent)) return;
    const next = installed.find((a) => a.id === "claude")?.id ?? installed[0]?.id ?? "";
    if (next) setAgent(next);
  }, [agents]); // eslint-disable-line react-hooks/exhaustive-deps

  const chatOk = CHAT_AGENTS.has(agent);
  useEffect(() => {
    if (!chatOk) setSurface("terminal");
  }, [chatOk]);

  const applyScheme = (s: Scheme) => {
    setScheme(s);
    if (s === "system") onTheme(window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");
    else onTheme(s);
  };

  const finish = () => {
    if (agent) onSetting("defaultAgent", agent);
    onSetting("agentSurface", chatOk ? surface : "terminal");
    if (folder && folder !== settings.defaultDir) onSetting("defaultDir", folder);
    onSetting("onboardingDone", "1");
    onDone();
  };
  const skip = () => {
    onSetting("onboardingDone", "1");
    onDone();
  };

  const next = () => {
    if (step === "agent" && agent) onSetting("defaultAgent", agent);
    if (step === "surface") onSetting("agentSurface", chatOk ? surface : "terminal");
    if (idx < STEPS.length - 1) setStep(STEPS[idx + 1]);
  };
  const back = () => idx > 0 && setStep(STEPS[idx - 1]);
  const agentName = installed.find((a) => a.id === agent)?.name ?? agent;

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col items-center overflow-y-auto bg-deep px-4 py-10 text-foreground">
      <div className="my-auto flex w-full max-w-[560px] flex-col rounded-[12px] bg-background p-6 shadow-raised max-md:p-5">
        {/* Step dots */}
        <div className="mb-6 flex items-center justify-between">
          <div className="flex items-center gap-1.5" aria-label={`Step ${idx + 1} of ${STEPS.length}`}>
            {STEPS.map((s, i) => (
              <span key={s} className={cn("h-1.5 rounded-full transition-all", i === idx ? "w-5 bg-foreground" : i < idx ? "w-1.5 bg-muted-foreground" : "w-1.5 bg-border-strong")} />
            ))}
          </div>
          {step !== "done" && (
            <button type="button" onClick={skip} className="rounded-[4px] px-1.5 text-[12px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring">
              Set up later
            </button>
          )}
        </div>

        {step === "welcome" && (
          <div className="flex flex-col items-center gap-4 py-6 text-center">
            <Logo className="size-14" />
            <h1 className="text-[22px] font-semibold leading-7 tracking-[-0.3px]">Welcome to Firecave</h1>
            <p className="max-w-[380px] text-[14px] leading-5 text-muted-foreground">A desktop home for your AI coding agents</p>
            <p className="max-w-[400px] text-[13px] leading-5 text-faint">
              Firecave finds the agent CLIs on this computer, Claude Code, Codex, Gemini, OpenCode and more, and runs them in your projects. It never reads their sign-ins.
            </p>
          </div>
        )}

        {step === "agent" && (
          <div className="flex flex-col gap-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex flex-col gap-1">
                <h2 className="text-[17px] font-semibold leading-6">Pick your default agent</h2>
                <p className="text-[13px] leading-5 text-muted-foreground">New sessions start with this agent. You can switch any time.</p>
              </div>
              <Btn variant="ghost-muted" onClick={refresh} disabled={loading} aria-label="Detect agents again">
                <RefreshCw className={cn("size-3.5", loading && "animate-spin")} /> Refresh
              </Btn>
            </div>
            <div role="radiogroup" aria-label="Default agent" className="flex max-h-[320px] flex-col gap-1.5 overflow-y-auto p-px">
              {agents === null ? (
                [0, 1, 2].map((i) => <div key={i} className="h-[52px] animate-pulse rounded-[8px] bg-layer-2" />)
              ) : installed.length === 0 ? (
                <p className="rounded-[8px] px-3 py-4 text-[13px] text-muted-foreground shadow-[inset_0_0_0_0.5px_var(--border)]">
                  No agent CLIs found yet. Install one below, then press Refresh.
                </p>
              ) : (
                installed.map((a) => (
                  <Choice
                    key={a.id}
                    selected={agent === a.id}
                    onClick={() => setAgent(a.id)}
                    icon={<AgentIcon id={a.id} name={a.name} />}
                    title={a.name}
                    badge={CHAT_AGENTS.has(a.id) ? <Badge tone="accent">Chat + terminal</Badge> : <Badge>Terminal</Badge>}
                    meta={[a.version && `v${a.version}`, a.path].filter(Boolean).join(" · ") || undefined}
                  />
                ))
              )}
            </div>
            {missing.length > 0 && (
              <div className="flex flex-col gap-1.5">
                <button
                  type="button"
                  aria-expanded={showMore}
                  onClick={() => setShowMore((v) => !v)}
                  className="flex items-center gap-1.5 self-start rounded-[4px] px-1 text-[13px] text-muted-foreground outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <ChevronDown className={cn("size-3.5 transition-transform", !showMore && "-rotate-90")} />
                  Show {missing.length} more agents
                </button>
                {showMore && (
                  <div className="flex max-h-[260px] flex-col gap-3 overflow-y-auto rounded-[8px] p-3 shadow-[inset_0_0_0_0.5px_var(--border)]">
                    {missing.map((a) => (
                      <div key={a.id} className="flex flex-col gap-1.5">
                        <div className="flex items-center gap-2 text-[13px]">
                          <AgentIcon id={a.id} name={a.name} dim />
                          <span className="text-foreground">{a.name}</span>
                          {a.recommended && <Badge>Recommended</Badge>}
                          {a.homepage && (
                            <a href={a.homepage} target="_blank" rel="noopener noreferrer" className="ml-auto flex items-center gap-1 text-[12px] text-muted-foreground hover:text-foreground">
                              Install guide <ExternalLink className="size-3" />
                            </a>
                          )}
                        </div>
                        {a.install && <CopyLine text={a.install} />}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {step === "surface" && (
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-1">
              <h2 className="text-[17px] font-semibold leading-6">How do you want to work?</h2>
              <p className="text-[13px] leading-5 text-muted-foreground">Choose how {agentName || "your agent"} shows up in a session.</p>
            </div>
            <div role="radiogroup" aria-label="Surface" className="flex flex-col gap-1.5">
              <Choice
                selected={surface === "chat"}
                disabled={!chatOk}
                onClick={() => setSurface("chat")}
                icon={<MessagesSquare className="size-4" />}
                title="Chat"
                badge={chatOk ? <Badge tone="accent">Recommended</Badge> : undefined}
                meta="Streaming replies, tool calls, diffs, approvals and context usage"
              />
              <Choice
                selected={surface === "terminal"}
                onClick={() => setSurface("terminal")}
                icon={<SquareTerminal className="size-4" />}
                title="Terminal"
                meta="The agent's own interface in a terminal tab, in your project folder"
              />
            </div>
            {!chatOk && agent && (
              <p className="text-[12px] leading-4 text-muted-foreground">The chat view works with Claude Code and Gemini CLI. {agentName} runs in a terminal tab.</p>
            )}
          </div>
        )}

        {step === "theme" && (
          <div className="flex flex-col gap-5">
            <div className="flex flex-col gap-1">
              <h2 className="text-[17px] font-semibold leading-6">Make it feel like home</h2>
              <p className="text-[13px] leading-5 text-muted-foreground">Pick a theme and where new projects go.</p>
            </div>
            <div role="radiogroup" aria-label="Color scheme" className="grid grid-cols-3 gap-1.5">
              {(
                [
                  { id: "system", label: "System", icon: <Laptop className="size-4" /> },
                  { id: "light", label: "Light", icon: <Sun className="size-4" /> },
                  { id: "dark", label: "Dark", icon: <Moon className="size-4" /> },
                ] as const
              ).map((o) => (
                <button
                  key={o.id}
                  type="button"
                  role="radio"
                  aria-checked={scheme === o.id}
                  onClick={() => applyScheme(o.id)}
                  className={cn(
                    "flex h-16 flex-col items-center justify-center gap-1.5 rounded-[8px] text-[13px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring",
                    scheme === o.id ? "bg-layer-2 text-foreground shadow-[inset_0_0_0_1px_var(--border-strong)]" : "text-muted-foreground shadow-[inset_0_0_0_0.5px_var(--border)] hover:bg-accent hover:text-foreground",
                  )}
                >
                  {o.icon}
                  {o.label}
                </button>
              ))}
            </div>
            {desktop && (
              <div className="flex flex-col gap-1.5">
                <span className="text-[13px] font-medium">Default project folder</span>
                <div className="flex items-center gap-2">
                  <span className="flex h-8 min-w-0 flex-1 items-center truncate rounded-[6px] px-2.5 font-mono text-[12px] text-muted-foreground shadow-[inset_0_0_0_0.5px_var(--border)]" title={folder || undefined}>
                    {folder || "~/Projects"}
                  </span>
                  <Btn
                    onClick={async () => {
                      const p = await getApi()?.selectFolder();
                      if (p) setFolder(p);
                    }}
                  >
                    <FolderOpen className="size-3.5" /> Browse…
                  </Btn>
                </div>
                <span className="text-[12px] text-faint">New and cloned projects are created here.</span>
              </div>
            )}
          </div>
        )}

        {step === "done" && (
          <div className="flex flex-col items-center gap-4 py-4 text-center">
            <span className="flex size-11 items-center justify-center rounded-full bg-layer-2">
              <Check className="size-5" />
            </span>
            <h2 className="text-[19px] font-semibold leading-6">You&apos;re set</h2>
            <dl className="grid w-full max-w-[360px] grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-left text-[13px]">
              <dt className="text-muted-foreground">Agent</dt>
              <dd className="truncate">{agentName || "None found"}</dd>
              <dt className="text-muted-foreground">Surface</dt>
              <dd>{chatOk && surface === "chat" ? "Chat" : "Terminal"}</dd>
              <dt className="text-muted-foreground">Theme</dt>
              <dd className="capitalize">{scheme}</dd>
              {desktop && (
                <>
                  <dt className="text-muted-foreground">Projects</dt>
                  <dd className="truncate font-mono text-[12px]" title={folder || undefined}>
                    {folder || "~/Projects"}
                  </dd>
                </>
              )}
            </dl>
            <p className="text-[12px] text-faint">Change any of this later in Settings → Agents.</p>
          </div>
        )}

        {/* Footer */}
        <div className="mt-7 flex items-center justify-between gap-2">
          {idx > 0 ? (
            <Btn variant="ghost" onClick={back}>
              Back
            </Btn>
          ) : (
            <span />
          )}
          {step === "done" ? (
            <Btn variant="primary" onClick={finish} autoFocus>
              Start
            </Btn>
          ) : (
            <Btn variant="primary" onClick={next} disabled={step === "agent" && agents === null}>
              {step === "welcome" ? "Get started" : "Continue"}
            </Btn>
          )}
        </div>
      </div>
    </div>
  );
}
