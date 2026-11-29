"use client";

import { useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { Btn, IconBtn, List, Note, Row, Section, SettingsBody, SettingsHeader, Tag } from "@/components/settings-ui";
import { cancelCloudSignIn, signInGithub, signInGoogle, signOutCloud, syncNow, useCloud, type CloudState, type CloudUser } from "@/lib/cloud";
import { cn } from "@/lib/utils";

type Provider = "google" | "github";

const PROVIDER_LABEL: Record<Provider, string> = { google: "Google", github: "GitHub" };

/** Errors are reported through `useCloud().error`, so a rejected call needs no handling here. */
function run(fn: () => Promise<void>) {
  fn().catch(() => {});
}

/** Generic multicolour "G" sign-in glyph. */
function GoogleMark({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden className="shrink-0">
      <path fill="#4285F4" d="M23.52 12.27c0-.85-.08-1.67-.22-2.45H12v4.64h6.46a5.52 5.52 0 0 1-2.4 3.62v3h3.88c2.27-2.09 3.58-5.17 3.58-8.81z" />
      <path fill="#34A853" d="M12 24c3.24 0 5.96-1.07 7.94-2.9l-3.88-3.01c-1.07.72-2.45 1.15-4.06 1.15-3.13 0-5.78-2.11-6.72-4.95H1.27v3.11A12 12 0 0 0 12 24z" />
      <path fill="#FBBC05" d="M5.28 14.29A7.2 7.2 0 0 1 4.9 12c0-.8.14-1.57.38-2.29V6.6H1.27A12 12 0 0 0 0 12c0 1.94.46 3.77 1.27 5.4l4.01-3.11z" />
      <path fill="#EA4335" d="M12 4.77c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.27 6.6l4.01 3.11C6.22 6.88 8.87 4.77 12 4.77z" />
    </svg>
  );
}

function ProviderMark({ provider, size = 14 }: { provider: Provider; size?: number }) {
  return provider === "google" ? <GoogleMark size={size} /> : <Icon name="github" size={size} />;
}

/** "just now", "5 minutes ago", "3 hours ago", or a date for anything older than a day. */
function relativeTime(ms: number, now: number) {
  const s = Math.max(0, Math.round((now - ms) / 1000));
  if (s < 45) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m} minute${m === 1 ? "" : "s"} ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hour${h === 1 ? "" : "s"} ago`;
  return new Date(ms).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}

/** Re-renders every 30s so relative times stay fresh. */
function useNow(interval = 30_000) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), interval);
    return () => clearInterval(id);
  }, [interval]);
  return now;
}

export function AccountPage() {
  const cloud = useCloud();
  // Which button was pressed, so the waiting state can name the right provider before a GitHub code arrives.
  const [pending, setPending] = useState<Provider | null>(null);

  useEffect(() => {
    if (cloud.status !== "signing-in") setPending(null);
  }, [cloud.status]);

  const signIn = (p: Provider) => {
    setPending(p);
    run(p === "google" ? signInGoogle : signInGithub);
  };

  const signedIn = !!cloud.user && cloud.status !== "signing-in";
  const unavailable = !cloud.configured || !cloud.desktop;

  return (
    <>
      <SettingsHeader title="Account" description="Sign in to sync your plugins and settings between computers" />
      <SettingsBody sectioned>
        {cloud.error && !(signedIn && cloud.status === "error") && <ErrorBanner message={cloud.error} />}

        {unavailable ? (
          <Unavailable cloud={cloud} />
        ) : cloud.status === "signing-in" ? (
          <SigningIn cloud={cloud} pending={pending} />
        ) : signedIn && cloud.user ? (
          <SignedIn cloud={cloud} user={cloud.user} />
        ) : (
          <SignInSection cloud={cloud} onSignIn={signIn} />
        )}

        <WhatSyncs />
      </SettingsBody>
    </>
  );
}

/* ───────────────────────────── States ───────────────────────────── */

function ErrorBanner({ message }: { message: string }) {
  return (
    <div role="alert" className="flex gap-2 rounded-[8px] bg-layer-1 px-4 py-3 text-[13px] leading-5 text-destructive shadow-[inset_0_0_0_0.5px_var(--border)]">
      <Icon name="warning" size={14} className="mt-[3px] shrink-0" />
      <span className="min-w-0 break-words">{message}</span>
    </div>
  );
}

function SignInButtons({ cloud, disabled, onSignIn }: { cloud: CloudState; disabled?: boolean; onSignIn?: (p: Provider) => void }) {
  return (
    <>
      {(["google", "github"] as const).map((p) => {
        const off = disabled || !cloud.providers[p];
        return (
          <Btn
            key={p}
            variant="neutral"
            disabled={off}
            title={!disabled && !cloud.providers[p] ? `${PROVIDER_LABEL[p]} sign-in isn't configured in this build` : undefined}
            onClick={() => onSignIn?.(p)}
          >
            <ProviderMark provider={p} />
            Continue with {PROVIDER_LABEL[p]}
          </Btn>
        );
      })}
    </>
  );
}

