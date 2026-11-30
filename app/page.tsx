"use client";

import { uid } from "@/lib/utils";
import { getApi, getToken, isRemote, verifyToken } from "@/lib/transport";
import { RemoteLogin } from "@/components/RemoteLogin";
import { startCloudSync } from "@/lib/cloud";
import { onCloudApplied } from "@/lib/cloud-events";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import type { AgentInfo, AppMode, ClaudeStatus, Effort, GitInfo, PromptImage, ProviderId, ProviderStatus, RunMessage, Settings, TrackerIssue } from "@/shared/types";

/** An image attached in the composer: what Claude gets (base64) plus the preview shown in the chat. */
type AttachedImage = PromptImage & { id: string; name: string; preview: string };
import { CHAT_AGENTS } from "@/components/settings/pages";
import { AgentGlyph } from "@/components/shell/AgentGlyph";
import type { AddProjectKind } from "@/components/AddProjectMenu";
import { Onboarding } from "@/components/Onboarding";
import { AgentTerminalSession } from "@/components/AgentTerminalSession";
import { useConversations, type ChatMessage, type Conversation, type ToolCall } from "@/lib/conversations";
import { Sidebar } from "@/components/Sidebar";
import { RightPanel } from "@/components/RightPanel";
import { SettingsPage, type SettingsPageId } from "@/components/SettingsPage";
import { TitleBar } from "@/components/TitleBar";
import { Wordmark } from "@/components/Wordmark";
import { ProjectPicker } from "@/components/ProjectPicker";
import { NewProjectDialog } from "@/components/NewProjectDialog";
import { TasksPage, issuePrompt } from "@/components/TasksPage";
import { NewWorkspaceDialog } from "@/components/NewWorkspaceDialog";
import { ProjectsPage, type ProjectSummary } from "@/components/ProjectsPage";
import { HomePage, exportSession } from "@/components/HomePage";
import { SubagentView, subagentInfo, workerState } from "@/components/SubagentView";

/** Subagent tabs: "sub:<session id>:<Agent/Task tool call id>". */
const subId = (convId: string, toolId: string) => `sub:${convId}:${toolId}`;
function parseSub(id: string | null | undefined): { convId: string; toolId: string } | null {
  if (!id?.startsWith("sub:")) return null;
  const [, convId, ...rest] = id.split(":");
  return convId && rest.length ? { convId, toolId: rest.join(":") } : null;
}
function findTool(c: Conversation | undefined, toolId: string): ToolCall | undefined {
  for (const m of c?.messages ?? []) for (const t of m.tools) if (t.id === toolId) return t;
  return undefined;
}
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Btn } from "@/components/settings-ui";
import { ResizeHandle, usePaneWidth } from "@/components/ResizeHandle";
import { Composer } from "@/components/chat/Composer";
import { ComposerFooter } from "@/components/chat/ComposerFooter";
import { CLAUDE_FALLBACK, GEMINI_COMMANDS, claudeCommands } from "@/components/chat/SlashMenu";
import { ContextPopover } from "@/components/chat/ContextPopover";
import { Message } from "@/components/chat/Message";
import { ruleFor } from "@/components/chat/ToolCard";

import { TooltipProvider } from "@/components/ui/tooltip";
import { IconButton } from "@/components/shell/IconButton";
import { EmptyAvatar, ProjectAvatar } from "@/components/shell/ProjectAvatar";
import { useTheme } from "@/lib/theme";
import { useIsMobile } from "@/lib/use-mobile";
import { MobileDrawer } from "@/components/shell/MobileDrawer";
import { MobileHeader, type MobilePanelKind } from "@/components/shell/MobileHeader";
import type { PanelTab, PlanLimits } from "@/components/RightPanel";

/** Per-device UI memory (tabs, mode, view, project). Storage can be unavailable: never let that break the app. */
function loadPref(k: string): string | null {
  try {
    return typeof window === "undefined" ? null : localStorage.getItem(k);
  } catch {
    return null;
  }
}
function savePref(k: string, v: string): void {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* ignore */
  }
}

/** Claude Code's fast_mode_disabled_reason values, in words. */
const FAST_REASONS: Record<string, string> = {
  extra_usage_disabled: "Fast mode needs extra usage turned on for your Claude account",
  model_not_supported: "This model doesn't support fast mode",
};

export default function Home() {
  const [settings, setSettings] = useState<Settings | null>(null);
  // null = still checking. Remote devices must present a valid token before anything loads.
  const [authed, setAuthed] = useState<boolean | null>(null);

  useEffect(() => {
    if (!isRemote()) return setAuthed(true);
    // Internet access has no token: a stored Google session alone may be enough, so always ask the server.
    void verifyToken(getToken()).then((err) => setAuthed(!err));
  }, []);

  useEffect(() => {
    if (!authed) return;
    const api = getApi();
    if (api) api.settingsGet().then(setSettings);
    else setSettings({});
    if (isRemote()) return;
    // Desktop: cloud sync (signed-in users get their settings and plugins on every computer).
    startCloudSync();
    return onCloudApplied(() => void getApi()?.settingsGet().then(setSettings));
  }, [authed]);

  const change = useCallback((key: string, value: string) => {
    setSettings((s) => ({ ...(s ?? {}), [key]: value }));
    void getApi()?.settingsSet(key, value);
  }, []);

  if (authed === null) return <div className="h-screen bg-background" />;
  if (!authed) return <RemoteLogin onDone={() => setAuthed(true)} />;
  if (!settings) return <div className="h-screen bg-background" />;
  return <Chat settings={settings} onSetting={change} />;
}

