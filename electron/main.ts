import { app, BrowserWindow, dialog, ipcMain, net, protocol, safeStorage, shell } from "electron";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, statSync } from "node:fs";
import os from "node:os";
import { cancelAll, cancelRun, contextUsage, getStatus, providersStatus, startRun } from "./claude";
import { cancelClone, cloneRepo, gitBranches, gitInfo, gitSwitch, gitWorktreeAdd, gitWorktreeRemove } from "./git";
import { deleteConversation, deletePlugin, getSettings, knownProjectRoots, listConversations, listPlugins, saveConversation, savePlugin, setSetting } from "./db";
import { approveRoot, isApprovedRoot, listDir, readFileSafe } from "./fs-safe";
import { RemoteServer, newToken } from "./remote";
import { TunnelManager } from "./tunnel";
import { deleteApiProvider, listApiProviders, saveApiProvider } from "./api-providers";
import { agentsStatus } from "./agents";
import { addIntegrationMcpServers, connectIntegration, disconnectIntegration, listIntegrations, setIntegrationEnabled } from "./integrations";
import { getIssue, issueTransitions, listIssues, listProjects,trackersStatus, transitionIssue, updateIssue } from "./trackers";
import { cancelSignIn, githubStart, githubWait, signInWithGoogle } from "./oauth";
import { terminalCreate, terminalKill, terminalKillAll, terminalResize, terminalWrite } from "./terminal";
import type { Conversation, Plugin, SyncMessage, PluginsState, RemoteConfig, RemoteInfo, RunMessage, RunOptions, TunnelStatus } from "../shared/types";

const REMOTE_DEFAULT: RemoteConfig = { enabled: false, access: "lan", port: 3777, requireGoogle: false, allowedEmails: [] };
/** Encrypted named-tunnel token. The "apiKey:" prefix keeps it out of settings:get. */
const TUNNEL_TOKEN_KEY = "apiKey:cloudflare-tunnel";
const MAX_ALLOWED_EMAILS = 20;
const SETTING_KEYS = new Set(["permissionMode", "defaultDir", "defaultModel", "providersEnabled", "chatEnabled", "onboardingDone", "defaultAgent", "agentSurface"]);

const DEV = process.env.LOCALCLAW_DEV === "1";
// Development only: run against a separate profile (settings, sessions) instead of the real one.
if (DEV && process.env.FIRECAVE_USER_DATA) app.setPath("userData", path.resolve(process.env.FIRECAVE_USER_DATA));

protocol.registerSchemesAsPrivileged([{ scheme: "app", privileges: { standard: true, secure: true, supportFetchAPI: true } }]);

/**
 * Apps opened from the macOS Finder/Dock get a minimal PATH (no Homebrew, nvm or npm-global), so the claude and
 * gemini CLIs would not be found. Borrow the PATH from the user's login shell once at startup.
 */
if (process.platform === "darwin") {
  try {
    const shell = process.env.SHELL || "/bin/zsh";
    const out = execFileSync(shell, ["-ilc", 'printf "__PATH__%s__PATH__" "$PATH"'], { encoding: "utf8", timeout: 5000 });
    const found = /__PATH__(.*)__PATH__/.exec(out)?.[1];
    if (found) process.env.PATH = [...new Set([...found.split(":"), ...(process.env.PATH ?? "").split(":")])].filter(Boolean).join(":");
  } catch {
    process.env.PATH = [process.env.PATH, "/opt/homebrew/bin", "/usr/local/bin", `${process.env.HOME}/.npm-global/bin`].filter(Boolean).join(":");
  }
}
let win: BrowserWindow | null = null;

