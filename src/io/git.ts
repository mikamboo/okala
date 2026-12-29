/** Thin, typed wrappers over the git CLI. No shell: arguments go straight to execFile. */
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import type { ChangeSet, ChangedFile, ManifestChange } from "../core/guards.js";

const exec = promisify(execFile);

export class GitError extends Error {
  override readonly name = "GitError";
}

/** Author and committer of the commits okala makes itself. */
const OKALA_IDENTITY = ["-c", "user.name=okala", "-c", "user.email=okala@localhost"] as const;

const MAX_BUFFER = 64 * 1024 * 1024;

/** The factory token as `okala job` reads it. Never handed to a git child process. */
export const FACTORY_TOKEN_ENV = "OKALA_GITHUB_TOKEN";
/** The variable the credential helper reads; set only for authenticated fetch and push. */
const GIT_TOKEN_ENV = "OKALA_GIT_TOKEN";

/**
 * How the spine reaches GitHub over git: the canonical https URL of the
 * repository and the factory's token. Every fetch and push goes through it, so
 * git never falls back to the OS user's own credentials (ssh keys, `gh`,
 * a keychain) and never reaches a URL the repository's config chose.
 */
export interface RemoteAuth {
  readonly url: string;
  readonly token: string;
}

/**
 * Answers `get` with the token from the environment; ignores `store` and
 * `erase`. Only the variable's name is on the command line, never its value.
 */
const CREDENTIAL_HELPER = `!f() { test "$1" = get || exit 0; echo username=x-access-token; echo "password=$${GIT_TOKEN_ENV}"; }; f`;

/** A GitHub token is one printable word: whitespace or a newline could inject credential fields. */
export function isWellFormedToken(token: string): boolean {
  return /^[\x21-\x7e]+$/.test(token);
}

/** The environment of every git child: the caller's, minus any okala token. */
function gitEnv(): NodeJS.ProcessEnv {
  return Object.fromEntries(
    Object.entries(process.env).filter(([name]) => name !== FACTORY_TOKEN_ENV && name !== GIT_TOKEN_ENV),
  );
}

/**
 * The git arguments and environment of an authenticated call. The empty
 * `credential.helper` clears every helper from the system, global and
 * repository config before okala's own is added; `core.hooksPath=/dev/null`
 * keeps repository hooks from running while the token is in the environment;
 * `GIT_TERMINAL_PROMPT=0` turns a refused token into an error, not a prompt.
 */
export function remoteAuthOptions(auth: RemoteAuth): { args: string[]; env: NodeJS.ProcessEnv } {
  if (!isWellFormedToken(auth.token)) {
    throw new GitError("refusing to reach the remote: the GitHub token is empty or malformed");
  }
  return {
    args: ["-c", "credential.helper=", "-c", `credential.helper=${CREDENTIAL_HELPER}`, "-c", "core.hooksPath=/dev/null"],
    env: { ...gitEnv(), [GIT_TOKEN_ENV]: auth.token, GIT_TERMINAL_PROMPT: "0", GIT_ASKPASS: "", SSH_ASKPASS: "" },
  };
}

