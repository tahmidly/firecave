"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { Btn, IconBtn } from "@/components/settings-ui";
import { cn } from "@/lib/utils";

const STORAGE_KEY = "localclaw.browser.url";
const QUICK_PORTS = [3000, 5173, 8080, 4321];

/** Turn what the user typed into an http(s) URL, or null if it isn't one. */
function normalizeAddress(raw: string): string | null {
  const input = raw.trim();
  if (!input) return null;
  let candidate: string;
  if (/^\d{2,5}$/.test(input)) candidate = `http://localhost:${input}`;
  else if (/^[a-z][a-z\d+.-]*:\/\//i.test(input)) candidate = input;
  else if (/^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:\d+)?(\/|$)/i.test(input)) candidate = `http://${input}`;
  else if (/^[^\s/]+:\d+(\/|$)/.test(input)) candidate = `http://${input}`;
  else candidate = `https://${input}`;
  try {
    const url = new URL(candidate);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    if (!url.hostname) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function isLocal(url: string): boolean {
  try {
    const host = new URL(url).hostname;
    return host === "localhost" || host === "127.0.0.1" || host === "0.0.0.0" || host === "[::1]" || host.endsWith(".localhost");
  } catch {
    return false;
  }
}

function readStored(): string | null {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return v ? normalizeAddress(v) : null;
  } catch {
    return null;
  }
}

function writeStored(url: string) {
  try {
    localStorage.setItem(STORAGE_KEY, url);
  } catch {
    /* storage unavailable */
  }
}

/** A small in-panel browser for previewing local dev servers. */
export function BrowserView({ mobile }: { mobile?: boolean }) {
  // Own history stack: iframe history is inaccessible cross-origin.
  const [history, setHistory] = useState<string[]>([]);
  const [index, setIndex] = useState(-1);
  const [address, setAddress] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [loading, setLoading] = useState(false);
  const [invalid, setInvalid] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const url = index >= 0 ? history[index] : null;

  useEffect(() => {
    const stored = readStored();
    if (stored) {
      setHistory([stored]);
      setIndex(0);
      setAddress(stored);
      setLoading(true);
    }
  }, []);

  const navigate = useCallback(
    (raw: string) => {
      const next = normalizeAddress(raw);
      if (!next) {
        setInvalid(true);
        return;
      }
      setInvalid(false);
      setAddress(next);
      writeStored(next);
      setLoading(true);
      if (next === url) {
        setReloadKey((k) => k + 1);
        return;
      }
      setHistory((h) => [...h.slice(0, index + 1), next]);
      setIndex((i) => i + 1);
    },
    [index, url],
  );

  const go = (delta: number) => {
    const i = index + delta;
    if (i < 0 || i >= history.length) return;
    setIndex(i);
    setAddress(history[i]);
    writeStored(history[i]);
    setLoading(true);
  };

  const reload = () => {
    if (!url) return;
    setLoading(true);
    setReloadKey((k) => k + 1);
  };

  const openExternal = () => {
    if (url) window.open(url, "_blank", "noopener");
  };

  const ctl = mobile ? "h-10" : "h-7";
  const btn = mobile ? "size-10 max-md:size-10" : undefined;

  return (
    <div className="flex h-full min-h-0 flex-col bg-background text-[13px]">
      <div className={cn("flex shrink-0 items-center gap-1 px-2", mobile ? "py-2" : "py-1.5")}>
        <IconBtn label="Back" className={btn} disabled={index <= 0} onClick={() => go(-1)}>
          <Icon name="arrow-left" />
        </IconBtn>
        <IconBtn label="Forward" className={btn} disabled={index >= history.length - 1} onClick={() => go(1)}>
          <Icon name="arrow-right" />
        </IconBtn>
        <IconBtn label="Reload" className={btn} disabled={!url} onClick={reload}>
          <Icon name="refresh" />
        </IconBtn>
        <form
          className="min-w-0 flex-1"
          onSubmit={(e) => {
            e.preventDefault();
            navigate(address);
            inputRef.current?.blur();
          }}
        >
          <div
            className={cn(
              "flex min-w-0 items-center gap-1.5 rounded-[6px] bg-background px-2 shadow-input transition-shadow focus-within:shadow-[0_0_0_1px_var(--ring)]",
              ctl,
              invalid && "shadow-[0_0_0_1px_var(--destructive)]",
            )}
          >
            <span className="shrink-0 text-icon-muted">
              <Icon name="globe" size={14} />
            </span>
            <input
              ref={inputRef}
              value={address}
              onChange={(e) => {
                setAddress(e.target.value);
                if (invalid) setInvalid(false);
              }}
              onFocus={(e) => e.currentTarget.select()}
              placeholder="localhost:3000"
              aria-label="Address"
              aria-invalid={invalid || undefined}
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              inputMode="url"
              className="touch-input h-full min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-faint"
            />
          </div>
        </form>
        <IconBtn label="Open in browser" className={btn} disabled={!url} onClick={openExternal}>
          <Icon name="outline-arrow-up-right" />
        </IconBtn>
      </div>

      {url && !isLocal(url) && (
        <div className="shrink-0 px-3 pb-1.5 text-[12px] text-muted-foreground">Some sites block previews; use Open in browser.</div>
      )}

      <div className="relative min-h-0 flex-1 border-t border-border">
        {url && loading && (
          <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-0.5 overflow-hidden">
            <div className="h-full w-1/3 animate-pulse bg-ring" />
          </div>
        )}
        {url ? (
          <iframe
            key={`${url}#${reloadKey}`}
            src={url}
            title="Browser preview"
            className="size-full border-0 bg-white"
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-modals allow-downloads"
            referrerPolicy="no-referrer"
            onLoad={() => setLoading(false)}
            onError={() => setLoading(false)}
          />
        ) : (
          <div className="flex size-full flex-col items-center justify-center gap-3 p-6 text-center">
            <div className="text-muted-foreground">Preview a local dev server</div>
            <div className="flex flex-wrap justify-center gap-1.5">
              {QUICK_PORTS.map((port) => (
                <Btn key={port} variant="neutral" className={mobile ? "h-10 max-md:h-10" : undefined} onClick={() => navigate(String(port))}>
                  :{port}
                </Btn>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