function createWindow() {
  win = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 900,
    minHeight: 600,
    backgroundColor: "#080808",
    title: "Firecave",
    // macOS takes the app icon from the bundle; Windows and Linux use the file.
    ...(process.platform === "darwin" ? {} : { icon: path.join(__dirname, "..", "build", process.platform === "win32" ? "icon.ico" : "icon.png") }),
    // opencode-style frameless window: the app draws its own tab bar; Windows keeps native min/max/close buttons.
    // Frameless with native window controls: traffic lights on macOS, min/max/close overlay on Windows.
    ...(process.platform === "darwin"
      ? { titleBarStyle: "hiddenInset" as const, trafficLightPosition: { x: 14, y: 14 } }
      : { titleBarStyle: "hidden" as const, titleBarOverlay: { color: "#080808", symbolColor: "#aeaeae", height: 44 } }),
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      // The right panel's Browser tab is a <webview>; it is locked down in "will-attach-webview" below.
      webviewTag: true,
    },
  });
  // Browser tab: every <webview> gets no preload, no Node, its own isolated session, and only http(s) pages.
  win.webContents.on("will-attach-webview", (e, prefs, params) => {
    delete (prefs as { preload?: string }).preload;
    prefs.nodeIntegration = false;
    prefs.contextIsolation = true;
    prefs.sandbox = true;
    if (params.partition !== "persist:firecave-browser" || !/^https?:\/\//.test(params.src || "")) e.preventDefault();
  });
  win.setMenuBarVisibility(false);
  // Terminals belong to this window: end them when it closes or the page reloads.
  const wc = win.webContents;
  wc.on("destroyed", () => terminalKillAll(wc));
  wc.on("did-navigate", () => terminalKillAll(wc));

  // Always open at 100%: Chromium remembers Ctrl+/- zoom per origin, which made the UI look smaller than designed.
  wc.on("did-finish-load", () => wc.setZoomFactor(1));
  if (DEV) win.loadURL("http://localhost:3210");
  else win.loadURL("app://firecave/");

  // Pages inside the Browser tab: popups open in the system browser; only http(s) navigation.
  app.on("web-contents-created", (_e, contents) => {
    if (contents.getType() !== "webview") return;
    contents.setWindowOpenHandler(({ url }) => {
      if (/^https?:\/\//.test(url)) void contents.loadURL(url); // open "new tab" links in place
      return { action: "deny" };
    });
    contents.on("will-navigate", (ev, url) => {
      if (!/^https?:\/\//.test(url)) ev.preventDefault();
    });
  });

  // Never let the renderer navigate away or open arbitrary windows.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:\/\//.test(url)) shell.openExternal(url);
    return { action: "deny" };
  });
  win.webContents.on("will-navigate", (e, url) => {
    if (!url.startsWith("http://localhost:3210") && !url.startsWith("app://firecave/")) e.preventDefault();
  });
}

function validRunOptions(o: RunOptions): string | null {
  if (!o || typeof o.runId !== "string" || typeof o.prompt !== "string" || !o.prompt.trim()) return "Invalid run options";
  if (o.model && !/^[\w.\-[\]]+$/.test(o.model)) return "Invalid model";
  if (o.sessionId && !/^[0-9a-fA-F-]{36}$/.test(o.sessionId)) return "Invalid session id";
  if (o.cwd && !(existsSync(o.cwd) && statSync(o.cwd).isDirectory())) return "Project folder does not exist";
  if (o.cwd && !isApprovedRoot(o.cwd)) return "Project folder was not selected by the user";
  if (o.provider && o.provider !== "claude" && o.provider !== "gemini" && !/^api:[\w-]{8,64}$/.test(o.provider)) return "Invalid provider";
  if (o.history) {
    const bad = !Array.isArray(o.history) || o.history.length > 200 || o.history.some((h) => !h || (h.role !== "user" && h.role !== "assistant") || typeof h.text !== "string" || h.text.length > 200_000);
    if (bad) return "Invalid history";
  }
  if (o.newSessionId && !/^[0-9a-fA-F-]{36}$/.test(o.newSessionId)) return "Invalid session id";
  if (o.convId && !/^[\w-]{8,64}$/.test(o.convId)) return "Invalid conversation id";
  if (o.mode && o.mode !== "chat" && o.mode !== "code") return "Invalid mode";
  if (o.effort && !["low", "medium", "high", "xhigh", "max"].includes(o.effort)) return "Invalid effort";
  if (o.fast !== undefined && typeof o.fast !== "boolean") return "Invalid fast mode";
  if (o.images !== undefined) {
    const types = ["image/png", "image/jpeg", "image/gif", "image/webp"];
    const bad =
      !Array.isArray(o.images) ||
      o.images.length > 8 ||
      o.images.some((im) => !im || !types.includes(im.mediaType) || typeof im.data !== "string" || im.data.length > 7_000_000 || !/^[A-Za-z0-9+/=]+$/.test(im.data.slice(0, 200)));
    if (bad) return "Invalid images (up to 8 PNG, JPEG, GIF or WebP, 5 MB each)";
    if (o.images.length && o.provider && o.provider !== "claude") return "Images are only supported with Claude Code";
  }
  if (o.permissionMode && !["auto", "acceptEdits", "default", "plan"].includes(o.permissionMode)) return "Invalid permission mode";
  if (o.allowedTools) {
    const bad =
      !Array.isArray(o.allowedTools) ||
      o.allowedTools.length > 20 ||
      o.allowedTools.some((t) => typeof t !== "string" || t.length > 2000 || t.includes("*") || /[\r\n]/.test(t));
    if (bad) return "Invalid allowed tools";
  }
  return null;
}

const remote = new RemoteServer();
/** Tell the desktop window that remote/tunnel status changed; it then calls remoteGet. */
const notifyRemote = () => win?.webContents.send("remote:changed");
let tunnel: TunnelManager | null = null;
const getTunnel = () => (tunnel ??= new TunnelManager(path.join(app.getPath("userData"), "bin"), notifyRemote));

