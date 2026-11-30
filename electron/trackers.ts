import type { TrackerId, TrackerIssue, TrackerIssueUpdate, TrackerProject, TrackerQuery, TrackerStatus, TrackerTransition } from "../shared/types";
import { integrationCredentials, listIntegrations } from "./integrations";

/*
 * Task trackers: issue lists from Jira (REST v3), Linear (GraphQL) and GitHub (REST search), plus Jira status / due-date
 * edits and the Jira project list, using the
 * credentials of the connected Firecave integrations. Runs in the main process only; secrets never reach a window.
 *
 * Design ported from Orca (https://github.com/stablyai/orca, MIT, Copyright (c) 2026 Lovecast Inc.): Jira preset JQL
 * with a resolution fallback for older Jira, ADF → markdown conversion, normalized issue shape.
 */

const TIMEOUT_MS = 15_000;
const BODY_MAX = 20_000;
const LIST_LIMIT = 100;
const UA = "Firecave";

const NAMES: Record<TrackerId, string> = { jira: "Jira", linear: "Linear", github: "GitHub" };

class TrackerError extends Error {}

function creds(t: TrackerId): Record<string, string> {
  const c = integrationCredentials(t);
  if (!c) throw new TrackerError(`Connect ${NAMES[t]} in Settings → Integrations`);
  return c;
}

async function request(t: TrackerId, url: string, init: { method?: string; headers: Record<string, string>; body?: unknown }): Promise<any> {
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
    const n = e instanceof Error ? e.name : "";
    if (n === "TimeoutError" || n === "AbortError") throw new TrackerError(`${NAMES[t]} did not answer within 15 seconds`);
    throw new TrackerError(`Could not reach ${NAMES[t]}. Check your connection`);
  }
  if (res.status === 401) throw new TrackerError(`${NAMES[t]} rejected the saved token. Reconnect it in Settings → Integrations`);
  if (res.status === 403) throw new TrackerError(`${NAMES[t]} refused access. Check the token's permissions`);
  if (res.status === 404) throw new TrackerError(`${NAMES[t]} answered "not found"`);
  if (res.status === 429) throw new TrackerError(`${NAMES[t]} is rate limiting requests. Try again in a minute`);
  if (res.status >= 300 && res.status < 400) throw new TrackerError(`${NAMES[t]} redirected the request. Check the site address`);
  let j: any = null;
  let text = "";
  try {
    text = await res.text();
  } catch {
    if (res.ok) throw new TrackerError(`${NAMES[t]} sent an unexpected reply`);
  }
  // Edits (PUT / POST transitions) answer 204 with no body: that's success.
  if (text.trim()) {
    try {
      j = JSON.parse(text);
    } catch {
      if (res.ok) throw new TrackerError(`${NAMES[t]} sent an unexpected reply`);
    }
  }
  if (!res.ok) {
    // Jira returns { errorMessages: [...] } for bad JQL; that text is safe to show (no secrets in it).
    // Field validation errors (edits) come as { errors: { field: "text" } }.
    const fieldErr = j?.errors && typeof j.errors === "object" ? Object.values(j.errors).find((v) => typeof v === "string") : undefined;
    const msg =
      Array.isArray(j?.errorMessages) && typeof j.errorMessages[0] === "string"
        ? j.errorMessages[0]
        : typeof fieldErr === "string"
          ? fieldErr
          : typeof j?.message === "string"
            ? j.message
            : "";
    throw new TrackerError(`${NAMES[t]} returned an error (${res.status})${msg ? `: ${String(msg).slice(0, 200)}` : ""}`);
  }
  return j;
}

const clip = (s: string) => (s.length > BODY_MAX ? `${s.slice(0, BODY_MAX)}\n\n…(truncated)` : s);
const time = (s: unknown) => {
  const n = typeof s === "string" ? Date.parse(s) : NaN;
  return Number.isFinite(n) ? n : 0;
};

// ---------- Jira ----------

type Adf = { type?: string; text?: string; attrs?: Record<string, any>; marks?: { type: string; attrs?: Record<string, any> }[]; content?: Adf[] };