export async function git(cwd: string, args: readonly string[], env: NodeJS.ProcessEnv = gitEnv()): Promise<string> {
  try {
    const { stdout } = await exec("git", [...args], { cwd, env, maxBuffer: MAX_BUFFER, encoding: "utf8" });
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

/** Largest diff handed to a reviewer; the merge guards stop a change long before that. */
const MAX_DIFF = 1_000_000;

/** The diff a pull request shows, as text. Never fails on size: a reviewer must learn that it is incomplete. */
export async function diffText(cwd: string, base: string, head = "HEAD"): Promise<string> {
  const mergeBase = (await git(cwd, ["merge-base", base, head])).trim();
  const diff = await git(cwd, ["diff", "--no-color", "--no-ext-diff", "--no-textconv", "--no-renames", mergeBase, head]).catch(() => null);
  if (diff === null) return "okala: this diff is too large to show\n";
  return diff.length <= MAX_DIFF ? diff : `${diff.slice(0, MAX_DIFF)}\nokala: diff cut here, ${String(diff.length - MAX_DIFF)} characters are missing\n`;
}

/**
 * Fetches every branch of `auth.url` into `refs/remotes/<remote>/*`, as
 * `git fetch <remote>` would, but with the factory's credentials only.
 */
export async function fetchRemote(cwd: string, remote: string, auth: RemoteAuth): Promise<void> {
  const { args, env } = remoteAuthOptions(auth);
  await git(cwd, [...args, "fetch", "--quiet", "--prune", auth.url, `+refs/heads/*:refs/remotes/${remote}/*`], env);
}

/** Creates (or resets) `branch` at `startRef` in a new worktree at `path`. */
export async function addWorktree(repoDir: string, path: string, branch: string, startRef: string): Promise<void> {
  await git(repoDir, ["worktree", "add", "--quiet", "-B", branch, path, startRef]);
}

/**
 * Undoes `addWorktree`: removes the worktree (even with uncommitted files, or
 * half-made) and deletes its local `agent/*` branch. Missing pieces are fine.
 */
export async function removeWorktree(repoDir: string, path: string, branch: string): Promise<void> {
  if (!branch.startsWith("agent/")) throw new GitError(`okala removes only agent/* branches, not ${branch}`);
  await git(repoDir, ["worktree", "remove", "--force", path]).catch(() => undefined);
  await rm(path, { recursive: true, force: true });
  await git(repoDir, ["worktree", "prune"]);
  await git(repoDir, ["branch", "-D", branch]).catch(() => undefined);
}

export async function headSha(cwd: string): Promise<string> {
  return (await git(cwd, ["rev-parse", "HEAD"])).trim();
}

/** No staged, unstaged or untracked changes. */
export async function isClean(cwd: string): Promise<boolean> {
  return (await git(cwd, ["status", "--porcelain"])).trim() === "";
}

/** The branch changes at least one file, `except` aside, against its merge base with `base`. */
export async function hasChanges(cwd: string, base: string, except: readonly string[] = []): Promise<boolean> {
  const mergeBaseSha = (await git(cwd, ["merge-base", base, "HEAD"])).trim();
  const changed = await git(cwd, ["diff", "--name-only", "--no-renames", "-z", mergeBaseSha, "HEAD"]);
  return changed.split("\0").some((path) => path !== "" && !except.includes(path));
}

/**
 * Commits `files` on top of HEAD as okala, and checks the result out. Returns
 * `false` when HEAD already holds them. The worktree must be clean.
 *
 * The branch comes from an agent, so nothing is written through its files: a
 * link at one of the paths is replaced, and a file or link standing where a
 * folder is needed is an error. No hook runs.
 */
export async function commitFiles(
  cwd: string,
  files: readonly { readonly path: string; readonly content: string }[],
  message: string,
): Promise<boolean> {
  const dir = await mkdtemp(join(tmpdir(), "okala-commit-"));
  try {
    const entries: string[] = [];
    for (const [index, { path, content }] of files.entries()) {
      const source = join(dir, String(index));
      await writeFile(source, content, { mode: 0o600 });
      const blob = (await git(cwd, ["hash-object", "-w", "--no-filters", source])).trim();
      entries.push("--cacheinfo", `100644,${blob},${path}`);
    }
    await git(cwd, ["update-index", "--add", ...entries]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
  const tree = (await git(cwd, ["write-tree"])).trim();
  if (tree === (await git(cwd, ["rev-parse", "HEAD^{tree}"])).trim()) return false;
  const commit = await git(cwd, [...OKALA_IDENTITY, "commit-tree", tree, "-p", "HEAD", "-m", message]);
  await resetTo(cwd, commit.trim());
  return true;
}

export async function isAncestor(cwd: string, ancestor: string, descendant: string): Promise<boolean> {
  try {
    await git(cwd, ["merge-base", "--is-ancestor", ancestor, descendant]);
    return true;
  } catch {
    return false;
  }
}

/**
 * Pushes HEAD to `refs/heads/<branch>` of `auth.url` with the factory's
 * credentials, then records it under `refs/remotes/<remote>/<branch>`.
 * okala only ever pushes `agent/*`.
 */
export async function pushBranch(cwd: string, remote: string, branch: string, auth: RemoteAuth): Promise<void> {
  if (!branch.startsWith("agent/")) throw new GitError(`okala pushes only agent/* branches, not ${branch}`);
  const { args, env } = remoteAuthOptions(auth);
  await git(cwd, [...args, "push", "--quiet", auth.url, `HEAD:refs/heads/${branch}`], env);
  await git(cwd, ["update-ref", `refs/remotes/${remote}/${branch}`, "HEAD"]);
}

/** Merges `ref` into the current branch; on conflict, aborts and reports it. */
export async function mergeBase(cwd: string, ref: string): Promise<{ merged: true } | { merged: false; detail: string }> {
  try {
    await git(cwd, [...OKALA_IDENTITY, "merge", "--no-edit", "--quiet", ref]);
    return { merged: true };
  } catch (error) {
    await git(cwd, ["merge", "--abort"]).catch(() => undefined);
    return { merged: false, detail: error instanceof Error ? error.message : String(error) };
  }
}

/** Whether `sha` is a commit this repository holds. */
export async function hasCommit(cwd: string, sha: string): Promise<boolean> {
  try {
    await git(cwd, ["cat-file", "-e", `${sha}^{commit}`]);
    return true;
  } catch {
    return false;
  }
}

/** The commit `ref` points to, or `null` if the ref does not exist. */
export async function resolveCommit(cwd: string, ref: string): Promise<string | null> {
  try {
    return (await git(cwd, ["rev-parse", "--verify", "--quiet", `${ref}^{commit}`])).trim();
  } catch {
    return null;
  }
}

/**
 * Packs what `refs` hold beyond the commits in `have` into a git bundle.
 * `null` when there is nothing to send. Commits of `have` this repository does
 * not know are ignored: the bundle is only larger.
 */
export async function createBundle(cwd: string, refs: readonly string[], have: readonly string[] = []): Promise<Buffer | null> {
  const known: string[] = [];
  for (const sha of have) if (await hasCommit(cwd, sha)) known.push(sha);
  const exclude = known.map((sha) => `^${sha}`);
  const missing = (await git(cwd, ["rev-list", "--max-count=1", ...refs, ...exclude])).trim();
  if (missing === "") return null;
  const dir = await mkdtemp(join(tmpdir(), "okala-bundle-"));
  try {
    const path = join(dir, "out.bundle");
    await git(cwd, ["bundle", "create", "--quiet", path, ...refs, ...exclude]);
    return await readFile(path);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/**
 * Reads the objects of a bundle into this repository, checking each one
 * (`fsckObjects`), under `refs/okala/incoming/*`. No branch moves: the caller
 * decides which commit to use, by its sha.
 */
export async function importBundle(cwd: string, bundle: Buffer): Promise<void> {
  const dir = await mkdtemp(join(tmpdir(), "okala-bundle-"));
  try {
    const path = join(dir, "in.bundle");
    await writeFile(path, bundle, { mode: 0o600 });
    // One "<sha> <name>" line per ref; the names come from the sender.
    const names = (await git(cwd, ["bundle", "list-heads", path])).trim().split("\n").map((line) => line.slice(line.indexOf(" ") + 1));
    for (const name of names) if (!/^(?:HEAD|refs\/[\w./-]+)$/.test(name)) throw new GitError(`unexpected ref ${JSON.stringify(name)} in a bundle`);
    await git(cwd, [
      "-c", "fetch.fsckObjects=true",
      "fetch", "--quiet", "--no-tags", "--no-recurse-submodules", "--no-write-fetch-head", path,
      ...names.map((name) => `+${name}:refs/okala/incoming/${name}`),
    ]);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Moves the checked-out branch, the index and the files to `sha`. */
export async function resetTo(cwd: string, sha: string): Promise<void> {
  await git(cwd, ["reset", "--quiet", "--hard", sha]);
}

export async function updateRef(cwd: string, ref: string, sha: string): Promise<void> {
  await git(cwd, ["update-ref", ref, sha]);
}