const EMAIL_RE = /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const HOST_RE = /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,62}$/;

function cleanFirebase(v: unknown): RemoteConfig["firebase"] | undefined {
  if (!v || typeof v !== "object") return undefined;
  const { projectId, authDomain } = v as Record<string, unknown>;
  if (typeof projectId !== "string" || !/^[a-z0-9-]{4,40}$/.test(projectId)) return undefined;
  if (typeof authDomain !== "string" || !HOST_RE.test(authDomain.toLowerCase())) return undefined;
  return { projectId, authDomain: authDomain.toLowerCase() };
}

function parseJson(raw: string | undefined): unknown {
  try {
    return raw ? JSON.parse(raw) : undefined;
  } catch {
    return undefined;
  }
}

function remoteConfig(): RemoteConfig {
  const s = getSettings();
  const port = Number(s.remotePort);
  const access = s.remoteAccess === "local" || s.remoteAccess === "internet" ? s.remoteAccess : "lan";
  const emails = parseJson(s.remoteAllowedEmails);
  const allowedEmails = Array.isArray(emails)
    ? emails.filter((e): e is string => typeof e === "string" && EMAIL_RE.test(e)).slice(0, MAX_ALLOWED_EMAILS)
    : [];
  return {
    enabled: s.remoteEnabled === "1",
    access,
    port: Number.isInteger(port) && port >= 1024 && port <= 65535 ? port : REMOTE_DEFAULT.port,
    // Internet access always needs Google sign-in for new devices.
    requireGoogle: access === "internet" || s.remoteRequireGoogle === "1",
    allowedEmails,
    firebase: cleanFirebase(parseJson(s.remoteFirebase)),
    publicHost: HOST_RE.test(s.remotePublicHost ?? "") ? s.remotePublicHost : "",
  };
}

/** Accepts "host", "https://host" or "https://host/"; returns a lower-cased hostname or "" (cleared). Throws when invalid. */
function cleanPublicHost(v: unknown): string {
  if (v == null || v === "") return "";
  if (typeof v !== "string") throw new Error("Invalid public hostname");
  const h = v.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/+$/, "");
  if (!h) return "";
  if (!HOST_RE.test(h)) throw new Error("Public hostname: enter something like firecave.example.com");
  return h;
}

/** Why Google sign-in cannot be enforced with this config, or null when it can (or is not required). */
function googlePolicyProblem(cfg: RemoteConfig): string | null {
  if (!cfg.requireGoogle) return null;
  if (!cfg.firebase) return "Google sign-in needs this build's Firebase configuration, which is missing";
  if (!cfg.allowedEmails.length) return "Add at least one Google account that may connect";
  return null;
}

function tunnelToken(): string | null {
  const enc = getSettings()[TUNNEL_TOKEN_KEY];
  if (!enc) return null;
  try {
    return safeStorage.decryptString(Buffer.from(enc, "base64"));
  } catch {
    return null;
  }
}

/**
 * Accept a Cloudflare tunnel token as copied from the dashboard: the bare token, or the whole
 * "cloudflared service install <token>" / "cloudflared tunnel run --token <token>" command.
 */
function cleanTunnelToken(raw: unknown): string {
  const invalid = new Error("That doesn't look like a Cloudflare tunnel token");
  if (typeof raw !== "string" || raw.length > 8192) throw invalid;
  const t = raw.trim().split(/\s+/).pop() ?? "";
  if (!/^[A-Za-z0-9+/_=-]{40,4096}$/.test(t)) throw invalid;
  try {
    const j = JSON.parse(Buffer.from(t, "base64").toString("utf8")) as Record<string, unknown>;
    if (typeof j.a !== "string" || typeof j.t !== "string" || typeof j.s !== "string") throw invalid;
  } catch {
    throw invalid;
  }
  return t;
}

function remoteToken(): string {
  let t = getSettings().remoteToken;
  if (!t) {
    t = newToken();
    setSetting("remoteToken", t);
  }
  return t;
}

function remoteInfo(): RemoteInfo {
  const cfg = remoteConfig();
  const hasTunnelToken = !!getSettings()[TUNNEL_TOKEN_KEY];
  const t = tunnel?.status;
  let tunnelStatus: TunnelStatus = t && t.state !== "off" ? t : { state: "off", mode: hasTunnelToken ? "named" : "quick", version: t?.version };
  // A named tunnel's hostname is only logged by cloudflared for dashboard-managed config; fall back to the one the user entered.
  if (tunnelStatus.mode === "named" && tunnelStatus.state === "running" && !tunnelStatus.url && cfg.publicHost) {
    tunnelStatus = { ...tunnelStatus, url: `https://${cfg.publicHost}` };
  }
  const local = remote.urls(cfg);
  return {
    ...cfg,
    token: remoteToken(),
    running: remote.running,
    // For "internet" the public tunnel address comes first.
    urls: cfg.access === "internet" && tunnelStatus.url ? [tunnelStatus.url, ...local] : local,
    clients: remote.clients,
    error: remote.lastError,
    tunnel: tunnelStatus,
    hasTunnelToken,
    sessions: remote.sessionCount,
  };
}

