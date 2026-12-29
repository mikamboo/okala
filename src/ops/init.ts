/**
 * `okala init`: prepares a project for okala, in the working tree only. It
 * creates what is missing, never touches a file it finds, and shows every
 * change to `CLAUDE.md` as a diff.
 */
import type { Out } from "./terminal.js";
import { lstat, mkdir, mkdtemp, readFile, readdir, realpath, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { DEFAULT_CONFIG_PATH } from "../config/load.js";
import { parseConfig } from "../config/schema.js";
import { parseGitHubRemote } from "../github/remote.js";
import { git } from "../io/git.js";
import { SetupError, installFile, realSystem } from "./system.js";
import { SECTION_END, SECTION_START, checksScript, claudeSection, configFile } from "./templates.js";

export interface InitOptions {
  readonly dir: string;
  /** Logins that can command okala; the repository's owner by default. */
  readonly owners?: readonly string[];
  readonly baseBranch?: string;
  /** Replaces an okala section of `CLAUDE.md` that differs. */
  readonly update?: boolean;
  /** User running the command and owner of the repository's folder, for tests. */
  readonly uid?: number;
  readonly ownerUid?: number;
  readonly out: Out;
}

const LOGIN = /^[a-z\d](?:[a-z\d]|-(?=[a-z\d])){0,38}$/i;

const readIfPresent = async (path: string): Promise<string | null> => {
  try {
    return await readFile(path, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
};

/** Resolves `path` in the repository, and refuses a link that leaves it. */
async function inside(root: string, path: string): Promise<string> {
  const target = join(root, path);
  for (let current = target; ; current = dirname(current)) {
    const real = await realpath(current).catch(() => null);
    if (real === null) {
      if (await lstat(current).then(() => true, () => false)) throw new SetupError(`${path} goes through a broken link: ${current}`);
      continue;
    }
    if (real !== root && !real.startsWith(root + sep)) throw new SetupError(`${path} is outside the repository`);
    return join(real, relative(current, target));
  }
}

async function repository(dir: string): Promise<{ root: string; owner: string; repo: string }> {
  let root: string;
  try {
    root = await realpath((await git(dir, ["rev-parse", "--show-toplevel"])).trim());
  } catch {
    throw new SetupError(`${dir} is not in a git repository`);
  }
  try {
    return { root, ...parseGitHubRemote(await git(root, ["remote", "get-url", "origin"])) };
  } catch {
    throw new SetupError(`${root} has no github.com remote named origin`);
  }
}

async function defaultBranch(root: string): Promise<string> {
  const head = await git(root, ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"]).catch(() => "");
  return head.trim().replace(/^origin\//, "") || "main";
}

/** The changed lines between two texts, without git's file headers. */
async function diff(before: string, after: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), "okala-diff-"));
  try {
    await writeFile(join(dir, "before"), before);
    await writeFile(join(dir, "after"), after);
    const { stdout } = await realSystem.run("git", ["diff", "--no-index", "--no-color", "--no-ext-diff", join(dir, "before"), join(dir, "after")]);
    return stdout.slice(stdout.indexOf("@@")).trimEnd();
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** `CLAUDE.md` with okala's section in it, everything else untouched. */
function withSection(text: string): { next: string; replaces: boolean } {
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const section = claudeSection.replaceAll("\n", eol);
  const start = text.indexOf(SECTION_START);
  const end = text.indexOf(SECTION_END);
  if (start === -1 && end === -1) {
    const gap = text === "" ? "" : text.endsWith("\n") ? eol : eol + eol;
    return { next: `${text}${gap}${section}${eol}`, replaces: false };
  }
  if (start === -1 || end < start) throw new SetupError(`CLAUDE.md needs one ${SECTION_START} followed by one ${SECTION_END}; repair or remove them`);
  return { next: text.slice(0, start) + section + text.slice(end + SECTION_END.length), replaces: true };
}

export async function initProject(options: InitOptions): Promise<void> {
  const { out } = options;
  const { root, owner, repo } = await repository(options.dir);
  const ownerUid = options.ownerUid ?? (await stat(root)).uid;
  if ((options.uid ?? process.getuid?.()) === 0 && ownerUid !== 0) throw new SetupError("run okala init as yourself, without sudo: the files belong in your project");

  // Everything that can be refused is, before the first write.
  const owners = options.owners ?? [owner];
  const wrong = owners.find((login) => !LOGIN.test(login));
  if (wrong !== undefined) throw new SetupError(`${wrong} is not a GitHub login`);
  const configPath = await inside(root, DEFAULT_CONFIG_PATH);
  const existingConfig = await readIfPresent(configPath);
  const configText = existingConfig ?? configFile(owners, options.baseBranch ?? (await defaultBranch(root)));
  const config = parseConfig(configText);
  const checksPath = await inside(root, config.checks);
  const claudePath = await inside(root, "CLAUDE.md");
  const claudeText = await readIfPresent(claudePath);
  const { next, replaces } = withSection(claudeText ?? "");

  if (existingConfig === null) {
    await create(configPath, configText, 0o644);
    out(`**${DEFAULT_CONFIG_PATH}**: created, owners: ${owners.join(", ")}${options.owners === undefined ? "\nThat is the repository's owner. An organization cannot comment: name a person with `--owner <login>`." : ""}`, "ok");
  } else {
    out(`**${DEFAULT_CONFIG_PATH}**: kept, it is valid`, "ok");
  }

  if ((await readIfPresent(checksPath)) === null) {
    const { text, recognised } = checksScript({
      packageJson: await readIfPresent(join(root, "package.json")),
      pyproject: await readIfPresent(join(root, "pyproject.toml")),
      names: new Set(await readdir(root)),
    });
    await create(checksPath, text, 0o755);
    out(`**${config.checks}**: created, ${recognised ? "check that it runs what you expect" : "but no checks were recognised: it fails until you write them"}`, recognised ? "ok" : "warn");
  } else {
    out(`**${config.checks}**: kept`, "ok");
  }

  if (claudeText === next) {
    out("**CLAUDE.md**: unchanged", "ok");
  } else if (replaces && options.update !== true) {
    out("**CLAUDE.md**: its okala section differs, nothing was changed. `okala init --update` would do this:", "warn");
    out(await diff(claudeText ?? "", next), "diff");
  } else {
    const mode = claudeText === null ? 0o644 : (await stat(claudePath)).mode & 0o7777;
    await installFile(claudePath, next, mode);
    out(`**CLAUDE.md**: ${claudeText === null ? "created" : "updated"}`, "ok");
    if (claudeText !== null) out(await diff(claudeText, next), "diff");
  }

  out(`\nNext, read these files, commit them and merge them into **${config.baseBranch}**. Then, on the machine that runs okala:`, "text");
  out(`sudo okala install --repo ${owner}/${repo}${config.baseBranch === "main" ? "" : ` --base-branch ${config.baseBranch}`}`, "command");
  out(`sudo okala labels --repo ${owner}/${repo}`, "command");
}

/** Creates a file; fails if it appeared in the meantime. */
async function create(path: string, text: string, mode: number): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, text, { mode, flag: "wx" });
}
