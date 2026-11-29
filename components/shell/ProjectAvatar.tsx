import { cn } from "@/lib/utils";

/** Colour rotation of opencode's project avatars (see `.project-avatar` in globals.css). */
const VARIANTS = ["orange", "yellow", "cyan", "green", "red", "pink", "blue", "purple"] as const;
export type AvatarVariant = (typeof VARIANTS)[number] | "gray" | "outline";

/** A stable colour per project name, so a folder keeps its avatar colour everywhere. */
export function avatarVariant(name: string): AvatarVariant {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return VARIANTS[h % VARIANTS.length];
}

/** Last path segment of a folder ("D:\\Projects\\firecave" -> "firecave"). */
export function folderName(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).pop() ?? path;
}

/** opencode-style 16px project tile with the project's initial; gray unless a colour is chosen, as in opencode. */
export function ProjectAvatar({ name, variant, className }: { name: string; variant?: AvatarVariant; className?: string }) {
  return (
    <span className={cn("project-avatar", className)} data-variant={variant ?? "gray"} aria-hidden>
      {Array.from(name)[0] ?? "?"}
    </span>
  );
}

/** Placeholder tile for sessions without a project (opencode draws an empty outlined square). */
export function EmptyAvatar({ className }: { className?: string }) {
  return <span className={cn("block size-4 shrink-0 rounded-[3px] border border-border-muted", className)} aria-hidden />;
}
