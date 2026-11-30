import type { IconName } from "@/components/Icon";

export type SettingsPageId =
  | "account"
  | "preferences"
  | "appearance"
  | "notifications"
  | "shortcuts"
  | "providers"
  | "extensions"
  | "servers"
  | "pairing"
  | "about";

export interface SettingsNavItem {
  id: SettingsPageId;
  label: string;
  icon: IconName;
}

/** Sidebar groups, in opencode's order: client pages, server pages, about. */
export const NAV: { items: SettingsNavItem[] }[] = [
  {
    items: [
      { id: "providers", label: "Agents", icon: "providers" },
      { id: "account", label: "Account", icon: "cloud-upload" },
      { id: "preferences", label: "Preferences", icon: "sliders" },
      { id: "appearance", label: "Appearance", icon: "appearance" },
      { id: "notifications", label: "Notifications", icon: "notifications" },
      { id: "shortcuts", label: "Shortcuts", icon: "keyboard" },
    ],
  },
  {
    items: [
      { id: "extensions", label: "Extensions", icon: "extensions" },
      { id: "servers", label: "Server", icon: "server" },
      { id: "pairing", label: "Pairing", icon: "monitor" },
    ],
  },
  { items: [{ id: "about", label: "About", icon: "info" }] },
];

export const PAGES: SettingsNavItem[] = NAV.flatMap((g) => g.items);

export const pageOf = (id: SettingsPageId) => PAGES.find((p) => p.id === id)!;

export interface SearchEntry {
  /** Matches the `searchId` on the row it opens. */
  id: string;
  page: SettingsPageId;
  title: string;
  keywords?: string;
}

