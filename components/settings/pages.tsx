"use client";

import { useEffect, useMemo, useState } from "react";
import type { AgentInfo, ClaudeStatus, Settings } from "@/shared/types";
import { Icon } from "@/components/Icon";
import { Logo } from "@/components/Logo";
import { PERMISSION_MODES } from "@/components/chat/Composer";
import { PluginsManager } from "@/components/PluginsManager";
import { IntegrationsSection } from "./IntegrationsSection";
import { RemoteSection } from "@/components/RemoteSection";
import { ApiProvidersCard } from "@/components/ApiProvidersCard";
import { AgentsList, AgentsToolbar, useAgents } from "./AgentsList";
import { Switch } from "@/components/ui/switch";
import { getApi } from "@/lib/transport";
import { cn } from "@/lib/utils";
import { Btn, Field, List, Note, Row, Section, Select, SettingsBody, SettingsHeader, Tag } from "@/components/settings-ui";
import { useLocalSetting } from "./local";
import { SearchField } from "./search";

type OnChange = (key: string, value: string) => void;

/* ───────────────────────────── Preferences ───────────────────────────── */

export function PreferencesPage({ settings, onChange }: { settings: Settings; onChange: OnChange }) {
  const desktop = !!getApi()?.remoteGet;
  const mode = settings.permissionMode || "auto";
  const [language, setLanguage] = useLocalSetting("language", "en");
  const [followUp, setFollowUp] = useLocalSetting("followUp", "queue");
  const [spellcheck, setSpellcheck] = useLocalSetting("spellcheck", true);
  const [width, setWidth] = useLocalSetting("timelineWidth", "comfortable");
  const [fold, setFold] = useLocalSetting("foldUserMessages", true);
  const [diffs, setDiffs] = useLocalSetting("turnDiffs", true);
  const [wrap, setWrap] = useLocalSetting("wrapCodeBlocks", false);

  return (
    <>
      <SettingsHeader title="Preferences" description="Customize permissions, preferences and default behavior" />
      <SettingsBody sectioned>
        <Section title="General">
          <List>
            <Row searchId="permission-mode" title="Permission mode" description="How the agent asks before changing your project">
              <Select label="Permission mode" value={mode} options={PERMISSION_MODES.map((m) => ({ id: m.id, label: m.label }))} onChange={(v) => onChange("permissionMode", v)} />
            </Row>
            <Row searchId="chat-mode" title="Chat mode" description="Show a separate Chat mode for plain conversations, next to Code. Off: Firecave is coding only">
              <Switch aria-label="Chat mode" checked={settings.chatEnabled === "1"} onCheckedChange={(v) => onChange("chatEnabled", v ? "1" : "0")} />
            </Row>
            <Row searchId="auto-accept" title="Auto-accept permissions" description="Let the agent edit files and run commands without asking (Claude Code auto mode). Only risky actions stop for approval">
              <Switch aria-label="Auto-accept permissions" checked={mode === "auto"} onCheckedChange={(v) => onChange("permissionMode", v ? "auto" : "default")} />
            </Row>
            <Row
              searchId="default-folder"
              title="Default project folder"
              description={settings.defaultDir ? <span className="break-all font-mono text-[12px]">{settings.defaultDir}</span> : "New Code sessions start without a folder"}
            >
              {settings.defaultDir && (
                <Btn variant="ghost-muted" onClick={() => onChange("defaultDir", "")}>
                  Clear
                </Btn>
              )}
              {desktop && (
                <Btn
                  onClick={async () => {
                    const f = await getApi()?.selectFolder();
                    if (f) onChange("defaultDir", f);
                  }}
                >
                  Browse
                </Btn>
              )}
            </Row>
            <Row searchId="language" title="Language" description="Change the display language for Firecave">
              <Select label="Language" value={language} options={[{ id: "en", label: "English" }]} onChange={setLanguage} />
            </Row>
            <Row searchId="follow-up" title="Follow-up behavior" description="Choose whether follow-up messages wait for the current turn or steer it">
              <Select
                label="Follow-up behavior"
                value={followUp}
                options={[
                  { id: "queue", label: "Queue" },
                  { id: "steer", label: "Steer" },
                ]}
                onChange={setFollowUp}
              />
            </Row>
            <Row searchId="spellcheck" title="Spellcheck" description="Underline misspelled words while typing">
              <Switch aria-label="Spellcheck" checked={spellcheck} onCheckedChange={setSpellcheck} />
            </Row>
          </List>
        </Section>

        <Section title="Timeline">
          <List>
            <Row searchId="timeline-width" title="Timeline width" description="Narrower lines are easier to scan. Wider lines show more at once">
              <Select
                label="Timeline width"
                value={width}
                options={[
                  { id: "focused", label: "Focused" },
                  { id: "comfortable", label: "Comfortable" },
                  { id: "wide", label: "Wide" },
                ]}
                onChange={setWidth}
              />
            </Row>
            <Row searchId="fold-messages" title="Collapse long messages" description="Show the first few lines. Expand to read your full message.">
              <Switch aria-label="Collapse long messages" checked={fold} onCheckedChange={setFold} />
            </Row>
            <Row searchId="turn-diffs" title="Changed files" description="List the files each turn changed when it finishes">
              <Switch aria-label="Changed files" checked={diffs} onCheckedChange={setDiffs} />
            </Row>
            <Row searchId="wrap-code" title="Wrap code blocks" description="Wrap long lines in code blocks instead of scrolling sideways">
              <Switch aria-label="Wrap code blocks" checked={wrap} onCheckedChange={setWrap} />
            </Row>
          </List>
        </Section>
      </SettingsBody>
    </>
  );
}

