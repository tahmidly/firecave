import { safeStorage } from "electron";
import type { IntegrationField, IntegrationInfo } from "../shared/types";
import { getSettings, setSetting } from "./db";

/**
 * Firecave integrations: third-party services connected to the user's Firecave account (never to Claude's own
 * connectors or config). When connected and enabled, Code-mode runs get the service's official MCP server.
 *
 * Storage (same approach as api-providers.ts):
 * - settings "integrations": plain JSON { [id]: { values (non-secret fields), account, enabled } }.
 * - settings "apiKey:integration:<id>": the secret fields as JSON, encrypted with Electron safeStorage (DPAPI on
 *   Windows). The "apiKey:" prefix keeps it out of the generic settings:get channel. Secrets are only decrypted here,
 *   in the main process, to verify credentials or to build the MCP config handed to the Claude CLI.
 *
 * URL policy: base URLs must be https; plain http is accepted only for localhost (127.0.0.1 / ::1), because the
 * token is sent to that URL. Redirects are never followed with credentials attached.
 */

type Values = Record<string, string>;
type McpServer = Record<string, unknown>;

interface Def {
  id: string;
  name: string;
  description: string;
  fields: IntegrationField[];
  tokenUrl?: string;
  docsUrl?: string;
  /** Normalise non-secret inputs (URLs etc.); throws a friendly Error on bad input. */
  normalize?: (v: Values) => Values;
  /** One read-only "who am I" call. Returns the account label; throws a friendly Error. */
  verify: (v: Values) => Promise<string>;
  /** MCP server entry for the Claude CLI, or null when this service/config has no token-capable MCP server. */
  mcp?: (v: Values) => McpServer | null;
}

const STATE_KEY = "integrations";
const secretKey = (id: string) => `apiKey:integration:${id}`;
const TIMEOUT_MS = 10_000;
const UA = "Firecave";

// ---------- helpers ----------

class Friendly extends Error {}

