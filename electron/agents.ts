import { spawn } from "node:child_process";
import { readFileSync, statSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { AgentInfo } from "../shared/types";

/*
 * Detects agent CLIs installed on this computer. Only looks for files on PATH (plus the usual install folders) and
 * runs `--version` / `--help` probes with a short timeout — never anything that could sign in, change state or
 * start a session.
 */

interface AgentDef {
  id: string;
  name: string;
  /** Executable names to look for, in order of preference. */
  bins: string[];
  homepage: string;
  /** Install command shown to the user (macOS/Linux). */
  install?: string;
  /** Windows-specific install command, when it differs. */
  installWin?: string;
  chat: boolean;
  terminal: boolean;
  recommended?: boolean;
  usable?: boolean;
  versionArgs?: string[];
  /** For multi-tool binaries: confirm the agent is really there by matching the output of a help probe. */
  check?: { bin: string; args: string[]; pattern: RegExp };
}

const CATALOG: AgentDef[] = [
  {
    id: "claude",
    name: "Claude Code",
    bins: ["claude"],
    homepage: "https://code.claude.com/docs/en/quickstart",
    install: "curl -fsSL https://claude.ai/install.sh | bash",
    installWin: "irm https://claude.ai/install.ps1 | iex",
    chat: true,
    terminal: true,
    usable: true,
  },
  {
    id: "gemini",
    name: "Gemini CLI",
    bins: ["gemini"],
    homepage: "https://github.com/google-gemini/gemini-cli",
    install: "npm install -g @google/gemini-cli",
    chat: true,
    terminal: true,
    usable: true,
  },
  { id: "codex", name: "Codex", bins: ["codex"], homepage: "https://github.com/openai/codex", install: "npm install -g @openai/codex", chat: true, terminal: true, recommended: true },
  {
    id: "pi",
    name: "Pi",
    bins: ["pi"],
    homepage: "https://github.com/earendil-works/pi/tree/main/packages/coding-agent",
    install: "npm install -g @earendil-works/pi-coding-agent",
    chat: true,
    terminal: true,
    recommended: true,
  },
  {
    id: "copilot",
    name: "GitHub Copilot CLI",
    bins: ["copilot"],
    homepage: "https://docs.github.com/en/copilot/how-tos/set-up/install-copilot-cli",
    install: "npm install -g @github/copilot",
    chat: true,
    terminal: true,
  },
  {
    id: "rovo",
    name: "Rovo Dev",
    // Rovo Dev ships inside the Atlassian CLI (`acli rovodev …`); a standalone `rovodev` binary is preferred if present.
    bins: ["rovodev", "acli"],
    homepage: "https://support.atlassian.com/rovo/docs/install-and-run-rovo-dev-cli-on-your-device/",
    install: process.platform === "darwin" ? "brew tap atlassian/homebrew-acli && brew install acli" : undefined,
    installWin: "winget install Atlassian.AtlassianCLI",
    chat: true,
    terminal: true,
    check: { bin: "acli", args: ["--help"], pattern: /^\s*rovodev\b/m },
  },
  { id: "amp", name: "Amp", bins: ["amp"], homepage: "https://ampcode.com/manual#install", install: "npm install -g @ampcode/cli", chat: true, terminal: true },
  {
    id: "antigravity",
    name: "Antigravity",
    bins: ["agy", "antigravity"],
    homepage: "https://antigravity.google/docs/cli-overview",
    install: "curl -fsSL https://antigravity.google/cli/install.sh | bash",
    chat: false,
    terminal: true,
  },
  { id: "auggie", name: "Auggie", bins: ["auggie"], homepage: "https://docs.augmentcode.com/cli/overview", install: "npm install -g @augmentcode/auggie", chat: true, terminal: true },
  { id: "autohand", name: "Autohand Code", bins: ["autohand"], homepage: "https://autohand.ai/code/", install: "npm install -g autohand-cli", chat: false, terminal: true },
  { id: "crush", name: "Charm Crush", bins: ["crush"], homepage: "https://github.com/charmbracelet/crush", install: "npm install -g @charmland/crush", chat: true, terminal: true },
  { id: "cline", name: "Cline", bins: ["cline"], homepage: "https://docs.cline.bot/cline-cli/overview", install: "npm install -g cline", chat: true, terminal: true },
  {
    id: "codebuddy",
    name: "CodeBuddy Code",
    bins: ["codebuddy", "cbc"],
    homepage: "https://www.codebuddy.ai/docs/cli/README",
    install: "npm install -g @tencent-ai/codebuddy-code",
    chat: true,
    terminal: true,
  },
  { id: "codebuff", name: "Codebuff", bins: ["codebuff"], homepage: "https://www.codebuff.com/docs/help/quick-start", install: "npm install -g codebuff", chat: false, terminal: true },
  {
    id: "commandcode",
    name: "Command Code",
    bins: ["command-code", "commandcode", "cmdc"],
    homepage: "https://commandcode.ai/docs/reference/cli",
    install: "npm install -g command-code",
    chat: false,
    terminal: true,
  },
  { id: "continue", name: "Continue", bins: ["cn"], homepage: "https://docs.continue.dev/guides/cli", install: "npm install -g @continuedev/cli", chat: true, terminal: true },
  { id: "cursor", name: "Cursor CLI", bins: ["cursor-agent"], homepage: "https://cursor.com/docs/cli/overview", install: "curl https://cursor.com/install -fsS | bash", chat: true, terminal: true },
  { id: "devin", name: "Devin", bins: ["devin"], homepage: "https://docs.devin.ai/cli", install: "curl -fsSL https://cli.devin.ai/install.sh | bash", chat: false, terminal: true },
  { id: "droid", name: "Droid (Factory)", bins: ["droid"], homepage: "https://docs.factory.ai/cli/getting-started/quickstart", install: "curl -fsSL https://app.factory.ai/cli | sh", chat: true, terminal: true },
  { id: "freebuff", name: "Freebuff", bins: ["freebuff"], homepage: "https://freebuff.com", install: "npm install -g freebuff", chat: false, terminal: true },
  {
    id: "goose",
    name: "Goose",
    bins: ["goose"],
    homepage: "https://goose-docs.ai/docs/quickstart/",
    install: "curl -fsSL https://github.com/aaif-goose/goose/releases/download/stable/download_cli.sh | bash",
    chat: true,
    terminal: true,
  },
  { id: "grok", name: "Grok CLI", bins: ["grok"], homepage: "https://docs.x.ai/build/overview", install: "npm install -g @xai-official/grok@latest", chat: false, terminal: true },
  {
    id: "hermes",
    name: "Hermes Agent",
    bins: ["hermes"],
    homepage: "https://hermes-agent.nousresearch.com/docs/",
    install: "curl -fsSL https://hermes-agent.nousresearch.com/install.sh | bash",
    chat: false,
    terminal: true,
  },
  { id: "jules", name: "Jules", bins: ["jules"], homepage: "https://jules.google/docs/cli/reference/", install: "npm install -g @google/jules", chat: false, terminal: true },
  { id: "junie", name: "Junie", bins: ["junie"], homepage: "https://junie.jetbrains.com/docs/junie-cli.html", install: "curl -fsSL https://junie.jetbrains.com/install.sh | bash", chat: false, terminal: true },
  { id: "kilo", name: "Kilo Code", bins: ["kilo"], homepage: "https://kilo.ai/docs/cli", install: "npm install -g @kilocode/cli", chat: true, terminal: true },
  {
    id: "kimi",
    name: "Kimi CLI",
    bins: ["kimi"],
    homepage: "https://moonshotai.github.io/kimi-cli/en/guides/getting-started.html",
    install: "curl -LsSf https://code.kimi.com/install.sh | bash",
    chat: true,
    terminal: true,
  },
  { id: "kiro", name: "Kiro CLI", bins: ["kiro-cli"], homepage: "https://kiro.dev/docs/cli/", install: "curl -fsSL https://cli.kiro.dev/install | bash", chat: true, terminal: true },
  { id: "letta", name: "Letta Code", bins: ["letta"], homepage: "https://docs.letta.com/letta-code/cli", install: "npm install -g @letta-ai/letta-code", chat: false, terminal: true },
  { id: "mimo", name: "MiMo Code", bins: ["mimo"], homepage: "https://github.com/XiaomiMiMo/MiMo-Code", install: "npm install -g @mimo-ai/cli", chat: false, terminal: true },
  { id: "vibe", name: "Mistral Vibe", bins: ["vibe"], homepage: "https://github.com/mistralai/mistral-vibe", install: "curl -LsSf https://mistral.ai/vibe/install.sh | bash", chat: false, terminal: true },
  { id: "muse", name: "Muse Code", bins: ["muse"], homepage: "https://dev.meta.ai/docs/muse-code", chat: false, terminal: true },
  {
    id: "oh-my-pi",
    name: "Oh My Pi",
    bins: ["omp"],
    homepage: "https://omp.sh",
    install: "curl -fsSL https://omp.sh/install | sh",
    installWin: "irm https://omp.sh/install.ps1 | iex",
    chat: false,
    terminal: true,
  },
  { id: "opencode", name: "OpenCode", bins: ["opencode"], homepage: "https://opencode.ai/docs/cli/", install: "npm install -g opencode-ai", chat: true, terminal: true },
  {
    id: "prime-agent",
    name: "Prime Agent",
    bins: ["prime-agent"],
    homepage: "https://github.com/PrimeIntellect-ai/prime-agent",
    install: "curl -fsSL https://app.primeintellect.ai/prime-agent/install.sh | sh",
    chat: false,
    terminal: true,
  },
  {
    id: "qoder",
    name: "Qoder CLI",
    bins: ["qodercli"],
    homepage: "https://qoder.com/en/cli",
    install: "npm install -g @qoder-ai/qodercli",
    installWin: "irm https://qoder.com/install.ps1 | iex",
    chat: true,
    terminal: true,
  },
  { id: "qwen", name: "Qwen Code", bins: ["qwen"], homepage: "https://github.com/QwenLM/qwen-code", install: "npm install -g @qwen-code/qwen-code", chat: true, terminal: true },
  { id: "zero", name: "Zero", bins: ["zero"], homepage: "https://zero.gitlawb.com/", install: "npm install -g @gitlawb/zero", chat: false, terminal: true },
  { id: "aider", name: "Aider", bins: ["aider"], homepage: "https://aider.chat/docs/install.html", install: "python -m pip install aider-install && aider-install", chat: true, terminal: true },
];

const WIN = process.platform === "win32";
const PROBE_TIMEOUT = 8000;
const CACHE_MS = 60_000;

/** PATH plus the folders installers commonly use but GUI apps often don't inherit. */
function searchDirs(): string[] {
  const home = os.homedir();
  const env = process.env;
  // A project's node_modules/.bin (on PATH under npm scripts / npx) holds unrelated tools with agent-like names
  // (e.g. the `cn` class-name helper vs Continue's `cn`): only global installs count.
  const fromPath = (env.PATH ?? env.Path ?? "").split(path.delimiter).filter((d) => !/[\\/]node_modules[\\/]\.bin[\\/]?$/i.test(d));
  const extra = WIN
    ? [
        env.APPDATA && path.join(env.APPDATA, "npm"),
        path.join(home, ".local", "bin"),
        path.join(home, "scoop", "shims"),
        env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, "Microsoft", "WinGet", "Links"),
        env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, "pnpm"),
        path.join(home, ".bun", "bin"),
        path.join(home, ".cargo", "bin"),
        path.join(home, ".volta", "bin"),
        env.ProgramFiles && path.join(env.ProgramFiles, "nodejs"),
      ]
    : [
        path.join(home, ".local", "bin"),
        "/opt/homebrew/bin",
        "/usr/local/bin",
        "/usr/bin",
        path.join(home, ".bun", "bin"),
        path.join(home, ".npm-global", "bin"),
        path.join(home, ".volta", "bin"),
        path.join(home, ".cargo", "bin"),
        path.join(home, ".opencode", "bin"),
        path.join(home, ".amp", "bin"),
        path.join(home, "bin"),
      ];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const d of [...fromPath, ...extra]) {
    if (!d) continue;
    const key = WIN ? d.toLowerCase() : d;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(d);
  }
  return out;
}