/* ───────────────────────────── Appearance ───────────────────────────── */

export function AppearancePage({ theme, onTheme }: { theme: "dark" | "light"; onTheme: (t: "dark" | "light") => void }) {
  const [scheme, setScheme] = useLocalSetting("colorScheme", theme as string);
  const [themeName, setThemeName] = useLocalSetting("theme", "opencode");
  const [uiFont, setUiFont] = useLocalSetting("uiFont", "");
  const [codeFont, setCodeFont] = useLocalSetting("codeFont", "");
  const [zoom, setZoom] = useLocalSetting("zoom", "100");
  const [motion, setMotion] = useLocalSetting("reduceMotion", "system");

  // "System" resolves to the OS scheme now and whenever it changes while this page is open.
  useEffect(() => {
    if (scheme !== "system") return;
    const mq = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => onTheme(mq.matches ? "dark" : "light");
    apply();
    mq.addEventListener("change", apply);
    return () => mq.removeEventListener("change", apply);
  }, [scheme, onTheme]);

  const shown = scheme === "system" ? "system" : theme;

  return (
    <>
      <SettingsHeader title="Appearance" description="Customize theme and fonts" />
      <SettingsBody>
        <Section>
          <List>
            <Row searchId="color-scheme" title="Color scheme" description="Choose whether Firecave follows the system, light, or dark theme">
              <Select
                label="Color scheme"
                value={shown}
                options={[
                  { id: "system", label: "System" },
                  { id: "light", label: "Light" },
                  { id: "dark", label: "Dark" },
                ]}
                onChange={(v) => {
                  setScheme(v);
                  if (v === "light" || v === "dark") onTheme(v);
                }}
              />
            </Row>
            <Row searchId="theme" title="Theme" description="Customise how Firecave is themed.">
              <Select label="Theme" value={themeName} options={[{ id: "opencode", label: "OpenCode" }]} onChange={setThemeName} />
            </Row>
            <Row searchId="ui-font" title="UI Font" description="Customise the font used throughout the interface">
              <Field aria-label="UI Font" value={uiFont} placeholder="Inter" spellCheck={false} onChange={(e) => setUiFont(e.target.value)} className="w-full sm:w-[220px]" />
            </Row>
            <Row searchId="code-font" title="Code Font" description="Customise the font used in code blocks">
              <Field aria-label="Code Font" value={codeFont} placeholder="IBM Plex Mono" spellCheck={false} onChange={(e) => setCodeFont(e.target.value)} className="w-full font-mono sm:w-[220px]" />
            </Row>
            <Row searchId="zoom" title="Zoom" description="Make text and controls larger across the app">
              <Select label="Zoom" value={zoom} options={["90", "100", "110", "125", "150"].map((z) => ({ id: z, label: `${z}%` }))} onChange={setZoom} />
            </Row>
            <Row searchId="reduce-motion" title="Reduce motion" description="Reduce animations or match your system">
              <Select
                label="Reduce motion"
                value={motion}
                options={[
                  { id: "system", label: "System" },
                  { id: "on", label: "On" },
                  { id: "off", label: "Off" },
                ]}
                onChange={setMotion}
              />
            </Row>
          </List>
        </Section>
      </SettingsBody>
    </>
  );
}

