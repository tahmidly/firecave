"use client";

import { useCallback, useEffect, useState } from "react";
import type { RemoteAccess, RemoteConfig, RemoteInfo, TunnelStatus } from "@/shared/types";
import { getApi } from "@/lib/transport";
import { useCloud } from "@/lib/cloud";
import { Switch } from "@/components/ui/switch";
import { CopyButton } from "@/components/CopyButton";
import { Icon, type IconName } from "@/components/Icon";
import { Btn, Field, IconBtn, List, Note, Row, Section, Tag } from "@/components/settings-ui";
import { cn } from "@/lib/utils";

/** Firebase project that verifies Google sign-ins on remote devices (baked into this build). */
const FIREBASE =
  process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID && process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN
    ? { projectId: process.env.NEXT_PUBLIC_FIREBASE_PROJECT_ID, authDomain: process.env.NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN }
    : undefined;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const cleanError = (e: unknown) => (e instanceof Error ? e.message.replace(/^Error invoking remote method '[^']+': (Error: )?/, "") : String(e));

/** The persisted part of RemoteInfo, so every remoteSet call sends a complete config. */
function configOf(info: RemoteInfo): RemoteConfig {
  return {
    enabled: info.enabled,
    access: info.access,
    port: info.port,
    requireGoogle: info.requireGoogle,
    allowedEmails: info.allowedEmails ?? [],
    publicHost: info.publicHost ?? "",
    ...(info.firebase ? { firebase: info.firebase } : FIREBASE ? { firebase: FIREBASE } : {}),
  };
}

/** Fills fields an older main process may not send yet. */
function normalize(i: RemoteInfo): RemoteInfo {
  return { ...i, requireGoogle: !!i.requireGoogle, allowedEmails: i.allowedEmails ?? [], tunnel: i.tunnel ?? { state: "off", mode: "quick" }, hasTunnelToken: !!i.hasTunnelToken, sessions: i.sessions ?? 0 };
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** Keeps a RemoteInfo fresh: live pushes when the bridge offers them, otherwise polling (faster while the tunnel is busy). */
function useRemoteInfo() {
  const api = getApi();
  const [info, setRaw] = useState<RemoteInfo | null>(null);
  const setInfo = useCallback((i: RemoteInfo) => setRaw(normalize(i)), []);

  const refresh = useCallback(async () => {
    if (!api?.remoteGet) return;
    try {
      setInfo(await api.remoteGet());
    } catch {
      /* main process busy; next tick retries */
    }
  }, [api, setInfo]);

  const tunnelBusy = info?.tunnel?.state === "downloading" || info?.tunnel?.state === "starting";

  useEffect(() => {
    void refresh();
    const live = (api as { onRemoteChanged?: (cb: (i: RemoteInfo) => void) => () => void } | undefined)?.onRemoteChanged;
    const off = live?.(setInfo);
    // Still poll: "devices connected" is not pushed. Faster while cloudflared downloads or connects.
    const t = setInterval(() => void refresh(), tunnelBusy ? 2000 : 4000);
    return () => {
      clearInterval(t);
      off?.();
    };
  }, [api, refresh, setInfo, tunnelBusy]);

  return [info, setInfo] as const;
}

/** Settings → Pairing. Desktop only: these API methods do not exist over the network. */
export function RemoteSection() {
  const api = getApi();
  const cloud = useCloud();
  const [info, setInfo] = useRemoteInfo();
  const [port, setPort] = useState("");
  const [reveal, setReveal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmRegen, setConfirmRegen] = useState(false);
  const [advanced, setAdvanced] = useState(false);
  const [email, setEmail] = useState("");
  const [emailError, setEmailError] = useState<string | null>(null);
  const [tunnelToken, setTunnelToken] = useState("");
  const [tunnelOpen, setTunnelOpen] = useState(false);
  const [host, setHost] = useState("");

  useEffect(() => {
    if (info && document.activeElement?.id !== "remote-port") setPort(String(info.port));
    if (info && document.activeElement?.id !== "remote-host") setHost(info.publicHost ?? "");
  }, [info]);

  if (!api?.remoteSet || !info) return null;

  async function run(fn: () => Promise<RemoteInfo>) {
    setBusy(true);
    setError(null);
    try {
      setInfo(await fn());
      return true;
    } catch (e) {
      setError(cleanError(e));
      return false;
    } finally {
      setBusy(false);
    }
  }

  const apply = (patch: Partial<RemoteConfig>) => run(() => api.remoteSet!({ ...configOf(info), ...patch }));

  /** The allowed list to use when Google becomes required: the current one, else the signed-in Firecave account. */
  function emailsForGoogle(): string[] | null {
    if (info!.allowedEmails?.length) return info!.allowedEmails;
    const own = cloud.user?.email?.toLowerCase();
    if (own) return [own];
    setEmailError("Add the Google account you'll sign in with first.");
    const field = document.getElementById("remote-email");
    field?.focus();
    field?.scrollIntoView({ block: "center", behavior: "smooth" });
    return null;
  }

  function chooseAccess(access: RemoteAccess) {
    if (access === info!.access) return;
    if (access !== "internet") return void apply({ access });
    if (!FIREBASE) return;
    const allowedEmails = emailsForGoogle();
    if (!allowedEmails) return;
    void apply({ access, requireGoogle: true, allowedEmails, firebase: FIREBASE });
  }

  function setRequireGoogle(v: boolean) {
    if (!v) return void apply({ requireGoogle: false });
    if (!FIREBASE) return;
    const allowedEmails = emailsForGoogle();
    if (!allowedEmails) return;
    void apply({ requireGoogle: true, allowedEmails, firebase: FIREBASE });
  }

  async function addEmail() {
    const e = email.trim().toLowerCase();
    if (!EMAIL_RE.test(e)) return setEmailError("Enter a valid email address.");
    if (info!.allowedEmails.includes(e)) return setEmailError("That account is already allowed.");
    setEmailError(null);
    if (await apply({ allowedEmails: [...info!.allowedEmails, e] })) setEmail("");
  }

  const internet = info.access === "internet";
  const googleOn = internet || info.requireGoogle;
  const tunnel: TunnelStatus = info.tunnel ?? { state: "off", mode: "quick" };
  const sessions = info.sessions ?? 0;

  const status = !info.enabled
    ? "Off"
    : info.running
      ? ["On", `${plural(info.clients, "device")} connected`, googleOn ? `${sessions} verified` : null].filter(Boolean).join(" · ")
      : info.error
        ? "Not running"
        : "Starting…";

  const addresses = internet ? (tunnel.state === "running" && tunnel.url ? [tunnel.url] : []) : info.urls;

  return (
    <>
      {/* ── Master switch ── */}
      <List>
        <Row
          searchId="remote-control"
          title="Control this app from another device"
          description={
            <span className="flex items-center gap-1.5">
              <span className={cn("size-1.5 shrink-0 rounded-full", info.enabled && info.running ? "bg-success" : info.enabled && info.error ? "bg-destructive" : "bg-faint")} />
              {status}
            </span>
          }
        >
          <Switch checked={info.enabled} disabled={busy} aria-label="Remote control" onCheckedChange={(v) => void apply({ enabled: v })} />
        </Row>
        {(info.error || error) && (
          <p className="border-t-[0.5px] border-border py-3 text-[13px] leading-5 text-destructive">{error ?? `Could not start: ${info.error}`}</p>
        )}
      </List>

      {/* ── Who can connect ── */}
      <Section title="Who can connect" searchId="remote-access">
        <div role="radiogroup" aria-label="Who can connect" className="grid gap-2 @min-[640px]:grid-cols-3">
          <AccessCard
            id="local"
            icon="monitor"
            title="This computer"
            description="Only this PC, for testing"
            selected={info.access === "local"}
            disabled={busy}
            onSelect={chooseAccess}
          />
          <AccessCard
            id="lan"
            icon="server"
            title="Local network"
            description="Phones and laptops on your Wi-Fi"
            selected={info.access === "lan"}
            disabled={busy}
            onSelect={chooseAccess}
          />
          <AccessCard
            id="internet"
            icon="globe"
            title="Internet"
            description={FIREBASE ? "Anywhere, through a secure Cloudflare tunnel · Google sign-in required" : "Not available in this build"}
            selected={internet}
            disabled={busy || !FIREBASE}
            onSelect={chooseAccess}
          />
        </div>
        {!FIREBASE && (
          <Note icon={<Icon name="info" size={14} className="text-faint" />}>
            <p>
              Internet access needs Google sign-in, and this build has no Firebase project (NEXT_PUBLIC_FIREBASE_PROJECT_ID and NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN are missing). See
              “Internet access &amp; Google verification” in the README.
            </p>
          </Note>
        )}
        {internet && info.enabled && <TunnelPanel tunnel={tunnel} busy={busy} onRetry={() => void apply({})} />}
      </Section>

      {/* ── Connect a device ── */}
      {info.enabled && (
        <Section title="Connect a device">
          <List>
            <Row title="Address" description={internet ? "Open this on the other device, from anywhere" : info.access === "lan" ? "Open this on a device on the same Wi-Fi" : "Open this in a browser on this computer"}>
              <div className="flex min-w-0 flex-col items-end gap-1">
                {addresses.length ? (
                  addresses.map((u) => (
                    <div key={u} className="flex min-w-0 items-center gap-1">
                      <code className="truncate font-mono text-[13px]">{u}</code>
                      <CopyButton text={u} />
                    </div>
                  ))
                ) : (
                  <span className="text-[13px] text-faint">{internet ? (tunnel.mode === "named" && tunnel.state === "running" ? "Add the public hostname under Advanced" : "Waiting for the tunnel…") : "Not running"}</span>
                )}
              </div>
            </Row>
            {internet ? (
              <Row searchId="access-token" title="Sign-in" description="Devices sign in with an allowed Google account. No access token.">
                <Tag>Google only</Tag>
              </Row>
            ) : (
              <Row searchId="access-token" title="Access token" description="The device asks for it once">
                <code className="w-56 truncate text-right font-mono text-[13px]">{reveal ? info.token : "•".repeat(24)}</code>
                <IconBtn label={reveal ? "Hide token" : "Show token"} onClick={() => setReveal((r) => !r)} className="size-6 rounded-[4px]">
                  <Icon name={reveal ? "outline-eye-slash" : "eye"} size={14} />
                </IconBtn>
                <CopyButton text={info.token} />
              </Row>
            )}
            <Row
              searchId="remote-regenerate"
              title="Sign out every device"
              description={
                internet
                  ? confirmRegen
                    ? "Every device is disconnected and must sign in with Google again."
                    : "Revoke all Google sign-ins"
                  : confirmRegen
                    ? "Every device is disconnected and must enter the new token, and sign in with Google again."
                    : "Make a new token and revoke all Google-verified sessions"
              }
            >
              {confirmRegen ? (
                <>
                  <Btn variant="ghost" onClick={() => setConfirmRegen(false)}>
                    Cancel
                  </Btn>
                  <Btn
                    variant="danger"
                    onClick={async () => {
                      if (await run(() => api.remoteRegenerate!())) setConfirmRegen(false);
                    }}
                  >
                    Sign out all
                  </Btn>
                </>
              ) : (
                <Btn variant="neutral" onClick={() => setConfirmRegen(true)} disabled={!api.remoteRegenerate}>
                  <Icon name="refresh" size={14} /> {internet ? "Sign out all" : "Regenerate"}
                </Btn>
              )}
            </Row>
          </List>
        </Section>
      )}

      {/* ── Google verification ── */}
      <Section title="Google verification" searchId="remote-google">
        <List>
          <Row
            title="Require Google sign-in on new devices"
            description={
              internet
                ? "Always on for Internet access: Google sign-in is the only way in"
                : !FIREBASE
                  ? "Not available in this build"
                  : "After the token, devices must sign in with an allowed Google account"
            }
          >
            <Switch checked={googleOn} disabled={busy || internet || (!FIREBASE && !info.requireGoogle)} aria-label="Require Google sign-in" onCheckedChange={setRequireGoogle} />
          </Row>
          {googleOn && (
            <Row title="Verified devices" description="Devices that finished Google sign-in. Sign out every device to revoke them.">
              <Tag>{plural(sessions, "device")}</Tag>
            </Row>
          )}
          <div className="flex flex-col gap-3 py-5">
            <div className="flex flex-col gap-1">
              <div className="text-[13px] font-medium leading-5 text-foreground">Allowed accounts</div>
              <div className="text-[13px] leading-5 text-muted-foreground">Only these Google accounts can finish signing in.</div>
            </div>
            {info.allowedEmails.length > 0 && (
              <ul className="flex flex-col rounded-[6px] bg-background shadow-[inset_0_0_0_0.5px_var(--border)]">
                {info.allowedEmails.map((e) => {
                  const last = googleOn && info.allowedEmails.length === 1;
                  return (
                    <li key={e} className="flex h-9 items-center gap-2 border-b-[0.5px] border-border pl-3 pr-1 last:border-b-0">
                      <Icon name="lock" size={14} className="text-faint" />
                      <span className="min-w-0 flex-1 truncate text-[13px] text-foreground">{e}</span>
                      {cloud.user?.email?.toLowerCase() === e && <Tag>You</Tag>}
                      <IconBtn
                        label={last ? "Keep at least one account while Google sign-in is required" : `Remove ${e}`}
                        disabled={busy || last}
                        onClick={() => void apply({ allowedEmails: info.allowedEmails.filter((x) => x !== e) })}
                        className="size-6 rounded-[4px]"
                      >
                        <Icon name="close" size={14} />
                      </IconBtn>
                    </li>
                  );
                })}
              </ul>
            )}
            <form
              className="flex gap-2"
              onSubmit={(ev) => {
                ev.preventDefault();
                void addEmail();
              }}
            >
              <Field
                id="remote-email"
                size="form"
                type="email"
                autoComplete="off"
                placeholder={cloud.user?.email ?? "you@gmail.com"}
                value={email}
                onChange={(ev) => {
                  setEmail(ev.target.value);
                  setEmailError(null);
                }}
                aria-invalid={!!emailError}
                className={cn("flex-1", emailError && "shadow-[0_0_0_1px_var(--destructive)]")}
              />
              <Btn type="submit" variant="neutral" className="h-9" disabled={busy || !email.trim()}>
                <Icon name="plus" size={14} /> Add
              </Btn>
            </form>
            {emailError ? (
              <p className="text-[13px] leading-5 text-destructive">{emailError}</p>
            ) : (
              <p className="text-[13px] leading-5 text-muted-foreground">Only add your own accounts. Anyone listed here can control this computer.</p>
            )}
          </div>
        </List>
      </Section>

      {/* ── Advanced ── */}
      <Section
        searchId="remote-advanced"
        title={
          <button type="button" onClick={() => setAdvanced((a) => !a)} className="flex items-center gap-1 hover:text-foreground" aria-expanded={advanced}>
            Advanced
            <Icon name="chevron-down" size={14} className={cn("text-faint transition-transform", !advanced && "-rotate-90")} />
          </button>
        }
      >
        {advanced && (
          <List>
            <Row title="Port" description="Between 1024 and 65535">
              <Field id="remote-port" value={port} onChange={(e) => setPort(e.target.value.replace(/\D/g, ""))} className="w-20 text-center font-mono" />
              <Btn disabled={busy || !port || Number(port) === info.port} onClick={() => void apply({ port: Number(port) })}>
                Apply
              </Btn>
            </Row>
            {api.remoteSetTunnelToken && (
              <Row
                align={info.hasTunnelToken || !tunnelOpen ? undefined : "start"}
                title="Use my own Cloudflare tunnel"
                description={
                  info.hasTunnelToken
                    ? "Using your tunnel. Internet access goes through the hostname you set up in Cloudflare."
                    : "Paste a tunnel token from the Cloudflare dashboard for a fixed address. Otherwise a random trycloudflare.com address is used."
                }
              >
                {info.hasTunnelToken ? (
                  <>
                    <Tag>Using your tunnel</Tag>
                    <Btn variant="ghost-danger" disabled={busy} onClick={() => void run(() => api.remoteSetTunnelToken!(null))}>
                      Remove
                    </Btn>
                  </>
                ) : tunnelOpen ? (
                  <form
                    className="flex w-full gap-2 sm:w-72"
                    onSubmit={async (ev) => {
                      ev.preventDefault();
                      const t = tunnelToken.trim();
                      if (!t) return;
                      if (await run(() => api.remoteSetTunnelToken!(t))) {
                        setTunnelToken("");
                        setTunnelOpen(false);
                      }
                    }}
                  >
                    <Field
                      type="password"
                      autoComplete="off"
                      autoFocus
                      placeholder="Tunnel token"
                      value={tunnelToken}
                      onChange={(e) => setTunnelToken(e.target.value)}
                      className="flex-1 font-mono"
                    />
                    <Btn type="submit" variant="primary" disabled={busy || !tunnelToken.trim()}>
                      Save
                    </Btn>
                  </form>
                ) : (
                  <Btn variant="neutral" onClick={() => setTunnelOpen(true)}>
                    Add token
                  </Btn>
                )}
              </Row>
            )}
            {api.remoteSetTunnelToken && info.hasTunnelToken && (
              <Row title="Public hostname" description="The address you routed to this tunnel in Cloudflare, e.g. firecave.example.com">
                <form
                  className="flex w-full gap-2 sm:w-72"
                  onSubmit={(ev) => {
                    ev.preventDefault();
                    void apply({ publicHost: host.trim() });
                  }}
                >
                  <Field
                    id="remote-host"
                    spellCheck={false}
                    autoComplete="off"
                    placeholder="firecave.example.com"
                    value={host}
                    onChange={(e) => setHost(e.target.value)}
                    className="flex-1 font-mono"
                  />
                  <Btn type="submit" disabled={busy || host.trim() === (info.publicHost ?? "")}>
                    Save
                  </Btn>
                </form>
              </Row>
            )}
          </List>
        )}
      </Section>

      <Warning access={info.access} />
    </>
  );
}

/** Radio card for "Who can connect". */
function AccessCard({
  id,
  icon,
  title,
  description,
  selected,
  disabled,
  onSelect,
}: {
  id: RemoteAccess;
  icon: IconName;
  title: string;
  description: string;
  selected: boolean;
  disabled?: boolean;
  onSelect: (id: RemoteAccess) => void;
}) {
  return (
    <button
      type="button"
      role="radio"
      aria-checked={selected}
      disabled={disabled}
      onClick={() => onSelect(id)}
      className={cn(
        "flex items-start gap-3 rounded-[8px] bg-layer-1 p-4 text-left outline-none transition-[background-color,box-shadow] focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed",
        selected ? "shadow-[inset_0_0_0_1.5px_var(--primary)]" : "shadow-[inset_0_0_0_0.5px_var(--border)] hover:bg-layer-2",
        disabled && !selected && "opacity-50",
      )}
    >
      <span className={cn("mt-0.5 flex size-7 shrink-0 items-center justify-center rounded-[6px] bg-layer-2 shadow-[inset_0_0_0_0.5px_var(--border)]", selected ? "text-primary" : "text-muted-foreground")}>
        <Icon name={icon} size={14} />
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-center justify-between gap-2 text-[13px] font-medium leading-5 text-foreground">
          {title}
          <span className={cn("flex size-3.5 shrink-0 items-center justify-center rounded-full", selected ? "bg-primary" : "shadow-[inset_0_0_0_1px_var(--border)]")}>
            {selected && <span className="size-1.5 rounded-full bg-white" />}
          </span>
        </span>
        <span className="text-[12px] leading-[18px] text-muted-foreground">{description}</span>
      </span>
    </button>
  );
}

/** Cloudflare tunnel progress / address / error, shown under the cards in Internet mode. */
function TunnelPanel({ tunnel, busy, onRetry }: { tunnel: TunnelStatus; busy: boolean; onRetry: () => void }) {
  const shell = "rounded-[8px] bg-layer-1 px-5 py-4 shadow-[inset_0_0_0_0.5px_var(--border)]";

  if (tunnel.state === "downloading") {
    const pct = Math.round((tunnel.progress ?? 0) * 100);
    return (
      <div className={cn(shell, "flex flex-col gap-2.5")}>
        <div className="flex items-center justify-between text-[13px] leading-5">
          <span className="text-foreground">Downloading Cloudflare connector…</span>
          <span className="font-mono text-muted-foreground">{pct}%</span>
        </div>
        <div className="h-1 overflow-hidden rounded-full bg-layer-3">
          <div className="h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${pct}%` }} />
        </div>
        <span className="text-[12px] leading-[18px] text-muted-foreground">One-time download of cloudflared from Cloudflare&apos;s GitHub releases.</span>
      </div>
    );
  }

  if (tunnel.state === "starting" || tunnel.state === "off") {
    return (
      <div className={cn(shell, "flex items-center gap-2.5 text-[13px] leading-5 text-muted-foreground")}>
        <Spinner />
        {tunnel.mode === "named" ? "Connecting your Cloudflare tunnel…" : "Opening a secure Cloudflare tunnel…"}
      </div>
    );
  }

  if (tunnel.state === "error") {
    return (
      <div className={cn(shell, "flex items-start gap-3")}>
        <Icon name="circle-exclamation" className="mt-0.5 shrink-0 text-destructive" />
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="text-[13px] font-medium leading-5 text-foreground">The tunnel isn&apos;t working</span>
          <span className="break-words text-[13px] leading-5 text-muted-foreground">{tunnel.error ?? "cloudflared stopped unexpectedly."}</span>
        </div>
        <Btn variant="neutral" disabled={busy} onClick={onRetry}>
          <Icon name="refresh" size={14} /> Retry
        </Btn>
      </div>
    );
  }

  // running
  return (
    <div className={cn(shell, "flex flex-col gap-2")}>
      <span className="flex items-center gap-1.5 text-[12px] leading-[18px] text-muted-foreground">
        <span className="size-1.5 rounded-full bg-success" />
        {tunnel.mode === "named" ? "Your Cloudflare tunnel is connected" : "Reachable from anywhere"}
        {tunnel.version && <span className="text-faint">· cloudflared {tunnel.version}</span>}
      </span>
      {tunnel.url ? (
        <div className="flex flex-wrap items-center gap-2">
          <code className="min-w-0 flex-1 truncate font-mono text-[15px] font-medium leading-6 text-foreground" title={tunnel.url}>
            {tunnel.url}
          </code>
          <CopyButton text={tunnel.url} />
          <a
            href={tunnel.url}
            target="_blank"
            rel="noreferrer"
            className="inline-flex h-7 items-center gap-1.5 rounded-[6px] bg-btn-neutral px-2.5 text-[13px] font-medium text-foreground shadow-btn hover:bg-accent"
          >
            Open <Icon name="arrow-up-right" size={14} />
          </a>
        </div>
      ) : (
        <span className="text-[13px] leading-5 text-foreground">Open the hostname you routed to this tunnel in the Cloudflare dashboard.</span>
      )}
      {tunnel.mode === "quick" && <span className="text-[12px] leading-[18px] text-faint">This address changes each time remote control restarts.</span>}
    </div>
  );
}

function Spinner() {
  return <span aria-hidden className="size-3.5 shrink-0 animate-spin rounded-full border-[1.5px] border-faint border-t-transparent" />;
}

function Warning({ access }: { access: RemoteAccess }) {
  return (
    <div className="flex gap-2.5 rounded-[8px] bg-layer-1 px-5 py-4 text-[13px] leading-5 text-muted-foreground shadow-[inset_0_0_0_0.5px_var(--border)]">
      <Icon name="warning" className="mt-0.5 shrink-0 text-warning" />
      <div className="space-y-1.5">
        {access === "internet" ? (
          <p>Anyone signed in with an allowed Google account can have Claude read and edit your project files and run approved commands on this PC.</p>
        ) : (
          <p>Anyone with the token can have Claude read and edit your project files and run approved commands on this PC. Keep it private, and sign out every device if it leaks.</p>
        )}
        {access === "local" && <p>This computer only: nothing is reachable from the network. Use it to try the remote page in a browser here.</p>}
        {access === "lan" && (
          <p>
            Traffic is plain HTTP, so use it only on a Wi-Fi network you trust. Don&apos;t port-forward this to the internet; choose Internet instead. Windows may ask to allow Firecave through the firewall:
            allow Private networks only.
          </p>
        )}
        {access === "internet" && (
          <p>
            Traffic is HTTPS through Cloudflare, and nothing is opened on your router. There is no access token: only the Google accounts you allow can connect, so keep that list to your
            own accounts and sign out every device if one is lost.
          </p>
        )}
      </div>
    </div>
  );
}

/** Compact remote-control switch for the sidebar footer, with a gear that opens Settings → Pairing. */
export function RemoteQuickToggle({ onSettings }: { onSettings: () => void }) {
  const api = getApi();
  const [info, setInfo] = useState<RemoteInfo | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!api?.remoteGet) return;
    let off = false;
    const load = () => void api.remoteGet!().then((i) => !off && setInfo(i)).catch(() => {});
    load();
    const t = setInterval(load, 5000);
    return () => {
      off = true;
      clearInterval(t);
    };
  }, [api]);

  if (!api?.remoteSet || !info) return null;

  const address = info.access === "internet" ? info.tunnel?.url : info.urls[0];

  return (
    <div className="flex h-8 items-center gap-2 rounded-[6px] px-2 text-[13px] text-faint">
      <Icon name={info.access === "internet" ? "globe" : "monitor"} />
      <span className="min-w-0 flex-1 truncate" title={address}>
        Remote control
        {info.enabled && info.access === "internet" && info.tunnel?.state !== "running" && info.tunnel?.state !== "off" ? (
          <span className={cn("ml-1.5 text-[11px]", info.tunnel?.state === "error" ? "text-destructive" : "text-muted-foreground")}>
            {info.tunnel?.state === "error" ? "tunnel error" : "connecting…"}
          </span>
        ) : (
          info.running && <span className="ml-1.5 text-[11px] text-success">{info.clients ? `${info.clients} connected` : "on"}</span>
        )}
      </span>
      <Switch
        checked={info.enabled}
        disabled={busy}
        aria-label="Remote control"
        onCheckedChange={async (v) => {
          setBusy(true);
          try {
            setInfo(await api.remoteSet!({ ...configOf(info), enabled: v }));
          } catch {
            onSettings(); // e.g. Internet mode needs attention: show the full page with the error
          } finally {
            setBusy(false);
          }
        }}
      />
      <button onClick={onSettings} aria-label="Remote control settings" className="flex size-6 items-center justify-center rounded-[4px] hover:bg-sidebar-accent hover:text-foreground">
        <Icon name="settings-gear" size={14} />
      </button>
    </div>
  );
}
