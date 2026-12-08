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