function Unavailable({ cloud }: { cloud: CloudState }) {
  return (
    <Section searchId="cloud-sign-in" title="Sign in">
      <List>
        {!cloud.configured ? (
          <Row
            align="start"
            title="Cloud sync isn't set up in this build"
            description={
              <>
                This copy of Firecave was built without Firebase settings, so there is nothing to sign in to. To turn it on, follow the{" "}
                <span className="font-medium text-foreground">Cloud sync setup</span> section of the README and rebuild.
              </>
            }
          />
        ) : (
          <Row title="Sign-in is only available in the desktop app" description="Open Firecave on your computer to sign in and sync." />
        )}
        <Row searchId="cloud-account" title="Account" description="Not signed in">
          <SignInButtons cloud={cloud} disabled />
        </Row>
      </List>
    </Section>
  );
}

function SignInSection({ cloud, onSignIn }: { cloud: CloudState; onSignIn: (p: Provider) => void }) {
  const missing = (["google", "github"] as const).filter((p) => !cloud.providers[p]);
  return (
    <Section searchId="cloud-sign-in" title="Sign in">
      <List>
        <Row
          searchId="cloud-account"
          align="start"
          title="Not signed in"
          description="Sign in to keep your plugins and settings in sync on every computer where you use Firecave."
        >
          <div className="flex flex-wrap justify-end gap-1.5 max-md:w-full max-md:flex-col max-md:items-stretch max-md:gap-2">
            <SignInButtons cloud={cloud} onSignIn={onSignIn} />
          </div>
        </Row>
      </List>
      {missing.length > 0 && (
        <p className="-mt-1 text-[13px] leading-5 text-muted-foreground">
          {missing.length === 2
            ? "No sign-in providers are configured in this build. See the README's Cloud sync setup section."
            : `${PROVIDER_LABEL[missing[0]]} sign-in isn't configured in this build. See the README's Cloud sync setup section.`}
        </p>
      )}
    </Section>
  );
}

function SigningIn({ cloud, pending }: { cloud: CloudState; pending: Provider | null }) {
  const provider: Provider = cloud.githubCode ? "github" : pending ?? "google";
  const cancel = <Btn variant="ghost-muted" onClick={() => run(cancelCloudSignIn)}>Cancel</Btn>;

  return (
    <Section searchId="cloud-sign-in" title="Sign in">
      <List>
        {provider === "github" ? (
          cloud.githubCode ? (
            <GithubCode code={cloud.githubCode} cancel={cancel} />
          ) : (
            <Row title={<Waiting provider="github" />} description="Getting a sign-in code from GitHub…">
              {cancel}
            </Row>
          )
        ) : (
          <Row title={<Waiting provider="google" />} description="Finish signing in in your browser…">
            {cancel}
          </Row>
        )}
      </List>
    </Section>
  );
}

function Waiting({ provider }: { provider: Provider }) {
  return (
    <span className="flex items-center gap-2">
      <ProviderMark provider={provider} />
      Signing in with {PROVIDER_LABEL[provider]}
      <span className="size-1.5 shrink-0 animate-pulse rounded-full bg-warning" />
    </span>
  );
}

function GithubCode({ code, cancel }: { code: { userCode: string; verificationUri: string }; cancel: React.ReactNode }) {
  const [copied, setCopied] = useState(false);
  const host = code.verificationUri.replace(/^https?:\/\//, "").replace(/\/$/, "") || "github.com/login/device";

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code.userCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      /* clipboard unavailable */
    }
  };

  return (
    <div className="flex flex-col gap-4 py-5">
      <div className="flex items-center justify-between gap-4">
        <Waiting provider="github" />
        {cancel}
      </div>
      <div className="flex flex-col items-center gap-3 rounded-[6px] bg-layer-2 px-4 py-5 text-center shadow-[inset_0_0_0_0.5px_var(--border)]">
        <div className="flex items-center gap-1">
          <span className="select-all font-mono text-[28px] font-semibold leading-9 tracking-[0.12em] text-foreground">{code.userCode}</span>
          <IconBtn label={copied ? "Copied" : "Copy code"} onClick={copy}>
            <Icon name={copied ? "check" : "copy"} />
          </IconBtn>
        </div>
        <p className="text-[13px] leading-5 text-muted-foreground">
          Enter this code at{" "}
          <a href={code.verificationUri} target="_blank" rel="noreferrer" className="text-primary hover:underline">
            {host}
          </a>
        </p>
      </div>
    </div>
  );
}

