"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Icon } from "@/components/Icon";
import { Btn } from "@/components/settings-ui";
import { IconButton } from "@/components/shell/IconButton";
import { cn } from "@/lib/utils";

const STORAGE_KEY = "localclaw.browser.url";
const QUICK_PORTS = [3000, 5173, 8080, 4321];

/** Electron's <webview> element (desktop only; enabled with webviewTag in the main process). */
interface WebviewEl extends HTMLElement {
  src: string;
  loadURL(url: string): Promise<void>;
  getURL(): string;
  getTitle(): string;
  canGoBack(): boolean;
  canGoForward(): boolean;
  goBack(): void;
  goForward(): void;
  reload(): void;
  stop(): void;
}

/**
 * Turn what the user typed into an http(s) URL. Ports and local hosts become http://localhost…, things that look like
 * addresses get https://, and anything else (words, phrases) becomes a Google search, like a browser's address bar.
 */
function toUrl(raw: string): string | null {
  const input = raw.trim();
  if (!input) return null;
  const search = () => `https://www.google.com/search?q=${encodeURIComponent(input)}`;
  if (/\s/.test(input)) return search();
  let candidate: string;
  if (/^\d{2,5}$/.test(input)) candidate = `http://localhost:${input}`;
  else if (/^[a-z][a-z\d+.-]*:\/\//i.test(input)) candidate = input;
  else if (/^(localhost|127\.0\.0\.1|0\.0\.0\.0|\[::1\])(:\d+)?(\/|$)/i.test(input)) candidate = `http://${input}`;
  else if (/^[^\s/]+:\d+(\/|$)/.test(input)) candidate = `http://${input}`;
  else if (/^[^\s/]+\.[a-z]{2,}(\/|$|:|\?)/i.test(input)) candidate = `https://${input}`;
  else return search();
  try {
    const url = new URL(candidate);
    if (url.protocol !== "http:" && url.protocol !== "https:") return null;
    return url.hostname ? url.toString() : null;
  } catch {
    return search();
  }
}

function readStored(): string | null {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return v ? toUrl(v) : null;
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

/** What the browser tab shows in the panel's tab strip: the page title and, on desktop, the site's favicon. */
export interface BrowserPage {
  title: string;
  favicon?: string;
}

/** In-panel browser. Desktop: a real embedded browser (any site, its own back/forward). Elsewhere: an iframe preview. */
export function BrowserView({ mobile, onTitle }: { mobile?: boolean; onTitle?: (page: BrowserPage | null) => void }) {
  const desktop = typeof window !== "undefined" && !!window.localclaw;
  const [url, setUrl] = useState<string | null>(null);
  const [address, setAddress] = useState("");
  const [loading, setLoading] = useState(false);
  const [nav, setNav] = useState({ back: false, forward: false });
  const [reloadKey, setReloadKey] = useState(0); // iframe fallback only
  const [frameHist, setFrameHist] = useState<{ list: string[]; i: number }>({ list: [], i: -1 });
  const inputRef = useRef<HTMLInputElement>(null);
  const viewRef = useRef<WebviewEl | null>(null);
  const editing = useRef(false);

  useEffect(() => {
    const stored = readStored();
    if (stored) {
      setUrl(stored);
      setAddress(stored);
      setFrameHist({ list: [stored], i: 0 });
    }
  }, []);

  // Follow the webview: address bar, back/forward state and loading bar track what the page actually does.
  useEffect(() => {
    const wv = viewRef.current;
    if (!desktop || !wv) return;
    const sync = () => {
      try {
        const u = wv.getURL();
        if (u && !editing.current) setAddress(u);
        if (u) writeStored(u);
        setNav({ back: wv.canGoBack(), forward: wv.canGoForward() });
      } catch {
        /* not attached yet */
      }
    };
    const start = () => setLoading(true);
    const stop = () => {
      setLoading(false);
      sync();
    };
    wv.addEventListener("did-start-loading", start);
    wv.addEventListener("did-stop-loading", stop);
    wv.addEventListener("did-navigate", sync);
    wv.addEventListener("did-navigate-in-page", sync);
    return () => {
      wv.removeEventListener("did-start-loading", start);
      wv.removeEventListener("did-stop-loading", stop);
      wv.removeEventListener("did-navigate", sync);
      wv.removeEventListener("did-navigate-in-page", sync);
    };
  }, [desktop, url === null]); // eslint-disable-line react-hooks/exhaustive-deps

  // Report the page title (and favicon on desktop) for the tab label. The iframe can't read a cross-origin title, so it
  // reports the host instead.
  const titleRef = useRef(onTitle);
  useEffect(() => {
    titleRef.current = onTitle;
  });
  const favicon = useRef<string | undefined>(undefined);
  useEffect(() => {
    if (!url) {
      titleRef.current?.(null);
      return;
    }
    let host = url;
    try {
      host = new URL(url).host;
    } catch {
      /* keep the raw url */
    }
    const wv = viewRef.current;
    if (!desktop || !wv) {
      titleRef.current?.({ title: host });
      return;
    }
    const report = (title?: string) => {
      let t = title ?? "";
      if (!t) {
        try {
          t = wv.getTitle();
        } catch {
          /* not attached yet */
        }
      }
      titleRef.current?.({ title: t || host, favicon: favicon.current });
    };
    const onTitleEv = (e: Event) => report((e as Event & { title?: string }).title);
    const onFavicon = (e: Event) => {
      favicon.current = (e as Event & { favicons?: string[] }).favicons?.[0];
      report();
    };
    const onNavigate = () => {
      favicon.current = undefined;
    };
    const onStop = () => report();
    wv.addEventListener("page-title-updated", onTitleEv);
    wv.addEventListener("page-favicon-updated", onFavicon);
    wv.addEventListener("did-navigate", onNavigate);
    wv.addEventListener("did-stop-loading", onStop);
    titleRef.current?.({ title: host });
    return () => {
      wv.removeEventListener("page-title-updated", onTitleEv);
      wv.removeEventListener("page-favicon-updated", onFavicon);
      wv.removeEventListener("did-navigate", onNavigate);
      wv.removeEventListener("did-stop-loading", onStop);
    };
  }, [desktop, url]);

  const navigate = useCallback(
    (raw: string) => {
      const next = toUrl(raw);
      if (!next) return;
      setAddress(next);
      writeStored(next);
      const wv = viewRef.current;
      if (desktop && wv && url) {
        void wv.loadURL(next).catch(() => {});
        return;
      }
      setUrl(next);
      setLoading(true);
      setFrameHist((h) => ({ list: [...h.list.slice(0, h.i + 1), next], i: h.i + 1 }));
    },
    [desktop, url],
  );

  const goFrame = (delta: number) => {
    const i = frameHist.i + delta;
    if (i < 0 || i >= frameHist.list.length) return;
    setFrameHist((h) => ({ ...h, i }));
    setUrl(frameHist.list[i]);
    setAddress(frameHist.list[i]);
    setLoading(true);
  };

  const back = () => (desktop ? viewRef.current?.goBack() : goFrame(-1));
  const forward = () => (desktop ? viewRef.current?.goForward() : goFrame(1));
  const reload = () => {
    if (!url) return;
    if (desktop) viewRef.current?.reload();
    else {
      setLoading(true);
      setReloadKey((k) => k + 1);
    }
  };
  const current = () => (desktop ? (viewRef.current?.getURL() ?? url) : url);

  const canBack = desktop ? nav.back : frameHist.i > 0;
  const canForward = desktop ? nav.forward : frameHist.i < frameHist.list.length - 1;
  const ctl = mobile ? "h-10" : "h-7";
  const btn = mobile ? "size-10" : undefined;

  return (
    <div className="flex h-full min-h-0 flex-col bg-background text-[13px]">
      {/* opencode browser-bar: 44px, 12px inset, 8px gaps, hairline muted divider. */}
      <div data-component="browser-bar" className={cn("flex shrink-0 items-center gap-2 border-b-[0.5px] border-border-muted px-3", mobile ? "h-14" : "h-11")}>
        <div className="flex shrink-0 items-center gap-1">
          <IconButton aria-label="Back" title="Back" className={btn} disabled={!canBack} onClick={back}>
            <Icon name="arrow-left" />
          </IconButton>
          <IconButton aria-label="Forward" title="Forward" className={btn} disabled={!canForward} onClick={forward}>
            <Icon name="arrow-right" />
          </IconButton>
        </div>
        <IconButton aria-label="Reload" title="Reload" className={btn} disabled={!url} onClick={reload}>
          <Icon name="outline-rotate-clockwise" />
        </IconButton>
        <form
          className="min-w-0 flex-1"
          onSubmit={(e) => {
            e.preventDefault();
            editing.current = false;
            navigate(address);
            inputRef.current?.blur();
          }}
        >
          {/* opencode browser-address: 28px, 6px radius, layer-01 fill, focus outline in border-focus. */}
          <div
            data-component="browser-address"
            className={cn(
              "flex min-w-0 cursor-text items-center gap-1.5 rounded-[6px] bg-layer-1 px-2 text-[13px] font-[440] leading-4 tracking-[-0.04px] outline outline-1 outline-transparent transition-[outline-color] duration-[85ms] ease-out hover:bg-layer-2 focus-within:bg-layer-1 focus-within:outline-ring",
              ctl,
            )}
            onClick={() => inputRef.current?.focus()}
          >
            <span className="shrink-0 text-icon-muted">
              <Icon name="globe" size={16} />
            </span>
            <input
              ref={inputRef}
              value={address}
              onChange={(e) => {
                editing.current = true;
                setAddress(e.target.value);
              }}
              onFocus={(e) => e.currentTarget.select()}
              onBlur={() => {
                editing.current = false;
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  editing.current = false;
                  setAddress(current() ?? "");
                  e.currentTarget.blur();
                }
              }}
              placeholder="Search or enter address"
              aria-label="Address"
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              className="touch-input h-full min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-faint"
            />
          </div>
        </form>
        <div className="flex shrink-0 items-center gap-1">
          <IconButton
            aria-label="Open in browser"
            title="Open in browser"
            className={btn}
            disabled={!url}
            onClick={() => {
              const u = current();
              if (u) window.open(u, "_blank", "noopener");
            }}
          >
            <Icon name="outline-arrow-up-right" />
          </IconButton>
        </div>
      </div>

      <div className="relative min-h-0 flex-1">
        {url && loading && (
          <div className="pointer-events-none absolute inset-x-0 top-0 z-10 h-0.5 overflow-hidden">
            <div className="h-full w-1/3 animate-pulse bg-ring" />
          </div>
        )}
        {url ? (
          desktop ? (
            // Separate, persistent session so sites you sign in to here stay signed in, isolated from Firecave itself.
            <webview
              ref={(el) => void (viewRef.current = el as unknown as WebviewEl | null)}
              src={url}
              partition="persist:firecave-browser"
              className="flex size-full"
            />
          ) : (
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
          )
        ) : (
          <div className="flex size-full flex-col items-center justify-center gap-3 p-6 text-center">
            <Icon name="globe" size={18} className="text-icon-muted" />
            <div className="flex flex-col gap-1">
              <div className="text-[14px] font-medium text-foreground">Open a page</div>
              <div className="text-muted-foreground">Preview your app, read docs, or browse the web.</div>
            </div>
            <div className="flex flex-wrap justify-center gap-1.5">
              {QUICK_PORTS.map((port) => (
                <Btn key={port} variant="neutral" className={mobile ? "h-10 max-md:h-10" : undefined} onClick={() => navigate(String(port))}>
                  localhost:{port}
                </Btn>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
