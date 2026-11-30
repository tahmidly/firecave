export interface ClaudeStatus {
  installed: boolean;
  path?: string;
  version?: string;
  loggedIn: boolean;
  authMethod?: string;
  subscriptionType?: string;
  error?: string;
}

/** "claude", "gemini" (installed CLIs) or "api:<id>" for a custom API provider */
export type ProviderId = "claude" | "gemini" | `api:${string}`;

/** A custom provider reached with the user's own API key (chat only). The key itself never leaves the main process. */
export interface ApiProvider {
  id: string;
  name: string;
  kind: "openai" | "anthropic" | "gemini";
  baseUrl: string;
  models: string[];
  hasKey: boolean;
}

export interface ApiProviderInput extends Omit<ApiProvider, "hasKey"> {
  /** Only sent when adding or replacing the key */
  apiKey?: string;
}

/** An installed AI CLI Firecave can drive. Each keeps its own sign-in; Firecave never reads its credentials. */
export interface ProviderStatus {
  id: ProviderId;
  name: string;
  installed: boolean;
  loggedIn: boolean;
  version?: string;
  path?: string;
  hint?: string;
  /** "cli" (default) or "api" */
  kind?: "cli" | "api";
  /** Model ids, for API providers */
  models?: string[];
}

/** An AI coding agent CLI Firecave knows about. Detection only checks PATH/known locations and `--version`. */
export interface AgentInfo {
  id: string;
  name: string;
  installed: boolean;
  version?: string;
  path?: string;
  /** Shown in the "Recommended" group when not installed */
  recommended?: boolean;
  /** Capabilities shown as small icons on the row */
  chat: boolean;
  terminal: boolean;
  /** Firecave can run this agent today (claude, gemini) */
  usable: boolean;
  homepage?: string;
  /** Install command shown to the user, e.g. "npm i -g @openai/codex" */
  install?: string;
}

/** A third-party service connected to the user's Firecave account (never to Claude's own connectors). */
export interface IntegrationField {
  key: string;
  label: string;
  placeholder?: string;
  /** Secret values are encrypted on this computer and never sent back to a window or to the cloud */
  secret?: boolean;
  optional?: boolean;
}

export interface IntegrationInfo {
  id: string;
  name: string;
  /** e.g. "Work on GitHub issues and PRs" */
  description: string;
  connected: boolean;
  /** Account label from the service once verified, e.g. "@octocat" */
  account?: string;
  /** Gives Claude this service's tools in Code mode when enabled */
  enabled: boolean;
  /** Whether Firecave can hand this service to Claude as tools (an MCP server exists) */
  tools: boolean;
  fields: IntegrationField[];
  /** Where the user creates a token */
  tokenUrl?: string;
  docsUrl?: string;
}

export interface RunOptions {
  /** Which installed CLI runs this turn (default: Claude Code) */
  provider?: ProviderId;
  /** Earlier turns, for API providers (they keep no session of their own) */
  history?: { role: "user" | "assistant"; text: string }[];
  /** For providers that take a session id up front */
  newSessionId?: string;
  runId: string;
  prompt: string;
  cwd?: string;
  model?: string;
  /** Claude session id to resume, if any */
  sessionId?: string;
  /** Exact tool rules the user approved for this run, e.g. Bash(mkdir x) */
  allowedTools?: string[];
  permissionMode?: "acceptEdits" | "default" | "plan";
  /** chat = plain conversation, no tools or files; code = project work with tools */
  mode?: AppMode;
  effort?: Effort;
  /** Which conversation this run belongs to, so every device can see it is busy */
  convId?: string;
  /** Set by the main process only: renderer-supplied values are discarded. */
  mcpConfig?: string;
  pluginDirs?: string[];
  isolate?: boolean;
}

export type AppMode = "chat" | "code";
export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

/** One parsed stream-json line from the Claude CLI. Shape is owned by the CLI. */
export type ClaudeEvent = Record<string, unknown> & { type: string };

export type RunMessage =
  | { runId: string; kind: "event"; event: ClaudeEvent }
  | { runId: string; kind: "stderr"; text: string }
  | { runId: string; kind: "exit"; code: number | null; cancelled: boolean };