function adfInline(nodes: Adf[] | undefined): string {
  let out = "";
  for (const n of nodes ?? []) {
    if (n.type === "text") {
      let t = n.text ?? "";
      for (const m of n.marks ?? []) {
        if (m.type === "strong") t = `**${t}**`;
        else if (m.type === "em") t = `*${t}*`;
        else if (m.type === "code") t = `\`${t}\``;
        else if (m.type === "strike") t = `~~${t}~~`;
        else if (m.type === "link" && typeof m.attrs?.href === "string" && /^https?:\/\//i.test(m.attrs.href)) t = `[${t}](${m.attrs.href})`;
      }
      out += t;
    } else if (n.type === "hardBreak") out += "\n";
    else if (n.type === "mention") out += String(n.attrs?.text ?? "@someone");
    else if (n.type === "emoji") out += String(n.attrs?.text ?? n.attrs?.shortName ?? "");
    else if (n.type === "inlineCard" || n.type === "blockCard") out += String(n.attrs?.url ?? "");
    else if (n.type === "date") out += n.attrs?.timestamp ? new Date(Number(n.attrs.timestamp)).toISOString().slice(0, 10) : "";
    else if (n.type === "status") out += `[${String(n.attrs?.text ?? "")}]`;
    else if (n.type === "mediaInline" || n.type === "media") out += `*[${String(n.attrs?.alt ?? n.attrs?.name ?? "attachment")}]*`;
    else if (n.content) out += adfInline(n.content);
  }
  return out;
}

function adfBlock(n: Adf, depth = 0): string {
  const kids = n.content ?? [];
  switch (n.type) {
    case "paragraph":
      return adfInline(kids);
    case "heading":
      return `${"#".repeat(Math.min(Math.max(Number(n.attrs?.level) || 1, 1), 6))} ${adfInline(kids)}`;
    case "bulletList":
    case "orderedList": {
      const start = Number(n.attrs?.order) || 1;
      return kids
        .map((li, i) => {
          const prefix = n.type === "bulletList" ? "- " : `${start + i}. `;
          const inner = (li.content ?? []).map((b) => adfBlock(b, depth + 1)).filter(Boolean).join("\n");
          const pad = " ".repeat(prefix.length);
          return prefix + inner.split("\n").join(`\n${pad}`);
        })
        .join("\n");
    }
    case "taskList":
      return kids.map((ti) => `- [${ti.attrs?.state === "DONE" ? "x" : " "}] ${adfInline(ti.content)}`).join("\n");
    case "codeBlock":
      return `\`\`\`${String(n.attrs?.language ?? "")}\n${kids.map((k) => k.text ?? "").join("")}\n\`\`\``;
    case "blockquote":
      return kids
        .map((b) => adfBlock(b, depth))
        .join("\n\n")
        .split("\n")
        .map((l) => `> ${l}`)
        .join("\n");
    case "rule":
      return "---";
    case "panel":
      return kids
        .map((b) => adfBlock(b, depth))
        .join("\n\n")
        .split("\n")
        .map((l) => `> ${l}`)
        .join("\n");
    case "table": {
      const rows = kids.map((r) => (r.content ?? []).map((c) => (c.content ?? []).map((b) => adfBlock(b, depth)).join(" ").replace(/\|/g, "\\|").replace(/\n+/g, " ")));
      if (!rows.length) return "";
      const w = Math.max(...rows.map((r) => r.length));
      const line = (r: string[]) => `| ${Array.from({ length: w }, (_, i) => r[i] ?? "").join(" | ")} |`;
      return [line(rows[0]), `| ${Array(w).fill("---").join(" | ")} |`, ...rows.slice(1).map(line)].join("\n");
    }
    case "mediaSingle":
    case "mediaGroup":
      return adfInline(kids);
    case "expand":
    case "nestedExpand":
      return [n.attrs?.title ? `**${n.attrs.title}**` : "", ...kids.map((b) => adfBlock(b, depth))].filter(Boolean).join("\n\n");
    default:
      return kids.length ? kids.map((b) => adfBlock(b, depth)).filter(Boolean).join("\n\n") : adfInline([n]);
  }
}

/** Atlassian Document Format → markdown (good enough to read and to hand to an agent). */
export function adfToMarkdown(doc: unknown): string {
  if (typeof doc === "string") return doc;
  if (!doc || typeof doc !== "object") return "";
  const d = doc as Adf;
  return (d.content ?? [])
    .map((b) => adfBlock(b))
    .filter((s) => s.trim())
    .join("\n\n")
    .trim();
}

const jqlString = (s: string) => `"${s.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

function jiraStateKind(cat: unknown): TrackerIssue["stateKind"] {
  return cat === "done" ? "done" : cat === "indeterminate" ? "progress" : cat === "new" ? "todo" : "other";
}

const httpsUrl = (u: unknown): string | undefined => (typeof u === "string" && /^https:\/\//i.test(u) ? u : undefined);
const isoDay = (d: unknown): string | undefined => (typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : undefined);

function mapJira(site: string, i: any, withBody: boolean): TrackerIssue {
  const f = i?.fields ?? {};
  return {
    tracker: "jira",
    id: String(i.key),
    key: String(i.key),
    title: String(f.summary ?? "(no title)"),
    url: `https://${site}/browse/${encodeURIComponent(String(i.key))}`,
    state: String(f.status?.name ?? ""),
    stateKind: jiraStateKind(f.status?.statusCategory?.key),
    assignee: f.assignee?.displayName ?? undefined,
    assigneeAvatar: httpsUrl(f.assignee?.avatarUrls?.["24x24"]),
    updatedAt: time(f.updated),
    createdAt: time(f.created) || undefined,
    priority: f.priority?.name ?? undefined,
    labels: Array.isArray(f.labels) ? f.labels.map(String).slice(0, 10) : undefined,
    container: f.project?.name ?? undefined,
    type: f.issuetype?.name ? String(f.issuetype.name) : undefined,
    typeIcon: httpsUrl(f.issuetype?.iconUrl),
    dueDate: isoDay(f.duedate),
    reporter: f.reporter?.displayName ?? undefined,
    body: withBody ? clip(adfToMarkdown(f.description)) : undefined,
  };
}

