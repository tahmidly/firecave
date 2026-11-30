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
  permissionMode?: "auto" | "acceptEdits" | "default" | "plan";
  /** chat = plain conversation, no tools or files; code = project work with tools */
  mode?: AppMode;
  effort?: Effort;
  /** Which conversation this run belongs to, so every device can see it is busy */
  convId?: string;
  /** Claude Code fast mode (faster output on supported models; needs extra usage on the account) */
  fast?: boolean;
  /** Images sent with this prompt (Claude Code only: passed as image blocks via stream-json input) */
  images?: PromptImage[];
  /** Set by the main process only: renderer-supplied values are discarded. */
  mcpConfig?: string;
  pluginDirs?: string[];
  isolate?: boolean;
}

/** Context window breakdown from Claude Code's `/context` (category names come straight from the CLI). */
export interface ContextReport {
  model?: string;
  usedTokens: number;
  windowTokens: number;
  /** "System prompt", "Messages", "Free space", … Deferred rows are loaded on demand and not counted as used. */
  rows: { name: string; tokens: number; deferred?: boolean }[];
  at: number;
}

/** Git details for a project folder. */
export interface GitInfo {
  isRepo: boolean;
  branch?: string;
  detached?: boolean;
  /** Top of the working tree */
  root?: string;
  /** The main checkout (differs from root in a linked worktree) */
  mainRoot?: string;
  /** True for the main checkout, false for a linked worktree */
  mainCheckout?: boolean;
}

export type AppMode = "chat" | "code";
export type Effort = "low" | "medium" | "high" | "xhigh" | "max";

/** One parsed stream-json line from the Claude CLI. Shape is owned by the CLI. */
export type ClaudeEvent = Record<string, unknown> & { type: string };

export type RunMessage =
  | { runId: string; kind: "event"; event: ClaudeEvent; convId?: string }
  | { runId: string; kind: "stderr"; text: string; convId?: string }
  | { runId: string; kind: "exit"; code: number | null; cancelled: boolean; convId?: string }
  /** A live Claude session started a reply on its own (a background agent reported back): a new turn in that chat. */
  | { runId: string; kind: "turn"; convId: string };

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
  /** A background subagent's own report, from Claude Code's <task-notification> when it finishes. */
  bg?: { status: string; result?: string };
  /** A foreground subagent's report from its SubagentHandback (newer Claude Code returns only a pointer as the result). */
  handback?: string;
}

export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  tools: ToolCall[];
  /** Images sent with a user message: small preview data URLs (the full images go to the CLI, not into history). */
  images?: string[];
  /** A ticket the message was about (Tasks → Start session): shown as a tag; its full text went to the agent. */
  issue?: IssueTag;
  /** Claude's thinking text for this reply (from the stream's thinking blocks) and how long it thought, in ms. */
  thinking?: string;
  thinkingMs?: number;
  /** When the reply started streaming and when it finished (for "Worked for 24s"). */
  startedAt?: number;
  endedAt?: number;
}

/** A tracker ticket shown as a tag in the composer and the message. */
export interface IssueTag {
  tracker: string;
  key: string;
  title: string;
  url: string;
}

/** An image attached to a prompt (base64, no data: prefix). */
export interface PromptImage {
  mediaType: "image/png" | "image/jpeg" | "image/gif" | "image/webp";
  data: string;
}