export interface ToolCall {
  id: string;
  name: string;
  input: string;
  result?: string;
  isError?: boolean;
  /** Set when the CLI denied this call and is waiting on the user */
  denied?: { reason: string; overridable?: boolean; state: "pending" | "allowed" | "rejected" };
  /** Subagent (Agent / Task tool): the tool calls it made and the text it wrote, from events tagged with this call as parent */
  steps?: ToolCall[];
  subText?: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  tools: ToolCall[];
}

export interface Conversation {
  id: string;
  title: string;
  cwd: string | null;
  model: string;
  provider?: ProviderId;
  mode?: AppMode;
  effort?: Effort;
  sessionId?: string;
  /** Pinned to the sidebar's Starred section */
  starred?: boolean;
  /** Context size of the last turn and total cost so far, from the CLI's result events */
  stats?: {
    tokens: number;
    cost: number;
    input?: number;
    output?: number;
    cacheRead?: number;
    cacheWrite?: number;
    model?: string;
    contextWindow?: number;
    createdAt?: number;
  };
  messages: ChatMessage[];
  updatedAt: number;
}

export interface FsEntry {
  name: string;
  rel: string;
  isDir: boolean;
}

export interface FsFile {
  rel: string;
  content: string;
  truncated: boolean;
  binary: boolean;
}

export type Settings = Record<string, string>;

export type PluginKind = "stdio" | "http" | "folder";

/** A Firecave plugin. Stored in Firecave's own database; never read from or written to Claude's config. */
export interface Plugin {
  id: string;
  name: string;
  kind: PluginKind;
  enabled: boolean;
  /** stdio: program to run */
  command?: string;
  args?: string[];
  env?: Record<string, string>;
  /** http: MCP endpoint */
  url?: string;
  /** folder: a Claude Code style plugin directory (skills, commands, agents) */
  path?: string;
}

export interface PluginsState {
  plugins: Plugin[];
  /** When true, runs ignore Claude Code's own plugins, connectors and user settings. */
  isolate: boolean;
}

/** "local" = this computer only, "lan" = devices on your network, "internet" = anywhere, through a Cloudflare tunnel */
export type RemoteAccess = "local" | "lan" | "internet";

export interface RemoteConfig {
  enabled: boolean;
  access: RemoteAccess;
  port: number;
  /** New devices must also sign in with an allowed Google account. Always enforced for "internet". */
  requireGoogle: boolean;
  /** Lower-cased Google account emails allowed to connect */
  allowedEmails: string[];
  /** Firebase project that verifies Google sign-ins (from this build's NEXT_PUBLIC_FIREBASE_* config) */
  firebase?: { projectId: string; authDomain: string };
  /** Public hostname of a named Cloudflare tunnel (e.g. "firecave.example.com"), shown as the address. Empty = unknown. */
  publicHost?: string;
}

export interface TunnelStatus {
  state: "off" | "downloading" | "starting" | "running" | "error";
  /** quick = random https://….trycloudflare.com address, no account; named = the user's own Cloudflare tunnel token */
  mode: "quick" | "named";
  /** Public https address once running (quick mode; for named mode the hostname set up in Cloudflare, if known) */
  url?: string;
  /** 0–1 while downloading cloudflared */
  progress?: number;
  error?: string;
  version?: string;
}

export interface RemoteInfo extends RemoteConfig {
  token: string;
  running: boolean;
  urls: string[];
  clients: number;
  error?: string;
  tunnel: TunnelStatus;
  /** A named-tunnel token is stored (encrypted); the token itself never leaves the main process */
  hasTunnelToken: boolean;
  /** Devices currently holding a Google-verified session */
  sessions: number;
}

/** Live updates pushed to every connected window and remote device. */
export type SyncMessage =
  | { kind: "conv"; origin: string; conversation: Conversation }
  | { kind: "deleted"; origin: string; id: string }
  | { kind: "busy"; convIds: string[] }
  /** Generated by the client itself after a reconnect or when the window regains focus */
  | { kind: "resync" };