const JIRA_FIELDS = ["summary", "status", "assignee", "updated", "priority", "labels", "project", "issuetype", "duedate", "created", "reporter"];
const JIRA_KEY = /^[A-Z][A-Z0-9_]+-\d+$/i;

function jiraAuth(c: Record<string, string>) {
  return { authorization: `Basic ${Buffer.from(`${c.email}:${c.token}`).toString("base64")}` };
}

const JIRA_ORDER: Record<NonNullable<TrackerQuery["sort"]>, string> = {
  updated: "updated DESC",
  created: "created DESC",
  priority: "priority DESC, updated DESC",
  duedate: "duedate ASC, updated DESC",
};

export function buildJiraJql(q: TrackerQuery, statusField: "statusCategory" | "resolution" = "statusCategory"): string {
  const clauses: string[] = [];
  if (q.assignedToMe !== false) clauses.push("assignee = currentUser()");
  if (!q.includeDone) clauses.push(statusField === "resolution" ? "resolution = Unresolved" : "statusCategory != Done");
  if (q.project) clauses.push(`project = ${jqlString(q.project)}`);
  const text = q.query?.trim();
  if (text) {
    // An issue key searches for that issue directly; anything else is a text search.
    if (JIRA_KEY.test(text)) clauses.push(`(key = ${jqlString(text.toUpperCase())} OR text ~ ${jqlString(text)})`);
    else clauses.push(`text ~ ${jqlString(text)}`);
  }
  // The search API rejects an unbounded query, so keep one clause when every filter is off.
  return `${clauses.length ? clauses.join(" AND ") : "created IS NOT EMPTY"} ORDER BY ${JIRA_ORDER[q.sort ?? "updated"] ?? JIRA_ORDER.updated}`;
}

// Jira-hosted images (issue type icons, project / user avatars on the site) need the auth header, which the window
// must never see: fetch them here and hand back small data: URLs. Cached for the life of the process.
const IMAGE_MAX = 30_000;
const images = new Map<string, Promise<string | undefined>>();

async function fetchImage(url: string, headers: Record<string, string>, hops = 0): Promise<string | undefined> {
  const res = await fetch(url, { headers: { "user-agent": UA, ...headers }, redirect: "manual", signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (res.status >= 300 && res.status < 400) {
    // Follow a CDN redirect, without credentials.
    const loc = res.headers.get("location");
    const next = loc ? new URL(loc, url).toString() : "";
    return hops < 2 && /^https:\/\//i.test(next) ? fetchImage(next, {}, hops + 1) : undefined;
  }
  if (!res.ok) return undefined;
  const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!/^image\/(png|jpeg|gif|webp|svg\+xml)$/.test(type)) return undefined;
  if (Number(res.headers.get("content-length") ?? 0) > IMAGE_MAX) return undefined;
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > IMAGE_MAX) return undefined;
  return `data:${type};base64,${buf.toString("base64")}`;
}