function defaultProjectParent(): string {
  const d = getSettings().defaultDir;
  if (d && path.isAbsolute(d) && existsSync(d)) return d;
  return path.join(app.getPath("home"), "Projects");
}

const PROJECT_NAME_RE = /^[A-Za-z0-9][\w .-]{0,63}$/;
const RESERVED_NAMES = /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i;

/** Make a new, empty project folder under `parent` and optionally run `git init` in it. */
function createProject(opts: unknown): { path: string; gitError?: string } {
  const { parent, name, git } = (opts ?? {}) as { parent?: unknown; name?: unknown; git?: unknown };
  const n = typeof name === "string" ? name.trim() : "";
  if (!PROJECT_NAME_RE.test(n) || /[. ]$/.test(n) || RESERVED_NAMES.test(n)) throw new Error("Name: letters, numbers, spaces, - . _ (max 64), not ending in a dot or space");
  if (typeof parent !== "string" || !path.isAbsolute(parent)) throw new Error("Choose a location");
  const parentDir = path.resolve(parent);
  if (existsSync(parentDir) && !statSync(parentDir).isDirectory()) throw new Error("Location is not a folder");
  const target = path.join(parentDir, n);
  if (path.dirname(target) !== parentDir) throw new Error("Invalid name");
  if (existsSync(target)) throw new Error(`${n} already exists in that location`);
  mkdirSync(target, { recursive: true });
  let gitError: string | undefined;
  if (git === true) {
    try {
      execFileSync("git", ["init", "-q"], { cwd: target, windowsHide: true, timeout: 15_000, stdio: "ignore" });
    } catch {
      gitError = "Git isn't installed or failed, so the folder was created without a repository";
    }
  }
  approveRoot(target);
  return { path: target, gitError };
}

function pluginsState(): PluginsState {
  return { plugins: listPlugins(), isolate: getSettings().pluginsIsolate !== "0" };
}

/** Validate a plugin coming from the renderer; returns a clean copy or throws. */
function cleanPlugin(p: Plugin): Plugin {
  if (!p || typeof p.id !== "string" || !/^[\w-]{8,64}$/.test(p.id)) throw new Error("Invalid plugin id");
  const name = String(p.name ?? "").trim();
  if (!/^[A-Za-z0-9][\w .-]{0,39}$/.test(name)) throw new Error("Name: use letters, numbers, spaces, - . _ (max 40)");
  const base = { id: p.id, name, kind: p.kind, enabled: !!p.enabled };
  if (p.kind === "stdio") {
    const command = String(p.command ?? "").trim();
    if (!command || /[\r\n]/.test(command)) throw new Error("Command is required");
    const args = (p.args ?? []).map(String);
    if (args.length > 50 || args.some((a) => a.length > 2000 || /[\r\n]/.test(a))) throw new Error("Invalid arguments");
    const env: Record<string, string> = {};
    for (const [k, v] of Object.entries(p.env ?? {})) {
      if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(k)) throw new Error("Invalid environment variable name: " + k);
      env[k] = String(v);
    }
    return { ...base, command, args, env };
  }
  if (p.kind === "http") {
    let u: URL;
    try {
      u = new URL(String(p.url ?? ""));
    } catch {
      throw new Error("Enter a valid URL");
    }
    if (u.protocol !== "https:" && u.protocol !== "http:") throw new Error("URL must be http or https");
    return { ...base, url: u.toString() };
  }
  if (p.kind === "folder") {
    const dir = String(p.path ?? "");
    if (!dir || !existsSync(dir) || !statSync(dir).isDirectory()) throw new Error("Folder does not exist");
    return { ...base, path: dir };
  }
  throw new Error("Unknown plugin type");
}

/** Build CLI plugin arguments from enabled Firecave plugins. Renderer input is never trusted for this. */
function pluginRunConfig(): { mcpConfig?: string; pluginDirs: string[]; isolate: boolean } {
  const { plugins, isolate } = pluginsState();
  const servers: Record<string, unknown> = {};
  const pluginDirs: string[] = [];
  for (const p of plugins) {
    if (!p.enabled) continue;
    const key = p.name.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/^-+|-+$/g, "") || p.id;
    if (p.kind === "stdio") servers[key] = { command: p.command, args: p.args ?? [], env: p.env ?? {} };
    else if (p.kind === "http") servers[key] = { type: "http", url: p.url };
    else if (p.kind === "folder" && p.path) pluginDirs.push(p.path);
  }
  addIntegrationMcpServers(servers); // Firecave integrations (keys "fc-<id>"), secrets only in headers/env
  return { mcpConfig: Object.keys(servers).length ? JSON.stringify({ mcpServers: servers }) : undefined, pluginDirs, isolate };
}