const isFile = (p: string) => {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
};

/** First match for `name` in the search folders. On Windows, prefers .exe, then .cmd/.bat, then .ps1. */
function which(name: string, dirs: string[]): string | null {
  const exts = WIN ? [".exe", ".cmd", ".bat", ".ps1"] : [""];
  for (const ext of exts) {
    for (const d of dirs) {
      const p = path.join(d, name + ext);
      if (isFile(p)) return p;
    }
  }
  return null;
}

interface Launch {
  file: string;
  prefix: string[];
  shell: boolean;
  env?: Record<string, string>;
}

/** How to run a resolved binary without a shell where possible (npm .cmd shims are unwrapped, like gemini.ts does). */
function launchFor(file: string): Launch | null {
  const lower = file.toLowerCase();
  if (!WIN || lower.endsWith(".exe")) return { file, prefix: [], shell: false };
  if (lower.endsWith(".ps1")) return null; // would need PowerShell; detected but not probed
  try {
    const text = readFileSync(file, "utf8");
    const targets = [...text.matchAll(/"%~?dp0%?\\([^"%]+)"/g)].map((m) => m[1]).filter((t) => !/^node(\.exe)?$/i.test(t));
    const target = targets.at(-1);
    if (target) {
      const abs = path.join(path.dirname(file), target);
      if (/\.(c|m)?js$/i.test(abs) && isFile(abs)) return { file: process.execPath, prefix: [abs], shell: false, env: { ELECTRON_RUN_AS_NODE: "1" } };
      if (/\.exe$/i.test(abs) && isFile(abs)) return { file: abs, prefix: [], shell: false };
    }
  } catch {
    /* fall through to the shell */
  }
  // .cmd/.bat must go through cmd.exe; quote the path, the arguments are fixed probe flags.
  return { file: `"${file}"`, prefix: [], shell: true };
}