function baseUrl(raw: string | undefined, label: string, fallback?: string): string {
  const s = (raw ?? "").trim() || fallback || "";
  if (!s) throw new Friendly(`${label} is required`);
  let u: URL;
  try {
    u = new URL(/^[a-z]+:\/\//i.test(s) ? s : `https://${s}`);
  } catch {
    throw new Friendly(`${label}: enter a valid URL`);
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(u.hostname);
  if (u.protocol !== "https:" && !(u.protocol === "http:" && local)) throw new Friendly(`${label} must use https (http is allowed for localhost only)`);
  if (u.username || u.password || u.search || u.hash) throw new Friendly(`${label}: remove the login, query or # part`);
  return `${u.origin}${u.pathname.replace(/\/+$/, "")}`;
}

const basic = (user: string, pass: string) => `Basic ${Buffer.from(`${user}:${pass}`).toString("base64")}`;

/** HTTPS call with a 10s timeout, no redirects, JSON body. Never puts response bodies or secrets in errors. */
async function call(service: string, url: string, init: { method?: string; headers?: Record<string, string>; body?: unknown } = {}): Promise<any> {
  let res: Response;
  try {
    res = await fetch(url, {
      method: init.method ?? "GET",
      headers: { accept: "application/json", "user-agent": UA, ...(init.body !== undefined ? { "content-type": "application/json" } : {}), ...init.headers },
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    const name = e instanceof Error ? e.name : "";
    if (name === "TimeoutError" || name === "AbortError") throw new Friendly(`${service} did not answer within 10 seconds`);
    throw new Friendly(`Could not reach ${service}. Check the address and your connection`);
  }
  if (res.status === 401) throw new Friendly(`That token was rejected by ${service}`);
  if (res.status === 403) throw new Friendly(`${service} refused access. Check the token's permissions`);
  if (res.status === 404) throw new Friendly(`${service} answered "not found". Check the URL / workspace`);
  if (res.status >= 300 && res.status < 400) throw new Friendly(`${service} redirected the request. Check the URL`);
  if (!res.ok) throw new Friendly(`${service} returned an error (${res.status})`);
  try {
    return await res.json();
  } catch {
    throw new Friendly(`${service} sent an unexpected reply. Check the URL`);
  }
}

/** GraphQL: HTTP 200 with an "errors" array usually means a bad token. */
async function gql(service: string, url: string, headers: Record<string, string>, query: string): Promise<any> {
  const j = await call(service, url, { method: "POST", headers, body: { query } });
  if (Array.isArray(j?.errors) && j.errors.length) {
    const msg = String(j.errors[0]?.message ?? "").toLowerCase();
    const code = String(j.errors[0]?.extensions?.code ?? "").toLowerCase();
    if (/auth|token|unauthor|forbidden|credential/.test(msg + code)) throw new Friendly(`That token was rejected by ${service}`);
    throw new Friendly(`${service} returned an error`);
  }
  return j?.data;
}

const label = (...xs: unknown[]) => String(xs.find((x) => typeof x === "string" && x.trim()) ?? "").trim().slice(0, 80);
const at = (x: unknown) => (typeof x === "string" && x ? `@${x}` : "");
const isCloud = (url: string, host: string) => new URL(url).hostname === host;

// ---------- catalog ----------

const tokenField = (labelText: string, placeholder?: string): IntegrationField => ({ key: "token", label: labelText, placeholder, secret: true });

const ALL_DEFS: Def[] = [
  {
    id: "github",
    name: "GitHub",
    description: "Work on GitHub issues and PRs",
    fields: [tokenField("Personal access token", "github_pat_… or ghp_…")],
    tokenUrl: "https://github.com/settings/personal-access-tokens/new",
    docsUrl: "https://github.com/github/github-mcp-server",
    verify: async (v) => {
      const j = await call("GitHub", "https://api.github.com/user", { headers: { authorization: `Bearer ${v.token}`, "x-github-api-version": "2022-11-28" } });
      return label(at(j?.login), j?.name);
    },
    // Official GitHub MCP server (remote), PAT via Authorization header.
    mcp: (v) => ({ type: "http", url: "https://api.githubcopilot.com/mcp/", headers: { Authorization: `Bearer ${v.token}` } }),
  },
  {
    id: "gitlab",
    name: "GitLab",
    description: "Work on GitLab work items",
    fields: [
      { key: "url", label: "GitLab URL", placeholder: "https://gitlab.com", optional: true },
      tokenField("Personal access token", "glpat-… (fine-grained, with MCP access for tools)"),
    ],
    tokenUrl: "https://gitlab.com/-/user_settings/personal_access_tokens",
    docsUrl: "https://docs.gitlab.com/user/model_context_protocol/mcp_server/",
    normalize: (v) => ({ ...v, url: baseUrl(v.url, "GitLab URL", "https://gitlab.com") }),
    verify: async (v) => {
      const j = await call("GitLab", `${v.url}/api/v4/user`, { headers: { "private-token": v.token } });
      const host = new URL(v.url).hostname;
      return label(`${at(j?.username)}${host !== "gitlab.com" ? ` (${host})` : ""}`, j?.name);
    },
    // Official GitLab MCP server (built into GitLab, GA in 19.5); accepts fine-grained PATs as a bearer token.
    mcp: (v) => ({ type: "http", url: `${v.url}/api/v4/mcp`, headers: { Authorization: `Bearer ${v.token}` } }),
  },
  {
    id: "linear",
    name: "Linear",
    description: "Work on Linear tickets",
    fields: [tokenField("API key", "lin_api_…")],
    tokenUrl: "https://linear.app/settings/account/security",
    docsUrl: "https://linear.app/docs/mcp",
    verify: async (v) => {
      const d = await gql("Linear", "https://api.linear.app/graphql", { authorization: v.token }, "query { viewer { name email } }");
      if (!d?.viewer) throw new Friendly("That token was rejected by Linear");
      return label(d.viewer.name, d.viewer.email);
    },
    // Official Linear remote MCP; documents API keys in "Authorization: Bearer".
    mcp: (v) => ({ type: "http", url: "https://mcp.linear.app/mcp", headers: { Authorization: `Bearer ${v.token}` } }),
  },
  {
    id: "jira",
    name: "Jira",
    description: "Work on Jira tickets",
    fields: [
      { key: "site", label: "Jira site", placeholder: "your-team.atlassian.net" },
      { key: "email", label: "Atlassian account email", placeholder: "you@company.com" },
      tokenField("API token"),
    ],
    tokenUrl: "https://id.atlassian.com/manage-profile/security/api-tokens",
    docsUrl: "https://developer.atlassian.com/cloud/rovo-mcp/guides/configuring-authentication-via-api-token/",
    normalize: (v) => {
      const site = (v.site ?? "").trim().replace(/^https?:\/\//i, "").replace(/\/.*$/, "").toLowerCase();
      const host = /^[a-z0-9][a-z0-9-]{0,62}$/.test(site) ? `${site}.atlassian.net` : site;
      if (!/^[a-z0-9][a-z0-9-]{0,62}\.(atlassian\.net|jira\.com)$/.test(host)) throw new Friendly("Jira site: enter your Jira Cloud address, e.g. your-team.atlassian.net");
      const email = (v.email ?? "").trim();
      if (!/^[^\s@:]+@[^\s@:]+\.[^\s@:]+$/.test(email) || email.length > 254) throw new Friendly("Enter the email of your Atlassian account");
      return { ...v, site: host, email };
    },
    verify: async (v) => {
      const j = await call("Jira", `https://${v.site}/rest/api/3/myself`, { headers: { authorization: basic(v.email, v.token) } });
      return label(j?.displayName, j?.emailAddress, v.email);
    },
    // Official Atlassian Rovo MCP server; API-token (Basic) auth must be enabled by the org admin.
    mcp: (v) => ({ type: "http", url: "https://mcp.atlassian.com/v2/mcp", headers: { Authorization: basic(v.email, v.token) } }),
  },
  {
    id: "plane",
    name: "Plane",
    description: "Work on Plane work items",
    fields: [
      { key: "url", label: "Plane API URL", placeholder: "https://api.plane.so (self-hosted: your Plane URL)", optional: true },
      { key: "workspace", label: "Workspace slug", placeholder: "acme (from app.plane.so/acme/)" },
      tokenField("API key", "plane_api_…"),
    ],
    tokenUrl: "https://developers.plane.so/api-reference/introduction",
    docsUrl: "https://developers.plane.so/dev-tools/mcp-server",
    normalize: (v) => {
      let url = baseUrl(v.url, "Plane URL", "https://api.plane.so");
      if (/^https:\/\/app\.plane\.so$/i.test(url)) url = "https://api.plane.so";
      const workspace = (v.workspace ?? "").trim().replace(/^\/+|\/+$/g, "");
      if (!/^[a-z0-9][a-z0-9_-]{0,47}$/i.test(workspace)) throw new Friendly("Workspace slug: the part after app.plane.so/ in your Plane address");
      return { ...v, url, workspace };
    },
    verify: async (v) => {
      const h = { "x-api-key": v.token };
      const me = await call("Plane", `${v.url}/api/v1/users/me/`, { headers: h });
      // Second read-only call: make sure the workspace slug is right, or Claude's tools would fail later.
      await call("Plane", `${v.url}/api/v1/workspaces/${encodeURIComponent(v.workspace)}/projects/?per_page=1`, { headers: h });
      return label(`${label(me?.display_name, me?.email, me?.first_name)} · ${v.workspace}`);
    },
    // Official hosted Plane MCP (API-key endpoint) serves Plane Cloud only. Self-hosted would need uvx/Python: no tools.
    mcp: (v) => (isCloud(v.url, "api.plane.so") ? { type: "http", url: "https://mcp.plane.so/http/api-key/mcp", headers: { Authorization: `Bearer ${v.token}`, "x-workspace-slug": v.workspace } } : null),
  },
  {
    id: "forgejo",
    name: "Forgejo",
    description: "Work on Forgejo issues",
    fields: [
      { key: "url", label: "Forgejo URL", placeholder: "https://codeberg.org" },
      tokenField("Access token"),
    ],
    docsUrl: "https://forgejo.org/docs/latest/user/token-scope/",
    normalize: (v) => ({ ...v, url: baseUrl(v.url, "Forgejo URL") }),
    verify: async (v) => {
      const j = await call("Forgejo", `${v.url}/api/v1/user`, { headers: { authorization: `token ${v.token}` } });
      const host = new URL(v.url).hostname;
      return label(`${at(j?.login)} (${host})`, j?.full_name);
    },
    // No official Forgejo MCP server (only community Go binaries): tools coming later.
  },
  {
    id: "trello",
    name: "Trello",
    description: "Work on Trello cards",
    fields: [
      { key: "apiKey", label: "API key", placeholder: "From your Power-Up's API key page", secret: true },
      tokenField("Token"),
    ],
    tokenUrl: "https://trello.com/power-ups/admin",
    docsUrl: "https://developer.atlassian.com/cloud/trello/guides/rest-api/api-introduction/",
    verify: async (v) => {
      // Trello's documented auth: OAuth header form keeps the key and token out of the URL.
      const j = await call("Trello", "https://api.trello.com/1/members/me?fields=username,fullName", {
        headers: { authorization: `OAuth oauth_consumer_key="${v.apiKey}", oauth_token="${v.token}"` },
      });
      return label(at(j?.username), j?.fullName);
    },
    // Official Trello MCP is OAuth-only; key/token servers are community-made: tools coming later.
  },
  {
    id: "asana",
    name: "Asana",
    description: "Work on Asana tasks",
    fields: [tokenField("Personal access token")],
    tokenUrl: "https://app.asana.com/0/my-apps",
    docsUrl: "https://developers.asana.com/docs/personal-access-token",
    verify: async (v) => {
      const j = await call("Asana", "https://app.asana.com/api/1.0/users/me?opt_fields=name,email", { headers: { authorization: `Bearer ${v.token}` } });
      return label(j?.data?.name, j?.data?.email);
    },
    // Official Asana MCP (v2) is OAuth-only: tools coming later.
  },
  {
    id: "monday",
    name: "Monday.com",
    description: "Work on Monday.com items",
    fields: [tokenField("API token")],
    tokenUrl: "https://monday.com/developers/apps",
    docsUrl: "https://developer.monday.com/api-reference/docs/mcp-api-token",
    verify: async (v) => {
      const d = await gql("Monday.com", "https://api.monday.com/v2", { authorization: v.token }, "query { me { name email } }");
      if (!d?.me) throw new Friendly("That token was rejected by Monday.com");
      return label(d.me.name, d.me.email);
    },
    // Official monday.com hosted MCP with API token as bearer.
    mcp: (v) => ({ type: "http", url: "https://mcp.monday.com/mcp", headers: { Authorization: `Bearer ${v.token}` } }),
  },
  {
    id: "notion",
    name: "Notion",
    description: "Connect your Notion workspace",
    fields: [tokenField("Internal integration secret", "ntn_…")],
    tokenUrl: "https://www.notion.so/profile/integrations",
    docsUrl: "https://developers.notion.com/docs/authorization#internal-integration-auth-flow-set-up",
    verify: async (v) => {
      const j = await call("Notion", "https://api.notion.com/v1/users/me", { headers: { authorization: `Bearer ${v.token}`, "notion-version": "2022-06-28" } });
      return label(j?.bot?.workspace_name, j?.name);
    },
    // Official @notionhq/notion-mcp-server (stdio, integration token). Pinned version; Windows needs the cmd /c wrapper for npx.
    mcp: (v) => {
      const npx = ["npx", "-y", "@notionhq/notion-mcp-server@2.6.1"];
      return process.platform === "win32"
        ? { command: "cmd", args: ["/c", ...npx], env: { NOTION_TOKEN: v.token } }
        : { command: npx[0], args: npx.slice(1), env: { NOTION_TOKEN: v.token } };
    },
  },
  {
    id: "featurebase",
    name: "Featurebase",
    description: "Work on Featurebase posts",
    fields: [tokenField("API key")],
    docsUrl: "https://docs.featurebase.app/",
    verify: async (v) => {
      const j = await call("Featurebase", "https://do.featurebase.app/v2/boards", { headers: { "x-api-key": v.token } });
      if (j && j.success === false) throw new Friendly("That token was rejected by Featurebase");
      return "API key verified";
    },
    // No official Featurebase MCP server: tools coming later.
  },
  {
    id: "plain",
    name: "Plain",
    description: "Work on Plain threads",
    fields: [tokenField("Machine user API key", "plainApiKey_…")],
    tokenUrl: "https://app.plain.com/",
    docsUrl: "https://www.plain.com/docs/graphql/authentication",
    verify: async (v) => {
      const d = await gql("Plain", "https://core-api.uk.plain.com/graphql/v1", { authorization: `Bearer ${v.token}` }, "query { myMachineUser { fullName publicName } }");
      if (!d?.myMachineUser) throw new Friendly("That token was rejected by Plain");
      return label(d.myMachineUser.fullName, d.myMachineUser.publicName);
    },
    // Official Plain MCP is OAuth-only: tools coming later.
  },
  {
    id: "youtrack",
    name: "YouTrack",
    description: "Work on YouTrack tickets",
    fields: [
      { key: "url", label: "YouTrack URL", placeholder: "https://your-team.youtrack.cloud" },
      tokenField("Permanent token", "perm-…"),
    ],
    tokenUrl: "https://www.jetbrains.com/help/youtrack/cloud/manage-permanent-token.html",
    docsUrl: "https://www.jetbrains.com/help/youtrack/cloud/model-context-protocol-server.html",
    normalize: (v) => ({ ...v, url: baseUrl(v.url, "YouTrack URL") }),
    verify: async (v) => {
      const j = await call("YouTrack", `${v.url}/api/users/me?fields=login,fullName,email`, { headers: { authorization: `Bearer ${v.token}` } });
      return label(`${label(j?.fullName, j?.login)} (${new URL(v.url).hostname})`);
    },
    // Built-in YouTrack MCP server at <base>/mcp, permanent token as bearer.
    mcp: (v) => ({ type: "http", url: `${v.url}/mcp`, headers: { Authorization: `Bearer ${v.token}` } }),
  },
];

/** Services offered for now. The other definitions are kept for later. */
const SHOWN = new Set(["github", "gitlab", "jira", "linear"]);
const CATALOG = ALL_DEFS.filter((d) => SHOWN.has(d.id));

const BY_ID = new Map(CATALOG.map((d) => [d.id, d]));

// ---------- storage ----------

interface Stored {
  values: Values;
  account: string;
  enabled: boolean;
}

function readState(): Record<string, Stored> {
  try {
    const raw = JSON.parse(getSettings()[STATE_KEY] ?? "{}") as Record<string, Stored>;
    return raw && typeof raw === "object" ? raw : {};
  } catch {
    return {};
  }
}

function writeState(s: Record<string, Stored>) {
  setSetting(STATE_KEY, JSON.stringify(s));
}

function readSecrets(id: string): Values | null {
  const enc = getSettings()[secretKey(id)];
  if (!enc) return null;
  try {
    return JSON.parse(safeStorage.decryptString(Buffer.from(enc, "base64"))) as Values;
  } catch {
    return null;
  }
}

/** Non-secret values + decrypted secrets, or null if the secrets can't be read on this computer. */
function fullValues(id: string, st: Stored): Values | null {
  const sec = readSecrets(id);
  return sec ? { ...st.values, ...sec } : null;
}

function toolsFor(d: Def, st?: Stored): boolean {
  if (!d.mcp) return false;
  if (!st) return true;
  // Config-dependent (e.g. self-hosted Plane): probe with a dummy secret, never the real one.
  const probe: Values = { ...st.values };
  for (const f of d.fields) if (f.secret) probe[f.key] = "x";
  try {
    return !!d.mcp(probe);
  } catch {
    return false;
  }
}

// ---------- public API (main process only) ----------

export function listIntegrations(): IntegrationInfo[] {
  const state = readState();
  const settings = getSettings();
  return CATALOG.map((d) => {
    const st = state[d.id];
    const connected = !!st && !!settings[secretKey(d.id)];
    return {
      id: d.id,
      name: d.name,
      description: d.description,
      connected,
      account: connected ? st.account : undefined,
      enabled: connected ? st.enabled !== false : false,
      tools: toolsFor(d, connected ? st : undefined),
      fields: d.fields.map((f) => ({ ...f })),
      tokenUrl: d.tokenUrl,
      docsUrl: d.docsUrl,
    };
  });
}

/** Strict validation of renderer input: catalog id, catalog field keys only, sane lengths, no control characters. */
function cleanInput(id: unknown, values: unknown): { def: Def; values: Values } {
  if (typeof id !== "string" || !BY_ID.has(id)) throw new Error("Unknown integration");
  const def = BY_ID.get(id)!;
  if (!values || typeof values !== "object" || Array.isArray(values)) throw new Error("Invalid values");
  const allowed = new Set(def.fields.map((f) => f.key));
  for (const k of Object.keys(values)) if (!allowed.has(k)) throw new Error(`Unknown field: ${k.slice(0, 40)}`);
  const out: Values = {};
  for (const f of def.fields) {
    const raw = (values as Record<string, unknown>)[f.key];
    if (raw !== undefined && raw !== null && typeof raw !== "string") throw new Error(`${f.label}: invalid value`);
    const v = String(raw ?? "").trim();
    if (!v) {
      if (!f.optional) throw new Error(`${f.label} is required`);
      continue;
    }
    if (v.length > (f.secret ? 4096 : 512)) throw new Error(`${f.label} is too long`);
    // eslint-disable-next-line no-control-regex
    if (/[\u0000-\u001f\u007f]/.test(v) || (f.secret && /\s/.test(v))) throw new Error(`${f.label} contains invalid characters`);
    if (f.secret && /["\\]/.test(v)) throw new Error(`${f.label} contains invalid characters`);
    out[f.key] = v;
  }
  return { def, values: out };
}

export async function connectIntegration(id: unknown, input: unknown): Promise<IntegrationInfo[]> {
  const { def, values: clean } = cleanInput(id, input);
  if (!safeStorage.isEncryptionAvailable()) throw new Error("Secure storage is not available on this computer");
  let values: Values;
  let account: string;
  try {
    values = def.normalize ? def.normalize(clean) : clean;
    account = (await def.verify(values)) || "Connected";
  } catch (e) {
    // Only our own friendly messages reach the window; anything else is generic (no bodies, no secrets).
    throw new Error(e instanceof Friendly ? e.message : `Could not verify the ${def.name} credentials`);
  }
  const secrets: Values = {};
  const plain: Values = {};
  for (const f of def.fields) {
    if (values[f.key] === undefined) continue;
    (f.secret ? secrets : plain)[f.key] = values[f.key];
  }
  setSetting(secretKey(def.id), safeStorage.encryptString(JSON.stringify(secrets)).toString("base64"));
  const state = readState();
  state[def.id] = { values: plain, account, enabled: true };
  writeState(state);
  return listIntegrations();
}

export function disconnectIntegration(id: unknown): IntegrationInfo[] {
  if (typeof id !== "string" || !BY_ID.has(id)) throw new Error("Unknown integration");
  setSetting(secretKey(id), "");
  const state = readState();
  delete state[id];
  writeState(state);
  return listIntegrations();
}

export function setIntegrationEnabled(id: unknown, enabled: unknown): IntegrationInfo[] {
  if (typeof id !== "string" || !BY_ID.has(id)) throw new Error("Unknown integration");
  const state = readState();
  if (!state[id]) throw new Error("Connect this integration first");
  state[id] = { ...state[id], enabled: enabled === true };
  writeState(state);
  return listIntegrations();
}

/**
 * Main process only: the stored fields (non-secret values + decrypted secrets) of a connected integration, or null.
 * Used by the task-tracker reader (electron/trackers.ts). Never send the result to a window.
 */
export function integrationCredentials(id: string): Record<string, string> | null {
  if (!BY_ID.has(id)) return null;
  const st = readState()[id];
  if (!st || !getSettings()[secretKey(id)]) return null;
  return fullValues(id, st);
}

/**
 * Add MCP servers for connected + enabled integrations to a Code-mode run's mcpServers map (keys "fc-<id>").
 * Never overwrites a user plugin with the same key. Secrets only go into these entries' headers/env.
 */
export function addIntegrationMcpServers(servers: Record<string, unknown>): void {
  const state = readState();
  for (const d of CATALOG) {
    const st = state[d.id];
    if (!st || st.enabled === false || !d.mcp) continue;
    const v = fullValues(d.id, st);
    if (!v) continue;
    let entry: McpServer | null;
    try {
      entry = d.mcp(v);
    } catch {
      entry = null;
    }
    if (!entry) continue;
    let key = `fc-${d.id}`;
    for (let n = 2; key in servers; n++) key = `fc-${d.id}-${n}`;
    servers[key] = entry;
  }
}