export interface LocalClawApi {
  /** Identifies this window/device so it can ignore its own echoes */
  clientId: string;
  /** Desktop only: "win32", "darwin" or "linux" (decides where the window controls sit) */
  platform?: string;
  getStatus(): Promise<ClaudeStatus>;
  providersStatus(): Promise<ProviderStatus[]>;
  selectFolder(): Promise<string | null>;
  /** Desktop only: pick files to mention in a message (paths only; nothing is read or uploaded). */
  selectFiles?(defaultPath?: string): Promise<string[]>;
  startRun(opts: RunOptions): Promise<{ ok: boolean; error?: string }>;
  cancelRun(runId: string): Promise<void>;
  onRunMessage(cb: (msg: RunMessage) => void): () => void;
  /** Remote-control management: only present in the desktop app, never over the network */
  apiProvidersList?(): Promise<ApiProvider[]>;
  apiProvidersSave?(p: ApiProviderInput): Promise<ApiProvider[]>;
  apiProvidersDelete?(id: string): Promise<ApiProvider[]>;
  pluginsList?(): Promise<PluginsState>;
  pluginsSave?(p: Plugin): Promise<PluginsState>;
  pluginsDelete?(id: string): Promise<PluginsState>;
  pluginsIsolate?(v: boolean): Promise<PluginsState>;
  /** Desktop only: recolour the native window-control area to match the theme */
  setWindowTheme?(dark: boolean, dimmed?: boolean): Promise<void>;
  /** Desktop only: cloud-sync sign-in in the system browser. Tokens are handed to Firebase, never stored by Firecave. */
  authGoogle?(cfg: { clientId: string; clientSecret: string }): Promise<{ idToken: string }>;
  authGithubStart?(cfg: { clientId: string }): Promise<{ userCode: string; verificationUri: string; deviceCode: string; interval: number; expiresIn: number }>;
  authGithubWait?(cfg: { clientId: string; deviceCode: string; interval: number }): Promise<{ accessToken: string }>;
  authCancel?(): Promise<void>;
  /** Desktop only: detect installed agent CLIs. refresh=true bypasses the cache. */
  agentsStatus?(refresh?: boolean): Promise<AgentInfo[]>;
  /** Desktop only: Firecave integrations (GitHub, GitLab, Jira, …). Secrets go in, never out. */
  integrationsList?(): Promise<IntegrationInfo[]>;
  integrationsConnect?(id: string, values: Record<string, string>): Promise<IntegrationInfo[]>;
  integrationsDisconnect?(id: string): Promise<IntegrationInfo[]>;
  integrationsSetEnabled?(id: string, enabled: boolean): Promise<IntegrationInfo[]>;
  /** Desktop only: where new projects go by default (Settings default folder, else ~/Projects). */
  projectDefaultParent?(): Promise<string>;
  /** Desktop only: make a new project folder (optionally `git init`) and return its path. */
  projectCreate?(opts: { parent: string; name: string; git: boolean }): Promise<{ path: string; gitError?: string }>;
  /** Desktop only: open a project folder in Explorer / Finder. */
  projectReveal?(dir: string): Promise<void>;
  /** Desktop only: open a shell (PTY) in an approved project folder, or the home folder when cwd is null. Returns its id. */
  terminalCreate?(opts: { cwd: string | null; cols: number; rows: number }): Promise<string>;
  terminalWrite?(id: string, data: string): Promise<void>;
  terminalResize?(id: string, cols: number, rows: number): Promise<void>;
  terminalKill?(id: string): Promise<void>;
  onTerminalData?(cb: (msg: { id: string; data: string }) => void): () => void;
  onTerminalExit?(cb: (msg: { id: string; code: number | null }) => void): () => void;
  remoteGet?(): Promise<RemoteInfo>;
  remoteSet?(cfg: RemoteConfig): Promise<RemoteInfo>;
  /** Regenerates the access token AND revokes every Google-verified session. */
  remoteRegenerate?(): Promise<RemoteInfo>;
  /** Store (or clear with null) a Cloudflare named-tunnel token; switches tunnel mode to named/quick. */
  remoteSetTunnelToken?(token: string | null): Promise<RemoteInfo>;
  /** Desktop only: fires when remote/tunnel status changes (tunnel URL, download progress, errors); call remoteGet then. */
  onRemoteChanged?(cb: () => void): () => void;
  dbList(): Promise<Conversation[]>;
  dbSave(c: Conversation): Promise<void>;
  dbDelete(id: string): Promise<void>;
  busyList(): Promise<string[]>;
  onSync(cb: (msg: SyncMessage) => void): () => void;
  settingsGet(): Promise<Settings>;
  settingsSet(key: string, value: string): Promise<void>;
  fsList(root: string, rel: string): Promise<FsEntry[]>;
  fsRead(root: string, rel: string): Promise<FsFile>;
}