/** Run a probe with no stdin, a hard timeout and capped output. Resolves with whatever was printed. */
function probe(l: Launch, args: string[]): Promise<string> {
  return new Promise((resolve) => {
    let out = "";
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      resolve(out);
    };
    let child: ReturnType<typeof spawn>;
    try {
      child = spawn(l.file, [...l.prefix, ...args], {
        shell: l.shell,
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env, ...l.env, NO_COLOR: "1", FORCE_COLOR: "0", CI: "1" },
      });
    } catch {
      resolve("");
      return;
    }
    const onData = (b: Buffer) => {
      if (out.length < 64_000) out += b.toString("utf8");
    };
    child.stdout?.on("data", onData);
    child.stderr?.on("data", onData);
    child.on("error", finish);
    child.on("close", finish);
    const timer = setTimeout(() => {
      if (WIN && child.pid) spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
      else child.kill("SIGKILL");
      finish();
    }, PROBE_TIMEOUT);
  });
}

function parseVersion(out: string): string | undefined {
  // eslint-disable-next-line no-control-regex
  const clean = out.replace(/\x1b\[[0-9;]*[A-Za-z]/g, "");
  return /\bv?(\d+\.\d+(?:\.\d+)?(?:[-+][0-9A-Za-z.]+)?)\b/.exec(clean)?.[1];
}

async function detect(def: AgentDef, dirs: string[]): Promise<AgentInfo> {
  const base: AgentInfo = {
    id: def.id,
    name: def.name,
    installed: false,
    recommended: def.recommended,
    chat: def.chat,
    terminal: def.terminal,
    usable: !!def.usable,
    homepage: def.homepage,
    install: (WIN && def.installWin) || def.install,
  };
  for (const bin of def.bins) {
    const file = which(bin, dirs);
    // VS Code ships a `copilot` shim that only offers to install the real Copilot CLI: that is not an install.
    if (file && /[\\/]copilot-shim[\\/]/i.test(file)) continue;
    if (!file) continue;
    const l = launchFor(file);
    if (def.check && def.check.bin === bin) {
      if (!l) continue;
      const help = await probe(l, def.check.args);
      if (!def.check.pattern.test(help)) continue;
    }
    const version = l ? parseVersion(await probe(l, def.versionArgs ?? ["--version"])) : undefined;
    return { ...base, installed: true, path: file, version };
  }
  return base;
}

let cache: { at: number; data: AgentInfo[] } | null = null;
let inflight: Promise<AgentInfo[]> | null = null;

/** Every known agent CLI with its install state. Cached for a minute unless `refresh`. */
export function agentsStatus(refresh = false): Promise<AgentInfo[]> {
  if (!refresh && cache && Date.now() - cache.at < CACHE_MS) return Promise.resolve(cache.data);
  if (inflight) return inflight;
  const dirs = searchDirs();
  inflight = Promise.all(CATALOG.map((d) => detect(d, dirs).catch(() => ({ ...stub(d) }))))
    .then((data) => {
      cache = { at: Date.now(), data };
      return data;
    })
    .finally(() => {
      inflight = null;
    });
  return inflight;
}

function stub(d: AgentDef): AgentInfo {
  return { id: d.id, name: d.name, installed: false, recommended: d.recommended, chat: d.chat, terminal: d.terminal, usable: !!d.usable, homepage: d.homepage, install: (WIN && d.installWin) || d.install };
}

/**
 * The command line to type into a shell to start a detected agent, or null when it isn't installed.
 * Uses the bare command name (the login shell's PATH finds it), so .cmd shims and scripts work in any shell.
 */
export async function agentLaunchLine(id: unknown): Promise<string | null> {
  if (typeof id !== "string") return null;
  const def = CATALOG.find((d) => d.id === id);
  if (!def) return null;
  const info = (await agentsStatus()).find((a) => a.id === id);
  if (!info?.installed || !info.path) return null;
  const bin = path.basename(info.path).replace(/\.(exe|cmd|bat|ps1)$/i, "");
  if (!/^[\w.-]+$/.test(bin)) return null;
  // Rovo Dev lives inside the Atlassian CLI.
  return bin === "acli" ? "acli rovodev run" : bin;
}