/** Fetch an image once (with Jira auth only when it is on the Jira site) and cache its data: URL. */
function cachedImage(c: Record<string, string>, url: string): Promise<string | undefined> {
  let p = images.get(url);
  if (!p) {
    let onSite = false;
    try {
      onSite = new URL(url).host.toLowerCase() === String(c.site).toLowerCase();
    } catch {
      return Promise.resolve(undefined);
    }
    if (images.size > 500) images.clear();
    p = fetchImage(url, onSite ? jiraAuth(c) : {}).catch(() => undefined);
    images.set(url, p);
  }
  return p;
}

/** Image URL → data: URL when it lives on the Jira site (auth needed); other https URLs (public avatars) pass through. */
function jiraImage(c: Record<string, string>, url: string | undefined): Promise<string | undefined> {
  if (!url) return Promise.resolve(undefined);
  let host = "";
  try {
    host = new URL(url).host.toLowerCase();
  } catch {
    return Promise.resolve(undefined);
  }
  return host === String(c.site).toLowerCase() ? cachedImage(c, url) : Promise.resolve(url);
}

async function withJiraImages(c: Record<string, string>, list: TrackerIssue[]): Promise<TrackerIssue[]> {
  return Promise.all(
    list.map(async (i) => {
      const [typeIcon, assigneeAvatar] = await Promise.all([jiraImage(c, i.typeIcon), jiraImage(c, i.assigneeAvatar)]);
      return { ...i, typeIcon, assigneeAvatar };
    }),
  );
}

async function jiraList(q: TrackerQuery): Promise<TrackerIssue[]> {
  const c = creds("jira");
  const search = async (jql: string) =>
    request("jira", `https://${c.site}/rest/api/3/search/jql`, { method: "POST", headers: jiraAuth(c), body: { jql, maxResults: LIST_LIMIT, fields: JIRA_FIELDS } });
  let j: any;
  try {
    j = await search(buildJiraJql(q));
  } catch (e) {
    // Older Jira has no statusCategory in JQL: retry with the resolution rule (as Orca does).
    if (!(e instanceof Error) || !e.message.includes("statusCategory")) throw e;
    j = await search(buildJiraJql(q, "resolution"));
  }
  return withJiraImages(c, (Array.isArray(j?.issues) ? j.issues : []).map((i: any) => mapJira(c.site, i, false)));
}

async function jiraGet(id: string): Promise<TrackerIssue> {
  if (!JIRA_KEY.test(id)) throw new TrackerError("Invalid Jira issue key");
  const c = creds("jira");
  const j = await request("jira", `https://${c.site}/rest/api/3/issue/${encodeURIComponent(id)}?fields=${[...JIRA_FIELDS, "description"].join(",")}`, { headers: jiraAuth(c) });
  return (await withJiraImages(c, [mapJira(c.site, j, true)]))[0];
}

async function jiraTransitions(key: string): Promise<TrackerTransition[]> {
  const c = creds("jira");
  const j = await request("jira", `https://${c.site}/rest/api/3/issue/${encodeURIComponent(key)}/transitions`, { headers: jiraAuth(c) });
  return (Array.isArray(j?.transitions) ? j.transitions : [])
    .filter((t: any) => t && /^\d{1,10}$/.test(String(t.id)))
    .map((t: any) => ({
      id: String(t.id),
      name: String(t.name ?? t.to?.name ?? ""),
      to: String(t.to?.name ?? t.name ?? ""),
      toKind: jiraStateKind(t.to?.statusCategory?.key) ?? "other",
    }));
}

async function jiraTransition(key: string, transitionId: string): Promise<TrackerIssue> {
  const c = creds("jira");
  await request("jira", `https://${c.site}/rest/api/3/issue/${encodeURIComponent(key)}/transitions`, {
    method: "POST",
    headers: jiraAuth(c),
    body: { transition: { id: transitionId } },
  });
  return jiraGet(key);
}

