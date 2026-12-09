/** Thin, typed wrappers over the git CLI. No shell: arguments go straight to execFile. */
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { ChangeSet, ChangedFile, ManifestChange } from "../core/guards.js";

const exec = promisify(execFile);

export class GitError extends Error {
  override readonly name = "GitError";
}

const MAX_BUFFER = 64 * 1024 * 1024;

export async function git(cwd: string, args: readonly string[]): Promise<string> {
  try {
    const { stdout } = await exec("git", [...args], { cwd, maxBuffer: MAX_BUFFER, encoding: "utf8" });
    return stdout;
  } catch (error) {
    const stderr = (error as { stderr?: unknown }).stderr;
    const detail = typeof stderr === "string" && stderr.trim() !== "" ? stderr.trim() : String(error);
    throw new GitError(`git ${args.join(" ")} failed: ${detail}`);
  }
}

/** Contents of `path` at `ref`, or `null` if the file does not exist there. */
export async function showFile(cwd: string, ref: string, path: string): Promise<string | null> {
  await git(cwd, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`]).catch(() => {
    throw new GitError(`unknown ref ${ref}`);
  });
  const listed = await git(cwd, ["ls-tree", "-z", "--name-only", ref, "--", path]);
  if (listed === "") return null;
  return git(cwd, ["show", `${ref}:${path}`]);
}

function parseNumstat(output: string): ChangedFile[] {
  // -z format without renames: "<added>\t<deleted>\t<path>\0"
  return output
    .split("\0")
    .filter((record) => record !== "")
    .map((record) => {
      const [added = "", deleted = "", ...rest] = record.split("\t");
      const path = rest.join("\t");
      if (added === "-" && deleted === "-") return { path, added: 0, deleted: 0, binary: true };
      return { path, added: Number(added), deleted: Number(deleted) };
    });
}

/**
 * What `head` changes relative to its merge base with `base` (the `base...head`
 * diff a pull request shows). Renames count as a deletion plus an addition, so
 * both paths face the protected-path check.
 */
export async function collectChangeSet(cwd: string, base: string, head = "HEAD"): Promise<ChangeSet> {
  const mergeBase = (await git(cwd, ["merge-base", base, head])).trim();
  const files = parseNumstat(await git(cwd, ["diff", "--numstat", "-z", "--no-renames", mergeBase, head]));
  const manifests: ManifestChange[] = [];
  for (const file of files) {
    if (file.path !== "package.json" && !file.path.endsWith("/package.json")) continue;
    manifests.push({
      path: file.path,
      base: await showFile(cwd, mergeBase, file.path),
      head: await showFile(cwd, head, file.path),
    });
  }
  return { files, manifests };
}

export async function fetchRemote(cwd: string, remote: string): Promise<void> {
  await git(cwd, ["fetch", "--quiet", "--prune", remote]);
}

/** Creates (or resets) `branch` at `startRef` in a new worktree at `path`. */
export async function addWorktree(repoDir: string, path: string, branch: string, startRef: string): Promise<void> {
  await git(repoDir, ["worktree", "add", "--quiet", "-B", branch, path, startRef]);
}

export async function headSha(cwd: string): Promise<string> {
  return (await git(cwd, ["rev-parse", "HEAD"])).trim();
}

/** No staged, unstaged or untracked changes. */
export async function isClean(cwd: string): Promise<boolean> {
  return (await git(cwd, ["status", "--porcelain"])).trim() === "";
}

/** The branch has commits whose diff against its merge base with `base` is not empty. */
export async function hasChanges(cwd: string, base: string): Promise<boolean> {
  const mergeBaseSha = (await git(cwd, ["merge-base", base, "HEAD"])).trim();
  return (await git(cwd, ["diff", "--name-only", mergeBaseSha, "HEAD"])).trim() !== "";
}

export async function isAncestor(cwd: string, ancestor: string, descendant: string): Promise<boolean> {
  try {
    await git(cwd, ["merge-base", "--is-ancestor", ancestor, descendant]);
    return true;
  } catch {
    return false;
  }
}

/** Pushes HEAD to `refs/heads/<branch>`; okala only ever pushes `agent/*`. */
export async function pushBranch(cwd: string, remote: string, branch: string): Promise<void> {
  if (!branch.startsWith("agent/")) throw new GitError(`okala pushes only agent/* branches, not ${branch}`);
  await git(cwd, ["push", "--quiet", remote, `HEAD:refs/heads/${branch}`]);
}

/** Merges `ref` into the current branch; on conflict, aborts and reports it. */
export async function mergeBase(cwd: string, ref: string): Promise<{ merged: true } | { merged: false; detail: string }> {
  try {
    await git(cwd, ["-c", "user.name=okala", "-c", "user.email=okala@localhost", "merge", "--no-edit", "--quiet", ref]);
    return { merged: true };
  } catch (error) {
    await git(cwd, ["merge", "--abort"]).catch(() => undefined);
    return { merged: false, detail: error instanceof Error ? error.message : String(error) };
  }
}