/* ───────────────────────────── Notifications ───────────────────────────── */

const SOUNDS = [
  { id: "none", label: "None" },
  { id: "chime", label: "Chime" },
  { id: "pop", label: "Pop" },
  { id: "bell", label: "Bell" },
];

function NotifyRow({ id, title, description, initial = true }: { id: string; title: string; description: string; initial?: boolean }) {
  const [on, setOn] = useLocalSetting(`notify.${id}`, initial);
  return (
    <Row searchId={`notify-${id}`} title={title} description={description}>
      <Switch aria-label={title} checked={on} onCheckedChange={setOn} />
    </Row>
  );
}

function SoundRow({ id, title, description, initial }: { id: string; title: string; description: string; initial: string }) {
  const [sound, setSound] = useLocalSetting(`sound.${id}`, initial);
  return (
    <Row searchId={`sound-${id}`} title={title} description={description}>
      <Select label={title} value={sound} options={SOUNDS} onChange={setSound} />
    </Row>
  );
}

export function NotificationsPage() {
  const [ui, setUi] = useLocalSetting("sound.interface", false);
  return (
    <>
      <SettingsHeader title="Notifications" description="Choose when to receive notifications and hear sounds" />
      <SettingsBody sectioned>
        <Section title="Desktop notifications">
          <List>
            <NotifyRow id="agent" title="Agent" description="Show system notification when the agent is complete or needs attention" />
            <NotifyRow id="permissions" title="Permissions" description="Show system notification when a permission is required" />
            <NotifyRow id="questions" title="Questions" description="Show system notification when the agent asks a question" />
            <NotifyRow id="errors" title="Errors" description="Show system notification when an error occurs" initial={false} />
          </List>
        </Section>
        <Section title="Sound effects">
          <List>
            <SoundRow id="agent" title="Agent" description="Play sound when the agent is complete or needs attention" initial="chime" />
            <SoundRow id="permissions" title="Permissions" description="Play sound when a permission is required" initial="pop" />
            <SoundRow id="questions" title="Questions" description="Play sound when the agent asks a question" initial="pop" />
            <SoundRow id="errors" title="Errors" description="Play sound when an error occurs" initial="none" />
            <Row searchId="sound-interface" title="Interface" description="Play subtle sounds when you click, toggle and open menus">
              <Switch aria-label="Interface sounds" checked={ui} onCheckedChange={setUi} />
            </Row>
          </List>
        </Section>
      </SettingsBody>
    </>
  );
}

/* ───────────────────────────── Shortcuts ───────────────────────────── */