const broadcastSync = (m: SyncMessage) => {
  win?.webContents.send("sync:message", m);
  remote.broadcast(m);
};

/** runId -> conversation id, so every device can tell which chats Claude is working on. */
const busyRuns = new Map<string, string>();
const busyIds = () => [...new Set(busyRuns.values())];

const broadcast = (m: RunMessage) => {
  win?.webContents.send("claude:message", m);
  remote.broadcast(m);
  if (m.kind === "exit" && busyRuns.delete(m.runId)) broadcastSync({ kind: "busy", convIds: busyIds() });
  // A background turn makes its chat busy until its result.
  if (m.kind === "turn") {
    busyRuns.set(m.runId, m.convId);
    broadcastSync({ kind: "busy", convIds: busyIds() });
  }
};


/** Channels shared by the desktop window (IPC) and, where allowed, remote devices (HTTP). */
const handlers: Record<string, (...args: any[]) => unknown> = {
  "claude:status": () => getStatus(),
  "providers:status": () => providersStatus(),
  "dialog:folder": async () => {
    if (!win) return null;
    const r = await dialog.showOpenDialog(win, { properties: ["openDirectory"] });
    if (r.canceled) return null;
    approveRoot(r.filePaths[0]);
    return r.filePaths[0];
  },
  "db:list": () => listConversations(),
  "db:save": (c: Conversation, origin?: string) => {
    saveConversation(c);
    broadcastSync({ kind: "conv", origin: String(origin ?? ""), conversation: c });
  },
  "db:delete": (id: string, origin?: string) => {
    deleteConversation(String(id));
    broadcastSync({ kind: "deleted", origin: String(origin ?? ""), id: String(id) });
  },
  "claude:busy": () => busyIds(),
  "settings:get": () => {
    // Remote-control secrets never leave through the generic settings channel.
    const { apiProviders: _ap, integrations: _int, ...rest } = getSettings();
    // Never hand encrypted API keys (incl. the tunnel token) or any remote* setting to a window either.
    return Object.fromEntries(Object.entries(rest).filter(([k]) => !k.startsWith("apiKey:") && !k.startsWith("remote")));
  },
  "settings:set": (k: string, v: string) => {
    if (!SETTING_KEYS.has(k) || typeof v !== "string") return;
    if (k === "defaultDir" && v) approveRoot(v);
    setSetting(k, v);
  },
  "fs:list": (root: string, rel: string) => listDir(String(root), String(rel)),
  "fs:read": (root: string, rel: string) => readFileSafe(String(root), String(rel)),
  "claude:start": async (opts: RunOptions) => {
    const err = validRunOptions(opts);
    if (err) return { ok: false, error: err };
    if (opts.mode === "chat") {
      // Chat mode never touches a project: run in an empty private folder with tools disabled.
      const dir = path.join(app.getPath("userData"), "chat");
      mkdirSync(dir, { recursive: true });
      opts = { ...opts, cwd: dir, allowedTools: undefined, mcpConfig: undefined, pluginDirs: undefined, isolate: undefined };
    } else {
      // Plugins always come from Firecave's own store, never from the caller.
      opts = { ...opts, ...pluginRunConfig() };
    }
    if (opts.convId) busyRuns.set(opts.runId, opts.convId);
    const res = await startRun(opts, broadcast);
    if (!res.ok) busyRuns.delete(opts.runId);
    else if (opts.convId) broadcastSync({ kind: "busy", convIds: busyIds() });
    return res;
  },
  "claude:cancel": (runId: string) => cancelRun(String(runId)),
};

/** What a remote device may call. No native dialogs, no remote-control settings. */
const remoteHandlers: Record<string, (...args: any[]) => unknown> = {
  ...handlers,
  "dialog:folder": () => null,
};

/** access:port the running server was started with. Changing these restarts it; Google policy changes apply live. */
let remoteStartedWith = "";
let applying: Promise<void> = Promise.resolve();

/** Bring server and tunnel in line with the stored settings. Calls are serialized. */
function applyRemote(): Promise<void> {
  applying = applying.then(applyRemoteNow, applyRemoteNow);
  return applying;
}