async function jiraUpdate(key: string, fields: TrackerIssueUpdate): Promise<TrackerIssue> {
  const c = creds("jira");
  const body: Record<string, unknown> = {};
  if (fields.dueDate !== undefined) body.duedate = fields.dueDate;
  if (Object.keys(body).length) await request("jira", `https://${c.site}/rest/api/3/issue/${encodeURIComponent(key)}`, { method: "PUT", headers: jiraAuth(c), body: { fields: body } });
  return jiraGet(key);
}

const PROJECTS_TTL = 5 * 60_000;
let projectsCache: { site: string; at: number; list: TrackerProject[] } | null = null;

async function jiraProjects(refresh: boolean): Promise<TrackerProject[]> {
  const c = creds("jira");
  if (!refresh && projectsCache && projectsCache.site === c.site && Date.now() - projectsCache.at < PROJECTS_TTL) return projectsCache.list;
  const h = jiraAuth(c);
  const [recent, all] = await Promise.all([
    // "Recent" is a nicety: a failure there should not hide the full list.
    request("jira", `https://${c.site}/rest/api/3/project/recent?maxResults=20`, { headers: h }).catch(() => []),
    request("jira", `https://${c.site}/rest/api/3/project/search?maxResults=100&orderBy=name`, { headers: h }),
  ]);
  const seen = new Set<string>();
  const raw: { p: any; recent: boolean }[] = [];
  const add = (p: any, isRecent: boolean) => {
    const key = typeof p?.key === "string" ? p.key : "";
    if (!/^[\w-]{1,64}$/.test(key) || seen.has(key)) return;
    seen.add(key);
    raw.push({ p, recent: isRecent });
  };
  for (const p of Array.isArray(recent) ? recent : []) add(p, true);
  for (const p of Array.isArray(all?.values) ? all.values : []) add(p, false);
  const list = await Promise.all(
    raw.map(async ({ p, recent: r }): Promise<TrackerProject> => {
      const url = httpsUrl(p.avatarUrls?.["24x24"]);
      // Project avatars always come back as data: URLs, whichever host serves them.
      const avatar = url ? await cachedImage(c, url) : undefined;
      return { key: String(p.key), name: String(p.name ?? p.key), avatar: avatar?.startsWith("data:") ? avatar : undefined, recent: r || undefined };
    }),
  );
  projectsCache = { site: c.site, at: Date.now(), list };
  return list;
}

// ---------- Linear ----------

async function linearGql(query: string, variables: Record<string, unknown>): Promise<any> {
  const c = creds("linear");
  const j = await request("linear", "https://api.linear.app/graphql", { method: "POST", headers: { authorization: c.token }, body: { query, variables } });
  if (Array.isArray(j?.errors) && j.errors.length) {
    const msg = String(j.errors[0]?.message ?? "");
    if (/auth|token|unauthor/i.test(msg)) throw new TrackerError("Linear rejected the saved API key. Reconnect it in Settings → Integrations");
    throw new TrackerError(`Linear returned an error: ${msg.slice(0, 200)}`);
  }
  return j?.data;
}

const LINEAR_FIELDS = `id identifier title url updatedAt priorityLabel state { name type } assignee { name displayName } team { name key } labels(first: 10) { nodes { name } }`;

function linearKind(type: unknown): TrackerIssue["stateKind"] {
  return type === "completed" || type === "canceled" ? "done" : type === "started" ? "progress" : type === "unstarted" || type === "backlog" || type === "triage" ? "todo" : "other";
}

function mapLinear(n: any, withBody: boolean): TrackerIssue {
  return {
    tracker: "linear",
    id: String(n.id),
    key: String(n.identifier ?? n.id),
    title: String(n.title ?? "(no title)"),
    url: String(n.url ?? ""),
    state: String(n.state?.name ?? ""),
    stateKind: linearKind(n.state?.type),
    assignee: n.assignee?.displayName || n.assignee?.name || undefined,
    updatedAt: time(n.updatedAt),
    priority: n.priorityLabel && n.priorityLabel !== "No priority" ? String(n.priorityLabel) : undefined,
    labels: Array.isArray(n.labels?.nodes) ? n.labels.nodes.map((l: any) => String(l.name)) : undefined,
    container: n.team?.name ?? undefined,
    body: withBody ? clip(String(n.description ?? "")) : undefined,
  };
}