function Chat({ settings, onSetting }: { settings: Settings; onSetting: (k: string, v: string) => void }) {
  const defaultModel = settings.defaultModel || "default";
  const { list, activeId, setActiveId, update, create, remove, loaded, ownedRef } = useConversations({
    cwd: settings.defaultDir || null,
    model: defaultModel,
  });
  const [status, setStatus] = useState<ClaudeStatus | null>(null);
  const [providers, setProviders] = useState<ProviderStatus[]>([]);
  const [input, setInput] = useState("");
  /** Images attached to the next message (paste, drop or "+" → Attach image). */
  const [images, setImages] = useState<AttachedImage[]>([]);
  /** Claude Code's slash commands and skills, as the last session start reported them (remembered on this device). */
  const [claudeSlash, setClaudeSlash] = useState<{ names: string[]; skills: string[] }>(() => {
    try {
      const v = JSON.parse(loadPref("localclaw.slash.claude") ?? "null") as { names?: string[]; skills?: string[] } | null;
      return { names: v?.names ?? CLAUDE_FALLBACK, skills: v?.skills ?? [] };
    } catch {
      return { names: CLAUDE_FALLBACK, skills: [] };
    }
  });
  /** A ticket from Tasks waiting to be sent: a tag in the box, the full ticket text goes to the agent. */
  const [issueAttach, setIssueAttach] = useState<TrackerIssue | null>(null);
  /** Runs in progress on this device, per session (convId -> runId). Several sessions can work at once. */
  const [runs, setRuns] = useState<Record<string, string>>({});
  /** Conversations Claude is working on right now, on any device */
  const [busyIds, setBusyIds] = useState<string[]>([]);
  const [log, setLog] = useState<string[]>([]);
  const [panel, setPanel] = useState(true);
  const [showSettings, setShowSettingsRaw] = useState<SettingsPageId | null>(null);
  /** The Projects page (Code mode) is showing in place of the session. */
  const [showProjects, setShowProjects] = useState(false);
  /** The Tasks page (Jira / Linear / GitHub issues) is showing in place of the session. */
  const [showTasks, setShowTasks] = useState(false);
  /** The Home (welcome) page: shown when every tab of this mode has been closed. */
  const [home, setHome] = useState(false);
  /** Which mode Home is showing (Home can show a mode that has no open session yet). */
  const [homeMode, setHomeMode] = useState<AppMode | null>(null);
  /** A subagent open in its own tab ("sub:<session>:<tool>"), shown in place of its session. */
  const [subView, setSubView] = useState<string | null>(null);
  /** Session header ⋯ menu: inline rename and delete confirmation. */
  const [renaming, setRenaming] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  /** Project folder waiting for "Remove project" confirmation. */
  const [removingProject, setRemovingProject] = useState<string | null>(null);
  /** Workers removed from the sidebar ("<session>:<tool>"), remembered on this device. */
  const [dismissedSubs, setDismissedSubs] = useState<string[]>(() => {
    try {
      return JSON.parse(loadPref("localclaw.dismissedSubs") ?? "[]") as string[];
    } catch {
      return [];
    }
  });
  const dismissSub = (convId: string, toolId: string) =>
    setDismissedSubs((d) => {
      const next = [...new Set([...d, `${convId}:${toolId}`])].slice(-500);
      savePref("localclaw.dismissedSubs", JSON.stringify(next));
      return next;
    });
  /** Subagents toggle under the composer ("auto" = on, "off"), remembered between launches. */
  const [subagents, setSubagentsRaw] = useState(() => (loadPref("localclaw.subagents") === "off" || !loadPref("localclaw.subagents") ? "off" : "auto"));
  const setSubagents = (v: string) => {
    const next = v === "off" ? "off" : "auto";
    setSubagentsRaw(next);
    savePref("localclaw.subagents", next);
  };
  /** New workspace dialog (the project's folder), and the worktree waiting for "Remove worktree" confirmation. */
  const [newWorkspace, setNewWorkspace] = useState<string | null>(null);
  const [removingWorktree, setRemovingWorktree] = useState<{ dir: string; deleteBranch: boolean; busy?: boolean; error?: string } | null>(null);
  /** Any navigation (settings, a session, a new session) also leaves the Projects page. */
  const setShowSettings = (v: SettingsPageId | null) => {
    setShowProjects(false);
    setShowTasks(false);
    setSubView(null);
    setShowSettingsRaw(v);
  };
  /** Sidebar open/closed, remembered across launches. */
  const [sidebar, setSidebar] = useState(() => loadPref("localclaw.sidebarOpen") === "1");
  /** Bumped by the titlebar search button: opens the sidebar with its search field focused. */
  const [searchRequest, setSearchRequest] = useState(0);
  const [sidebarWidth, setSidebarWidth] = usePaneWidth("localclaw.sidebarWidth", 264, 180, 480);
  /** Asks the right panel to open a tab (e.g. Context when the usage readout is clicked). */
  const [panelRequest, setPanelRequest] = useState<{ kind: PanelTab; n: number } | null>(null);
  const [panelWidth, setPanelWidth] = usePaneWidth("localclaw.panelWidth", 320, 260, 2400);
  /** Claude plan limits from the CLI's rate_limit_event (5-hour and weekly windows), remembered between runs. */
  const [limits, setLimits] = useState<PlanLimits | null>(() => {
    try {
      return JSON.parse(loadPref("localclaw.limits") ?? "null") as PlanLimits | null;
    } catch {
      return null;
    }
  });
  /** Sessions shown as tabs in the title bar (opencode "top tabs" layout), remembered per device. */
  const [openTabs, setOpenTabs] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem("localclaw.tabs") ?? "[]") as string[];
    } catch {
      return [];
    }
  });
  /** Phone layout (< 768px): header + drawers instead of the titlebar, sidebar and side panel. */
  const mobile = useIsMobile();
  /** Phones: the sessions drawer (left) and the side-panel sheet (bottom). Separate from the desktop pane state. */
  const [drawer, setDrawer] = useState(false);
  /** The Create / Clone project dialog (false = closed). */
  const [newProject, setNewProjectRaw] = useState<false | "create" | "clone">(false);
  const setNewProject = (v: boolean | "create" | "clone") => setNewProjectRaw(v === true ? "create" : v);
  const [sheet, setSheet] = useState(false);
  const { theme, setTheme, toggle: toggleTheme } = useTheme();

  // Leaving the phone layout closes its drawers.
  useEffect(() => {
    if (mobile) return;
    setDrawer(false);
    setSheet(false);
  }, [mobile]);

  // Browser chrome (phone status bar) takes the app's surface colour.
  useEffect(() => {
    const color = getComputedStyle(document.documentElement).getPropertyValue(mobile ? "--background" : "--deep").trim();
    if (!color) return;
    document.querySelectorAll('meta[name="theme-color"]').forEach((m) => {
      m.setAttribute("content", color);
      m.removeAttribute("media");
    });
  }, [theme, mobile]);

  // Phones: size the app to the visible viewport so the composer stays above the on-screen keyboard even where
  // interactive-widget=resizes-content is not supported (iOS Safari), and drop the home-indicator inset while typing.
  useEffect(() => {
    if (!mobile) return;
    const vv = window.visualViewport;
    if (!vv) return;
    const root = document.documentElement;
    const sync = () => {
      if (vv.scale > 1.01) return; // pinch-zoomed: leave the layout alone
      root.style.setProperty("--app-height", `${Math.round(vv.height)}px`);
      if (window.innerHeight - vv.height > 120) root.dataset.keyboard = "";
      else delete root.dataset.keyboard;
      if (vv.offsetTop > 0 || window.scrollY > 0) window.scrollTo(0, 0);
    };
    sync();
    vv.addEventListener("resize", sync);
    vv.addEventListener("scroll", sync);
    return () => {
      vv.removeEventListener("resize", sync);
      vv.removeEventListener("scroll", sync);
      root.style.removeProperty("--app-height");
      delete root.dataset.keyboard;
    };
  }, [mobile]);
  /** runId -> convId for every run started here, so streamed output lands in the right session. */
  const runsRef = useRef(new Map<string, string>());
  /** runId -> the assistant message it streams into (a queued message must not write into the reply in progress). */
  const msgOf = useRef(new Map<string, string>());
  /** Per session, its unfinished runs in order: the first is answering, the rest are queued in the live session. */
  const [runQueue, setRunQueue] = useState<Record<string, string[]>>({});
  const endRun = (runId: string) => {
    const convId = runsRef.current.get(runId);
    runsRef.current.delete(runId);
    msgOf.current.delete(runId);
    if (!convId) return;
    setRunQueue((q) => ({ ...q, [convId]: (q[convId] ?? []).filter((x) => x !== runId) }));
    if (ownedRef.current === convId) ownedRef.current = null;
    setRuns((r) => {
      if (r[convId] !== runId) return r;
      const next = { ...r };
      delete next[convId];
      return next;
    });
  };
  const endRef = useRef<HTMLDivElement>(null);

  const api = typeof window !== "undefined" ? getApi() : undefined;
  const conv = list.find((c) => c.id === activeId) ?? null;

  /** Agent CLIs detected on this computer (Claude Code, Codex, OpenCode, …). */
  const [agents, setAgents] = useState<AgentInfo[]>([]);
  useEffect(() => {
    void api?.agentsStatus?.().then(setAgents).catch(() => {});
  }, [api]);

  /** How a session runs with a given agent: Claude / Gemini in the chat view (unless Terminal is preferred), others in a terminal. */
  const agentSetup = (id: string | undefined, surface = settings.agentSurface): Partial<Conversation> => {
    if (!id || id === "claude") return surface === "terminal" && id === "claude" ? { agent: "claude", provider: "claude" } : { agent: undefined, provider: "claude" };
    if (CHAT_AGENTS.has(id) && surface !== "terminal") return { agent: undefined, provider: id as ProviderId };
    return { agent: id, provider: undefined };
  };

  /** New session with the default agent from Settings (or the same agent as `like`). Code mode only uses agents. */
  const createConv = (cwd: string | null, model: string, newMode?: AppMode, like?: Conversation) => {
    const c = create(cwd, model, newMode);
    if ((newMode ?? "code") !== "code") return c;
    const setup = like ? { agent: like.agent, provider: like.provider } : agentSetup(settings.defaultAgent || undefined);
    if (setup.agent || (setup.provider && setup.provider !== "claude")) {
      const name = setup.agent ? (agents.find((a) => a.id === setup.agent)?.name ?? setup.agent) : undefined;
      update(c.id, (x) => ({ ...x, ...setup, title: name ?? x.title }));
      return { ...c, ...setup, title: name ?? c.title };
    }
    return c;
  };
  /** Chat mode is opt-in (Settings → Preferences); off by default, Firecave is coding only. */
  const chatEnabled = settings.chatEnabled === "1";
  const mode: AppMode = !chatEnabled ? "code" : home && homeMode ? homeMode : (conv?.mode ?? "code");

  // Chat mode turned off while a Chat session is showing: go to an open Code tab, or Code's Home.
  useEffect(() => {
    if (chatEnabled || !loaded || !started.current || home || (conv?.mode ?? "code") !== "chat") return;
    const codeTab = [...openTabs].reverse().find((id) => list.some((c) => c.id === id && (c.mode ?? "code") === "code"));
    if (codeTab) setActiveId(codeTab);
    else {
      setHomeMode("code");
      setHome(true);
    }
  }, [chatEnabled, conv?.mode, home, loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  /** This computer's name and each project folder's git branch / checkout (composer footer and sidebar). */
  const [hostName, setHostName] = useState("");
  const [gitInfo, setGitInfo] = useState<Record<string, GitInfo | undefined>>({});
  /** Bumped after a branch switch so the sidebar and footer re-read git info. */
  const [gitTick, setGitTick] = useState(0);
  useEffect(() => {
    void api?.hostName?.().then(setHostName).catch(() => {});
  }, [api]);
  const cwdKey = [...new Set(list.map((c) => c.cwd).filter((d): d is string => !!d))].sort().join("|");
  useEffect(() => {
    if (!api?.gitInfo || !cwdKey) return;
    const load = () =>
      void Promise.all(cwdKey.split("|").map(async (d) => [d, await api.gitInfo!(d).catch(() => undefined)] as const)).then((pairs) =>
        setGitInfo(Object.fromEntries(pairs)),
      );
    load();
    // Branches change outside Firecave too: re-check when the window regains focus.
    window.addEventListener("focus", load);
    return () => window.removeEventListener("focus", load);
  }, [api, cwdKey, gitTick, Object.keys(runs).length]); // also after a run ends (the agent may have switched branch)

  useEffect(() => {
    api?.getStatus().then(setStatus);
    api?.providersStatus?.().then(setProviders).catch(() => {});
  }, [api]);

  /** The chat's scroll box, and where each session was scrolled to (switching tabs comes back to the same place). */
  const mainRef = useRef<HTMLElement>(null);
  // Remembered on this device across restarts ("localclaw.scroll": session id -> scrollTop, newest 200 kept).
  const scrollMem = useRef<Map<string, number> | null>(null);
  if (!scrollMem.current) {
    try {
      scrollMem.current = new Map(Object.entries(JSON.parse(loadPref("localclaw.scroll") ?? "{}") as Record<string, number>));
    } catch {
      scrollMem.current = new Map();
    }
  }
  const saveScroll = useRef<ReturnType<typeof setTimeout> | null>(null);
  const rememberScroll = (id: string, top: number) => {
    const m = scrollMem.current!;
    m.delete(id);
    m.set(id, Math.round(top));
    while (m.size > 200) m.delete(m.keys().next().value as string);
    if (saveScroll.current) clearTimeout(saveScroll.current);
    saveScroll.current = setTimeout(() => savePref("localclaw.scroll", JSON.stringify(Object.fromEntries(m))), 400);
  };
  const shownConv = useRef<string | null>(null);
  const viewKey = `${activeId}|${subView ?? ""}|${home ? 1 : 0}|${showProjects ? 1 : 0}|${showTasks ? 1 : 0}|${showSettings ?? ""}`;
  // Opening a session (also right after launch, or when the chat box comes back after Home / Settings): back to where
  // you left it; never seen before: the latest message. Checked after every render, done once per shown chat box.
  useLayoutEffect(() => {
    const el = mainRef.current;
    if (!el || !activeId || !conv?.messages.length || el.dataset.restored === activeId) return;
    shownConv.current = activeId;
    el.dataset.restored = activeId;
    const saved = scrollMem.current!.get(activeId);
    el.scrollTop = saved ?? el.scrollHeight;
  });
  // New output follows along only while you are at the bottom; reading further up is left alone.
  useEffect(() => {
    const el = mainRef.current;
    if (!el || shownConv.current !== activeId) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
    if (nearBottom) endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [conv?.messages]); // eslint-disable-line react-hooks/exhaustive-deps

  const patchAssistant = useCallback(
    (convId: string, fn: (m: ChatMessage) => ChatMessage, msgId?: string) => {
      update(convId, (c) => {
        const at = msgId ? c.messages.findIndex((m) => m.id === msgId) : -1;
        const i = at >= 0 ? at : c.messages.length - 1;
        const target = c.messages[i];
        if (!target || target.role !== "assistant") return c;
        return { ...c, messages: [...c.messages.slice(0, i), fn(target), ...c.messages.slice(i + 1)] };
      });
    },
    [update],
  );

  /** Patch a tool call wherever it lives in the conversation (approvals resolve after the turn). */
  const patchTool = useCallback(
    (convId: string, toolId: string, fn: (t: ToolCall) => ToolCall) => {
      update(convId, (c) => ({
        ...c,
        messages: c.messages.map((m) => (m.tools.some((t) => t.id === toolId) ? { ...m, tools: m.tools.map((t) => (t.id === toolId ? fn(t) : t)) } : m)),
      }));
    },
    [update],
  );

  /** Why Claude Code turned fast mode off on the last run (shown under the Fast toggle). */
  const [fastNote, setFastNote] = useState("");
  const listRef = useRef(list);
  listRef.current = list;
  /** Ask Claude Code for the session's context breakdown (`/context`: local, no model call) and keep it on the session. */
  const refreshContext = useCallback(
    (convId: string, sid?: string) => {
      const c = listRef.current.find((x) => x.id === convId);
      const sessionId = sid ?? c?.sessionId;
      if (!api?.contextUsage || !c || !sessionId || (c.provider ?? "claude") !== "claude") return;
      void api
        .contextUsage({ sessionId, cwd: c.cwd, model: c.model === "default" ? undefined : c.model, mode: c.mode ?? "code" })
        .then((r) => r && update(convId, (x) => ({ ...x, context: r }), false))
        .catch(() => {});
    },
    [api, update],
  );

  /** Per session: when the current thinking block started (closed by content_block_stop). */
  const thinkingSince = useRef(new Map<string, number>());

  const handle = useCallback(
    (msg: RunMessage) => {
      // A live session started a reply on its own (a background agent reported back): a new reply in that chat.
      if (msg.kind === "turn") {
        const mid = uid();
        runsRef.current.set(msg.runId, msg.convId);
        msgOf.current.set(msg.runId, mid);
        setRuns((r) => ({ ...r, [msg.convId]: msg.runId }));
        setRunQueue((q) => ({ ...q, [msg.convId]: [...(q[msg.convId] ?? []), msg.runId] }));
        update(msg.convId, (c) => ({ ...c, messages: [...c.messages, { id: mid, role: "assistant", text: "", tools: [], startedAt: Date.now() }] }));
        return;
      }
      let id = runsRef.current.get(msg.runId);
      if (!id && msg.kind !== "stderr" && msg.convId && listRef.current.some((c) => c.id === msg.convId)) {
        id = msg.convId;
        runsRef.current.set(msg.runId, id);
        const cid = id;
        if (msg.kind !== "exit") {
          setRuns((r) => ({ ...r, [cid]: msg.runId }));
          setRunQueue((q) => ({ ...q, [cid]: [...(q[cid] ?? []), msg.runId] }));
        }
      }
      if (!id) return;
      const mid = msgOf.current.get(msg.runId);
      const pa = (fn: (m: ChatMessage) => ChatMessage) => patchAssistant(id, fn, mid);
      if (msg.kind === "stderr") {
        setLog((l) => [...l, msg.text.trim()]);
        return;
      }
      if (msg.kind === "exit") {
        thinkingSince.current.delete(id);
        pa((m) => (m.endedAt ? m : { ...m, endedAt: Date.now(), thinking: m.thinking?.trim() || undefined }));
        if (msg.cancelled) pa((m) => ({ ...m, text: m.text + "\n\n*(stopped)*" }));
        else if (msg.code) setLog((l) => [...l, `claude exited with code ${msg.code}`]);
        endRun(msg.runId);
        return;
      }
      const ev = msg.event;
      if ((ev.type === "user" || ev.type === "system") && JSON.stringify(ev).includes("<agent-message from=")) {
        const content = (ev.message as { content?: unknown } | undefined)?.content;
        const text = typeof content === "string" ? content : Array.isArray(content) ? (content as Array<Record<string, unknown>>).map((b) => (typeof b.text === "string" ? b.text : "")).join("\n") : "";
        for (const m of text.matchAll(/<agent-message from="([\w-]+)">([\s\S]*?)(?:<\/agent-message>|$)/g)) {
          const agentId = m[1];
          const body = m[2].split(/The report follows:\s*\n/)[1] ?? m[2];
          const report = body.replace(/^ {2}/gm, "").trim();
          if (!report) continue;
          update(id, (c) => ({
            ...c,
            messages: c.messages.map((x) => ({
              ...x,
              tools: x.tools.map((t) => (typeof t.result === "string" && t.result.includes(`"${agentId}"`) ? { ...t, handback: t.handback ?? report } : t)),
            })),
          }), false);
        }
      }
      if ((ev.type === "user" || ev.type === "system") && JSON.stringify(ev).includes("<task-notification>")) {
        const raw = JSON.stringify(ev);
        const unescape = (x: string) => {
          try {
            return JSON.parse(`"${x}"`) as string;
          } catch {
            return x;
          }
        };
        for (const block of raw.split("<task-notification>").slice(1)) {
          const toolId = /<tool-use-id>([^<]+)<\/tool-use-id>/.exec(block)?.[1];
          if (!toolId) continue;
          const status = /<status>([^<]+)<\/status>/.exec(block)?.[1] ?? "completed";
          const result = /<result>([\s\S]*?)<\/result>/.exec(block)?.[1];
          patchTool(id, toolId, (t) => ({ ...t, bg: { status, result: result !== undefined ? unescape(result).trim() : undefined } }));
        }
      }
      if (ev.type === "rate_limit_event") {
        const info = ev.rate_limit_info as { status?: string; unifiedWindows?: Record<string, { utilization?: number; resetsAt?: number; status?: string }> } | undefined;
        const w = info?.unifiedWindows;
        if (w) {
          const next: PlanLimits = { at: Date.now(), status: info?.status, windows: w };
          setLimits(next);
          savePref("localclaw.limits", JSON.stringify(next));
        }
        return;
      }
      if (ev.type === "system" && ev.subtype === "init" && Array.isArray(ev.slash_commands)) {
        const next = { names: (ev.slash_commands as unknown[]).map(String), skills: Array.isArray(ev.skills) ? (ev.skills as unknown[]).map(String) : [] };
        setClaudeSlash(next);
        savePref("localclaw.slash.claude", JSON.stringify(next));
      }
      if (ev.type === "system" && typeof ev.session_id === "string") {
        const sid = ev.session_id;
        update(id, (c) => ({ ...c, sessionId: sid }));
      }
      // Events from a subagent carry the Agent/Task call that started it: keep them inside that call, not the main chat.
      const parent = typeof ev.parent_tool_use_id === "string" && ev.parent_tool_use_id ? ev.parent_tool_use_id : null;
      if (parent && (ev.type === "assistant" || ev.type === "user" || ev.type === "stream_event")) {
        if (ev.type === "assistant") {
          const content = (ev.message as { content?: Array<Record<string, unknown>> })?.content ?? [];
          for (const c of content) {
            if (c.type === "tool_use" && c.name === "SubagentHandback") {
              const inp = (c.input ?? {}) as Record<string, unknown>;
              const report = Object.values(inp)
                .filter((v): v is string => typeof v === "string")
                .sort((a, b) => b.length - a.length)[0];
              if (report) patchTool(id, parent, (t) => ({ ...t, handback: report }));
            }
            if (c.type === "tool_use") {
              const step: ToolCall = { id: String(c.id), name: String(c.name), input: JSON.stringify(c.input) };
              patchTool(id, parent, (t) => ((t.steps ?? []).some((x) => x.id === step.id) ? t : { ...t, steps: [...(t.steps ?? []), step] }));
            } else if (c.type === "text" && typeof c.text === "string" && c.text.trim()) {
              const text = c.text;
              patchTool(id, parent, (t) => ({ ...t, subText: t.subText ? `${t.subText}\n\n${text}` : text }));
            }
          }
        } else if (ev.type === "user") {
          const content = (ev.message as { content?: unknown })?.content;
          if (Array.isArray(content)) {
            for (const c of content as Array<Record<string, unknown>>) {
              if (c.type !== "tool_result") continue;
              const raw = c.content;
              const text = typeof raw === "string" ? raw : JSON.stringify(raw);
              const sid = String(c.tool_use_id);
              patchTool(id, parent, (t) => ({ ...t, steps: (t.steps ?? []).map((x) => (x.id === sid ? { ...x, result: text, isError: !!c.is_error } : x)) }));
            }
          }
        }
        return;
      }
      if (ev.type === "system" && ev.subtype === "permission_denied" && typeof ev.tool_use_id === "string") {
        const reason = String(ev.message ?? "Permission required");
        const overridable = ev.decision_reason_type !== "safetyCheck";
        patchTool(id, ev.tool_use_id, (t) => ({ ...t, denied: { reason, overridable, state: "pending" } }));
      } else if (ev.type === "stream_event") {
        const e = ev.event as { type?: string; delta?: { type?: string; text?: string; thinking?: string }; content_block?: { type?: string } };
        // Timing for "Working for 24s": the reply starts with its first streamed event.
        pa((m) => (m.startedAt ? m : { ...m, startedAt: Date.now() }));
        // Thinking blocks: their text goes in a fold ("Thought for 21s"), timed from block start to stop.
        if (e?.type === "content_block_start" && e.content_block?.type === "thinking") thinkingSince.current.set(id, Date.now());
        if (e?.type === "content_block_delta" && e.delta?.type === "thinking_delta" && e.delta.thinking) {
          const t = e.delta.thinking;
          pa((m) => ({ ...m, thinking: (m.thinking ?? "") + t }));
        }
        if (e?.type === "content_block_stop" && thinkingSince.current.has(id)) {
          const ms = Date.now() - (thinkingSince.current.get(id) ?? Date.now());
          thinkingSince.current.delete(id);
          pa((m) => ({ ...m, thinkingMs: (m.thinkingMs ?? 0) + ms, thinking: m.thinking ? m.thinking + "\n\n" : m.thinking }));
        }
        if (e?.type === "content_block_start" && e.content_block?.type === "text") {
          // a new text block after a tool call: keep it from running into the previous sentence
          pa((m) => (m.text && !/\s$/.test(m.text) ? { ...m, text: m.text + "\n\n" } : m));
        }
        if (e?.type === "content_block_delta" && e.delta?.type === "text_delta" && e.delta.text) {
          const t = e.delta.text;
          pa((m) => ({ ...m, text: m.text + t }));
        }
      } else if (ev.type === "assistant") {
        const content = (ev.message as { content?: Array<Record<string, unknown>> })?.content ?? [];
        for (const c of content) {
          if (c.type === "tool_use") {
            const call: ToolCall = { id: String(c.id), name: String(c.name), input: JSON.stringify(c.input) };
            pa((m) => (m.tools.some((t) => t.id === call.id) ? m : { ...m, tools: [...m.tools, call] }));
          }
        }
      } else if (ev.type === "user") {
        const content = (ev.message as { content?: unknown })?.content;
        if (Array.isArray(content)) {
          for (const c of content as Array<Record<string, unknown>>) {
            if (c.type === "tool_result") {
              const raw = c.content;
              const text = typeof raw === "string" ? raw : JSON.stringify(raw);
              patchTool(id, String(c.tool_use_id), (t) => ({ ...t, result: text, isError: !!c.is_error }));
            }
          }
        }
      } else if (ev.type === "result") {
        if (typeof ev.session_id === "string") {
          const sid = ev.session_id;
          update(id, (c) => ({ ...c, sessionId: sid }));
        }
        if (ev.is_error && typeof ev.result === "string") pa((m) => ({ ...m, text: m.text || `Error: ${ev.result}` }));
        // Fast mode was asked for but the CLI turned it off: say why next to the toggle.
        if (typeof ev.fast_mode_state === "string") {
          const why = typeof ev.fast_mode_disabled_reason === "string" ? ev.fast_mode_disabled_reason : "";
          setFastNote(ev.fast_mode_state === "off" && why && why !== "sdk_opt_in_required" ? FAST_REASONS[why] ?? `Fast mode is off (${why.replace(/_/g, " ")})` : "");
        }
        if (typeof ev.session_id === "string") refreshContext(id, ev.session_id);
        const u = ev.usage as { input_tokens?: number; cache_read_input_tokens?: number; cache_creation_input_tokens?: number; output_tokens?: number } | undefined;
        const cost = typeof ev.total_cost_usd === "number" ? ev.total_cost_usd : 0;
        if (u) {
          const tokens = (u.input_tokens ?? 0) + (u.cache_read_input_tokens ?? 0) + (u.cache_creation_input_tokens ?? 0) + (u.output_tokens ?? 0);
          const mu = ev.modelUsage as Record<string, { contextWindow?: number }> | undefined;
          const model = mu ? Object.keys(mu)[0] : undefined;
          update(id, (c) => ({
            ...c,
            stats: {
              tokens,
              cost: (c.stats?.cost ?? 0) + cost,
              input: u.input_tokens ?? 0,
              output: u.output_tokens ?? 0,
              cacheRead: u.cache_read_input_tokens ?? 0,
              cacheWrite: u.cache_creation_input_tokens ?? 0,
              model: model ?? c.stats?.model,
              contextWindow: (model && mu?.[model]?.contextWindow) || c.stats?.contextWindow,
            },
          }));
        }
      }
    },
    [patchAssistant, patchTool, update, ownedRef, refreshContext],
  );

  useEffect(() => api?.onRunMessage(handle), [api, handle]);

  /** Startup is decided once the sessions load: until then (and for the Home pick) the active session is not a tab. */
  const started = useRef(false);
  /** Nothing is drawn until startup has picked the screen (restored tab or Home), so the last session never flashes. */
  const [booted, setBooted] = useState(false);
  const quietPick = useRef(false);

  useEffect(() => {
    if (!activeId || !started.current) return;
    if (quietPick.current) {
      quietPick.current = false;
      return;
    }
    setHome(false); // opening or creating a session leaves Home
    setSubView((v) => (v && parseSub(v)?.convId === activeId ? v : null));
    setOpenTabs((t) => (t.includes(activeId) ? t : [...t, activeId]));
    const c = list.find((x) => x.id === activeId);
    const m = c?.mode ?? "code";
    savePref("localclaw.activeTab", activeId);
    savePref("localclaw.mode", m);
    savePref(`localclaw.activeTab.${m}`, activeId); // each mode reopens its own last tab
    if (m === "code" && c?.cwd) savePref("localclaw.project", c.cwd);
  }, [activeId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Remember which view was showing (a session, Home or the Projects page) and the sidebar.
  useEffect(() => {
    if (started.current) savePref("localclaw.view", showProjects ? "projects" : home ? "home" : "session");
  }, [home, showProjects]);
  useEffect(() => savePref("localclaw.sidebarOpen", sidebar ? "1" : "0"), [sidebar]);

  // On launch / refresh: reopen the tabs that were open (and the last active one). With none, show Home in the
  // last-used mode. Never open a new tab by itself.
  useEffect(() => {
    if (!loaded || started.current) return;
    started.current = true;
    setBooted(true);
    const read = loadPref;
    const view = read("localclaw.view");
    const lastMode = read("localclaw.mode") === "chat" ? "chat" : "code";
    const alive = openTabs.filter((id) => list.some((c) => c.id === id));
    const last = read("localclaw.activeTab");
    const pick = last && alive.includes(last) ? last : alive[alive.length - 1];
    if (pick && view !== "home") {
      setActiveId(pick);
      if (view === "projects" && lastMode === "code") setShowProjects(true);
      return;
    }
    // Home: sit in the last-used mode and, for Code, the last project (so New session starts there).
    const lastProject = read("localclaw.project");
    const byRecent = [...list].filter((c) => (c.mode ?? "code") === lastMode).sort((a, b) => b.updatedAt - a.updatedAt);
    const sameMode = (lastMode === "code" && lastProject ? byRecent.find((c) => c.cwd === lastProject) : undefined) ?? byRecent[0];
    if (sameMode && sameMode.id !== activeId) {
      quietPick.current = true;
      setActiveId(sameMode.id);
    }
    setHomeMode(lastMode);
    setHome(true);
  }, [loaded]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!loaded) return;
    setOpenTabs((t) => t.filter((id) => list.some((c) => c.id === (parseSub(id)?.convId ?? id))));
  }, [list, loaded]);

  useEffect(() => {
    try {
      localStorage.setItem("localclaw.tabs", JSON.stringify(openTabs));
    } catch {
      /* ignore */
    }
  }, [openTabs]);

  // Which chats are busy on any device (live) so a second device never talks over a running one.
  useEffect(() => {
    if (!api) return;
    const refresh = () => void api.busyList().then(setBusyIds).catch(() => {});
    refresh();
    return api.onSync((m) => {
      if (m.kind === "busy") setBusyIds(m.convIds);
      else if (m.kind === "resync") refresh();
    });
  }, [api]);

  async function run(c: Conversation, prompt: string, sessionId: string | undefined, allowedTools?: string[], images?: PromptImage[], assistantId?: string) {
    if (!api) return;
    const id = uid();
    runsRef.current.set(id, c.id);
    if (assistantId) msgOf.current.set(id, assistantId);
    setRunQueue((q) => ({ ...q, [c.id]: [...(q[c.id] ?? []), id] }));
    ownedRef.current = c.id;
    setRuns((r) => ({ ...r, [c.id]: id }));
    const res = await api.startRun({
      runId: id,
      convId: c.id,
      prompt,
      cwd: c.cwd ?? undefined,
      provider: c.provider ?? "claude",
      // API providers keep no session: send the earlier turns along.
      history: c.provider?.startsWith("api:")
        ? (() => {
            // Everything before this prompt (a retry re-sends the same prompt, so drop it and what followed).
            const cut = c.messages.map((m) => m.role === "user" && m.text === prompt).lastIndexOf(true);
            const before = cut >= 0 ? c.messages.slice(0, cut) : c.messages;
            return before.filter((m) => m.text.trim()).slice(-60).map((m) => ({ role: m.role, text: m.text }));
          })()
        : undefined,
      model: c.model === "default" ? undefined : c.model,
      sessionId,
      mode: c.mode ?? "code",
      effort: c.effort && (c.effort as string) !== "default" ? (c.effort as Effort) : undefined,
      fast: (c.provider ?? "claude") === "claude" && c.fast ? true : undefined,
      allowedTools,
      images: images?.length ? images : undefined,
      permissionMode: (settings.permissionMode as "auto" | "acceptEdits" | "default" | "plan") || "auto",
    });
    if (!res.ok) {
      endRun(id);
      patchAssistant(c.id, (m) => ({ ...m, text: `Error: ${res.error}` }));
    }
  }

  function send() {
    const typed = input.trim();
    if (/^\/clear\s*$/i.test(typed) && conv) {
      setInput("");
      createConv(conv.cwd, conv.model, conv.mode ?? "code", conv);
      return;
    }
    const pics = images;
    const ticket = issueAttach;
    if ((!typed && !pics.length && !ticket) || !conv || (busyHere && !runId)) return;
    // Queue only into a live Claude session; other providers answer one message at a time.
    if (runId && (conv.provider ?? "claude") !== "claude") return;
    const aid = uid();
    // Images go to Claude as "Image #1", "Image #2"…, the same numbers the thumbnails showed.
    // A ticket goes in full (link, status, description…); what you typed follows as extra instructions.
    const base = typed || (pics.length ? (pics.length === 1 ? "See the attached image." : "See the attached images.") : "");
    const prompt = ticket ? `${issuePrompt(ticket)}${typed ? `\n\nInstructions: ${typed}` : ""}` : base;
    setInput("");
    setImages([]);
    setIssueAttach(null);
    const title = (c: Conversation) =>
      c.messages.length === 0 ? (ticket ? `${ticket.key}: ${ticket.title}` : typed || (pics.length === 1 ? "Image" : `${pics.length} images`)).slice(0, 48) : c.title;
    update(conv.id, (c) => ({
      ...c,
      title: title(c),
      messages: [
        ...c.messages,
        {
          id: uid(),
          role: "user",
          text: typed,
          tools: [],
          images: pics.length ? pics.map((x) => x.preview) : undefined,
          issue: ticket ? { tracker: ticket.tracker, key: ticket.key, title: ticket.title, url: ticket.url } : undefined,
        },
        { id: aid, role: "assistant", text: "", tools: [] },
      ],
    }));
    void run(conv, withSubagents(prompt), conv.sessionId, undefined, pics.map((x) => ({ mediaType: x.mediaType, data: x.data })), aid);
  }

  /** Read pasted / dropped / picked images: the full image for Claude and a small JPEG preview for the chat. */
  async function addImages(files: File[]) {
    const room = 8 - images.length;
    if (room <= 0) {
      setLog((l) => [...l, "Up to 8 images per message"]);
      return 0;
    }
    const read = (f: File) =>
      new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result));
        r.onerror = () => reject(r.error);
        r.readAsDataURL(f);
      });
    const preview = (url: string) =>
      new Promise<string>((resolve) => {
        const img = new Image();
        img.onload = () => {
          const k = Math.min(1, 320 / Math.max(img.width, img.height));
          const cv = document.createElement("canvas");
          cv.width = Math.max(1, Math.round(img.width * k));
          cv.height = Math.max(1, Math.round(img.height * k));
          cv.getContext("2d")?.drawImage(img, 0, 0, cv.width, cv.height);
          resolve(cv.toDataURL("image/jpeg", 0.8));
        };
        img.onerror = () => resolve(url);
        img.src = url;
      });
    const added: AttachedImage[] = [];
    for (const f of files.slice(0, room)) {
      if (f.size > 5 * 1024 * 1024) {
        setLog((l) => [...l, `${f.name || "Image"} is larger than 5 MB`]);
        continue;
      }
      const url = await read(f);
      const m = /^data:(image\/(?:png|jpeg|gif|webp));base64,(.*)$/.exec(url);
      if (!m) continue;
      added.push({ id: uid(), name: f.name || "Pasted image", mediaType: m[1] as PromptImage["mediaType"], data: m[2], preview: await preview(url) });
    }
    if (added.length) setImages((cur) => [...cur, ...added].slice(0, 8));
    return added.length;
  }

  /** Send a message in a session (queued into its live Claude session if it is busy). */
  function sendIn(c: Conversation, shown: string, prompt: string) {
    if (busyIds.includes(c.id) && !runs[c.id]) return; // another device is working in it
    const aid = uid();
    update(c.id, (x) => ({
      ...x,
      messages: [...x.messages, { id: uid(), role: "user", text: shown, tools: [] }, { id: aid, role: "assistant", text: "", tools: [] }],
    }));
    void run(c, prompt, c.sessionId, undefined, undefined, aid);
  }

  /** Message a background worker: the main session forwards it with SendMessage. */
  function messageWorker(convId: string, toolId: string, text: string) {
    const c = list.find((x) => x.id === convId);
    const t = findTool(c, toolId);
    if (!c || !t) return;
    const w = workerState(t);
    const { title } = subagentInfo(t);
    if (!w.agentId) return;
    sendIn(c, `→ ${title}: ${text}`, `Forward this message to the background agent "${title}" (agent id ${w.agentId}) with SendMessage, exactly as written, then reply in one short line:\n\n${text}`);
  }

  /** Stop a background worker: the main session stops it with TaskStop. */
  function stopWorker(convId: string, toolId: string) {
    const c = list.find((x) => x.id === convId);
    const t = findTool(c, toolId);
    if (!c || !t) return;
    const w = workerState(t);
    const { title } = subagentInfo(t);
    if (!w.agentId) return;
    patchTool(convId, toolId, (x) => ({ ...x, bg: x.bg ?? { status: "stopped" } }));
    sendIn(c, `Stop ${title}`, `Stop the background agent "${title}" (agent id ${w.agentId}) with TaskStop, then reply in one short line.`);
  }

  /** Subagents on: add the instruction to what the CLI receives (the message shown in the chat stays as typed). */
  function withSubagents(prompt: string): string {
    if (subagents === "off" || (conv?.provider ?? "claude") !== "claude" || (conv?.mode ?? "code") !== "code") return prompt;
    return `${prompt}

[Firecave: Split this work across parallel subagents (the Agent / Task tool) wherever the parts are independent; choose how many is useful. Launch them in a single message so they run concurrently, give each a short clear description and a self-contained task, then combine their results into one answer.]`;
  }

  function regenerate() {
    if (runId || !conv || busyHere) return;
    const msgs = conv.messages;
    const lastUser = [...msgs].reverse().find((m) => m.role === "user");
    if (!lastUser) return;
    // With a single exchange we can restart the session cleanly; otherwise resume it.
    const fresh = msgs.filter((m) => m.role === "user").length === 1;
    update(conv.id, (c) => ({
      ...c,
      sessionId: fresh ? undefined : c.sessionId,
      messages: [...c.messages.slice(0, -1), { id: uid(), role: "assistant", text: "", tools: [] }],
    }));
    void run(conv, lastUser.text, fresh ? undefined : conv.sessionId);
  }

  /** User approved one denied action: resume the session with an allow-rule for exactly that call. */
  function allow(t: ToolCall) {
    if (runId || !conv || busyHere) return;
    const rule = ruleFor(t);
    if (!rule) return;
    patchTool(conv.id, t.id, (x) => ({ ...x, denied: x.denied && { ...x.denied, state: "allowed" } }));
    update(conv.id, (c) => ({
      ...c,
      messages: [
        ...c.messages,
        { id: uid(), role: "user", text: `✔ Approved: ${t.name}`, tools: [] },
        { id: uid(), role: "assistant", text: "", tools: [] },
      ],
    }));
    void run(conv, "I approved that exact action. Please retry it now and continue with the task.", conv.sessionId, [rule]);
  }

  function reject(t: ToolCall) {
    if (!conv) return;
    patchTool(conv.id, t.id, (x) => ({ ...x, denied: x.denied && { ...x.denied, state: "rejected" } }));
  }

  function switchMode(next: AppMode) {
    if (next === mode) return;
    setShowSettings(null);
    // Go back to the tab last used in that mode (or another open tab of it). With none open, show that mode's
    // Home: switching modes never creates or reopens a session by itself.
    const remembered = loadPref(`localclaw.activeTab.${next}`);
    const openHere = openTabs.filter((id) => list.some((c) => c.id === id && (c.mode ?? "code") === next));
    const target = remembered && openHere.includes(remembered) ? remembered : openHere[openHere.length - 1];
    if (target) {
      setActiveId(target);
      setHome(false);
      return;
    }
    setHomeMode(next);
    setHome(true);
    savePref("localclaw.mode", next);
  }

  async function pickFolder() {
    if (!conv) return;
    const f = await api?.selectFolder();
    if (!f) return;
    setFolder(f);
  }

  /** Point the session at a folder: an empty session takes it, otherwise a new session starts there. */
  function setFolder(f: string | null) {
    if (!conv) return;
    // From Home (or while this session is working) always start a fresh session, so it opens as a new tab.
    if (home || runId) createConv(f, conv.model, f ? "code" : mode);
    else if (conv.messages.length === 0 && !conv.agent) update(conv.id, (c) => ({ ...c, cwd: f, mode: f ? "code" : c.mode }));
    else createConv(f, conv.model, undefined, conv); // a project change starts a new conversation (new Claude session)
  }

  const provider: ProviderId = conv?.provider ?? "claude";
  const provStatus = providers.find((x) => x.id === provider);
  const ready = provider === "claude" ? !!(status?.installed && status.loggedIn) : !!(provStatus?.installed && provStatus.loggedIn);
  /** The run of the session on screen (other sessions may be running too). */
  const runId = conv ? runs[conv.id] : undefined;
  const running = !!runId;
  const busyHere = !!conv && busyIds.includes(conv.id);
  const busyElsewhere = busyHere && !running;
  /** A reply's state: answering now, queued behind it, or done. Another device's run shows on the last message. */
  const replyState = (msgId: string, index: number): "active" | "queued" | "idle" => {
    if (!conv) return "idle";
    const q = runQueue[conv.id] ?? [];
    const at = q.findIndex((r) => msgOf.current.get(r) === msgId);
    if (at === 0) return "active";
    if (at > 0) return "queued";
    return busyElsewhere && index === conv.messages.length - 1 ? "active" : "idle";
  };

  // First launch on this computer: the setup flow (default agent, surface, theme, project folder).
  if (!isRemote() && settings.onboardingDone !== "1") return <Onboarding settings={settings} onSetting={onSetting} theme={theme} onTheme={setTheme} onDone={() => {}} />;
  if (!loaded || !conv || !booted) return <div className="h-screen bg-deep" />;

  /** Open terminal-agent sessions of this mode (kept mounted so their agent keeps running while another tab shows). */
  const agentTabs = list.filter((c) => c.agent && (openTabs.includes(c.id) || c.id === conv.id) && !(home || showProjects || showTasks || showSettings || subView));

  const lastIdx = conv.messages.length - 1;
  const empty = conv.messages.length === 0;

  // Tabs in the title bar: the open sessions, in the order they were opened.
  const tabs = openTabs
    .map((id): Conversation | undefined => {
      const sub = parseSub(id);
      if (!sub) return list.find((c) => c.id === id);
      const parent = list.find((c) => c.id === sub.convId);
      const tool = findTool(parent, sub.toolId);
      if (!parent || !tool) return undefined;
      // A tab-shaped stand-in: the title bar only reads id, title, cwd and mode.
      return { ...parent, id, title: subagentInfo(tool).title, messages: [] };
    })
    .filter((c): c is Conversation => !!c && (c.mode ?? "code") === mode);
  /** Subagent tabs whose subagent is still working (spinner on the tab). */
  const runningSubTabs = openTabs.filter((id) => {
    const sub = parseSub(id);
    if (!sub || !busyIds.includes(sub.convId)) return false;
    return findTool(list.find((c) => c.id === sub.convId), sub.toolId)?.result === undefined;
  });

  /** Close several tabs at once (titlebar context menu), switching to `keep` if the active one goes. */
  function closeTabs(ids: string[], keep: string) {
    setOpenTabs((t) => t.filter((x) => !ids.includes(x)));
    if (activeId && ids.includes(activeId)) setActiveId(keep);
  }

  /** Close a tab. Closing the last one of this mode shows Home instead of opening a blank session. */
  function closeTab(id: string) {
    const rest = openTabs.filter((t) => t !== id);
    if (parseSub(id)) {
      // Closing a subagent tab goes back to its session.
      setOpenTabs(rest);
      if (subView === id) setSubView(null);
      return;
    }
    setOpenTabs(rest);
    if (id !== activeId && !home) return;
    const here = tabs.filter((c) => c.id !== id).map((c) => c.id);
    const idx = Math.max(0, tabs.findIndex((c) => c.id === id));
    const next = here[Math.min(idx, here.length - 1)];
    if (next) setActiveId(next);
    else {
      setShowSettings(null);
      setHomeMode(mode);
      setHome(true);
    }
  }

  /** Select a session from a list (also leaves Home when it is the session that was already active). */
  const openSession = (id: string) => {
    const sub = parseSub(id);
    if (sub) return openSubagent(sub.convId, sub.toolId);
    setActiveId(id);
    setShowSettings(null);
    setHome(false);
  };

  /** Open a subagent in its own tab (like Claude Code), next to its session's tab. */
  const openSubagent = (convId: string, toolId: string) => {
    const id = subId(convId, toolId);
    setShowSettings(null);
    setHome(false);
    setActiveId(convId);
    setOpenTabs((t) => {
      const base = t.includes(convId) ? t : [...t, convId];
      if (base.includes(id)) return base;
      const at = base.indexOf(convId);
      return [...base.slice(0, at + 1), id, ...base.slice(at + 1)];
    });
    setSubView(id);
  };

  /** The 5-hour plan window from the last run, shown next to the send button. */
  const fiveHour = (() => {
    const all = limits?.windows;
    const w = all?.five_hour;
    if (!w || typeof w.utilization !== "number") return null;
    const resetText = (sec?: number) => {
      if (!sec) return "";
      const ms = sec * 1000 - Date.now();
      if (ms <= 0) return "Resets now";
      const h = Math.floor(ms / 3_600_000);
      const m = Math.round((ms % 3_600_000) / 60_000);
      if (h >= 24) return `Resets ${new Date(sec * 1000).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}`;
      return `Resets in ${h ? `${h}h ` : ""}${m}m`;
    };
    // A window that has already reset starts again from 0.
    const used = (x?: { utilization?: number; resetsAt?: number }) => (x?.resetsAt && x.resetsAt * 1000 < Date.now() ? 0 : (x?.utilization ?? 0) * 100);
    const LABEL: Record<string, string> = { five_hour: "5-hour limit", seven_day: "Weekly limit", seven_day_opus: "Weekly · Opus", seven_day_sonnet: "Weekly · Sonnet" };
    const windows = Object.entries(all ?? {})
      .sort(([a], [b]) => (a === "five_hour" ? -1 : b === "five_hour" ? 1 : a.localeCompare(b)))
      .map(([k, x]) => ({ label: LABEL[k] ?? k.replace(/_/g, " "), pct: used(x), resets: resetText(x.resetsAt) }));
    return {
      pct: used(w),
      label: "5-hour limit",
      resets: resetText(w.resetsAt),
      windows,
      updated: limits ? new Date(limits.at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }) : undefined,
    };
  })();

  // Folders used in earlier sessions, most recent first (project picker).
  const recent = [...new Set([...list].sort((a, b) => b.updatedAt - a.updatedAt).map((c) => c.cwd).filter((c): c is string => !!c))].slice(0, 8);

  const composer = (
    <Composer
      className={empty && !mobile ? "max-w-none px-0 pb-0" : undefined}
      value={input}
      onChange={setInput}
      onSend={send}
      onStop={() => runId && api?.cancelRun(runId)}
      running={running}
      disabled={!ready || busyElsewhere}
      placeholder={busyElsewhere ? "Claude is working on this session from another device…" : ready ? undefined : provider === "gemini" ? (provStatus?.installed ? "Gemini CLI is not signed in: run `gemini` in a terminal once" : "Gemini CLI not found") : status === null ? "Checking Claude Code…" : !status.installed ? "Claude Code not found: install it, then reopen Firecave" : "Claude Code is not signed in: run `claude auth login` in a terminal"}
      cwd={conv.cwd}
      onPickFolder={pickFolder}
      model={conv.model}
      provider={provider}
      providers={providers}
      enabled={(settings.providersEnabled ?? "").split(",").filter(Boolean) as ProviderId[]}
      onModel={(m, prov) => {
        // Sessions belong to one CLI: switching provider mid-conversation starts a new session.
        if (prov !== provider && conv.messages.length > 0) {
          const next = create(conv.cwd, m, mode);
          update(next.id, (c) => ({ ...c, provider: prov }));
        } else update(conv.id, (c) => ({ ...c, model: m, provider: prov, sessionId: prov !== provider ? undefined : c.sessionId }));
      }}
      permission={settings.permissionMode || "auto"}
      onPermission={(v) => onSetting("permissionMode", v)}
      mode={mode}
      onMode={chatEnabled ? switchMode : undefined}
      effort={conv.effort ?? "default"}
      onEffort={(e) => update(conv.id, (c) => ({ ...c, effort: e as Effort }))}
      images={images.map(({ id, name, preview }) => ({ id, name, preview }))}
      onAddImages={provider === "claude" ? addImages : undefined}
      onRemoveImage={(id) => setImages((cur) => cur.filter((x) => x.id !== id))}
      issue={issueAttach ? { tracker: issueAttach.tracker, key: issueAttach.key, title: issueAttach.title, url: issueAttach.url } : null}
      onRemoveIssue={() => setIssueAttach(null)}
      commands={provider === "claude" ? claudeCommands(claudeSlash.names, claudeSlash.skills) : provider === "gemini" ? GEMINI_COMMANDS : undefined}
      subagents={subagents}
      onSubagents={mode === "code" && provider === "claude" ? setSubagents : undefined}
      fast={!!conv.fast}
      onFast={(v) => update(conv.id, (c) => ({ ...c, fast: v || undefined }))}
      fastNote={conv.fast ? fastNote : undefined}
      footer={
        mode === "code" ? (
          <ComposerFooter
            host={hostName}
            cwd={conv.cwd}
            git={conv.cwd ? gitInfo[conv.cwd] : null}
            recent={recent}
            onPickFolder={() => void pickFolder()}
            onPick={setFolder}
            onNone={() => setFolder(null)}
            onReveal={api?.projectReveal ? (dir) => void api.projectReveal!(dir).catch(() => {}) : undefined}
            onBranchSwitched={() => setGitTick((n) => n + 1)}
          />
        ) : undefined
      }
      limit={fiveHour}
      onAttach={
        api?.selectFiles
          ? async () => {
              const files = await api.selectFiles!(conv.cwd ?? undefined);
              if (!files.length) return;
              // Paths inside the project are mentioned relative to it, like Claude Code's @file.
              const root = conv.cwd ? conv.cwd.replace(/[\\/]+$/, "") : null;
              const mention = (f: string) => {
                const rel = root && f.toLowerCase().startsWith(root.toLowerCase() + (f.includes("\\") ? "\\" : "/")) ? f.slice(root.length + 1) : f;
                return "@" + (/\s/.test(rel) ? `"${rel}"` : rel);
              };
              setInput((v) => `${v}${v && !/\s$/.test(v) ? " " : ""}${files.map(mention).join(" ")} `);
            }
          : undefined
      }
      onShell={
        mode === "code"
          ? () => {
              setPanel(true);
              setPanelRequest({ kind: "terminal", n: Date.now() });
            }
          : undefined
      }
      project={empty && <ProjectPicker inline cwd={conv.cwd} recent={recent} onPick={setFolder} onBrowse={pickFolder} onNone={() => setFolder(null)} />}
    />
  );


  const usage = conv.stats;
  const project = conv.cwd ? (conv.cwd.split(/[\\/]/).pop() ?? conv.cwd) : null;

  const newSession = () => {
    createConv(mode === "code" ? settings.defaultDir || conv.cwd : null, conv.model, mode);
    setShowSettings(null);
  };

  /** Project folders from earlier Code sessions, most recently used first (Projects page). */
  const projectSummaries: ProjectSummary[] = (() => {
    const m = new Map<string, ProjectSummary>();
    for (const c of list) {
      if (!c.cwd || (c.mode ?? "code") !== "code") continue;
      const p = m.get(c.cwd) ?? { dir: c.cwd, count: 0, last: 0, running: false };
      p.last = Math.max(p.last, c.updatedAt);
      if (c.messages.length > 0 || c.agent) p.count++;
      if (busyIds.includes(c.id)) p.running = true;
      m.set(c.cwd, p);
    }
    return [...m.values()].sort((a, b) => b.last - a.last);
  })();

  const openInProject = (dir: string) => {
    setFolder(dir);
    setShowSettings(null);
  };
  const canCreate = !!api?.projectCreate;
  const projectsPage = (
    <ProjectsPage
      mobile={mobile}
      projects={projectSummaries}
      onOpen={openInProject}
      onNewProject={canCreate ? () => setNewProject(true) : undefined}
      onCloneProject={api?.projectClone ? () => setNewProject("clone") : undefined}
      onOpenFolder={canCreate ? () => void pickFolder().then(() => setShowSettings(null)) : undefined}
      onReveal={api?.projectReveal ? (dir: string) => void api.projectReveal!(dir).catch((e: unknown) => setLog((l) => [...l, String(e)])) : undefined}
      onRemove={setRemovingProject}
      onBack={() => setShowProjects(false)}
    />
  );

  /** Tasks: start a session in the current project with the issue as the first message (left in the box to review). */
  const tasksPage = (
    <TasksPage
      mobile={mobile}
      onBack={() => setShowTasks(false)}
      onConnect={() => setShowSettings("extensions")}
      onStart={(issue) => {
        createConv(mode === "code" ? ((conv.mode ?? "code") === "code" && conv.cwd) || settings.defaultDir || null : null, conv.model, "code");
        setInput("");
        setIssueAttach(issue);
        setShowSettings(null);
      }}
    />
  );

  /** Sidebar extras: the Projects nav row (Code mode only) and starring. */
  const sidebarProps = {
    onProjects:
      mode === "code"
        ? () => {
            setShowSettingsRaw(null);
            setShowProjects(true);
            setDrawer(false);
          }
        : undefined,
    projectsOpen: showProjects,
    onStar: (id: string, starred: boolean) => update(id, (c) => ({ ...c, starred: starred || undefined }), false),
    onNewInFolder: mode === "code" ? openInProject : undefined,
    gitInfo,
    onAddProject:
      mode === "code" && canCreate
        ? (kind: AddProjectKind) => {
            setDrawer(false);
            if (kind === "browse") void pickFolder().then(() => setShowSettings(null));
            else setNewProject(kind);
          }
        : undefined,
    onRevealProject: api?.projectReveal ? (dir: string) => void api.projectReveal!(dir).catch((e: unknown) => setLog((l) => [...l, String(e)])) : undefined,
    onRemoveProject: setRemovingProject,
    onNewWorkspace: api?.gitWorktreeAdd && mode === "code" ? (dir: string) => (setDrawer(false), setNewWorkspace(dir)) : undefined,
    onRemoveWorktree: api?.gitWorktreeRemove ? (dir: string) => setRemovingWorktree({ dir, deleteBranch: false }) : undefined,
    onTasks:
      mode === "code"
        ? () => {
            setShowSettingsRaw(null);
            setShowProjects(false);
            setSubView(null);
            setShowTasks(true);
            setDrawer(false);
          }
        : undefined,
    tasksOpen: showTasks,
  };

  /** Start a session on a task right away (new workspaces): the user's message and an empty reply, then the run. */
  const startTask = (c: Conversation, prompt: string) => {
    if (c.agent) return; // terminal agents take their task in the terminal
    update(c.id, (x) => ({
      ...x,
      title: prompt.slice(0, 48),
      messages: [...x.messages, { id: uid(), role: "user", text: prompt, tools: [] }, { id: uid(), role: "assistant", text: "", tools: [] }],
    }));
    void run({ ...c, title: prompt.slice(0, 48) }, prompt, undefined);
  };

  const workspaceDialogs = (
    <>
      <NewWorkspaceDialog
        dir={newWorkspace}
        projects={[...new Set(projectSummaries.map((p) => gitInfo[p.dir]?.mainRoot ?? p.dir))]}
        onAddProject={canCreate ? (kind) => (setNewWorkspace(null), setNewProject(kind)) : undefined}
        onOpenChange={(o) => !o && setNewWorkspace(null)}
        onCreated={(paths, task) => {
          setGitTick((n) => n + 1);
          const made = paths.map((dir) => createConv(dir, conv.model, "code"));
          setOpenTabs((t) => [...t, ...made.map((c) => c.id).filter((id) => !t.includes(id))]);
          setShowSettings(null);
          if (task) for (const c of made) startTask(c, task);
        }}
      />
      <Dialog open={!!removingWorktree} onOpenChange={(o) => !o && !removingWorktree?.busy && setRemovingWorktree(null)}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <DialogTitle>Remove worktree?</DialogTitle>
            <DialogDescription>
              The folder <bdi className="font-mono text-[12px] text-foreground">{removingWorktree?.dir.split(/[\\/]/).filter(Boolean).pop()}</bdi> is deleted from your
              computer and its {list.filter((c) => c.cwd === removingWorktree?.dir).length} session(s) are removed from Firecave. Commits stay in the repository.
            </DialogDescription>
          </DialogHeader>
          <label className="flex items-center gap-2 text-[13px] text-foreground">
            <input
              type="checkbox"
              checked={!!removingWorktree?.deleteBranch}
              onChange={(e) => setRemovingWorktree((r) => r && { ...r, deleteBranch: e.target.checked })}
              className="size-3.5 accent-current"
            />
            Also delete its branch <span className="text-faint">(only if it&apos;s merged)</span>
          </label>
          {removingWorktree?.error && <p className="text-[12px] leading-4 text-destructive">{removingWorktree.error}</p>}
          <DialogFooter>
            <Btn variant="ghost" disabled={removingWorktree?.busy} onClick={() => setRemovingWorktree(null)}>
              Cancel
            </Btn>
            <Btn
              variant="danger"
              disabled={removingWorktree?.busy}
              onClick={async () => {
                const r = removingWorktree;
                if (!r || !api?.gitWorktreeRemove) return;
                setRemovingWorktree({ ...r, busy: true, error: undefined });
                try {
                  const res = await api.gitWorktreeRemove(r.dir, r.deleteBranch);
                  const ids = list.filter((c) => c.cwd === r.dir && !runs[c.id]).map((c) => c.id);
                  if (ids.includes(activeId ?? "")) quietPick.current = true;
                  setOpenTabs((t) => t.filter((x) => !ids.includes(x)));
                  for (const id of ids) remove(id);
                  if (ids.includes(activeId ?? "") && !home) {
                    setHomeMode(mode);
                    setHome(true);
                  }
                  if (res.note) setLog((l) => [...l, res.note!]);
                  setGitTick((n) => n + 1);
                  setRemovingWorktree(null);
                } catch (e) {
                  setRemovingWorktree({ ...r, busy: false, error: e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") : String(e) });
                }
              }}
            >
              {removingWorktree?.busy ? "Removing…" : "Remove"}
            </Btn>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );

  const newProjectDialog = (
    <NewProjectDialog
      open={!!newProject}
      initialKind={newProject || "create"}
      onOpenChange={(o) => setNewProject(o)}
      onCreated={(dir, note) => {
        setFolder(dir);
        setShowSettings(null);
        if (note) setLog((l) => [...l, note]);
      }}
    />
  );

  if (mobile) {
    const closeDrawer = () => setDrawer(false);
    const notReady = !ready && status != null ? (status.installed ? "Not signed in" : "Claude Code not found") : null;
    const usageText = usage ? `${usage.tokens >= 1000 ? `${Math.round(usage.tokens / 1000)}k` : usage.tokens} · $${usage.cost.toFixed(2)}` : null;
    return (
      <TooltipProvider delay={300}>
        {/* Phone layout: full-bleed session, 48px header, composer pinned to the bottom above the safe area. */}
        <div data-layout="mobile" className="flex h-[var(--app-height,100dvh)] flex-col overflow-hidden bg-background text-foreground">
          {showTasks && !showSettings ? (
            <div className="flex min-h-0 flex-1 flex-col bg-deep pt-safe pr-safe pb-safe pl-safe">{tasksPage}</div>
          ) : showProjects && !showSettings ? (
            <div className="flex min-h-0 flex-1 flex-col bg-deep pt-safe pr-safe pb-safe pl-safe">{projectsPage}</div>
          ) : showSettings ? (
            <div className="flex min-h-0 flex-1 flex-col bg-deep pt-safe pr-safe pb-safe pl-safe">
              <SettingsPage
                key={showSettings}
                initial={showSettings}
                settings={settings}
                status={status}
                theme={theme}
                onTheme={setTheme}
                onChange={onSetting}
                onBack={() => setShowSettings(null)}
              />
            </div>
          ) : (
            <>
              <MobileHeader
                title={empty ? "New session" : conv.title}
                project={project}
                mode={mode}
                warning={notReady}
                busy={running || busyHere}
                usage={usageText}
                panels={mode === "code" ? ["files", "changes", "activity", "context"] : ["context"]}
                theme={theme}
                locked={false}
                onMenu={() => setDrawer(true)}
                onNew={newSession}
                onMode={chatEnabled ? switchMode : undefined}
                onPanel={(k: MobilePanelKind) => {
                  setPanelRequest({ kind: k, n: Date.now() });
                  setSheet(true);
                }}
                onSettings={() => setShowSettings("preferences")}
                onToggleTheme={toggleTheme}
              />

              <main data-slot="session-frame" className="min-h-0 flex-1 overflow-y-auto overscroll-contain pr-safe pl-safe">
                {empty ? (
                  // The wordmark sits in the free space above the composer, never under it.
                  <div className="flex min-h-full items-center justify-center px-4 py-6">
                    <Wordmark className="w-[560px] max-w-[70vw] text-layer-4 dark:text-layer-3" />
                  </div>
                ) : (
                  <div className="mx-auto max-w-[744px] space-y-5 px-3 py-4">
                    {conv.messages.map((m, i) => (
                      <Message key={m.id} message={m} isLast={i === lastIdx} running={replyState(m.id, i) !== "idle"} queued={replyState(m.id, i) === "queued"} onRegenerate={regenerate} onAllow={allow} onReject={reject} />
                    ))}
                    <div ref={endRef} />
                  </div>
                )}
              </main>

              {log.length > 0 && (
                <div className="w-full shrink-0 px-3 pb-2">
                  <pre className="max-h-20 overflow-auto rounded-[6px] bg-destructive-bg px-3 py-1.5 font-mono text-xs text-destructive shadow-[inset_0_0_0_0.5px_var(--border-muted)]">{log.slice(-4).join("\n")}</pre>
                </div>
              )}

              <div data-slot="mobile-composer" className="shrink-0 pr-safe pb-safe pl-safe">
                {composer}
                {empty && mode === "code" && (
                  <div className="pb-2">
                    <ProjectPicker mobile cwd={conv.cwd} recent={recent} onPick={setFolder} onBrowse={pickFolder} onNone={() => setFolder(null)} />
                  </div>
                )}
              </div>
            </>
          )}

          {newProjectDialog}
        {workspaceDialogs}
          <MobileDrawer side="left" open={drawer} onOpenChange={setDrawer} label="Sessions">
            <Sidebar
              mobile
              {...sidebarProps}
              list={list.filter((c) => (c.mode ?? "code") === mode)}
              activeId={activeId}
              busy={false}
              busyIds={busyIds}
              searchRequest={searchRequest}
              theme={theme}
              onSelect={(id) => {
                setActiveId(id);
                setShowSettings(null);
                closeDrawer();
              }}
              onNew={() => {
                newSession();
                closeDrawer();
              }}
              onDelete={(id) => {
                setOpenTabs((t) => t.filter((x) => x !== id));
                remove(id);
              }}
              onCollapse={closeDrawer}
              onSettings={() => {
                setShowSettings("preferences");
                closeDrawer();
              }}
              onPlugins={() => {
                setShowSettings("extensions");
                closeDrawer();
              }}
              onPairing={() => {
                setShowSettings("pairing");
                closeDrawer();
              }}
              onToggleTheme={toggleTheme}
            />
          </MobileDrawer>

          <MobileDrawer side="bottom" open={sheet} onOpenChange={setSheet} label="Side panel">
            <RightPanel mobile conv={conv} running={running || busyHere} onClose={() => setSheet(false)} request={panelRequest} limits={limits} />
          </MobileDrawer>
        </div>
      </TooltipProvider>
    );
  }

  return (
    <TooltipProvider delay={300}>
      <div className="flex h-screen flex-col overflow-hidden bg-deep p-px text-foreground">
        {newProjectDialog}
        {workspaceDialogs}
        <Dialog open={!!removingProject} onOpenChange={(o) => !o && setRemovingProject(null)}>
          <DialogContent className="sm:max-w-[420px]">
            <DialogHeader>
              <DialogTitle>Remove project?</DialogTitle>
              <DialogDescription>
                &ldquo;<bdi>{removingProject?.split(/[\\/]/).filter(Boolean).pop()}</bdi>&rdquo; and its{" "}
                {list.filter((c) => c.cwd === removingProject).length} session(s) will be removed from Firecave. The folder and its files on
                your computer are not touched.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Btn variant="ghost" onClick={() => setRemovingProject(null)}>
                Cancel
              </Btn>
              <Btn
                variant="danger"
                onClick={() => {
                  const dir = removingProject;
                  setRemovingProject(null);
                  if (!dir) return;
                  const ids = list.filter((c) => c.cwd === dir && !runs[c.id]).map((c) => c.id);
                  if (ids.includes(activeId ?? "")) quietPick.current = true; // stay where we are (Home / Projects)
                  setOpenTabs((t) => t.filter((x) => !ids.includes(x)));
                  for (const id of ids) remove(id);
                  if (ids.includes(activeId ?? "") && !home && !showProjects) {
                    setHomeMode(mode);
                    setHome(true);
                  }
                }}
              >
                Remove
              </Btn>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <Dialog open={confirmDelete} onOpenChange={setConfirmDelete}>
          <DialogContent className="sm:max-w-[400px]">
            <DialogHeader>
              <DialogTitle>Delete session?</DialogTitle>
              <DialogDescription>
                &ldquo;<bdi>{conv.title}</bdi>&rdquo; and its messages will be deleted. This can&apos;t be undone.
              </DialogDescription>
            </DialogHeader>
            <DialogFooter>
              <Btn variant="ghost" onClick={() => setConfirmDelete(false)}>
                Cancel
              </Btn>
              <Btn
                variant="danger"
                onClick={() => {
                  setConfirmDelete(false);
                  if (tabs.filter((c) => c.id !== conv.id).length === 0) quietPick.current = true; // land on Home
                  closeTab(conv.id);
                  remove(conv.id);
                }}
              >
                Delete
              </Btn>
            </DialogFooter>
          </DialogContent>
        </Dialog>
        <TitleBar
          tabs={tabs}
          activeId={subView ?? (home ? null : activeId)}
          busyIds={[...busyIds, ...runningSubTabs]}
          onSelect={openSession}
          onClose={closeTab}
          onCloseTabs={closeTabs}
          onNew={() => {
            createConv(mode === "code" ? settings.defaultDir || conv.cwd : null, conv.model, mode);
            setShowSettings(null);
          }}
          onToggleSidebar={() => setSidebar((s) => !s)}
          sidebarOpen={sidebar}
          onSearch={() => {
            setSidebar(true);
            setSearchRequest((n) => n + 1);
          }}
          onSettings={() => setShowSettings("preferences")}
          nativeControls={!!api?.setWindowTheme}
          platform={api?.platform}
          mode={mode}
          onMode={chatEnabled ? switchMode : undefined}
        />

        <div className="flex min-h-0 flex-1 gap-2 p-2 md:pt-px">
          {sidebar && (
            <div className="fixed inset-0 z-40 flex bg-deep md:static md:z-auto md:-mb-2 md:-ml-2 md:bg-transparent">
              <Sidebar
                {...sidebarProps}
                list={list.filter((c) => (c.mode ?? "code") === mode)}
                activeId={home ? null : activeId}
                onOpenSubagent={openSubagent}
                activeSubId={subView}
                dismissedSubs={dismissedSubs}
                onDismissSub={dismissSub}
                onStopSub={stopWorker}
                busy={false}
                busyIds={busyIds}
                searchRequest={searchRequest}
                theme={theme}
                onSelect={openSession}
                onNew={() => {
                  createConv(mode === "code" ? settings.defaultDir || conv.cwd : null, conv.model, mode);
                  setShowSettings(null);
                }}
                onDelete={(id) => {
                  setOpenTabs((t) => t.filter((x) => x !== id));
                  remove(id);
                }}
                onCollapse={() => setSidebar(false)}
                onSettings={() => setShowSettings("preferences")}
                onPlugins={() => setShowSettings("extensions")}
                onPairing={() => setShowSettings("pairing")}
                onToggleTheme={toggleTheme}
                width={sidebarWidth}
              />
              <button aria-label="Close sidebar" className="flex-1 bg-scrim md:hidden" onClick={() => setSidebar(false)} />
              <ResizeHandle side="right" width={sidebarWidth} onWidth={setSidebarWidth} defaultWidth={264} />
            </div>
          )}

          {subView && !showSettings && !showProjects && !showTasks && (() => {
            const sub = parseSub(subView);
            const parent = sub ? list.find((c) => c.id === sub.convId) : undefined;
            return parent && sub ? findTool(parent, sub.toolId) : undefined;
          })() ? (
            <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-[10px] bg-background shadow-raised">
              {(() => {
                const sub = parseSub(subView)!;
                const parent = list.find((c) => c.id === sub.convId)!;
                return (
                  <SubagentView
                    parent={parent}
                    tool={findTool(parent, sub.toolId)!}
                    running={busyIds.includes(parent.id)}
                    onBack={() => setSubView(null)}
                    onMessage={(text) => messageWorker(parent.id, sub.toolId, text)}
                    onStop={() => stopWorker(parent.id, sub.toolId)}
                    onRemove={() => {
                      dismissSub(parent.id, sub.toolId);
                      closeTab(subView!);
                    }}
                  />
                );
              })()}
            </div>
          ) : home && !showProjects && !showTasks && !showSettings ? (
            <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-[10px] bg-background shadow-raised">
              <HomePage
                mode={mode}
                sessions={list.filter((c) => (c.mode ?? "code") === mode)}
                projects={projectSummaries}
                busyIds={busyIds}
                onOpenSession={openSession}
                onNewSession={() => createConv(mode === "code" ? ((conv.mode ?? "code") === "code" && conv.cwd) || settings.defaultDir || null : null, conv.model, mode)}
                onOpenProject={openInProject}
                onNewProject={canCreate ? () => setNewProject(true) : undefined}
                onCloneProject={api?.projectClone ? () => setNewProject("clone") : undefined}
                onOpenFolder={canCreate ? () => void pickFolder() : undefined}
                onOpenSettings={() => setShowSettings("preferences")}
                onOpenHelp={() => window.open("https://github.com/tahmidly/firecave#readme", "_blank", "noopener")}
                onOpenInBackground={(id) => setOpenTabs((t) => (t.includes(id) ? t : [...t, id]))}
                onRevealProject={api?.projectReveal ? (dir: string) => void api.projectReveal!(dir).catch((e: unknown) => setLog((l) => [...l, String(e)])) : undefined}
                onRemoveProject={setRemovingProject}
                onRename={(id, title) => update(id, (c) => ({ ...c, title }), false)}
                onDelete={(id) => {
                  if (id === activeId) quietPick.current = true; // stay on Home
                  setOpenTabs((t) => t.filter((x) => x !== id));
                  remove(id);
                }}
              />
            </div>
          ) : showTasks && !showSettings ? (
            <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-[10px] bg-background shadow-raised">{tasksPage}</div>
          ) : showProjects && !showSettings ? (
            <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-[10px] bg-background shadow-raised">{projectsPage}</div>
          ) : showSettings ? (
            <SettingsPage
              key={showSettings}
              initial={showSettings}
              settings={settings}
              status={status}
              theme={theme}
              onTheme={setTheme}
              onChange={onSetting}
              onBack={() => setShowSettings(null)}
            />
          ) : (
            <>
              <div data-slot="session-frame" className="relative flex min-w-0 flex-1 flex-col overflow-hidden rounded-[10px] bg-background shadow-raised">
                {/* Terminal agents (Codex, OpenCode, …): every open one stays alive in the background, the current one shows. */}
                {agentTabs.map((c) => (
                  <div key={c.id} className={c.id === conv.id ? "flex min-h-0 flex-1 flex-col" : "hidden"}>
                    <AgentTerminalSession agent={c.agent!} agentName={agents.find((a) => a.id === c.agent)?.name ?? c.agent!} cwd={c.cwd} />
                  </div>
                ))}
                {!conv.agent && (<>
                {!empty && (
                <header data-slot="session-header" className="flex h-12 shrink-0 items-center pr-3 pl-2.5">
                  <div className="flex min-w-0 flex-1 items-center text-[13px] leading-4 tracking-[-0.04px]">
                    {/* opencode's location trigger: 28px row, 6px inset, 8px between the avatar and the name. */}
                    {mode === "code" ? (
                      // Change the project from here (opencode): recent folders, open another, or none.
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          title={conv.cwd ?? "Choose the folder Claude works in"}
                          className="flex h-7 shrink-0 items-center gap-2 rounded-[6px] px-1.5 text-muted-foreground outline-none hover:bg-accent hover:text-foreground focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring data-[popup-open]:bg-accent data-[popup-open]:text-foreground"
                        >
                          {project ? <ProjectAvatar name={project} /> : <EmptyAvatar />}
                          <span className="shrink-0">{project ?? "No project"}</span>
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" className="w-72 max-w-[calc(100vw-16px)]">
                          {recent.filter((r) => r !== conv.cwd).length > 0 && (
                            <>
                              {recent
                                .filter((r) => r !== conv.cwd)
                                .map((r) => (
                                  <DropdownMenuItem key={r} title={r} onClick={() => setFolder(r)}>
                                    <ProjectAvatar name={r.split(/[\\/]/).pop() ?? r} />
                                    <span className="min-w-0 flex-1 truncate">{r.split(/[\\/]/).pop()}</span>
                                    <span className="max-w-32 truncate text-[11px] text-faint">{r}</span>
                                  </DropdownMenuItem>
                                ))}
                              <DropdownMenuSeparator />
                            </>
                          )}
                          <DropdownMenuItem onClick={() => void pickFolder()}>
                            <Icon name="folder-add-left" /> Open folder…
                          </DropdownMenuItem>
                          {conv.cwd && (
                            <DropdownMenuItem onClick={() => setFolder(null)}>
                              <Icon name="close" /> No project
                            </DropdownMenuItem>
                          )}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    ) : (
                      <span className="flex h-7 shrink-0 items-center gap-2 rounded-[6px] px-1.5 text-muted-foreground">
                        <EmptyAvatar />
                        <span className="shrink-0">Chat</span>
                      </span>
                    )}
                    {/* 8px of visible space each side: the location pads 6px, the title 4px. */}
                    <span className="mr-[3.5px] ml-[1.5px] shrink-0 text-faint" aria-hidden>/</span>
                    {renaming !== null ? (
                      <input
                        autoFocus
                        aria-label="Session name"
                        value={renaming}
                        onChange={(e) => setRenaming(e.target.value)}
                        onFocus={(e) => e.currentTarget.select()}
                        onBlur={() => {
                          const t = renaming.trim();
                          if (t && t !== conv.title) update(conv.id, (c) => ({ ...c, title: t }), false);
                          setRenaming(null);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === "Enter") e.currentTarget.blur();
                          if (e.key === "Escape") setRenaming(null);
                        }}
                        className="touch-input h-7 min-w-0 w-64 rounded-[6px] bg-background px-1 text-[13px] font-[530] text-foreground shadow-input outline-none"
                      />
                    ) : (
                      <span className="truncate rounded-[6px] px-1 py-1.5 font-[530] text-foreground" dir="auto">{empty ? "New session" : conv.title}</span>
                    )}
                    {!empty && (
                      <DropdownMenu>
                        <DropdownMenuTrigger
                          aria-label="Session options"
                          className="ml-0.5 inline-flex size-7 shrink-0 items-center justify-center rounded-[6px] text-icon-muted outline-none hover:bg-accent hover:text-icon data-[popup-open]:bg-pressed data-[popup-open]:text-icon focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
                        >
                          <Icon name="outline-dots" />
                        </DropdownMenuTrigger>
                        <DropdownMenuContent align="start" className="min-w-40">
                          <DropdownMenuItem onClick={() => setRenaming(conv.title)}>Rename</DropdownMenuItem>
                          <DropdownMenuItem onClick={() => exportSession(conv)}>Export…</DropdownMenuItem>
                          <DropdownMenuSeparator />
                          <DropdownMenuItem variant="destructive" disabled={running} onClick={() => setConfirmDelete(true)}>
                            Delete…
                          </DropdownMenuItem>
                        </DropdownMenuContent>
                      </DropdownMenu>
                    )}
                  </div>
                  <div className="ml-1.5 flex shrink-0 items-center gap-2">
                    {!ready && status != null && <span className="mr-2 text-[13px] text-destructive">{status.installed ? "Not signed in" : "Claude Code not found"}</span>}
                    {/* opencode's context readout (ghost-muted Button, 0 6px, faint text): ring + tokens; opens the Context tab
                        and stays pressed while it is the open tab. */}
                    {/* Orca-style context readout: hover for the per-category breakdown (Claude Code's /context). */}
                    <ContextPopover
                      report={conv.context}
                      stats={usage}
                      onOpen={() => !running && refreshContext(conv.id)}
                      onDetails={() => {
                        setPanel(true);
                        setPanelRequest({ kind: "context", n: Date.now() });
                      }}
                    />
                    {mode === "code" && !panel && (
                      <IconButton onClick={() => setPanel(true)} aria-label="Show panel" className="hidden lg:inline-flex">
                        <Icon name="layout-right" />
                      </IconButton>
                    )}
                  </div>
                </header>
                )}

                <main
                  ref={mainRef}
                  onScroll={(e) => {
                    // Only once this session's position was restored (the reset to 0 while switching is not a choice).
                    if (activeId && e.currentTarget.dataset.restored === activeId) rememberScroll(activeId, e.currentTarget.scrollTop);
                  }}
                  className="min-h-0 flex-1 overflow-y-auto"
                >
                  {empty ? (
                    // opencode-style new session: big blocky wordmark, the composer, then the project row.
                    <div className="flex min-h-full flex-col items-center justify-center px-4 pb-24">
                      <Wordmark className="mb-9 w-[560px] max-w-[70%] text-layer-4 dark:text-layer-3" />
                      <div className="w-full max-w-[880px]">
                        {mode === "code" && agents.some((a) => a.installed && a.id !== "claude") && (
                          <AgentChooser agents={agents} current={conv.agent ?? (conv.provider && conv.provider !== "claude" && !conv.provider.startsWith("api:") ? conv.provider : "claude")} onPick={(id) => {
                            const setup = agentSetup(id);
                            const name = setup.agent ? (agents.find((a) => a.id === id)?.name ?? id) : undefined;
                            update(conv.id, (c) => ({ ...c, ...setup, title: name ?? c.title }));
                          }} />
                        )}
                        {composer}

                      </div>
                    </div>
                  ) : (
                    <div className="mx-auto max-w-[744px] space-y-8 px-6 pt-4 pb-8">
                      {conv.messages.map((m, i) => (
                        <Message key={m.id} message={m} isLast={i === lastIdx} running={replyState(m.id, i) !== "idle"} queued={replyState(m.id, i) === "queued"} onRegenerate={regenerate} onAllow={allow} onReject={reject} />
                      ))}
                      <div ref={endRef} />
                    </div>
                  )}
                </main>

                {log.length > 0 && (
                  <div className="mx-auto w-full max-w-[744px] px-4 pb-2">
                    <pre className="max-h-20 overflow-auto rounded-[6px] bg-destructive-bg px-3 py-1.5 font-mono text-xs text-destructive shadow-[inset_0_0_0_0.5px_var(--border-muted)]">{log.slice(-4).join("\n")}</pre>
                  </div>
                )}

                {!empty && composer}
                </>)}

              </div>

              {(mode === "code" || panelRequest) && panel && !empty && (
                <>
                  <ResizeHandle side="left" width={panelWidth} onWidth={setPanelWidth} defaultWidth={320} className="-mx-2" />
                  <RightPanel
                    conv={conv}
                    running={running || busyHere}
                    onClose={() => setPanel(false)}
                    width={panelWidth}
                    // As wide as you like, while the session keeps at least 420px.
                    maxWidth={`calc(100vw - ${sidebar ? sidebarWidth : 0}px - 436px)`}
                    request={panelRequest}
                    limits={limits}
                  />
                </>
              )}
            </>
          )}
        </div>
      </div>
    </TooltipProvider>
  );
}

