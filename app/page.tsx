"use client";

import { uid } from "@/lib/utils";
import { getApi, getToken, isRemote, verifyToken } from "@/lib/transport";
import { RemoteLogin } from "@/components/RemoteLogin";
import { startCloudSync } from "@/lib/cloud";
import { onCloudApplied } from "@/lib/cloud-events";
import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import type { AppMode, ClaudeStatus, Effort, ProviderId, ProviderStatus, RunMessage, Settings } from "@/shared/types";
import { useConversations, type ChatMessage, type Conversation, type ToolCall } from "@/lib/conversations";
import { Sidebar } from "@/components/Sidebar";
import { RightPanel } from "@/components/RightPanel";
import { SettingsPage, type SettingsPageId } from "@/components/SettingsPage";
import { TitleBar } from "@/components/TitleBar";
import { Wordmark } from "@/components/Wordmark";
import { ProjectPicker } from "@/components/ProjectPicker";
import { NewProjectDialog } from "@/components/NewProjectDialog";
import { ProjectsPage, type ProjectSummary } from "@/components/ProjectsPage";
import { HomePage, exportSession } from "@/components/HomePage";
import { SubagentView, subagentInfo } from "@/components/SubagentView";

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
  /** Runs in progress on this device, per session (convId -> runId). Several sessions can work at once. */
  const [runs, setRuns] = useState<Record<string, string>>({});
  /** Conversations Claude is working on right now, on any device */
  const [busyIds, setBusyIds] = useState<string[]>([]);
  const [log, setLog] = useState<string[]>([]);
  const [panel, setPanel] = useState(true);
  const [showSettings, setShowSettingsRaw] = useState<SettingsPageId | null>(null);
  /** The Projects page (Code mode) is showing in place of the session. */
  const [showProjects, setShowProjects] = useState(false);
  /** The Home (welcome) page: shown when every tab of this mode has been closed. */
  const [home, setHome] = useState(false);
  /** Which mode Home is showing (Home can show a mode that has no open session yet). */
  const [homeMode, setHomeMode] = useState<AppMode | null>(null);
  /** A subagent open in its own tab ("sub:<session>:<tool>"), shown in place of its session. */
  const [subView, setSubView] = useState<string | null>(null);
  /** Session header ⋯ menu: inline rename and delete confirmation. */
  const [renaming, setRenaming] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  /** Subagents option ("off" | "auto" | "2".."5"), remembered between launches. */
  const [subagents, setSubagentsRaw] = useState(() => loadPref("localclaw.subagents") ?? "off");
  const setSubagents = (v: string) => {
    setSubagentsRaw(v);
    savePref("localclaw.subagents", v);
  };
  /** Project folder waiting for "Remove project" confirmation. */
  const [removingProject, setRemovingProject] = useState<string | null>(null);
  /** Any navigation (settings, a session, a new session) also leaves the Projects page. */
  const setShowSettings = (v: SettingsPageId | null) => {
    setShowProjects(false);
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
  const [newProject, setNewProject] = useState(false);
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
  const endRun = (runId: string) => {
    const convId = runsRef.current.get(runId);
    runsRef.current.delete(runId);
    if (!convId) return;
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

  useEffect(() => {
    api?.getStatus().then(setStatus);
    api?.providersStatus?.().then(setProviders).catch(() => {});
  }, [api]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [conv?.messages]);

  const patchAssistant = useCallback(
    (convId: string, fn: (m: ChatMessage) => ChatMessage) => {
      update(convId, (c) => {
        const last = c.messages[c.messages.length - 1];
        if (!last || last.role !== "assistant") return c;
        return { ...c, messages: [...c.messages.slice(0, -1), fn(last)] };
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

  const handle = useCallback(
    (msg: RunMessage) => {
      const id = runsRef.current.get(msg.runId);
      if (!id) return;
      if (msg.kind === "stderr") {
        setLog((l) => [...l, msg.text.trim()]);
        return;
      }
      if (msg.kind === "exit") {
        endRun(msg.runId);
        if (msg.cancelled) patchAssistant(id, (m) => ({ ...m, text: m.text + "\n\n*(stopped)*" }));
        else if (msg.code) setLog((l) => [...l, `claude exited with code ${msg.code}`]);
        return;
      }
      const ev = msg.event;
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
        const e = ev.event as { type?: string; delta?: { type?: string; text?: string }; content_block?: { type?: string } };
        if (e?.type === "content_block_start" && e.content_block?.type === "text") {
          // a new text block after a tool call: keep it from running into the previous sentence
          patchAssistant(id, (m) => (m.text && !/\s$/.test(m.text) ? { ...m, text: m.text + "\n\n" } : m));
        }
        if (e?.type === "content_block_delta" && e.delta?.type === "text_delta" && e.delta.text) {
          const t = e.delta.text;
          patchAssistant(id, (m) => ({ ...m, text: m.text + t }));
        }
      } else if (ev.type === "assistant") {
        const content = (ev.message as { content?: Array<Record<string, unknown>> })?.content ?? [];
        for (const c of content) {
          if (c.type === "tool_use") {
            const call: ToolCall = { id: String(c.id), name: String(c.name), input: JSON.stringify(c.input) };
            patchAssistant(id, (m) => (m.tools.some((t) => t.id === call.id) ? m : { ...m, tools: [...m.tools, call] }));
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
        if (ev.is_error && typeof ev.result === "string") patchAssistant(id, (m) => ({ ...m, text: m.text || `Error: ${ev.result}` }));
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
    [patchAssistant, patchTool, update, ownedRef],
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

  async function run(c: Conversation, prompt: string, sessionId: string | undefined, allowedTools?: string[]) {
    if (!api) return;
    const id = uid();
    runsRef.current.set(id, c.id);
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
      allowedTools,
      permissionMode: (settings.permissionMode as "acceptEdits" | "default" | "plan") || "acceptEdits",
    });
    if (!res.ok) {
      endRun(id);
      patchAssistant(c.id, (m) => ({ ...m, text: `Error: ${res.error}` }));
    }
  }

  function send() {
    const prompt = input.trim();
    if (!prompt || runId || !conv || busyHere) return;
    setInput("");
    const title = (c: Conversation) => (c.messages.length === 0 ? prompt.slice(0, 48) : c.title);
    update(conv.id, (c) => ({
      ...c,
      title: title(c),
      messages: [
        ...c.messages,
        { id: uid(), role: "user", text: prompt, tools: [] },
        { id: uid(), role: "assistant", text: "", tools: [] },
      ],
    }));
    void run(conv, withSubagents(prompt), conv.sessionId);
  }

  /** Add the subagent instruction to what the CLI receives (the message shown in the chat stays as typed). */
  function withSubagents(prompt: string): string {
    if ((conv?.provider ?? "claude") !== "claude" || (conv?.mode ?? "code") !== "code" || !subagents || subagents === "off") return prompt;
    const how =
      subagents === "auto"
        ? "Split this work across parallel subagents (the Agent / Task tool) wherever the parts are independent; choose how many is useful."
        : `Split this work across exactly ${subagents} parallel subagents (the Agent / Task tool).`;
    return `${prompt}

[Firecave: ${how} Launch them in a single message so they run concurrently, give each a short clear description and a self-contained task, then combine their results into one answer.]`;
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
    if (home || runId) create(f, conv.model, f ? "code" : mode);
    else if (conv.messages.length === 0) update(conv.id, (c) => ({ ...c, cwd: f, mode: f ? "code" : c.mode }));
    else create(f, conv.model); // a project change starts a new conversation (new Claude session)
  }

  const provider: ProviderId = conv?.provider ?? "claude";
  const provStatus = providers.find((x) => x.id === provider);
  const ready = provider === "claude" ? !!(status?.installed && status.loggedIn) : !!(provStatus?.installed && provStatus.loggedIn);
  /** The run of the session on screen (other sessions may be running too). */
  const runId = conv ? runs[conv.id] : undefined;
  const running = !!runId;
  const busyHere = !!conv && busyIds.includes(conv.id);
  const busyElsewhere = busyHere && !running;

  if (!loaded || !conv || !booted) return <div className="h-screen bg-deep" />;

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
      placeholder={busyElsewhere ? "Claude is working on this session from another device…" : ready ? undefined : provider === "gemini" ? (provStatus?.installed ? "Gemini CLI is not signed in: run `gemini` in a terminal once" : "Gemini CLI not found") : "Claude Code is not ready"}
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
      permission={settings.permissionMode || "acceptEdits"}
      onPermission={(v) => onSetting("permissionMode", v)}
      mode={mode}
      onMode={chatEnabled ? switchMode : undefined}
      effort={conv.effort ?? "default"}
      onEffort={(e) => update(conv.id, (c) => ({ ...c, effort: e as Effort }))}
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
      subagents={subagents}
      onSubagents={mode === "code" && provider === "claude" ? setSubagents : undefined}
      project={empty && <ProjectPicker inline cwd={conv.cwd} recent={recent} onPick={setFolder} onBrowse={pickFolder} onNone={() => setFolder(null)} />}
    />
  );


  const usage = conv.stats;
  const project = conv.cwd ? (conv.cwd.split(/[\\/]/).pop() ?? conv.cwd) : null;

  const newSession = () => {
    create(mode === "code" ? settings.defaultDir || conv.cwd : null, conv.model, mode);
    setShowSettings(null);
  };

  /** Project folders from earlier Code sessions, most recently used first (Projects page). */
  const projectSummaries: ProjectSummary[] = (() => {
    const m = new Map<string, ProjectSummary>();
    for (const c of list) {
      if (!c.cwd || (c.mode ?? "code") !== "code") continue;
      const p = m.get(c.cwd) ?? { dir: c.cwd, count: 0, last: 0, running: false };
      p.last = Math.max(p.last, c.updatedAt);
      if (c.messages.length > 0) p.count++;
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
      onOpenFolder={canCreate ? () => void pickFolder().then(() => setShowSettings(null)) : undefined}
      onReveal={api?.projectReveal ? (dir: string) => void api.projectReveal!(dir).catch((e: unknown) => setLog((l) => [...l, String(e)])) : undefined}
      onRemove={setRemovingProject}
      onBack={() => setShowProjects(false)}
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
  };

  const newProjectDialog = (
    <NewProjectDialog
      open={newProject}
      onOpenChange={setNewProject}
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
          {showProjects && !showSettings ? (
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
                      <Message key={m.id} message={m} isLast={i === lastIdx} running={running || busyHere} onRegenerate={regenerate} onAllow={allow} onReject={reject} />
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
            create(mode === "code" ? settings.defaultDir || conv.cwd : null, conv.model, mode);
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
                busy={false}
                busyIds={busyIds}
                searchRequest={searchRequest}
                theme={theme}
                onSelect={openSession}
                onNew={() => {
                  create(mode === "code" ? settings.defaultDir || conv.cwd : null, conv.model, mode);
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

          {subView && !showSettings && !showProjects && (() => {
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
                  />
                );
              })()}
            </div>
          ) : home && !showProjects && !showSettings ? (
            <div className="flex min-w-0 flex-1 flex-col overflow-hidden rounded-[10px] bg-background shadow-raised">
              <HomePage
                mode={mode}
                sessions={list.filter((c) => (c.mode ?? "code") === mode)}
                projects={projectSummaries}
                busyIds={busyIds}
                onOpenSession={openSession}
                onNewSession={() => create(mode === "code" ? ((conv.mode ?? "code") === "code" && conv.cwd) || settings.defaultDir || null : null, conv.model, mode)}
                onOpenProject={openInProject}
                onNewProject={canCreate ? () => setNewProject(true) : undefined}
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
                    <button
                      onClick={() => {
                        setPanel(true);
                        setPanelRequest({ kind: "context", n: Date.now() });
                      }}
                      aria-label="Context usage"
                      aria-expanded={panel && panelRequest?.kind === "context"}
                      className="flex h-7 items-center gap-2 rounded-[6px] px-1.5 text-[13px] font-[440] leading-5 whitespace-nowrap text-faint tabular-nums outline-none transition-colors hover:bg-accent hover:text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring active:bg-pressed active:text-muted-foreground aria-expanded:bg-pressed aria-expanded:text-foreground"
                      title={
                        usage
                          ? `${usage.tokens.toLocaleString()} tokens${usage.contextWindow ? ` of ${usage.contextWindow.toLocaleString()}` : ""} · ${usage.cost.toFixed(2)} so far`
                          : "No usage yet: figures appear after the first reply"
                      }
                    >
                      <ContextRing value={usage?.contextWindow ? usage.tokens / usage.contextWindow : 0} />
                      {!usage ? 0 : usage.tokens >= 1000 ? `${Math.round(usage.tokens / 1000)}k` : usage.tokens}
                    </button>
                    {mode === "code" && !panel && (
                      <IconButton onClick={() => setPanel(true)} aria-label="Show panel" className="hidden lg:inline-flex">
                        <Icon name="layout-right" />
                      </IconButton>
                    )}
                  </div>
                </header>
                )}

                <main className="min-h-0 flex-1 overflow-y-auto">
                  {empty ? (
                    // opencode-style new session: big blocky wordmark, the composer, then the project row.
                    <div className="flex min-h-full flex-col items-center justify-center px-4 pb-24">
                      <Wordmark className="mb-9 w-[560px] max-w-[70%] text-layer-4 dark:text-layer-3" />
                      <div className="w-full max-w-[880px]">
                        {composer}

                      </div>
                    </div>
                  ) : (
                    <div className="mx-auto max-w-[744px] space-y-8 px-6 pt-4 pb-8">
                      {conv.messages.map((m, i) => (
                        <Message key={m.id} message={m} isLast={i === lastIdx} running={running || busyHere} onRegenerate={regenerate} onAllow={allow} onReject={reject} />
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

/** opencode's context usage ring: a faint track with the used share drawn in the icon colour. */
function ContextRing({ value }: { value: number }) {
  const r = 5.5;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value));
  return (
    <svg viewBox="0 0 14 14" className="size-3.5 shrink-0 -rotate-90" aria-hidden>
      <circle cx="7" cy="7" r={r} fill="none" stroke="var(--border-strong)" strokeWidth="1.5" />
      {v > 0 && <circle cx="7" cy="7" r={r} fill="none" stroke={v > 0.85 ? "var(--warning)" : "var(--icon)"} strokeWidth="1.5" strokeDasharray={`${v * c} ${c}`} strokeLinecap="round" />}
    </svg>
  );
}