async function linearList(q: TrackerQuery): Promise<TrackerIssue[]> {
  const filter: Record<string, unknown> = { state: { type: { nin: ["completed", "canceled"] } } };
  if (q.assignedToMe !== false) filter.assignee = { isMe: { eq: true } };
  if (q.project) filter.team = { key: { eqIgnoreCase: q.project } };
  const text = q.query?.trim();
  if (text) filter.or = [{ title: { containsIgnoreCase: text } }, { description: { containsIgnoreCase: text } }];
  const d = await linearGql(`query($filter: IssueFilter, $first: Int) { issues(filter: $filter, first: $first, orderBy: updatedAt) { nodes { ${LINEAR_FIELDS} } } }`, {
    filter,
    first: LIST_LIMIT,
  });
  return (d?.issues?.nodes ?? []).map((n: any) => mapLinear(n, false));
}

async function linearGet(id: string): Promise<TrackerIssue> {
  if (!/^[\w-]{1,64}$/.test(id)) throw new TrackerError("Invalid Linear issue id");
  const d = await linearGql(`query($id: String!) { issue(id: $id) { ${LINEAR_FIELDS} description } }`, { id });
  if (!d?.issue) throw new TrackerError("Linear issue not found");
  return mapLinear(d.issue, true);
}

// ---------- GitHub ----------

function ghHeaders() {
  const c = creds("github");
  return { authorization: `Bearer ${c.token}`, "x-github-api-version": "2022-11-28", accept: "application/vnd.github+json" };
}

function mapGithub(i: any, withBody: boolean): TrackerIssue {
  // repository_url: https://api.github.com/repos/<owner>/<repo>
  const repo = String(i.repository_url ?? "").replace(/^https:\/\/api\.github\.com\/repos\//, "");
  const pr = !!i.pull_request;
  return {
    tracker: "github",
    id: `${repo}#${i.number}`,
    key: `${repo.split("/").pop()}#${i.number}`,
    title: String(i.title ?? "(no title)"),
    url: String(i.html_url ?? ""),
    state: pr ? (i.state === "open" ? "Open PR" : "Closed PR") : i.state === "open" ? "Open" : "Closed",
    stateKind: i.state === "open" ? "todo" : "done",
    assignee: i.assignee?.login ?? undefined,
    updatedAt: time(i.updated_at),
    labels: Array.isArray(i.labels) ? i.labels.map((l: any) => String(l?.name ?? l)).slice(0, 10) : undefined,
    container: repo || undefined,
    body: withBody ? clip(String(i.body ?? "")) : undefined,
  };
}

export function buildGithubQuery(q: TrackerQuery): string {
  const parts = ["is:open", "is:issue", "archived:false"];
  if (q.assignedToMe !== false) parts.push("assignee:@me");
  if (q.project) parts.push(`repo:${q.project}`);
  // Without a repo or assignee GitHub would search everything: fall back to issues involving the user.
  if (q.assignedToMe === false && !q.project) parts.push("involves:@me");
  const text = q.query?.trim().replace(/[\r\n]+/g, " ");
  if (text) parts.push(text);
  return parts.join(" ");
}

async function githubList(q: TrackerQuery): Promise<TrackerIssue[]> {
  const url = `https://api.github.com/search/issues?q=${encodeURIComponent(buildGithubQuery(q))}&sort=updated&order=desc&per_page=${LIST_LIMIT}`;
  const j = await request("github", url, { headers: ghHeaders() });
  return (Array.isArray(j?.items) ? j.items : []).map((i: any) => mapGithub(i, false));
}

async function githubGet(id: string): Promise<TrackerIssue> {
  const m = /^([\w.-]+\/[\w.-]+)#(\d+)$/.exec(id);
  if (!m) throw new TrackerError("Invalid GitHub issue id");
  const j = await request("github", `https://api.github.com/repos/${m[1]}/issues/${m[2]}`, { headers: ghHeaders() });
  return mapGithub({ ...j, repository_url: `https://api.github.com/repos/${m[1]}` }, true);
}

// ---------- public API ----------

const TRACKERS: TrackerId[] = ["jira", "linear", "github"];

export function trackersStatus(): TrackerStatus[] {
  const list = listIntegrations();
  return TRACKERS.map((id) => {
    const i = list.find((x) => x.id === id);
    return { id, name: NAMES[id], connected: !!i?.connected, account: i?.account };
  });
}

function cleanQuery(raw: unknown): TrackerQuery {
  const o = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  if (typeof o.tracker !== "string" || !TRACKERS.includes(o.tracker as TrackerId)) throw new Error("Unknown tracker");
  const query = typeof o.query === "string" ? o.query.slice(0, 200) : undefined;
  // eslint-disable-next-line no-control-regex
  if (query && /[\u0000-\u0008\u000b-\u001f]/.test(query)) throw new Error("Invalid search text");
  let project: string | undefined;
  if (typeof o.project === "string" && o.project.trim()) {
    project = o.project.trim();
    const ok = o.tracker === "github" ? /^[\w.-]+\/[\w.-]+$/.test(project) : /^[\w-]{1,64}$/.test(project);
    if (!ok) throw new Error(o.tracker === "github" ? "Repository: owner/name" : "Invalid project key");
  }
  const sort = o.sort === "created" || o.sort === "priority" || o.sort === "duedate" ? o.sort : o.sort === undefined || o.sort === "updated" ? "updated" : null;
  if (!sort) throw new Error("Unknown sort order");
  return { tracker: o.tracker as TrackerId, query, project, assignedToMe: o.assignedToMe !== false, includeDone: o.includeDone === true, sort };
}

/** Only our own messages reach the window; anything unexpected becomes a generic message. */
async function friendly<T>(t: string, fn: () => Promise<T>, what = "load issues from"): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof TrackerError) throw new Error(e.message);
    throw new Error(`Could not ${what} ${NAMES[t as TrackerId] ?? "the tracker"}`);
  }
}

