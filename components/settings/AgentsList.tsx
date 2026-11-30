"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { AgentInfo, ProviderStatus } from "@/shared/types";
import { Icon } from "@/components/Icon";
import { Switch } from "@/components/ui/switch";
import { getApi } from "@/lib/transport";
import { cn } from "@/lib/utils";
import { IconBtn, List, Section, SettingsLink } from "@/components/settings-ui";
import { AgentIcon } from "./agent-icons";
import { IconTile, SettingsBadge } from "./badge";

/** Without `agentsStatus` (e.g. a paired phone) the CLI providers stand in for the agent list. */
function fromProviders(ps: ProviderStatus[]): AgentInfo[] {
  return ps
    .filter((p) => p.kind !== "api")
    .map((p) => ({ id: p.id, name: p.name, installed: p.installed, version: p.version, path: p.path, chat: true, terminal: true, usable: p.id === "claude" || p.id === "gemini" }));
}

/** Detected agent CLIs plus the sign-in state of the ones Firecave can run. */
export function useAgents() {
  const [agents, setAgents] = useState<AgentInfo[] | null>(null);
  const [providers, setProviders] = useState<ProviderStatus[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (refresh: boolean) => {
    const api = getApi();
    if (!api) {
      setAgents([]);
      return;
    }
    setLoading(true);
    try {
      const ps = api.providersStatus().catch(() => [] as ProviderStatus[]);
      const list = api.agentsStatus ? await api.agentsStatus(refresh).catch(() => null) : null;
      const p = await ps;
      setProviders(p);
      setAgents(list ?? fromProviders(p));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(false);
  }, [load]);

  return { agents, providers, loading, refresh: () => load(true) };
}

/** Search field + refresh button for the page header. */
export function AgentsToolbar({ query, onQuery, loading, onRefresh }: { query: string; onQuery: (q: string) => void; loading: boolean; onRefresh: () => void }) {
  return (
    <div className="flex items-center gap-2">
      <div className="flex h-8 min-w-0 flex-1 items-center rounded-[6px] bg-background text-[13px] shadow-btn focus-within:shadow-[0_0_0_1px_var(--ring)] max-md:h-10 max-md:rounded-[8px]">
        <span className="flex shrink-0 items-center pl-2.5 pr-0.5 text-faint">
          <Icon name="magnifying-glass" />
        </span>
        <input
          type="search"
          value={query}
          spellCheck={false}
          autoComplete="off"
          aria-label="Search agents"
          placeholder="Search agents..."
          onChange={(e) => onQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape" && query) {
              e.stopPropagation();
              onQuery("");
            }
          }}
          className="touch-input h-full min-w-0 flex-1 bg-transparent px-1.5 text-foreground outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
        />
      </div>
      <IconBtn label="Refresh agents" onClick={onRefresh} disabled={loading} className="size-8 max-md:size-10">
        <Icon name="refresh" className={cn(loading && "animate-spin")} />
      </IconBtn>
    </div>
  );
}

/** Chat / terminal icons; dropped on very narrow phones to leave room for the name and switch. */
function Capabilities({ a }: { a: AgentInfo }) {
  return (
    <span className="flex items-center gap-1.5 text-faint max-[420px]:hidden">
      <span title={a.chat ? "Chat" : undefined} className={cn("flex", !a.chat && "invisible")}>
        <Icon name="comment" size={14} />
      </span>
      <span title={a.terminal ? "Terminal" : undefined} className={cn("flex", !a.terminal && "invisible")}>
        <Icon name="terminal" size={14} />
      </span>
    </span>
  );
}

const rowCls = "-mx-2 flex min-h-12 flex-wrap items-center gap-3 rounded-md px-2 py-2.5 transition-colors hover:bg-accent";

function InstalledRow({ a, on, loggedIn, onToggle }: { a: AgentInfo; on: boolean; loggedIn?: boolean; onToggle: (on: boolean) => void }) {
  const always = a.id === "claude";
  return (
    <div className={rowCls} title={a.path}>
      <IconTile>
        <AgentIcon id={a.id} name={a.name} />
      </IconTile>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex min-w-0 items-center gap-2">
          <span className="min-w-0 truncate text-[14px] leading-none font-medium text-foreground">{a.name}</span>
          <SettingsBadge tone={a.usable ? "accent" : "neutral"}>{a.usable ? "Chat + terminal" : "Terminal"}</SettingsBadge>
          {loggedIn === false && <SettingsBadge tone="warning">Sign in needed</SettingsBadge>}
        </span>
        {(a.version || a.path) && (
          <span className="min-w-0 truncate font-mono text-[11px] leading-4 text-muted-foreground">
            {[a.version && `v${a.version}`, a.path].filter(Boolean).join(" · ")}
          </span>
        )}
      </span>
      <span className="ml-auto flex shrink-0 items-center gap-3">
        {a.usable ? (
          <>
            <span title={always ? "Claude Code is always on" : "Show in the composer's model menu"} className="flex">
              <Switch aria-label={`Show ${a.name} in the model menu`} checked={always || on} disabled={always} onCheckedChange={(v) => onToggle(v)} />
            </span>
          </>
        ) : (
          <span className="text-[12px] text-muted-foreground" title="Opens in a terminal tab in your project">
            Runs in a terminal
          </span>
        )}
        <Capabilities a={a} />
      </span>
    </div>
  );
}

