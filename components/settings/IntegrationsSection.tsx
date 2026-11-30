"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { IntegrationInfo } from "@/shared/types";
import { getApi, isRemote } from "@/lib/transport";
import { cn } from "@/lib/utils";
import { Icon } from "@/components/Icon";
import { Btn, Card, Field, Row, Section, SHEET } from "@/components/settings-ui";
import { Switch } from "@/components/ui/switch";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { IconTile, SettingsBadge } from "./badge";
import { IntegrationLogo } from "./integration-icons";

/*
 * Settings → Extensions → Integrations: services connected to the user's Firecave account (never Claude Code's own
 * connectors). Desktop-only; paired phones get a "managed in the desktop app" note.
 */

const clean = (e: unknown) => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") : String(e));

const TOKEN = [{ key: "token", label: "Access token", secret: true }];

/** Shown until the desktop backend exposes integrationsList: same services, all available, connect disabled. */
const FALLBACK: IntegrationInfo[] = (
  [
    ["github", "GitHub", "Work on GitHub issues and PRs"],
    ["gitlab", "GitLab", "Work on GitLab issues and merge requests"],
    ["jira", "Jira", "Work on Jira issues and sprints"],
  ] as const
).map(([id, name, description]) => ({ id, name, description, connected: false, enabled: false, tools: false, fields: TOKEN }));

const UNAVAILABLE = "Connecting will be available in an upcoming update";

export function IntegrationsSection() {
  const api = getApi();
  const live = !!api?.integrationsList;
  const [list, setList] = useState<IntegrationInfo[] | null>(live ? null : FALLBACK);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [filter, setFilter] = useState("");
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!api?.integrationsList) return;
    try {
      setList(await api.integrationsList());
      setLoadError(null);
    } catch (e) {
      setLoadError(clean(e));
      setList((l) => l ?? FALLBACK);
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const shown = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!list || !q) return list ?? [];
    return list.filter((i) => `${i.name} ${i.description} ${i.account ?? ""}`.toLowerCase().includes(q));
  }, [list, filter]);

  if (!live && isRemote()) {
    return (
      <Card title="Integrations" searchId="integrations">
        <Row title="Managed in the desktop app" description="Integrations can only be connected or changed on the computer running Firecave." />
      </Card>
    );
  }

  const connected = shown.filter((i) => i.connected);
  const available = shown.filter((i) => !i.connected);
  const current = list?.find((i) => i.id === openId) ?? null;

  const search = (
    <div className="relative w-44 max-w-full">
      <Icon name="magnifying-glass" size={14} className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-faint" />
      <Field value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Filter" aria-label="Filter integrations" className="w-full pl-7" />
    </div>
  );

  return (
    <>
      <div data-search-id="integrations" className="-mb-4 flex flex-col gap-1">
        <p className="text-[13px] leading-5 text-muted-foreground">
          Connections belong to Firecave and are shared with every agent as tools. Jira, Linear and GitHub issues also show on the Tasks page.
        </p>
        {loadError && <p className="text-[13px] leading-5 text-destructive">{loadError}</p>}
      </div>

      {list === null ? (
        <Section title="Available">
          <Grid>
            {Array.from({ length: 4 }, (_, i) => (
              <div key={i} className="h-[76px] animate-pulse rounded-xl border border-border-muted bg-layer-1" />
            ))}
          </Grid>
        </Section>
      ) : (
        <>
          {connected.length > 0 && (
            <Section title="Connected" action={search}>
              <Grid>
                {connected.map((i) => (
                  <IntegrationCard key={i.id} item={i} onOpen={() => setOpenId(i.id)} />
                ))}
              </Grid>
            </Section>
          )}
          <Section title="Available" action={connected.length === 0 ? search : undefined}>
            {available.length > 0 ? (
              <Grid>
                {available.map((i) => (
                  <IntegrationCard key={i.id} item={i} disabledReason={live ? undefined : UNAVAILABLE} onOpen={() => setOpenId(i.id)} />
                ))}
              </Grid>
            ) : (
              <p className="text-[13px] leading-5 text-muted-foreground">
                {filter.trim() ? (
                  <>
                    No results for <span className="text-foreground">&quot;{filter.trim()}&quot;</span>
                  </>
                ) : (
                  "Every integration is connected."
                )}
              </p>
            )}
          </Section>
        </>
      )}

      <Dialog open={!!current && live} onOpenChange={(o) => !o && setOpenId(null)}>
        {current && live && (
          <DialogContent className={cn("sm:max-w-[440px]", SHEET)}>
            {current.connected ? (
              <DetailsDialog key={`d-${current.id}`} item={current} onList={setList} onClose={() => setOpenId(null)} />
            ) : (
              <ConnectDialog key={`c-${current.id}`} item={current} onList={setList} onClose={() => setOpenId(null)} />
            )}
          </DialogContent>
        )}
      </Dialog>
    </>
  );
}

