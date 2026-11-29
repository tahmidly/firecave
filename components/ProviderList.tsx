"use client";

import { useEffect, useRef, useState } from "react";
import type { ProviderStatus } from "@/shared/types";
import { Icon } from "@/components/Icon";
import { cn } from "@/lib/utils";
import { AgentIcon } from "@/components/settings/agent-icons";

/** Small brand glyph per provider (shared with the Agents list); falls back to a letter tile. */
export function ProviderGlyph({ id, name, dim }: { id: string; name: string; dim?: boolean }) {
  return <AgentIcon id={id} name={name} dim={dim} />;
}

function SectionLabel({ children }: { children: React.ReactNode }) {
  return <div className="flex h-7 items-center px-3 text-[12px] text-faint">{children}</div>;
}

/** Dropdown picker of CLI providers. Checked = shown in the composer's model menu (Claude Code always on). */
export function ProviderList({
  providers,
  enabled,
  onToggle,
}: {
  providers: ProviderStatus[] | null;
  enabled: Set<string>;
  onToggle: (id: string, on: boolean) => void;
}) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const root = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    search.current?.focus();
    const onDown = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const isOn = (p: ProviderStatus) => p.id === "claude" || enabled.has(p.id);
  const match = (p: ProviderStatus) => p.name.toLowerCase().includes(q.trim().toLowerCase());
  const installed = (providers ?? []).filter((p) => p.installed && match(p));
  const missing = (providers ?? []).filter((p) => !p.installed && match(p));
  const active = (providers ?? []).filter((p) => p.installed && isOn(p));

  return (
    <div ref={root} className="relative w-full max-w-[440px]">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        aria-expanded={open}
        className={cn(
          "flex h-8 w-full items-center gap-2 rounded-[6px] bg-background pl-2 pr-1.5 max-md:h-10 text-left text-[13px] text-foreground shadow-btn outline-none transition-colors hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring",
          open && "bg-accent",
        )}
      >
        {providers === null ? (
          <span className="text-faint">Looking for installed CLIs…</span>
        ) : (
          <>
            <span className="flex shrink-0 -space-x-1">
              {active.map((p) => (
                <ProviderGlyph key={p.id} id={p.id} name={p.name} />
              ))}
            </span>
            <span className="truncate">{active.map((p) => p.name).join(", ") || "No provider"}</span>
          </>
        )}
        <Icon name="chevron-down" className={cn("ml-auto shrink-0 text-faint transition-transform", open && "rotate-180")} size={16} />
      </button>

      {open && (
        <div className="absolute left-0 right-0 top-full z-50 mt-1.5 overflow-hidden rounded-[6px] bg-layer-1 text-foreground shadow-floating">
          <div className="flex h-8 items-center gap-1 border-b-[0.5px] max-md:h-10 border-border pl-2.5 pr-2">
            <Icon name="magnifying-glass" className="text-faint" />
            <input
              ref={search}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Search providers"
              className="touch-input h-full min-w-0 flex-1 bg-transparent px-1 text-[13px] text-foreground outline-none placeholder:text-muted-foreground"
            />
          </div>
          <div className="max-h-72 overflow-y-auto p-0.5">
            {installed.length > 0 && <SectionLabel>Installed</SectionLabel>}
            {installed.map((p) => {
              const always = p.id === "claude";
              const on = isOn(p);
              return (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => !always && onToggle(p.id, !on)}
                  title={[p.path, p.hint].filter(Boolean).join("\n") || undefined}
                  aria-pressed={on}
                  className="flex h-7 w-full items-center gap-2 rounded-[4px] pl-3 pr-1.5 text-left text-[13px] outline-none hover:bg-accent focus-visible:bg-accent max-md:h-11"
                >
                  <ProviderGlyph id={p.id} name={p.name} />
                  <span>{p.name}</span>
                  {p.version && <span className="text-[12px] text-faint">{p.version.split(" ")[0]}</span>}
                  <span className="ml-auto flex items-center gap-2">
                    {!p.loggedIn && <span className="text-[12px] text-warning">Sign in needed</span>}
                    <Icon name="check" className={cn(!on && "invisible")} />
                  </span>
                </button>
              );
            })}

            {missing.length > 0 && <SectionLabel>Not installed</SectionLabel>}
            {missing.map((p) => (
              <div key={p.id} className="flex h-7 items-center gap-2 rounded-[4px] pl-3 pr-1.5 text-[13px] text-faint" title={p.hint}>
                <ProviderGlyph id={p.id} name={p.name} dim />
                <span>{p.name}</span>
              </div>
            ))}

            {installed.length + missing.length === 0 && <div className="flex h-7 items-center justify-center px-3 text-[13px] text-muted-foreground">No providers match</div>}
          </div>
        </div>
      )}
    </div>
  );
}