const SHORTCUTS: { group: string; items: { id: string; title: string; keys: string }[] }[] = [
  {
    group: "General",
    items: [
      { id: "settings", title: "Open settings", keys: "" },
      { id: "escape", title: "Close menu or cancel", keys: "Esc" },
    ],
  },
  {
    group: "Session",
    items: [
      { id: "new", title: "New session", keys: "" },
      { id: "multi", title: "Select several sessions", keys: "Ctrl+Click" },
    ],
  },
  {
    group: "Navigation",
    items: [
      { id: "changes", title: "Open changes panel", keys: "Ctrl+Alt+R" },
      { id: "activity", title: "Open activity panel", keys: "Ctrl+Alt+T" },
      { id: "files", title: "Open files panel", keys: "Ctrl+Alt+P" },
      { id: "context", title: "Open context panel", keys: "Ctrl+Alt+C" },
    ],
  },
  {
    group: "Prompt",
    items: [
      { id: "send", title: "Send message", keys: "Enter" },
      { id: "newline", title: "Insert new line", keys: "Shift+Enter" },
    ],
  },
];

const SHORTCUT_SEARCH: Record<string, string> = { send: "shortcut-send", changes: "shortcut-changes", files: "shortcut-files" };

export function ShortcutsPage() {
  const [filter, setFilter] = useState("");
  const groups = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return SHORTCUTS.map((g) => ({ ...g, items: g.items.filter((i) => !q || i.title.toLowerCase().includes(q) || i.keys.toLowerCase().includes(q)) })).filter((g) => g.items.length);
  }, [filter]);

  return (
    <>
      <SettingsHeader
        title="Keyboard shortcuts"
        description="Customize shortcuts for common actions"
        actions={
          <Btn variant="ghost" disabled title="Shortcuts can't be changed yet">
            Reset to defaults
          </Btn>
        }
      >
        <SearchField surface="field" value={filter} onChange={setFilter} placeholder="Search shortcuts" />
      </SettingsHeader>
      <SettingsBody>
        {groups.map((g) => (
          <Section key={g.group} title={g.group}>
            <div className="flex flex-col rounded-xl border border-border-muted bg-layer-1 p-5 max-md:p-4">
              {g.items.map((i) => (
                <div
                  key={i.id}
                  data-search-id={SHORTCUT_SEARCH[i.id]}
                  className="relative isolate flex items-center justify-between gap-4 border-b-[0.5px] border-border pb-4 last:border-b-0 last:pb-0 [&:not(:first-child)]:pt-4"
                >
                  <span aria-hidden data-slot="flash" className="pointer-events-none absolute inset-y-0 -inset-x-5 -z-10 rounded-[6px] bg-layer-2 opacity-0" />
                  <span className="text-[13px] leading-5 tracking-[-0.04px] text-foreground">{i.title}</span>
                  <span
                    title="Shortcuts can't be changed yet"
                    className={cn("inline-flex h-6 items-center rounded-[4px] px-2 text-[13px] font-medium", i.keys ? "text-foreground" : "font-normal text-faint")}
                  >
                    {i.keys || "Unassigned"}
                  </span>
                </div>
              ))}
            </div>
          </Section>
        ))}
        {!groups.length && (
          <div className="flex h-7 items-center gap-1 px-2 text-[13px] text-muted-foreground">
            No results for <span className="text-foreground">&quot;{filter.trim()}&quot;</span>
          </div>
        )}
      </SettingsBody>
    </>
  );
}

/* ───────────────────────────── Providers ───────────────────────────── */

export function ProvidersPage({ settings, onChange }: { settings: Settings; onChange: OnChange }) {
  const { agents, providers, loading, refresh } = useAgents();
  const [query, setQuery] = useState("");
  const enabled = new Set((settings.providersEnabled ?? "").split(",").filter(Boolean));

  return (
    <>
      <SettingsHeader title="Agents" description="Detected agent CLIs, your default agent and how new sessions open.">
        <AgentsToolbar query={query} onQuery={setQuery} loading={loading} onRefresh={refresh} />
      </SettingsHeader>
      <SettingsBody sectioned>
        <AgentDefaults settings={settings} onChange={onChange} agents={agents} />
        <AgentsList
          agents={agents}
          providers={providers}
          query={query}
          enabled={enabled}
          onToggle={(id, on) => {
            const cur = new Set(enabled);
            if (on) cur.add(id);
            else cur.delete(id);
            onChange("providersEnabled", [...cur].join(","));
          }}
          custom={<ApiProvidersCard query={query} />}
        />
        <p className="-mt-4 text-[13px] leading-5 text-muted-foreground">
          Firecave finds the agent CLIs installed on this computer. Claude Code and Gemini CLI run in the chat view; every other installed agent opens in a terminal tab in your project. Each agent keeps its own sign-in.
        </p>
        <Note icon={<Icon name="shield" size={14} className="text-faint" />}>
          <p>Firecave runs the official CLIs and never reads or copies their credentials.</p>
        </Note>
      </SettingsBody>
    </>
  );
}

