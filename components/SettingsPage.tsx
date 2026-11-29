"use client";

import { useEffect, useRef, useState } from "react";
import type { ClaudeStatus, Settings } from "@/shared/types";
import { Icon } from "@/components/Icon";
import { DropdownMenu, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { MenuSurface, TOUCH_SWITCHES } from "@/components/settings-ui";
import { NAV, pageOf, type SettingsPageId } from "@/components/settings/catalog";
import { useIsMobile } from "@/lib/use-mobile";
import { SearchField, SearchResults, reveal, useResults } from "@/components/settings/search";
import type { SearchResult } from "@/components/settings/catalog";
import { AccountPage } from "@/components/settings/AccountPage";
import { AboutPage, AppearancePage, ExtensionsPage, NotificationsPage, PairingPage, PreferencesPage, ProvidersPage, ServersPage, ShortcutsPage } from "@/components/settings/pages";
import { cn } from "@/lib/utils";

export type { SettingsPageId } from "@/components/settings/catalog";

interface Props {
  settings: Settings;
  status: ClaudeStatus | null;
  theme: "dark" | "light";
  onTheme: (t: "dark" | "light") => void;
  onChange: (key: string, value: string) => void;
  onBack: () => void;
  initial?: SettingsPageId;
}

/** opencode's back button: 28px row, muted until hovered. */
function BackButton({ label, onClick }: { label: string; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-7 shrink-0 items-center gap-2 rounded-[6px] px-1.5 text-left text-[13px] text-muted-foreground outline-none transition-colors hover:bg-accent hover:text-foreground focus-visible:bg-accent focus-visible:text-foreground focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Icon name="arrow-left" />
      <span>{label}</span>
    </button>
  );
}

/** The page bodies, shared by the desktop and phone layouts. */
function PageBody({ page, settings, status, theme, onTheme, onChange }: Omit<Props, "onBack" | "initial"> & { page: SettingsPageId }) {
  return (
    <>
      {page === "account" && <AccountPage />}
      {page === "preferences" && <PreferencesPage settings={settings} onChange={onChange} />}
      {page === "appearance" && <AppearancePage theme={theme} onTheme={onTheme} />}
      {page === "notifications" && <NotificationsPage />}
      {page === "shortcuts" && <ShortcutsPage />}
      {page === "providers" && <ProvidersPage settings={settings} onChange={onChange} />}
      {page === "extensions" && <ExtensionsPage />}
      {page === "servers" && <ServersPage status={status} />}
      {page === "pairing" && <PairingPage />}
      {page === "about" && <AboutPage status={status} />}
    </>
  );
}

/** Phone page list: one card per nav group, 48px rows with icon, label and chevron (opencode's mobile settings list). */
function PageList({ onOpen }: { onOpen: (id: SettingsPageId) => void }) {
  return (
    <nav aria-label="Settings pages" className="flex flex-col gap-5">
      {NAV.map((g, i) => (
        <div key={i} className="overflow-hidden rounded-[10px] bg-layer-1 shadow-[inset_0_0_0_0.5px_var(--border)]">
          {g.items.map((it) => (
            <button
              key={it.id}
              type="button"
              onClick={() => onOpen(it.id)}
              className="group/item flex h-12 w-full items-center gap-3 pl-4 text-left text-[15px] text-foreground outline-none transition-colors active:bg-accent focus-visible:bg-accent"
            >
              <Icon name={it.icon} className="shrink-0 text-muted-foreground" />
              <span className="flex h-full min-w-0 flex-1 items-center gap-3 border-b-[0.5px] border-border pr-3 group-last/item:border-b-0">
                <span className="min-w-0 flex-1 truncate">{it.label}</span>
                <Icon name="chevron-right" className="shrink-0 text-faint" />
              </span>
            </button>
          ))}
        </div>
      ))}
    </nav>
  );
}

/**
 * Full-page settings, laid out like opencode's settings screen: a sticky 256px sidebar (back, search, grouped tabs)
 * beside a 728px content column, both centred in the same 1056px frame as the home page. Under 800px of width the
 * sidebar becomes a top bar with a page menu.
 *
 * Phones (useIsMobile, below 768px) get opencode's mobile pattern instead: a full-screen list of pages under a search
 * field, and tapping a page pushes it full screen under a bar with a back chevron and the page title. Opening
 * settings generically (initial "preferences") starts on the list; opening a specific page (Extensions, Pairing…)
 * goes straight to it.
 */
export function SettingsPage({ settings, status, theme, onTheme, onChange, onBack, initial = "preferences" }: Props) {
  const mobile = useIsMobile();
  const [page, setPage] = useState<SettingsPageId>(initial);
  // Phone only: whether the page list or a pushed page is showing.
  const [view, setView] = useState<"list" | "page">(initial === "preferences" ? "list" : "page");
  const [query, setQuery] = useState("");
  const search = useResults(query);
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => {
    root.current?.focus({ preventScroll: true });
  }, []);

  const open = (next: SettingsPageId) => {
    if (next !== page) scroller.current?.scrollTo({ top: 0 });
    setPage(next);
    setView("page");
  };

  const pick = (r: SearchResult) => {
    search.setActive(search.results.indexOf(r));
    open(r.page);
    if (r.kind === "setting") reveal(r.id);
  };

  const back = () => {
    if (query) {
      setQuery("");
      return;
    }
    onBack();
  };

  const current = pageOf(page);
  const body = <PageBody page={page} settings={settings} status={status} theme={theme} onTheme={onTheme} onChange={onChange} />;

  if (mobile)
    return (
      <div
        ref={root}
        tabIndex={-1}
        data-testid="settings-screen"
        className={cn("@container flex min-h-0 min-w-0 flex-1 overflow-hidden rounded-[10px] bg-background shadow-raised outline-none", TOUCH_SWITCHES)}
      >
        {view === "list" ? (
          <div key="list" ref={scroller} className="flex h-full w-full min-w-0 flex-col overflow-y-auto overflow-x-hidden overscroll-contain">
            <div className="sticky top-0 z-20 flex h-12 shrink-0 items-center bg-background px-2">
              <button
                type="button"
                onClick={onBack}
                className="flex h-11 items-center gap-2 rounded-[8px] px-2 text-[15px] text-muted-foreground outline-none active:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Icon name="arrow-left" />
                Back to app
              </button>
            </div>
            <div className="flex flex-col gap-4 px-4 pb-[calc(24px+env(safe-area-inset-bottom))]">
              <h1 className="px-1 pt-1 text-[22px] font-semibold leading-7 text-foreground">Settings</h1>
              <SearchField ref={input} touch surface="field" value={query} onChange={setQuery} placeholder="Search settings" onKeyDown={(e) => search.onKeyDown(e, pick)} />
              {query.trim() ? (
                <div className="-mx-1">
                  <SearchResults touch query={query} results={search.results} active={search.active} onPick={pick} onHover={search.setActive} />
                </div>
              ) : (
                <PageList onOpen={open} />
              )}
            </div>
          </div>
        ) : (
          <div key={`page-${page}`} ref={scroller} className="flex h-full w-full min-w-0 flex-col overflow-y-auto overflow-x-hidden overscroll-contain">
            <div className="sticky top-0 z-20 flex h-12 shrink-0 items-center gap-1 border-b-[0.5px] border-border bg-background pl-1 pr-4">
              <button
                type="button"
                aria-label="Back to settings"
                onClick={() => setView("list")}
                className="flex size-11 shrink-0 items-center justify-center rounded-[8px] text-muted-foreground outline-none active:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
              >
                <Icon name="chevron-left" size={20} />
              </button>
              <h1 className="min-w-0 truncate text-[15px] font-semibold text-foreground">{current.label}</h1>
            </div>
            <main className="flex min-h-0 w-full min-w-0 flex-1 flex-col duration-150 animate-in fade-in-0 slide-in-from-right-4 motion-reduce:animate-none">{body}</main>
          </div>
        )}
      </div>
    );

  return (
    <div
      ref={root}
      tabIndex={-1}
      data-testid="settings-screen"
      className="@container flex min-h-0 min-w-0 flex-1 overflow-hidden rounded-[10px] bg-background shadow-raised outline-none"
      onKeyDown={(e) => {
        // Typing anywhere on the page starts a settings search, as in opencode.
        const t = e.target as HTMLElement;
        if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.key.length !== 1 || !e.key.trim()) return;
        if (t.closest("input, textarea, select, [contenteditable=true], [role=menu], [role=listbox]")) return;
        if (!input.current || input.current.offsetParent === null) return;
        e.preventDefault();
        setQuery((q) => q + e.key);
        input.current.focus({ preventScroll: true });
      }}
    >
      <div
        ref={scroller}
        className={cn(
          "flex h-full w-full min-w-0 flex-col overflow-y-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden",
          "@min-[800px]:flex-row @min-[800px]:items-start @min-[800px]:px-6",
          "@min-[1008px]:px-[max(24px,calc((100%_-_1056px)/2_+_24px))]",
        )}
      >
        {/* Narrow: top bar with back and a page menu. */}
        <div className="sticky top-0 z-20 flex h-12 shrink-0 items-center justify-between gap-4 border-b-[0.5px] border-border bg-background px-2 @min-[800px]:hidden">
          <BackButton label="Back to app" onClick={onBack} />
          <DropdownMenu>
            <DropdownMenuTrigger className="flex h-7 min-w-0 items-center gap-1.5 rounded-[6px] px-2.5 text-[13px] font-medium text-foreground shadow-[inset_0_0_0_1px_var(--border)] outline-none hover:bg-accent data-[popup-open]:bg-accent">
              <Icon name={current.icon} className="text-faint" />
              <span className="truncate">{current.label}</span>
              <Icon name="chevron-down" className="text-faint" />
            </DropdownMenuTrigger>
            <MenuSurface className="max-w-[calc(100vw-32px)]">
              <DropdownMenuRadioGroup value={page} onValueChange={(v) => open(v as SettingsPageId)}>
                {NAV.map((g, i) => (
                  <div key={i}>
                    {i > 0 && <DropdownMenuSeparator className="my-0.5" />}
                    {g.items.map((it) => (
                      <DropdownMenuRadioItem key={it.id} value={it.id} className="h-7 gap-2 rounded-[4px] py-0 pl-3 pr-8 text-[13px] focus:bg-accent">
                        <Icon name={it.icon} className="text-faint" />
                        {it.label}
                      </DropdownMenuRadioItem>
                    ))}
                  </div>
                ))}
              </DropdownMenuRadioGroup>
            </MenuSurface>
          </DropdownMenu>
        </div>

        {/* Wide: sticky sidebar. */}
        <aside className="sticky top-0 hidden h-full w-60 min-w-60 shrink-0 self-start pb-12 pl-4 pr-6 pt-[50px] @min-[800px]:block @min-[1008px]:w-64 @min-[1008px]:min-w-64 @min-[1008px]:pl-0 @min-[1008px]:pr-3">
          <nav className="flex h-full w-full flex-col gap-4">
            <div className="mb-7">
              <BackButton label={query ? "Back to settings" : "Back to app"} onClick={back} />
            </div>
            <SearchField ref={input} value={query} onChange={setQuery} onKeyDown={(e) => search.onKeyDown(e, pick)} />
            {query.trim() ? (
              <SearchResults query={query} results={search.results} active={search.active} onPick={pick} onHover={search.setActive} />
            ) : (
              <div role="tablist" aria-orientation="vertical" className="flex min-h-0 w-full flex-col gap-4 overflow-y-auto [scrollbar-width:none]">
                {NAV.map((g, i) => (
                  <div key={i} className="flex w-full flex-col gap-1">
                    {g.items.map((it) => {
                      const selected = page === it.id;
                      return (
                        <button
                          key={it.id}
                          type="button"
                          role="tab"
                          aria-selected={selected}
                          onClick={() => open(it.id)}
                          className={cn(
                            "flex h-7 w-full shrink-0 items-center gap-2 rounded-[6px] px-1.5 text-left text-[13px] outline-none transition-colors duration-100 focus-visible:ring-2 focus-visible:ring-ring",
                            selected ? "bg-layer-2 text-foreground" : "text-muted-foreground hover:bg-accent hover:text-foreground",
                          )}
                        >
                          <Icon name={it.icon} className={selected ? "text-foreground" : "text-faint"} />
                          {it.label}
                        </button>
                      );
                    })}
                  </div>
                ))}
              </div>
            )}
          </nav>
        </aside>

        {/* Content column. The 4px inline padding leaves room for raised card shadows. */}
        <main className="flex min-h-full w-full min-w-0 max-w-[728px] flex-1 flex-col px-0 @min-[800px]:px-1 @min-[1008px]:-mr-1 @min-[1008px]:ml-7">
          {body}
        </main>
      </div>
    </div>
  );
}