/** Empty session: which agent runs it. Claude Code / Gemini use the chat view, other agents open in a terminal. */
function AgentChooser({ agents, current, onPick }: { agents: AgentInfo[]; current: string; onPick: (id: string) => void }) {
  const installed = agents.filter((a) => a.installed && a.terminal);
  const cur = agents.find((a) => a.id === current);
  return (
    <div className="mb-2 flex items-center gap-1.5 px-1 text-[12px] text-faint">
      <span>Agent</span>
      <DropdownMenu>
        <DropdownMenuTrigger className="flex h-6 items-center gap-1 rounded-[6px] px-1.5 text-muted-foreground outline-none hover:bg-accent hover:text-foreground data-[popup-open]:bg-accent">
          <AgentGlyph agent={current} size={13} />
          <span>{cur?.name ?? "Claude Code"}</span>
          <Icon name="chevron-down" size={12} />
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="w-64">
          {installed.map((a) => (
            <DropdownMenuItem key={a.id} onClick={() => onPick(a.id)}>
              <AgentGlyph agent={a.id} size={14} />
              <span className="min-w-0 flex-1 truncate">{a.name}</span>
              <span className="text-[11px] text-faint">{CHAT_AGENTS.has(a.id) ? "Chat" : "Terminal"}</span>
            </DropdownMenuItem>
          ))}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}