/** Agents with a chat transport in Firecave; every other installed agent runs in a terminal tab. */
export const CHAT_AGENTS = new Set(["claude", "gemini"]);

/** Default agent and surface for new sessions, plus a way back into the first-run setup. */
function AgentDefaults({ settings, onChange, agents }: { settings: Settings; onChange: OnChange; agents: AgentInfo[] | null }) {
  const installed = (agents ?? []).filter((a) => a.installed && a.terminal);
  const current = settings.defaultAgent || "claude";
  const options = installed.length
    ? installed.map((a) => ({ id: a.id, label: a.name }))
    : [{ id: current, label: agents === null ? "Detecting…" : current }];
  if (!options.some((o) => o.id === current)) options.unshift({ id: current, label: `${current} (not found)` });
  const chatOk = CHAT_AGENTS.has(current);
  const surface = chatOk ? settings.agentSurface || "chat" : "terminal";
  return (
    <Section title="Defaults">
      <List>
        <Row searchId="default-agent" title="Default agent" description="The agent new sessions start with">
          <Select label="Default agent" value={current} options={options} disabled={agents === null} onChange={(v) => onChange("defaultAgent", v)} />
        </Row>
        <Row
          searchId="agent-surface"
          title="Default surface"
          description={chatOk ? "Chat shows replies, tool calls and diffs. Terminal runs the agent's own interface" : "This agent runs in a terminal tab; the chat view is for Claude Code and Gemini CLI"}
        >
          <Select
            label="Default surface"
            value={surface}
            disabled={!chatOk}
            options={[
              { id: "chat", label: "Chat" },
              { id: "terminal", label: "Terminal" },
            ]}
            onChange={(v) => onChange("agentSurface", v)}
          />
        </Row>
        <Row searchId="run-setup" title="Setup" description="Go through the welcome steps again: agent, surface, theme and project folder">
          <Btn onClick={() => onChange("onboardingDone", "0")}>Run setup again</Btn>
        </Row>
      </List>
    </Section>
  );
}

/* ───────────────────────────── Extensions ───────────────────────────── */

export function ExtensionsPage() {
  return (
    <>
      <SettingsHeader title="Extensions" description="Connect issue trackers, code hosts and other services, and manage plugins." />
      <SettingsBody sectioned>
        <IntegrationsSection />
        <PluginsManager />
      </SettingsBody>
    </>
  );
}

/* ───────────────────────────── Server ───────────────────────────── */

export function ServersPage({ status }: { status: ClaudeStatus | null }) {
  const ok = !!(status?.installed && status.loggedIn);
  return (
    <>
      <SettingsHeader
        title="Server"
        description="Manage server connections"
        actions={
          <Btn variant="ghost" disabled title="Only this computer is supported for now">
            <Icon name="plus" size={14} /> Add server
          </Btn>
        }
      />
      <SettingsBody sectioned>
        <Section title="Connection">
          <List variant="catalog">
            <Row
              searchId="server-local"
              title={
                <span className="flex items-center gap-2">
                  <Icon name="monitor" className="text-faint" />
                  This computer
                  <Tag>Default</Tag>
                </span>
              }
              description={
                <span className="flex items-center gap-1.5">
                  <span className={cn("size-1.5 shrink-0 rounded-full", ok ? "bg-success" : status ? "bg-warning" : "bg-faint")} />
                  {status ? (status.installed ? `Claude Code ${status.version ?? ""}`.trim() + (status.loggedIn ? " · Connected" : " · Not signed in") : "Claude Code not detected") : "Checking…"}
                </span>
              }
            >
              <span className="text-[13px] text-muted-foreground">Local</span>
            </Row>
          </List>
        </Section>
        <Note icon={<Icon name="info" size={14} className="text-faint" />}>
          <p>Firecave runs the agent CLIs installed on this computer. To use it from another device, turn on Pairing.</p>
        </Note>
      </SettingsBody>
    </>
  );
}