function Grid({ children }: { children: React.ReactNode }) {
  // One column on phones (even in landscape), two once the settings column is 600px wide.
  return <div className="grid grid-cols-1 gap-3 @min-[600px]:grid-cols-2 max-md:grid-cols-1!">{children}</div>;
}

function IntegrationCard({ item, onOpen, disabledReason }: { item: IntegrationInfo; onOpen: () => void; disabledReason?: string }) {
  const disabled = !!disabledReason;
  return (
    <button
      type="button"
      onClick={disabled ? undefined : onOpen}
      aria-disabled={disabled || undefined}
      title={disabledReason}
      className={cn(
        "group/card flex min-h-[76px] w-full min-w-0 items-center gap-3 rounded-xl border border-border-muted bg-background px-4 py-3 text-left outline-none transition-colors focus-visible:ring-[3px] focus-visible:ring-ring/50",
        disabled ? "cursor-default opacity-70" : "hover:border-border hover:bg-accent/50",
      )}
    >
      <IconTile className="size-9 rounded-lg">
        <IntegrationLogo id={item.id} name={item.name} />
      </IconTile>
      <span className="flex min-w-0 flex-1 flex-col gap-1">
        <span className="flex min-w-0 items-center gap-2">
          <span className="truncate text-[14px] leading-4 font-medium text-foreground">{item.name}</span>
          {item.connected && <SettingsBadge tone="success">Connected</SettingsBadge>}
        </span>
        <span className="truncate text-[12px] leading-4 text-muted-foreground">{item.connected ? item.account || "Connected" : item.description}</span>
      </span>
      {item.connected ? (
        <ToolsStatus item={item} />
      ) : (
        !disabled && (
          <span className="shrink-0 rounded-md border border-border px-2.5 py-1 text-[12px] font-medium text-foreground transition-colors group-hover/card:bg-background">
            Connect
          </span>
        )
      )}
    </button>
  );
}

function ToolsStatus({ item }: { item: IntegrationInfo }) {
  const on = item.tools && item.enabled;
  return (
    <span className="flex shrink-0 items-center gap-1.5 text-[12px] leading-4 text-muted-foreground">
      <span className={cn("size-1.5 rounded-full", on ? "bg-success" : "bg-faint")} />
      {on ? "Tools on" : "Tools off"}
    </span>
  );
}

function DialogHead({ item }: { item: IntegrationInfo }) {
  return (
    <DialogHeader className="flex-row items-center gap-3 pr-8">
      <IntegrationLogo id={item.id} name={item.name} size={40} />
      <div className="flex min-w-0 flex-col">
        <DialogTitle>{item.name}</DialogTitle>
        <DialogDescription className="truncate">{item.description}</DialogDescription>
      </div>
    </DialogHeader>
  );
}

type SetList = (l: IntegrationInfo[]) => void;