/** Every searchable row. Pages themselves are searchable too (see rank()). */
export const SEARCH_ENTRIES: SearchEntry[] = [
  { id: "cloud-account", page: "account", title: "Account", keywords: "sign in sign out login profile cloud" },
  { id: "cloud-sign-in", page: "account", title: "Sign in", keywords: "account login google github cloud sync" },
  { id: "cloud-sync", page: "account", title: "Cloud sync", keywords: "sync now account google github firebase backup" },
  { id: "permission-mode", page: "preferences", title: "Permission mode", keywords: "ask plan accept edits approve" },
  { id: "chat-mode", page: "preferences", title: "Chat mode", keywords: "chat code only coding conversation tabs" },
  { id: "auto-accept", page: "preferences", title: "Auto-accept permissions", keywords: "approve edits" },
  { id: "default-folder", page: "preferences", title: "Default project folder", keywords: "directory cwd browse" },
  { id: "language", page: "preferences", title: "Language", keywords: "locale english" },
  { id: "follow-up", page: "preferences", title: "Follow-up behavior", keywords: "queue steer" },
  { id: "spellcheck", page: "preferences", title: "Spellcheck", keywords: "spelling typing" },
  { id: "timeline-width", page: "preferences", title: "Timeline width", keywords: "focused comfortable wide" },
  { id: "fold-messages", page: "preferences", title: "Collapse long messages", keywords: "fold" },
  { id: "turn-diffs", page: "preferences", title: "Changed files", keywords: "diff turn" },
  { id: "wrap-code", page: "preferences", title: "Wrap code blocks", keywords: "wrap" },
  { id: "color-scheme", page: "appearance", title: "Color scheme", keywords: "dark light system theme mode" },
  { id: "theme", page: "appearance", title: "Theme", keywords: "colors opencode" },
  { id: "ui-font", page: "appearance", title: "UI Font", keywords: "typeface interface" },
  { id: "code-font", page: "appearance", title: "Code Font", keywords: "monospace typeface" },
  { id: "zoom", page: "appearance", title: "Zoom", keywords: "scale size" },
  { id: "reduce-motion", page: "appearance", title: "Reduce motion", keywords: "animation" },
  { id: "notify-agent", page: "notifications", title: "Agent notifications", keywords: "desktop complete" },
  { id: "notify-permissions", page: "notifications", title: "Permission notifications", keywords: "desktop approval" },
  { id: "notify-questions", page: "notifications", title: "Question notifications", keywords: "desktop" },
  { id: "notify-errors", page: "notifications", title: "Error notifications", keywords: "desktop" },
  { id: "sound-agent", page: "notifications", title: "Agent sound", keywords: "sound effects audio" },
  { id: "sound-interface", page: "notifications", title: "Interface sounds", keywords: "sound effects audio" },
  { id: "shortcut-send", page: "shortcuts", title: "Send message", keywords: "enter keybind" },
  { id: "shortcut-changes", page: "shortcuts", title: "Open changes panel", keywords: "keybind review diff" },
  { id: "shortcut-files", page: "shortcuts", title: "Open files panel", keywords: "keybind" },
  { id: "default-agent", page: "providers", title: "Default agent", keywords: "agent claude codex gemini opencode cursor default new session" },
  { id: "agent-surface", page: "providers", title: "Default surface", keywords: "chat terminal tui view" },
  { id: "run-setup", page: "providers", title: "Run setup again", keywords: "onboarding intro welcome first run" },
  { id: "cli-providers", page: "providers", title: "Installed agents", keywords: "agents claude gemini copilot rovo codex cli command-line providers detected model menu" },
  { id: "agents-recommended", page: "providers", title: "Recommended agents", keywords: "codex pi install agent cli" },
  { id: "agents-not-installed", page: "providers", title: "Not installed agents", keywords: "install agent cli amp cursor opencode qwen goose kimi kiro aider crush cline droid" },
  { id: "api-providers", page: "providers", title: "Custom providers", keywords: "api key openai anthropic gemini" },
  { id: "integrations", page: "extensions", title: "Integrations", keywords: "connect services token github gitlab linear jira plane forgejo trello asana monday notion featurebase plain youtrack" },
  { id: "isolation", page: "extensions", title: "Separate from Claude", keywords: "isolate plugins sync" },
  { id: "plugins", page: "extensions", title: "Plugins", keywords: "mcp server skills tools" },
  { id: "server-local", page: "servers", title: "This computer", keywords: "local server connection" },
  { id: "remote-control", page: "pairing", title: "Remote control", keywords: "phone device lan network pairing" },
  { id: "remote-access", page: "pairing", title: "Who can connect", keywords: "local network wifi lan internet global cloudflare tunnel anywhere" },
  { id: "remote-google", page: "pairing", title: "Google verification", keywords: "gmail google sign-in allowed accounts email verify" },
  { id: "remote-regenerate", page: "pairing", title: "Sign out every device", keywords: "revoke sessions regenerate token" },
  { id: "remote-advanced", page: "pairing", title: "Remote port & Cloudflare tunnel", keywords: "port advanced cloudflare tunnel token named hostname domain own" },
  { id: "access-token", page: "pairing", title: "Access token", keywords: "pair regenerate" },
  { id: "claude-install", page: "about", title: "Claude Code installation", keywords: "version path account" },
];

export type SearchResult =
  | { kind: "page"; id: string; page: SettingsPageId; title: string }
  | { kind: "setting"; id: string; page: SettingsPageId; title: string };

/** Simple ranking: prefix matches first, then word matches, then substring matches; pages before settings. */
export function rank(query: string): SearchResult[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const score = (text: string, extra = "") => {
    const t = text.toLowerCase();
    if (t.startsWith(q)) return 3;
    if (t.split(/\s+/).some((w) => w.startsWith(q))) return 2;
    if (t.includes(q)) return 1;
    if (extra.toLowerCase().includes(q)) return 0.5;
    return 0;
  };
  const pages = PAGES.map((p) => ({ r: { kind: "page", id: `page:${p.id}`, page: p.id, title: p.label } as SearchResult, s: score(p.label) }));
  const rows = SEARCH_ENTRIES.map((e) => ({ r: { kind: "setting", id: e.id, page: e.page, title: e.title } as SearchResult, s: score(e.title, e.keywords) }));
  const by = (a: { s: number }, b: { s: number }) => b.s - a.s;
  return [...pages.filter((x) => x.s > 0).sort(by), ...rows.filter((x) => x.s > 0).sort(by)].map((x) => x.r).slice(0, 40);
}
