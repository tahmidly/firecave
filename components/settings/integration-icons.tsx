import { siAsana, siForgejo, siGithub, siGitlab, siJira, siLinear, siNotion, siPlane, siTrello } from "simple-icons";
import { cn } from "@/lib/utils";

/*
 * Brand marks for Settings → Extensions → Integrations. Logos come from simple-icons (CC0). Services that simple-icons
 * doesn't ship (Monday.com, YouTrack, Featurebase, Plain) get a neutral monogram instead of a copy of their logo.
 */

interface Mark {
  path: string;
  /** Brand color, or undefined to follow the text color (near-black logos that must work in dark mode). */
  color?: string;
}

const brand = (icon: { path: string; hex: string }, mono = false): Mark => ({ path: icon.path, color: mono ? undefined : `#${icon.hex}` });

const MARKS: Record<string, Mark> = {
  github: brand(siGithub, true),
  gitlab: brand(siGitlab),
  linear: brand(siLinear),
  jira: brand(siJira),
  plane: brand(siPlane, true),
  forgejo: brand(siForgejo),
  trello: brand(siTrello),
  asana: brand(siAsana),
  notion: brand(siNotion, true),
};

/** 48px rounded tile holding a service's logo (or monogram). */
export function IntegrationLogo({ id, name, size = 48, className }: { id: string; name: string; size?: number; className?: string }) {
  const mark = MARKS[id];
  return (
    <span
      aria-hidden
      style={{ width: size, height: size }}
      className={cn(
        "flex shrink-0 items-center justify-center rounded-[8px] bg-background text-foreground shadow-[inset_0_0_0_0.5px_var(--border)]",
        className,
      )}
    >
      {mark ? (
        <svg viewBox="0 0 24 24" width={Math.round(size / 2)} height={Math.round(size / 2)} role="img">
          <path d={mark.path} fill={mark.color ?? "currentColor"} />
        </svg>
      ) : (
        <span className="select-none font-semibold leading-none text-muted-foreground" style={{ fontSize: Math.round(size * 0.36) }}>
          {monogram(name)}
        </span>
      )}
    </span>
  );
}

/** "Monday.com" → "M", "YouTrack" → "YT". */
function monogram(name: string): string {
  const caps = name.replace(/\..*$/, "").match(/[A-Z]/g) ?? [];
  return (caps.length >= 2 ? caps.slice(0, 2).join("") : name.charAt(0)).toUpperCase();
}
