import { execFile, spawn, type ChildProcess } from "node:child_process";
import { existsSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import type { GitInfo } from "../shared/types";

const execFileP = promisify(execFile);

/** Git never prompts for credentials from Firecave: a private repo fails with a message instead of hanging. */
const QUIET_GIT_ENV = { ...process.env, GIT_TERMINAL_PROMPT: "0", GCM_INTERACTIVE: "never", GIT_ASKPASS: "", SSH_ASKPASS: "" };

const cache = new Map<string, { at: number; info: GitInfo }>();

/** Branch and checkout details for a folder (read-only `git rev-parse`; cached for a few seconds). */
export async function gitInfo(dir: unknown): Promise<GitInfo> {
  if (typeof dir !== "string" || !path.isAbsolute(dir) || !existsSync(dir)) return { isRepo: false };
  const hit = cache.get(dir);
  if (hit && Date.now() - hit.at < 4000) return hit.info;
  let info: GitInfo = { isRepo: false };
  try {
    const { stdout } = await execFileP("git", ["rev-parse", "--abbrev-ref", "HEAD", "--show-toplevel", "--git-dir", "--git-common-dir"], {
      cwd: dir,
      windowsHide: true,
      timeout: 5000,
      env: QUIET_GIT_ENV,
    });
    const [branch, top, gitDir, commonDir] = stdout.split(/\r?\n/).map((s) => s.trim());
    const abs = (p: string) => path.resolve(dir, p);
    const linked = !!gitDir && !!commonDir && path.normalize(abs(gitDir)).toLowerCase() !== path.normalize(abs(commonDir)).toLowerCase();
    info = {
      isRepo: true,
      branch: branch === "HEAD" ? undefined : branch,
      detached: branch === "HEAD",
      root: top ? path.normalize(top) : dir,
      // A linked worktree's main checkout is the folder that holds the shared .git directory.
      mainRoot: linked && commonDir ? path.dirname(path.normalize(abs(commonDir))) : top ? path.normalize(top) : dir,
      mainCheckout: !linked,
    };
  } catch {
    /* not a repository, or git is missing */
  }
  cache.set(dir, { at: Date.now(), info });
  return info;
}

let gitOk: boolean | undefined;
export async function gitAvailable(): Promise<boolean> {
  if (gitOk !== undefined) return gitOk;
  try {
    await execFileP("git", ["--version"], { windowsHide: true, timeout: 5000 });
    gitOk = true;
  } catch {
    gitOk = false;
  }
  return gitOk;
}

/** Folder name git would pick for a URL: "https://github.com/a/b.git" -> "b". */
export function repoNameFromUrl(url: string): string {
  const last = url.trim().replace(/[\\/]+$/, "").split(/[\\/:]/).pop() ?? "";
  return last.replace(/\.git$/i, "");
}

const URL_RE = /^(https?:\/\/[^\s]+|git@[\w.-]+:[^\s]+|ssh:\/\/[^\s]+)$/i;
const NAME_RE = /^[A-Za-z0-9][\w .-]{0,63}$/;

let cloning: { child: ChildProcess; target: string } | null = null;

/**
 * `git clone --progress -- <url> <parent>/<name>`. Progress lines go to `onProgress` (phase + percent).
 * Fails if the target exists and is not empty. The finished folder is returned.
 */
export async function cloneRepo(opts: unknown, onProgress: (p: { phase: string; percent?: number }) => void): Promise<string> {
  const { url, parent, name } = (opts ?? {}) as { url?: unknown; parent?: unknown; name?: unknown };
  if (typeof url !== "string" || !URL_RE.test(url.trim()) || url.trim().startsWith("-")) throw new Error("Enter a Git URL (https://… or git@…)");
  if (typeof parent !== "string" || !path.isAbsolute(parent)) throw new Error("Choose a location");
  const n = (typeof name === "string" && name.trim()) || repoNameFromUrl(url);
  if (!NAME_RE.test(n) || /[. ]$/.test(n)) throw new Error("Folder name: letters, numbers, spaces, - . _ (max 64)");
  if (!(await gitAvailable())) throw new Error("Git isn't installed. Install it from git-scm.com and try again");
  const parentDir = path.resolve(parent);
  if (existsSync(parentDir) && !statSync(parentDir).isDirectory()) throw new Error("Location is not a folder");
  const target = path.join(parentDir, n);
  if (path.dirname(target) !== parentDir) throw new Error("Invalid folder name");
  if (existsSync(target) && (!statSync(target).isDirectory() || readdirSync(target).length > 0)) throw new Error(`${n} already exists in that location`);
  if (cloning) throw new Error("Another clone is still running");

  return new Promise<string>((resolve, reject) => {
    const child = spawn("git", ["clone", "--progress", "--", url.trim(), target], { cwd: existsSync(parentDir) ? parentDir : undefined, windowsHide: true, env: QUIET_GIT_ENV });
    cloning = { child, target };
    let tail = "";
    child.stderr.setEncoding("utf8");
    child.stderr.on("data", (chunk: string) => {
      tail = (tail + chunk).slice(-4000);
      for (const line of chunk.split(/[\r\n]+/)) {
        const m = /^(?:remote: )?([A-Za-z ]+):\s+(\d+)%/.exec(line.trim());
        if (m) onProgress({ phase: m[1].trim(), percent: Number(m[2]) });
        else if (/^Cloning into/.test(line)) onProgress({ phase: "Connecting" });
      }
    });
    child.on("error", (e) => {
      cloning = null;
      reject(e);
    });
    child.on("close", (code, signal) => {
      cloning = null;
      if (code === 0) return resolve(target);
      if (signal) return reject(new Error("Clone cancelled"));
      const msg = tail
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter((l) => /^(fatal|error):/i.test(l))
        .pop();
      reject(new Error(msg?.replace(/^fatal:\s*/i, "") || `git clone failed (exit ${code})`));
    });
  });
}

export function cancelClone(): void {
  if (!cloning) return;
  const pid = cloning.child.pid;
  if (process.platform === "win32" && pid) spawn("taskkill", ["/pid", String(pid), "/T", "/F"], { windowsHide: true });
  else cloning.child.kill("SIGTERM");
}

/** Local branches (most recently committed first) and how many files have uncommitted changes. */
export async function gitBranches(dir: string): Promise<{ current?: string; branches: string[]; changed: number }> {
  const opts = { cwd: dir, windowsHide: true, timeout: 8000, env: QUIET_GIT_ENV, maxBuffer: 4 * 1024 * 1024 };
  const [refs, status, head] = await Promise.all([
    execFileP("git", ["for-each-ref", "--sort=-committerdate", "--format=%(refname:short)", "refs/heads/"], opts),
    execFileP("git", ["status", "--porcelain=v1", "--untracked-files=normal"], opts),
    execFileP("git", ["rev-parse", "--abbrev-ref", "HEAD"], opts).catch(() => ({ stdout: "" })),
  ]);
  const branches = refs.stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean).slice(0, 500);
  const changed = status.stdout.split(/\r?\n/).filter((l) => l.trim()).length;
  const cur = head.stdout.trim();
  return { current: cur && cur !== "HEAD" ? cur : undefined, branches, changed };
}