function MissingRow({ a }: { a: AgentInfo }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const copy = async () => {
    if (!a.install) return;
    try {
      await navigator.clipboard.writeText(a.install);
      setCopied(true);
      clearTimeout(timer.current);
      timer.current = setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable */
    }
  };

  return (
    <div className="-mx-2 rounded-md px-2 transition-colors hover:bg-accent/60">
      <button type="button" aria-expanded={open} onClick={() => setOpen((o) => !o)} className="group/row flex min-h-11 w-full items-center gap-3 py-2 text-left outline-none">
        <IconTile dim>
          <AgentIcon id={a.id} name={a.name} />
        </IconTile>
        <span className="truncate text-[13px] text-muted-foreground group-hover/row:text-foreground group-focus-visible/row:text-foreground">{a.name}</span>
        <span className="ml-auto flex shrink-0 items-center gap-3">
          <Icon
            name="chevron-down"
            size={14}
            className={cn("text-faint opacity-0 transition group-hover/row:opacity-100 group-focus-visible/row:opacity-100 [@media(hover:none)]:opacity-100", open && "rotate-180 opacity-100")}
          />
          <Capabilities a={a} />
        </span>
      </button>
      {open && (
        <div className="flex flex-col gap-2 pb-3 pl-10">
          {a.install ? (
            <div className="flex items-center gap-1 rounded-[6px] bg-layer-2 py-1 pl-2.5 pr-1 shadow-[inset_0_0_0_0.5px_var(--border)]">
              <code className="min-w-0 flex-1 overflow-x-auto whitespace-nowrap font-mono text-[12px] leading-5 text-foreground">{a.install}</code>
              <IconBtn label={copied ? "Copied" : "Copy install command"} onClick={copy} className="size-6">
                <Icon name={copied ? "check" : "copy"} size={14} />
              </IconBtn>
            </div>
          ) : (
            <span className="text-[12px] text-muted-foreground">See the install guide for this platform.</span>
          )}
          {a.homepage && (
            <span className="text-[12px]">
              <SettingsLink href={a.homepage}>Install guide ↗</SettingsLink>
            </span>
          )}
        </div>
      )}
    </div>
  );
}

function Group({ title, children, searchId }: { title: string; children: React.ReactNode; searchId?: string }) {
  return (
    <Section title={title} searchId={searchId}>
      <List variant="catalog">{children}</List>
    </Section>
  );
}

const byName = (x: AgentInfo, y: AgentInfo) => x.name.localeCompare(y.name);

/** opencode-style agent list: Installed / Recommended / Not installed. */
export function AgentsList({
  agents,
  providers,
  query,
  enabled,
  onToggle,
  custom,
}: {
  agents: AgentInfo[] | null;
  providers: ProviderStatus[];
  query: string;
  enabled: Set<string>;
  onToggle: (id: string, on: boolean) => void;
  /** The "Custom" group (API providers), placed right after Installed */
  custom?: React.ReactNode;
}) {
  if (agents === null)
    return (
      <>
        <Group title="Installed" searchId="cli-providers">
          <div className="flex min-h-11 items-center text-[13px] text-muted-foreground">Looking for installed agents…</div>
        </Group>
        {custom}
      </>
    );

  const q = query.trim().toLowerCase();
  const shown = agents.filter((a) => !q || a.name.toLowerCase().includes(q) || a.id.includes(q));
  // Firecave-runnable agents first, then alphabetical.
  const installed = shown.filter((a) => a.installed).sort((x, y) => Number(y.usable) - Number(x.usable) || byName(x, y));
  const recommended = shown.filter((a) => !a.installed && a.recommended).sort(byName);
  const missing = shown.filter((a) => !a.installed && !a.recommended).sort(byName);
  const loggedIn = (id: string) => providers.find((p) => p.id === id)?.loggedIn;

  if (shown.length === 0)
    return (
      <>
        <Group title="Agents" searchId="cli-providers">
          <div className="flex min-h-11 items-center text-[13px] text-muted-foreground">No agents match &ldquo;{query.trim()}&rdquo;</div>
        </Group>
        {custom}
      </>
    );

  return (
    <>
      {installed.length > 0 && (
        <Group title={`Installed (${installed.length})`} searchId="cli-providers">
          {installed.map((a) => (
            <InstalledRow key={a.id} a={a} on={enabled.has(a.id)} loggedIn={loggedIn(a.id)} onToggle={(on) => onToggle(a.id, on)} />
          ))}
        </Group>
      )}
      {custom}
      {recommended.length > 0 && (
        <Group title={`Recommended (${recommended.length})`} searchId="agents-recommended">
          {recommended.map((a) => (
            <MissingRow key={a.id} a={a} />
          ))}
        </Group>
      )}
      {missing.length > 0 && (
        <Group title={`Not installed (${missing.length})`} searchId="agents-not-installed">
          {missing.map((a) => (
            <MissingRow key={a.id} a={a} />
          ))}
        </Group>
      )}
    </>
  );
}