async function applyRemoteNow(): Promise<void> {
  const cfg = remoteConfig();
  const stopAll = async () => {
    await tunnel?.stop();
    await remote.stop();
    remoteStartedWith = "";
  };
  if (!cfg.enabled) {
    await stopAll();
    remote.lastError = undefined;
    return;
  }
  const problem = googlePolicyProblem(cfg);
  if (problem) {
    // Fail closed: never serve with a Google requirement that cannot be checked.
    await stopAll();
    remote.lastError = problem;
    return;
  }
  const google = { required: cfg.requireGoogle, projectId: cfg.firebase?.projectId, allowedEmails: cfg.allowedEmails };
  // Leaving "internet": take the public tunnel down first.
  if (cfg.access !== "internet") await tunnel?.stop();
  const key = `${cfg.access}:${cfg.port}`;
  if (remote.running && remoteStartedWith === key) {
    remote.setGoogle(google);
  } else {
    try {
      await tunnel?.stop(); // never leave a tunnel pointing at a port that is being rebound
      remoteStartedWith = "";
      await remote.start({
        config: cfg,
        token: remoteToken(),
        handlers: remoteHandlers,
        staticDir: path.join(__dirname, "..", "out"),
        devProxyPort: DEV ? 3210 : undefined,
        google,
      });
      remoteStartedWith = key;
    } catch {
      /* error text is kept in remote.lastError and shown in Settings */
      return;
    }
  }
  if (cfg.access === "internet") await getTunnel().start({ port: cfg.port, token: tunnelToken() });
}