function jiraOnly(tracker: unknown, key: unknown): string {
  if (typeof tracker !== "string" || !TRACKERS.includes(tracker as TrackerId)) throw new Error("Unknown tracker");
  if (tracker !== "jira") throw new Error("Editing is only available for Jira");
  if (typeof key !== "string" || key.length > 64 || !JIRA_KEY.test(key)) throw new Error("Invalid Jira issue key");
  return key.toUpperCase();
}

export async function listProjects(tracker: unknown, refresh = false): Promise<TrackerProject[]> {
  if (typeof tracker !== "string" || !TRACKERS.includes(tracker as TrackerId)) throw new Error("Unknown tracker");
  if (tracker !== "jira") return [];
  return friendly(tracker, () => jiraProjects(refresh), "load projects from");
}

export async function issueTransitions(tracker: unknown, key: unknown): Promise<TrackerTransition[]> {
  const k = jiraOnly(tracker, key);
  return friendly("jira", () => jiraTransitions(k), "load the transitions from");
}

export async function transitionIssue(tracker: unknown, key: unknown, transitionId: unknown): Promise<TrackerIssue> {
  const k = jiraOnly(tracker, key);
  if (typeof transitionId !== "string" || !/^\d{1,10}$/.test(transitionId)) throw new Error("Invalid transition");
  return friendly("jira", () => jiraTransition(k, transitionId), "change the status in");
}

export async function updateIssue(tracker: unknown, key: unknown, fields: unknown): Promise<TrackerIssue> {
  const k = jiraOnly(tracker, key);
  const f = (fields && typeof fields === "object" ? fields : {}) as Record<string, unknown>;
  const clean: TrackerIssueUpdate = {};
  if ("dueDate" in f) {
    if (f.dueDate === null) clean.dueDate = null;
    else if (typeof f.dueDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(f.dueDate) && !Number.isNaN(Date.parse(f.dueDate))) clean.dueDate = f.dueDate;
    else throw new Error("Invalid due date (YYYY-MM-DD)");
  }
  if (!Object.keys(clean).length) throw new Error("Nothing to update");
  return friendly("jira", () => jiraUpdate(k, clean), "update the issue in");
}

export async function listIssues(raw: unknown): Promise<TrackerIssue[]> {
  const q = cleanQuery(raw);
  return friendly(q.tracker, () => (q.tracker === "jira" ? jiraList(q) : q.tracker === "linear" ? linearList(q) : githubList(q)));
}

export function getIssue(tracker: unknown, id: unknown): Promise<TrackerIssue> {
  if (typeof tracker !== "string" || !TRACKERS.includes(tracker as TrackerId)) return Promise.reject(new Error("Unknown tracker"));
  if (typeof id !== "string" || id.length > 200) return Promise.reject(new Error("Invalid issue id"));
  return friendly(tracker, () => (tracker === "jira" ? jiraGet(id) : tracker === "linear" ? linearGet(id) : githubGet(id)));
}