function Avatar({ user }: { user: CloudUser }) {
  const [broken, setBroken] = useState(false);
  const initial = (user.name || user.email || "?").trim().charAt(0).toUpperCase();
  if (user.photoURL && !broken) {
    return (
      // eslint-disable-next-line @next/next/no-img-element
      <img
        src={user.photoURL}
        alt=""
        referrerPolicy="no-referrer"
        onError={() => setBroken(true)}
        className="size-9 shrink-0 rounded-full object-cover shadow-[inset_0_0_0_0.5px_var(--border)]"
      />
    );
  }
  return (
    <span aria-hidden className="flex size-9 shrink-0 items-center justify-center rounded-full bg-layer-2 text-[14px] font-medium text-foreground shadow-[inset_0_0_0_0.5px_var(--border)]">
      {initial}
    </span>
  );
}

function SignedIn({ cloud, user }: { cloud: CloudState; user: CloudUser }) {
  const now = useNow();
  const syncing = cloud.status === "syncing";

  const status = syncing
    ? "Syncing…"
    : cloud.status === "error"
      ? cloud.error ?? "Sync failed"
      : cloud.lastSynced
        ? `Synced ${relativeTime(cloud.lastSynced, now)}`
        : "Not synced yet";
  const dot = syncing ? "bg-warning animate-pulse" : cloud.status === "error" ? "bg-destructive" : cloud.lastSynced ? "bg-success" : "bg-faint";

  return (
    <Section searchId="cloud-account" title="Signed in">
      <List>
        <div className="flex flex-wrap items-center gap-4 border-b-[0.5px] border-border py-5 last:border-b-0 sm:flex-nowrap">
          <Avatar user={user} />
          <div className="flex min-w-0 flex-1 flex-col">
            <div className="flex min-w-0 items-center gap-2 text-[13px] font-medium leading-5 text-foreground">
              <span className="truncate">{user.name || user.email || "Signed in"}</span>
              <Tag className="gap-1">
                <ProviderMark provider={user.provider} size={11} />
                {PROVIDER_LABEL[user.provider]}
              </Tag>
            </div>
            {user.email && user.name && <span className="truncate text-[13px] leading-5 text-muted-foreground">{user.email}</span>}
          </div>
          <Btn variant="ghost-danger" onClick={() => run(signOutCloud)}>
            Sign out
          </Btn>
        </div>
        <Row
          searchId="cloud-sync"
          title="Cloud sync"
          description={
            <span className={cn("flex min-w-0 items-center gap-1.5", cloud.status === "error" && "text-destructive")}>
              <span className={cn("size-1.5 shrink-0 rounded-full", dot)} />
              <span className="min-w-0 break-words">{status}</span>
            </span>
          }
        >
          <Btn variant="neutral" disabled={syncing} onClick={() => run(syncNow)}>
            <Icon name="refresh" size={14} className={cn(syncing && "animate-spin")} />
            Sync now
          </Btn>
        </Row>
      </List>
    </Section>
  );
}

/* ───────────────────────────── What syncs ───────────────────────────── */

function WhatSyncs() {
  return (
    <>
      <Section title="What syncs">
        <List>
          <Row
            align="start"
            title={
              <span className="flex items-center gap-2">
                <Icon name="cloud-upload" className="text-faint" />
                Saved to your account
              </span>
            }
            description="Permission mode, default model, enabled providers, appearance and preferences, plugins and the Separate from Claude switch."
          />
          <Row
            align="start"
            title={
              <span className="flex items-center gap-2">
                <Icon name="lock" className="text-faint" />
                Never leaves this computer
              </span>
            }
            description="API keys, plugin environment variable values, the remote-control token and project folder paths."
          />
        </List>
      </Section>
      <Note icon={<Icon name="shield" size={14} className="text-faint" />}>
        <p>Synced data is stored in Firebase under your account.</p>
      </Note>
    </>
  );
}