/* ───────────────────────────── Pairing ───────────────────────────── */

export function PairingPage() {
  const desktop = !!getApi()?.remoteGet;
  return (
    <>
      <SettingsHeader title="Pairing" description="Control this app from your phone or another computer" />
      <SettingsBody sectioned>
        {desktop ? (
          <RemoteSection />
        ) : (
          <List>
            <Row title="Managed on the computer" description="Pairing can only be changed in the desktop app." />
          </List>
        )}
      </SettingsBody>
    </>
  );
}

/* ───────────────────────────── About ───────────────────────────── */

export function AboutPage({ status }: { status: ClaudeStatus | null }) {
  const [copied, setCopied] = useState(false);
  const version = status?.version ? `Claude Code ${status.version.split(" ")[0]}` : "Claude Code not detected";

  return (
    <div className="flex flex-col items-center px-6 max-md:px-4">
      <div className="flex w-full max-w-[560px] flex-col items-center gap-6 pb-20 pt-20 text-center max-md:pb-[calc(48px+env(safe-area-inset-bottom))] max-md:pt-10 text-[13px] leading-5 tracking-[-0.04px] text-muted-foreground">
        <div className="flex flex-col gap-3.5">
          <div className="flex justify-center">
            <button
              type="button"
              disabled={!status?.version}
              title={copied ? "Copied" : "Copy"}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(status?.version ?? "");
                  setCopied(true);
                  setTimeout(() => setCopied(false), 1500);
                } catch {
                  /* clipboard unavailable */
                }
              }}
              className="-mx-1.5 -my-0.5 rounded-[4px] px-1.5 py-0.5 transition-colors hover:bg-layer-2 hover:text-foreground disabled:pointer-events-none"
            >
              {copied ? "Copied" : version}
            </button>
          </div>
          <p>Firecave, a desktop home for your AI coding agents</p>
        </div>

        <Logo className="size-10 opacity-30 grayscale" />

        <div className="w-full text-left">
          <List>
            <Row searchId="claude-install" title="Installation" description={<span className="break-all">{status?.path ?? "Not detected"}</span>}>
              <span className="text-[13px] text-muted-foreground">{status?.version?.split(" ")[0] ?? "—"}</span>
            </Row>
            <Row title="Account" description={status?.loggedIn ? `Signed in via ${status.authMethod}` : "Not signed in — run `claude auth login` in a terminal"}>
              <span className={cn("text-[13px] font-medium", status?.loggedIn ? "text-success" : "text-destructive")}>{status?.loggedIn ? status.subscriptionType ?? "Signed in" : "Signed out"}</span>
            </Row>
          </List>
        </div>

        <div className="flex flex-col gap-4 text-faint">
          <p>Visual design, colour tokens and icons adapted from opencode</p>
          <p>
            <a href="https://github.com/anomalyco/opencode" target="_blank" rel="noreferrer" className="hover:text-foreground">
              MIT License, © 2025 opencode
            </a>
          </p>
        </div>

        <div className="flex flex-col gap-4">
          <p>Typeset in Inter and IBM Plex Mono</p>
          <p>See THIRD_PARTY_NOTICES.md for third-party notices</p>
        </div>

        <p>AI can&apos;t build great software without you</p>
      </div>
    </div>
  );
}