app.whenReady().then(async () => {
  // Serve the static export from app://firecave/ so its absolute /_next/... paths resolve (file:// breaks them).
  const outDir = path.join(__dirname, "..", "out");
  protocol.handle("app", (req) => {
    let rel = decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, "");
    if (!rel || rel.endsWith("/")) rel += "index.html";
    let file = path.normalize(path.join(outDir, rel));
    if (!file.startsWith(outDir)) return new Response("Forbidden", { status: 403 });
    if (!existsSync(file) && existsSync(file + ".html")) file += ".html";
    if (!existsSync(file)) file = path.join(outDir, "index.html");
    return net.fetch(pathToFileURL(file).toString());
  });

  for (const root of knownProjectRoots()) approveRoot(root);
  for (const [ch, fn] of Object.entries(handlers)) ipcMain.handle(ch, (_e, ...args) => fn(...args));

  ipcMain.handle("window:theme", (_e, dark: boolean, dimmed?: boolean) => {
    if (!win || process.platform !== "win32") return;
    win.setBackgroundColor(dark ? "#080808" : "#fafafa");
    // Opaque colour on purpose: a fully transparent overlay colour makes Electron close the window.
    // The title bar is 40 CSS px; scale the native controls with the page zoom so they never cut into the panels.
    const height = Math.max(44, Math.round(44 * win.webContents.getZoomFactor()));
    // While a dialog's scrim covers the page, dim the native controls the same way (base colour under the scrim).
    const color = dimmed ? (dark ? "#030303" : "#969696") : dark ? "#080808" : "#fafafa";
    const symbolColor = dimmed ? (dark ? "#454545" : "#373737") : dark ? "#aeaeae" : "#5c5c5c";
    win.setTitleBarOverlay({ color, symbolColor, height });
  });

  // Remote-control management is desktop-only (IPC), never reachable over HTTP.
  // Plugin management is desktop-only too: adding one means running a program on this PC.
  // Custom API providers: desktop only. Keys go in, never out.
  ipcMain.handle("agents:status", (_e, refresh?: boolean) => agentsStatus(refresh === true));
  ipcMain.handle("apiProviders:list", () => listApiProviders());
  ipcMain.handle("apiProviders:save", (_e, p) => saveApiProvider(p));
  ipcMain.handle("apiProviders:delete", (_e, id: string) => deleteApiProvider(String(id)));
  // Integrations: desktop only. Secrets go in, never out (not even to remote devices).
  ipcMain.handle("integrations:list", () => listIntegrations());
  ipcMain.handle("integrations:connect", (_e, id: unknown, values: unknown) => connectIntegration(id, values));
  ipcMain.handle("integrations:disconnect", (_e, id: unknown) => disconnectIntegration(id));
  ipcMain.handle("integrations:setEnabled", (_e, id: unknown, enabled: unknown) => setIntegrationEnabled(id, enabled));
  // Task trackers (Jira, Linear, GitHub issues): desktop only, credentials stay in this process.
  // Editing (status transitions, due date) is Jira only; trackers.ts validates every argument.
  ipcMain.handle("trackers:status", () => trackersStatus());
  ipcMain.handle("trackers:list", (_e, q: unknown) => listIssues(q));
  ipcMain.handle("trackers:get", (_e, tracker: unknown, id: unknown) => getIssue(tracker, id));
  ipcMain.handle("trackers:projects", (_e, tracker: unknown, refresh: unknown) => listProjects(tracker, refresh === true));
  ipcMain.handle("trackers:transitions",(_e, tracker: unknown, key: unknown) => issueTransitions(tracker, key));
  ipcMain.handle("trackers:transition", (_e, tracker: unknown, key: unknown, id: unknown) => transitionIssue(tracker, key, id));
  ipcMain.handle("trackers:update", (_e, tracker: unknown, key: unknown, fields: unknown) => updateIssue(tracker, key, fields));
  ipcMain.handle("plugins:list", () => pluginsState());
  ipcMain.handle("plugins:save", (_e, p: Plugin) => {
    savePlugin(cleanPlugin(p));
    return pluginsState();
  });
  ipcMain.handle("plugins:delete", (_e, id: string) => {
    deletePlugin(String(id));
    return pluginsState();
  });
  ipcMain.handle("plugins:isolate", (_e, v: boolean) => {
    setSetting("pluginsIsolate", v ? "1" : "0");
    return pluginsState();
  });
  // Cloud sync sign-in: desktop only. Opens the system browser; returns a short-lived token the window hands to Firebase.
  ipcMain.handle("auth:google", (_e, cfg) => signInWithGoogle(cfg));
  ipcMain.handle("auth:githubStart", (_e, cfg) => githubStart(cfg));
  ipcMain.handle("auth:githubWait", (_e, cfg) => githubWait(cfg));
  ipcMain.handle("auth:cancel", () => cancelSignIn());
  // Terminal: desktop only. A real shell on this PC must never be reachable from remote devices.
  ipcMain.handle("terminal:create", (e, opts: unknown) => terminalCreate(e.sender, opts));
  ipcMain.handle("terminal:write", (e, id: unknown, data: unknown) => terminalWrite(e.sender, id, data));
  ipcMain.handle("terminal:resize", (e, id: unknown, cols: unknown, rows: unknown) => terminalResize(e.sender, id, cols, rows));
  ipcMain.handle("terminal:kill", (e, id: unknown) => terminalKill(e.sender, id));
  // Projects: desktop only (creating folders and opening Explorer are local actions).
  // "+" → Attach files: desktop only; returns paths for @mentions, reads nothing.
  ipcMain.handle("dialog:files", async (_e, defaultPath: unknown) => {
    if (!win) return [];
    const r = await dialog.showOpenDialog(win, {
      properties: ["openFile", "multiSelections"],
      defaultPath: typeof defaultPath === "string" && path.isAbsolute(defaultPath) && existsSync(defaultPath) ? defaultPath : undefined,
    });
    return r.canceled ? [] : r.filePaths;
  });
  ipcMain.handle("project:defaultParent", () => defaultProjectParent());
  ipcMain.handle("project:create", (_e, opts: unknown) => createProject(opts));
  ipcMain.handle("project:clone", async (e, opts: unknown) => {
    const target = await cloneRepo(opts, (p) => !e.sender.isDestroyed() && e.sender.send("project:cloneProgress", p));
    approveRoot(target);
    return { path: target };
  });
  ipcMain.handle("project:cloneCancel", () => cancelClone());
  ipcMain.handle("git:info", (_e, dir: unknown) => (typeof dir === "string" && isApprovedRoot(dir) ? gitInfo(dir) : { isRepo: false }));
  ipcMain.handle("system:hostName", () => os.hostname());
  ipcMain.handle("git:branches", (_e, dir: unknown) => {
    if (typeof dir !== "string" || !isApprovedRoot(dir) || !existsSync(dir)) throw new Error("Project folder was not selected by the user");
    return gitBranches(dir);
  });
  ipcMain.handle("git:worktreeAdd", async (_e, dir: unknown, branch: unknown, base: unknown) => {
    if (typeof dir !== "string" || !isApprovedRoot(dir) || !existsSync(dir)) throw new Error("Project folder was not selected by the user");
    const target = await gitWorktreeAdd(dir, branch, base);
    approveRoot(target);
    return target;
  });
  ipcMain.handle("git:worktreeRemove", (_e, dir: unknown, deleteBranch: unknown) => {
    if (typeof dir !== "string" || !isApprovedRoot(dir) || !existsSync(dir)) throw new Error("Project folder was not selected by the user");
    return gitWorktreeRemove(dir, deleteBranch);
  });
  ipcMain.handle("git:switch", (_e, dir: unknown, branch: unknown, create: unknown) => {
    if (typeof dir !== "string" || !isApprovedRoot(dir) || !existsSync(dir)) throw new Error("Project folder was not selected by the user");
    return gitSwitch(dir, branch, create);
  });
  ipcMain.handle("claude:context", (_e, o: unknown) => {
    const { sessionId, cwd, model, mode } = (o ?? {}) as { sessionId?: unknown; cwd?: unknown; model?: unknown; mode?: unknown };
    if (sessionId !== undefined && (typeof sessionId !== "string" || !/^[0-9a-fA-F-]{36}$/.test(sessionId))) return null;
    if (model !== undefined && (typeof model !== "string" || !/^[\w.\-[\]]+$/.test(model))) return null;
    const chat = mode === "chat";
    let dir: string | undefined;
    if (chat) dir = path.join(app.getPath("userData"), "chat");
    else if (typeof cwd === "string" && cwd) {
      if (!isApprovedRoot(cwd) || !existsSync(cwd)) return null;
      dir = cwd;
    }
    return contextUsage({ sessionId: sessionId as string | undefined, cwd: dir, model: model as string | undefined, mode: chat ? "chat" : "code", ...(chat ? {} : pluginRunConfig()) });
  });
  ipcMain.handle("project:reveal", async (_e, dir: unknown) => {
    if (typeof dir !== "string" || !path.isAbsolute(dir) || !existsSync(dir) || !statSync(dir).isDirectory()) throw new Error("Folder not found");
    const err = await shell.openPath(dir);
    if (err) throw new Error(err);
  });
  ipcMain.handle("remote:get", () => remoteInfo());
  ipcMain.handle("remote:set", async (_e, cfg: RemoteConfig) => {
    if (!cfg || typeof cfg !== "object") throw new Error("Invalid remote settings");
    const port = Number(cfg.port);
    if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error("Port must be between 1024 and 65535");
    if (cfg.access !== "local" && cfg.access !== "lan" && cfg.access !== "internet") throw new Error("Invalid access mode");
    const list: unknown = cfg.allowedEmails ?? [];
    if (!Array.isArray(list)) throw new Error("Allowed accounts must be a list");
    if (list.some((e) => typeof e !== "string")) throw new Error("Allowed accounts must be email addresses");
    const emails = [...new Set((list as string[]).map((e) => e.trim().toLowerCase()))].filter(Boolean);
    if (emails.length > MAX_ALLOWED_EMAILS) throw new Error(`At most ${MAX_ALLOWED_EMAILS} Google accounts`);
    const bad = emails.find((e) => e.length > 254 || !EMAIL_RE.test(e));
    if (bad !== undefined) throw new Error(`Not a valid email address: ${bad.slice(0, 80)}`);
    // Omitted firebase keeps the stored one.
    let firebase = remoteConfig().firebase;
    if (cfg.firebase != null) {
      firebase = cleanFirebase(cfg.firebase);
      if (!firebase) throw new Error("Invalid Firebase configuration");
    }
    // Omitted publicHost keeps the stored one.
    const publicHost = cfg.publicHost === undefined ? (remoteConfig().publicHost ?? "") : cleanPublicHost(cfg.publicHost);
    const enabled = cfg.enabled === true;
    const requireGoogle = cfg.access === "internet" || cfg.requireGoogle === true;
    if (enabled && cfg.access === "internet") {
      if (!firebase) throw new Error("Internet access needs Google sign-in, but this build has no Firebase configuration");
      if (!emails.length) throw new Error("Internet access needs at least one allowed Google account");
    }
    const problem = enabled ? googlePolicyProblem({ enabled, access: cfg.access, port, requireGoogle, allowedEmails: emails, firebase }) : null;
    if (problem) throw new Error(problem);
    setSetting("remoteEnabled", enabled ? "1" : "0");
    setSetting("remoteAccess", cfg.access);
    setSetting("remotePort", String(port));
    setSetting("remoteRequireGoogle", requireGoogle ? "1" : "0");
    setSetting("remoteAllowedEmails", JSON.stringify(emails));
    if (firebase) setSetting("remoteFirebase", JSON.stringify(firebase));
    setSetting("remotePublicHost", publicHost);
    await applyRemote();
    return remoteInfo();
  });
  ipcMain.handle("remote:regenerate", async () => {
    const t = newToken();
    setSetting("remoteToken", t);
    remote.setToken(t);
    remote.revokeSessions();
    return remoteInfo();
  });
  ipcMain.handle("remote:setTunnelToken", async (_e, token: unknown) => {
    if (token === null || token === "") {
      setSetting(TUNNEL_TOKEN_KEY, "");
    } else {
      const t = cleanTunnelToken(token);
      if (!safeStorage.isEncryptionAvailable()) throw new Error("Secure storage is not available on this computer");
      setSetting(TUNNEL_TOKEN_KEY, safeStorage.encryptString(t).toString("base64"));
    }
    await applyRemote(); // with access "internet" this restarts the tunnel in named/quick mode
    return remoteInfo();
  });

  createWindow();
  await applyRemote();
  app.on("activate", () => BrowserWindow.getAllWindows().length === 0 && createWindow());
});

app.on("before-quit", () => {
  cancelAll();
  terminalKillAll();
  tunnel?.killNow();
  void remote.stop();
});
app.on("window-all-closed", () => app.quit());
