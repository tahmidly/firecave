"use client";

import { forwardRef, useEffect, useMemo, useState } from "react";
import { Icon } from "@/components/Icon";
import { cn } from "@/lib/utils";
import { pageOf, rank, type SearchResult } from "./catalog";

/** opencode's sidebar search field: transparent until hovered, focused or filled; magnifier inset to line up with the tabs. */
export const SearchField = forwardRef<
  HTMLInputElement,
  {
    value: string;
    onChange: (v: string) => void;
    onKeyDown?: (e: React.KeyboardEvent<HTMLInputElement>) => void;
    placeholder?: string;
    className?: string;
    surface?: "sidebar" | "field";
    /** Phone size: 40px tall with a bigger clear button. */
    touch?: boolean;
  }
>(function SearchField({ value, onChange, onKeyDown, placeholder = "Search", className, surface = "sidebar", touch }, ref) {
  return (
    <div
      className={cn(
        "group/search flex h-7 w-full shrink-0 items-center rounded-[6px] text-[13px] transition-colors",
        surface === "field" && "max-md:h-9",
        touch && "h-10 rounded-[8px] max-md:h-10",
        surface === "sidebar" ? "hover:bg-accent focus-within:bg-accent" : "bg-background shadow-btn focus-within:shadow-[0_0_0_1px_var(--ring)]",
        surface === "sidebar" && value && "bg-accent",
        className,
      )}
    >
      <span className={cn("flex shrink-0 items-center pl-1.5 pr-0.5 text-faint", touch && "pl-3")}>
        <Icon name="magnifying-glass" />
      </span>
      <input
        ref={ref}
        type="search"
        value={value}
        spellCheck={false}
        autoComplete="off"
        aria-label={placeholder}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape" && value) {
            e.preventDefault();
            e.stopPropagation();
            onChange("");
            return;
          }
          onKeyDown?.(e);
        }}
        className="touch-input h-full min-w-0 flex-1 bg-transparent px-1.5 text-foreground outline-none placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <button
          type="button"
          aria-label="Clear search"
          onClick={() => onChange("")}
          className={cn("mr-0.5 flex size-6 shrink-0 items-center justify-center rounded-[4px] text-faint hover:text-foreground", touch && "mr-1 size-8")}
        >
          <Icon name="close" size={14} />
        </button>
      )}
    </div>
  );
});

/** Highlight the matched part of a result title. */
function Highlight({ text, query }: { text: string; query: string }) {
  const i = text.toLowerCase().indexOf(query.trim().toLowerCase());
  if (!query.trim() || i < 0) return <>{text}</>;
  const n = query.trim().length;
  return (
    <>
      {text.slice(0, i)}
      <span className="text-foreground">{text.slice(i, i + n)}</span>
      {text.slice(i + n)}
    </>
  );
}

/** Results list that replaces the page tabs while a query is typed. Arrow keys are driven by the field (see useResults). */
export function SearchResults({
  query,
  results,
  active,
  onPick,
  onHover,
  touch,
}: {
  query: string;
  results: SearchResult[];
  active: number;
  onPick: (r: SearchResult) => void;
  onHover: (i: number) => void;
  /** Phone size: 44px rows, no hover or keyboard highlight. */
  touch?: boolean;
}) {
  if (!results.length)
    return (
      <div className={cn("flex h-7 items-center gap-1 overflow-hidden whitespace-pre px-2 text-[13px] text-muted-foreground", touch && "h-11 px-3")}>
        No results for <span className="min-w-0 truncate text-foreground">&quot;{query.trim()}&quot;</span>
      </div>
    );
  let lastKind: SearchResult["kind"] | null = null;
  return (
    <div role="listbox" aria-label="Settings results" className="flex min-h-0 flex-col gap-1 overflow-y-auto">
      {results.map((r, i) => {
        const header = r.kind !== lastKind;
        lastKind = r.kind;
        const page = pageOf(r.page);
        return (
          <div key={r.id} className="contents">
            {header && <div className={cn("flex h-7 shrink-0 items-center px-1.5 text-[13px] text-faint", touch && "h-9 px-3")}>{r.kind === "page" ? "Pages" : "Settings"}</div>}
            <button
              type="button"
              role="option"
              aria-selected={!touch && i === active}
              onMouseEnter={touch ? undefined : () => onHover(i)}
              onClick={() => onPick(r)}
              className={cn(
                "flex h-7 w-full shrink-0 items-center gap-2 rounded-[6px] px-1.5 text-left text-[13px] text-muted-foreground transition-colors",
                touch ? "h-11 gap-3 rounded-[8px] px-3 text-[15px] text-foreground active:bg-accent" : i === active && "bg-layer-2 text-foreground",
              )}
            >
              <Icon name={page.icon} className={!touch && i === active ? "text-foreground" : "text-faint"} />
              <span className="min-w-0 truncate">
                <Highlight text={r.title} query={query} />
              </span>
              {r.kind === "setting" && <span className="ml-auto shrink-0 pl-2 text-[12px] text-faint">{page.label}</span>}
            </button>
          </div>
        );
      })}
    </div>
  );
}

/** Search state: ranked results and the keyboard-highlighted index. */
export function useResults(query: string) {
  const results = useMemo(() => rank(query), [query]);
  const [active, setActive] = useState(0);
  useEffect(() => setActive(0), [query]);
  const onKeyDown = (e: React.KeyboardEvent<HTMLInputElement>, pick: (r: SearchResult) => void) => {
    if (!results.length) return;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((a) => (a + 1) % results.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((a) => (a - 1 + results.length) % results.length);
    } else if (e.key === "Enter") {
      e.preventDefault();
      pick(results[active] ?? results[0]);
    }
  };
  return { results, active, setActive, onKeyDown };
}

/** Scroll a row into view and flash it, like opencode's settings-search-reveal. */
export function reveal(id: string) {
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      const el = document.querySelector<HTMLElement>(`[data-search-id="${CSS.escape(id)}"]`);
      if (!el) return;
      el.scrollIntoView({ block: "center", behavior: "smooth" });
      const flash = el.querySelector<HTMLElement>(':scope > [data-slot="flash"]');
      flash?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 1800, easing: "ease-out" });
    }),
  );
}