export interface Conversation {
  id: string;
  title: string;
  cwd: string | null;
  model: string;
  provider?: ProviderId;
  mode?: AppMode;
  effort?: Effort;
  /** Claude Code fast mode for this session */
  fast?: boolean;
  /** A terminal agent (Codex, OpenCode, …) running in a PTY instead of the chat transport */
  agent?: string;
  sessionId?: string;
  /** Context breakdown from the last `/context` check */
  context?: ContextReport;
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
  /** Desktop only: `git clone` a URL into parent/name. Progress arrives through onCloneProgress. */
  projectClone?(opts: { url: string; parent: string; name?: string }): Promise<{ path: string }>;
  projectCloneCancel?(): Promise<void>;
  onCloneProgress?(cb: (p: { phase: string; percent?: number }) => void): () => void;
  /** Desktop only: branch / checkout details of a folder. */
  gitInfo?(dir: string): Promise<GitInfo>;
  /** Desktop only: local branches (recent first) and the number of uncommitted changed files. */
  gitBranches?(dir: string): Promise<{ current?: string; branches: string[]; changed: number }>;
  /** Desktop only: switch to a branch, or create it (create=true). Refuses with uncommitted changes. */
  gitSwitch?(dir: string, branch: string, create?: boolean): Promise<void>;
  /** Desktop only: new linked worktree on its own branch ("<repo>-worktrees/<branch>"); returns its folder. */
  gitWorktreeAdd?(dir: string, branch: string, base?: string): Promise<string>;
  /** Desktop only: remove a linked worktree (clean only), optionally deleting its merged branch. */
  gitWorktreeRemove?(dir: string, deleteBranch?: boolean): Promise<{ branchDeleted: boolean; note?: string }>;
  /** Desktop only: this computer's name (shown under the composer). */
  hostName?(): Promise<string>;
  /** Desktop only: context window breakdown of a Claude session (`/context`, no model call). */
  contextUsage?(opts: { sessionId?: string; cwd?: string | null; model?: string; mode?: AppMode }): Promise<ContextReport | null>;
  /** Desktop only: task trackers (Jira, Linear, GitHub issues) read with the connected integrations' credentials. */
  trackersStatus?(): Promise<TrackerStatus[]>;
  trackersList?(q: TrackerQuery): Promise<TrackerIssue[]>;
  trackersGet?(tracker: TrackerId, id: string): Promise<TrackerIssue>;
  /** Desktop only, Jira only (others: []): the workspace's projects, recently viewed first. Cached ~5 minutes. */
  trackersProjects?(tracker: TrackerId, refresh?: boolean): Promise<TrackerProject[]>;
  /** Desktop only, Jira only: the workflow transitions available on an issue right now. */
  trackersTransitions?(tracker: TrackerId, key: string): Promise<TrackerTransition[]>;
  /** Desktop only, Jira only: move an issue through a transition; returns the refreshed issue. */
  trackersTransition?(tracker: TrackerId, key: string, transitionId: string): Promise<TrackerIssue>;
  /** Desktop only, Jira only: edit fields (due date; null clears it); returns the refreshed issue. */
  trackersUpdate?(tracker: TrackerId, key: string, fields: TrackerIssueUpdate): Promise<TrackerIssue>;
  /** Desktop only: open a shell (PTY) in an approved project folder, or the home folder when cwd is null. Returns its id.
   *  With `agent`, that detected agent CLI is started in the shell. */
  terminalCreate?(opts: { cwd: string | null; cols: number; rows: number; agent?: string }): Promise<string>;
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

export type TrackerId = "jira" | "linear" | "github";

/** One issue / ticket from a task tracker, normalised across Jira, Linear and GitHub. */
export interface TrackerIssue {
  tracker: TrackerId;
  /** Tracker's own id (Jira issue key, Linear issue id, GitHub "owner/repo#123") */
  id: string;
  /** Short human key: "ABC-123", "ENG-42", "repo#123" */
  key: string;
  title: string;
  url: string;
  state: string;
  /** For the state pill colour */
  stateKind?: "todo" | "progress" | "done" | "other";
  assignee?: string;
  updatedAt: number;
  priority?: string;
  labels?: string[];
  /** Markdown (Jira ADF converted; Linear/GitHub as written), at most 20k characters. Only filled by trackersGet. */
  body?: string;
  /** Project / team / repository name */
  container?: string;
  /** Issue type name ("Bug", "Story", "Task"…) and its icon URL (Jira) */
  type?: string;
  typeIcon?: string;
  /** YYYY-MM-DD */
  dueDate?: string;
  createdAt?: number;
  reporter?: string;
  /** 24px avatar URL of the assignee (Jira) */
  assigneeAvatar?: string;
}

/** A Jira workflow transition: its id, its label and the status it leads to. */
export interface TrackerTransition {
  id: string;
  name: string;
  to: string;
  toKind: "todo" | "progress" | "done" | "other";
}

/** A Jira project for the Projects sidebar. `avatar` is a data: URL (Jira avatars need auth, so main fetches them). */
export interface TrackerProject {
  key: string;
  name: string;
  avatar?: string;
  /** In the account's "recently viewed" list (listed first) */
  recent?: boolean;
}

export interface TrackerIssueUpdate {
  /** YYYY-MM-DD, or null to clear */
  dueDate?: string | null;
}

export interface TrackerQuery {
  tracker: TrackerId;
  /** Free text search */
  query?: string;
  /** Only issues assigned to the signed-in account (default true) */
  assignedToMe?: boolean;
  /** Jira project key / Linear team key / GitHub "owner/repo" */
  project?: string;
  /** Also return finished issues (Jira only; default false) */
  includeDone?: boolean;
  /** Server-side order (Jira only; default "updated"). Due date sorts soonest first. */
  sort?: "updated" | "created" | "priority" | "duedate";
}

export interface TrackerStatus {
  id: TrackerId;
  name: string;
  connected: boolean;
  account?: string;
}