/** Switch to a local branch, or create it from HEAD (`create`). Refuses with uncommitted changes, like Orca. */
export async function gitSwitch(dir: string, branch: unknown, create: unknown): Promise<void> {
  if (typeof branch !== "string" || !branch.trim() || branch.startsWith("-") || branch.length > 200 || /[\s~^:?*[\\]|\.\.|@\{/.test(branch)) throw new Error("Invalid branch name");
  const opts = { cwd: dir, windowsHide: true, timeout: 20_000, env: QUIET_GIT_ENV };
  await execFileP("git", ["check-ref-format", "--branch", branch], opts).catch(() => {
    throw new Error("Invalid branch name");
  });
  const { changed } = await gitBranches(dir);
  if (changed > 0 && create !== true) throw new Error(`Commit or discard ${changed} changed file${changed === 1 ? "" : "s"} before switching branches`);
  try {
    await execFileP("git", create === true ? ["switch", "-c", branch] : ["switch", branch], opts);
  } catch (e) {
    const msg = String((e as { stderr?: string }).stderr ?? (e as Error).message).split(/\r?\n/).find((l) => /fatal|error/i.test(l));
    throw new Error(msg?.replace(/^(fatal|error):\s*/i, "") || "git switch failed");
  }
  cache.delete(dir);
}

const BRANCH_OK = (b: string) => !!b && !b.startsWith("-") && b.length <= 200 && !/[\s~^:?*\[]|\.\.|@\{|\/\/|\/$|\.lock$|^\.|\/\./.test(b);

/**
 * Orca-style workspace: a linked worktree on its own branch, next to the repo in "<repo>-worktrees/<branch>".
 * A new branch is made from the main checkout's HEAD (or `base`); an existing branch is checked out as is.
 */
export async function gitWorktreeAdd(repoDir: string, branch: unknown, base?: unknown): Promise<string> {
  if (typeof branch !== "string" || !BRANCH_OK(branch.trim())) throw new Error("Invalid branch name");
  const b = branch.trim();
  const info = await gitInfo(repoDir);
  if (!info.isRepo || !info.mainRoot) throw new Error("This folder is not a git repository");
  const main = info.mainRoot;
  const opts = { cwd: main, windowsHide: true, timeout: 60_000, env: QUIET_GIT_ENV };
  await execFileP("git", ["check-ref-format", "--branch", b], opts).catch(() => {
    throw new Error("Invalid branch name");
  });
  const folder = b.replace(/[\/]+/g, "-");
  const target = path.join(path.dirname(main), `${path.basename(main)}-worktrees`, folder);
  if (existsSync(target)) throw new Error(`A folder for ${b} already exists`);
  const exists = await execFileP("git", ["show-ref", "--verify", "--quiet", `refs/heads/${b}`], opts).then(
    () => true,
    () => false,
  );
  const from = typeof base === "string" && BRANCH_OK(base) ? base : "HEAD";
  try {
    await execFileP("git", exists ? ["worktree", "add", "--", target, b] : ["worktree", "add", "-b", b, "--", target, from], opts);
  } catch (e) {
    const msg = String((e as { stderr?: string }).stderr ?? (e as Error).message).split(/\r?\n/).find((l) => /fatal|error/i.test(l));
    throw new Error(msg?.replace(/^(fatal|error):\s*/i, "") || "git worktree add failed");
  }
  cache.clear();
  return target;
}

/** Remove a linked worktree (never the main checkout). Refuses with uncommitted changes; optionally deletes its branch. */
export async function gitWorktreeRemove(dir: string, deleteBranch: unknown): Promise<{ branchDeleted: boolean; note?: string }> {
  const info = await gitInfo(dir);
  if (!info.isRepo || info.mainCheckout !== false || !info.mainRoot) throw new Error("Only a linked worktree can be removed");
  const { changed, current } = await gitBranches(dir);
  if (changed > 0) throw new Error(`Commit or discard ${changed} changed file${changed === 1 ? "" : "s"} before removing this worktree`);
  const opts = { cwd: info.mainRoot, windowsHide: true, timeout: 60_000, env: QUIET_GIT_ENV };
  try {
    await execFileP("git", ["worktree", "remove", "--", info.root ?? dir], opts);
  } catch (e) {
    const msg = String((e as { stderr?: string }).stderr ?? (e as Error).message).split(/\r?\n/).find((l) => /fatal|error/i.test(l));
    throw new Error(msg?.replace(/^(fatal|error):\s*/i, "") || "git worktree remove failed");
  }
  cache.clear();
  if (deleteBranch !== true || !current) return { branchDeleted: false };
  // -d only: a branch with commits that aren't merged anywhere is kept (and we say so).
  try {
    await execFileP("git", ["branch", "-d", "--", current], opts);
    return { branchDeleted: true };
  } catch {
    return { branchDeleted: false, note: `Kept branch ${current}: it has commits that aren't merged yet` };
  }
}