function ConnectDialog({ item, onList, onClose }: { item: IntegrationInfo; onList: SetList; onClose: () => void }) {
  const api = getApi();
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const ready = item.fields.every((f) => f.optional || (values[f.key] ?? "").trim());

  async function connect(e: React.FormEvent) {
    e.preventDefault();
    if (!ready || busy || !api?.integrationsConnect) return;
    setBusy(true);
    setError(null);
    try {
      const trimmed = Object.fromEntries(Object.entries(values).map(([k, v]) => [k, v.trim()]));
      onList(await api.integrationsConnect(item.id, trimmed));
      onClose();
    } catch (err) {
      setError(clean(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={(e) => void connect(e)} className="grid gap-4" autoComplete="off">
      <DialogHead item={item} />
      <div className="grid gap-3">
        {item.fields.map((f, i) => (
          <label key={f.key} className="grid gap-1.5">
            <span className="text-[13px] font-medium leading-5 text-foreground">
              {f.label}
              {f.optional && <span className="font-normal text-faint"> (optional)</span>}
            </span>
            <Field
              size="form"
              type={f.secret ? "password" : "text"}
              autoComplete="off"
              spellCheck={false}
              autoFocus={i === 0}
              placeholder={f.placeholder}
              value={values[f.key] ?? ""}
              onChange={(e) => setValues((v) => ({ ...v, [f.key]: e.target.value }))}
              className={cn("w-full", f.secret && "font-mono")}
            />
          </label>
        ))}
        {item.tokenUrl && (
          <a href={item.tokenUrl} target="_blank" rel="noreferrer" className="inline-flex w-fit items-center gap-1 text-[13px] leading-5 text-link hover:underline">
            Create a token <Icon name="arrow-up-right" size={12} />
          </a>
        )}
      </div>
      <p className="flex gap-2 text-[12px] leading-4 text-muted-foreground">
        <Icon name="lock" size={14} className="shrink-0 text-faint" />
        Your token is encrypted on this computer and never synced or shown again.
      </p>
      {error && <p className="text-[13px] leading-5 text-destructive">{error}</p>}
      <DialogFooter>
        <Btn variant="ghost" onClick={onClose}>
          Cancel
        </Btn>
        <Btn type="submit" variant="primary" disabled={!ready || busy}>
          {busy ? "Connecting…" : "Connect"}
        </Btn>
      </DialogFooter>
    </form>
  );
}

function DetailsDialog({ item, onList, onClose }: { item: IntegrationInfo; onList: SetList; onClose: () => void }) {
  const api = getApi();
  const [busy, setBusy] = useState<"toggle" | "disconnect" | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function run(kind: "toggle" | "disconnect", fn: () => Promise<IntegrationInfo[]> | undefined) {
    setBusy(kind);
    setError(null);
    try {
      const l = await fn();
      if (l) onList(l);
      if (kind === "disconnect") onClose();
    } catch (e) {
      setError(clean(e));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="grid gap-4">
      <DialogHead item={item} />
      <div className="rounded-xl border border-border-muted bg-background px-4">
        <Row title="Account" description={item.account || "Connected"} className="py-3" />
        <Row
          title="Give agents these tools in Code mode"
          description={item.tools ? "Agents can use this service while working on your projects." : "Tools coming soon"}
          className="py-3"
        >
          <Switch
            checked={item.tools && item.enabled}
            disabled={!item.tools || busy !== null || !api?.integrationsSetEnabled}
            onCheckedChange={(v) => void run("toggle", () => api?.integrationsSetEnabled?.(item.id, v))}
            aria-label={`Give agents ${item.name} tools`}
          />
        </Row>
      </div>
      {error && <p className="text-[13px] leading-5 text-destructive">{error}</p>}
      <DialogFooter className="sm:justify-between">
        <Btn variant="danger" disabled={busy !== null} onClick={() => void run("disconnect", () => api?.integrationsDisconnect?.(item.id))}>
          {busy === "disconnect" ? "Disconnecting…" : "Disconnect"}
        </Btn>
        <Btn variant="ghost" onClick={onClose}>
          Done
        </Btn>
      </DialogFooter>
    </div>
  );
}
