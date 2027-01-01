/**
 * `okala upgrade`: from a published release to an installed version. An okala
 * from npm takes the next one there, already built. An okala from a clone
 * follows the release tags of the clone's remote and builds there: everything runs as the person who owns the clone, because a build
 * runs code of okala's dependencies; only `install` and `doctor` go through
 * sudo. Until `install` has replaced okala, a failure puts the clone back.
 */
import type { Out } from "./terminal.js";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { plainText } from "../core/activity.js";
import { notesBetween } from "../core/changelog.js";
import { compareVersions, formatVersion, parseVersion, releasesFrom, releasesIn, skipsMinor, type Release, type Version } from "../core/version.js";
import { readRegistry } from "../io/installed.js";
import { REGISTRY_PATH, installRoot } from "../io/layout.js";
import { channelOf, numberOf, readBuild, versionOf } from "./build.js";
import { NPM_PACKAGE } from "./npm.js";
import { runningPrograms } from "./processes.js";
import { recordedSource, trustedNode, NODE_CANDIDATES } from "./install.js";
import { SetupError, type RunResult, type System } from "./system.js";

/** What the command needs from the person's account and terminal. */
export interface UpgradeHost {
  /** Runs a command with the person's environment, in `cwd` when it matters, and keeps what it prints. */
  run(file: string, args: readonly string[], cwd?: string): Promise<RunResult>;
  /** Runs a command in `cwd`, in front of the person; resolves to its exit code. */
  show(file: string, args: readonly string[], cwd: string): Promise<number>;
  confirm(question: string): Promise<boolean>;
  readonly out: Out;
}

export interface UpgradeOptions {
  /** A release number, with or without its `v`; the latest one by default. */
  readonly to?: string;
  /** Only say whether there is a newer version. */
  readonly check: boolean;
}

/** `git ls-remote` arguments that list the releases of the remote of `clone`. */
export const listReleases = (clone: string): readonly string[] => ["-C", clone, "ls-remote", "--tags", "origin", "v*"];

/** Whether the okala in `dir` is exactly this release, and not another build with the same number. */
export function holds(dir: string, { version, commit }: Release): boolean {
  if (numberOf(dir) !== formatVersion(version)) return false;
  const build = readBuild(dir);
  return commit === null || build === null || (build.commit === commit && !build.dirty);
}

/** An upgrade inside the container would change the container only, and be lost when it is recreated. */
export function refuseInImage(dir: string): void {
  if (channelOf(dir) !== "docker") return;
  throw new SetupError("this okala comes with its image: an upgrade here would be lost with the container, so nothing was changed. Run these on the host, in the folder of compose.yaml:\n\n    docker compose pull\n    docker compose up --detach --wait");
}

/** Resolves to `false` when the version is installed but `doctor` found a problem. */
export async function upgrade(system: System, host: UpgradeHost, options: UpgradeOptions): Promise<boolean> {
  const installed = join(system.root, installRoot);
  const current = parseVersion(numberOf(installed) ?? "");
  const clone = await recordedSource(system);
  if (current === null) throw new SetupError("no okala installed by okala install here; see docs/upgrade.md for a manual setup");
  if (clone !== null) return upgradeFromClone(system, host, options, { installed, current, clone });
  if (channelOf(installed) === "npm") return upgradeFromNpm(system, host, options, { installed, current });
  throw new SetupError(`okala ${formatVersion(current)} was installed from a file, so it does not know where the next one is. Download the next okala-X.Y.Z.tgz, then run npx ./okala-X.Y.Z.tgz install in its folder`);
}

interface Installed {
  readonly installed: string;
  readonly current: Version;
}

async function upgradeFromClone(system: System, host: UpgradeHost, options: UpgradeOptions, { installed, current, clone }: Installed & { readonly clone: string }): Promise<boolean> {
  const git = gitIn(host, clone);

  const top = await host.run("git", ["-C", clone, "rev-parse", "--show-prefix"]);
  if (top.code !== 0 || top.stdout.trim() !== "") throw new SetupError(`okala was installed from ${clone}, which is not its git clone any more. Clone okala there again, then run this command`);
  const target = chooseRelease(host, options, releasesIn(await git(...listReleases(clone).slice(2))), { installed, current });
  if (target === null) return true;
  const number = formatVersion(target.version);
  if (options.check) return available(host, options, installed, number);

  // Refused before the build, which takes a while; okala install checks it again.
  await refuseWhileWorking(system);
  if ((await git("status", "--porcelain", "--untracked-files=no")) !== "") throw new SetupError(`${clone} holds changes of its own, nothing was changed. See them with git -C ${clone} status, then commit or remove them`);

  const tag = `v${number}`;
  await git("fetch", "--quiet", "--no-tags", "origin", `refs/tags/${tag}:refs/tags/${tag}`);
  if ((await git("rev-parse", `${tag}^{commit}`)) !== target.commit) throw new SetupError(`the tag ${tag} of ${clone} is not the one of its remote, nothing was changed. Remove it with git -C ${clone} tag -d ${tag}`);
  announce(host, current, target.version, await git("show", `${tag}:CHANGELOG.md`));
  host.out(`This builds okala ${number} in ${clone}, then installs it in ${installRoot} with \`sudo\`.`, "info");
  if (!(await agreed(host, number))) return true;

  await buildAndInstall(host, git, { clone, installed, target });
  return finish(system, host, number);
}

/** One version comes as text, several as a list. */
const publishedSchema = z.union([z.string().transform((one) => [one]), z.array(z.string())]);

async function upgradeFromNpm(system: System, host: UpgradeHost, options: UpgradeOptions, { installed, current }: Installed): Promise<boolean> {
  // With a package.json of its own, npm does not read the .npmrc of a project around it, which could name another registry.
  const folder = await mkdtemp(join(tmpdir(), "okala-npm-"));
  try {
    await writeFile(join(folder, "package.json"), '{ "private": true }\n');
    const fetching = async (file: string, ...args: string[]): Promise<string> => {
      const { code, stdout, stderr } = await host.run(file, args, folder);
      if (code !== 0) throw new SetupError(`${file} ${args[0] ?? ""} failed, nothing was installed: ${plainText(stderr).trim() || `exit ${String(code)}`}`);
      return stdout;
    };
    const target = chooseRelease(host, options, releasesFrom(publishedVersions(await fetching("npm", "view", NPM_PACKAGE, "versions", "--json", "--prefer-online"))), { installed, current });
    if (target === null) return true;
    const number = formatVersion(target.version);
    if (options.check) return available(host, options, installed, number);

    await refuseWhileWorking(system);
    const node = await trustedNode(system, NODE_CANDIDATES);
    await fetching("npm", "pack", `${NPM_PACKAGE}@${number}`, "--ignore-scripts");
    await fetching("tar", "-xzf", `${NPM_PACKAGE}-${number}.tgz`);
    const fetched = join(folder, "package");
    if (numberOf(fetched) !== number) throw new SetupError(`the package from npm does not hold okala ${number}, nothing was installed`);
    announce(host, current, target.version, await readFile(join(fetched, "CHANGELOG.md"), "utf8"));
    host.out(`This installs okala ${number} from npm in ${installRoot} with \`sudo\`.`, "info");
    if (!(await agreed(host, number))) return true;

    if ((await host.show("sudo", [node, join(fetched, "dist/cli/index.js"), "install"], folder)) !== 0) {
      if (holds(installed, target)) throw new SetupError(`okala ${number} is installed, but okala install did not reach its end: see its message above`);
      throw new SetupError(`okala ${number} was not installed, see the message above. ${versionOf(installed) ?? "The previous version"} is still installed`);
    }
    return await finish(system, host, number);
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}

function publishedVersions(answer: string): readonly string[] {
  try {
    return publishedSchema.parse(JSON.parse(answer));
  } catch {
    throw new SetupError("npm did not answer with a list of versions, nothing was installed");
  }
}

function available(host: UpgradeHost, options: UpgradeOptions, installed: string, number: string): true {
  host.out(`**okala ${number}** is available, ${versionOf(installed) ?? "an unknown version"} is installed. To get it:`, "info");
  host.out(`okala upgrade${options.to === undefined ? "" : ` --to v${number}`}`, "command");
  return true;
}

async function refuseWhileWorking(system: System): Promise<void> {
  const busy = await runningPrograms(system);
  if (busy.length > 0) throw new SetupError(`okala is working (${busy.join(", ")}), nothing was changed. Wait for its end, or stop it with Ctrl-C where you started it`);
}

async function agreed(host: UpgradeHost, number: string): Promise<boolean> {
  const yes = await host.confirm(`Install okala ${number}? [y/N] `);
  if (!yes) host.out("Nothing was installed.", "info");
  return yes;
}

type Git = (...args: string[]) => Promise<string>;

const gitIn = (host: UpgradeHost, clone: string): Git => async (...args) => {
  const { code, stdout, stderr } = await host.run("git", ["-C", clone, ...args]);
  if (code !== 0) throw new SetupError(`git ${args[0] ?? ""} failed in ${clone}, nothing was installed: ${stderr.trim() || `exit ${String(code)}`}`);
  return stdout.trim();
};

/** The release to install, or `null` once it has said why there is none. */
function chooseRelease(host: UpgradeHost, options: UpgradeOptions, releases: readonly Release[], { installed, current }: Installed): Release | null {
  const out = (line: string): void => { host.out(line, "ok"); };
  const [latest] = releases;
  const now = versionOf(installed) ?? "unknown";
  if (options.to !== undefined) {
    const wanted = parseVersion(options.to.replace(/^v/, ""));
    if (wanted === null) throw new SetupError(`${options.to} is not a version such as v0.1.0`);
    const found = releases.find(({ version }) => compareVersions(version, wanted) === 0);
    if (found === undefined) throw new SetupError(`there is no okala ${formatVersion(wanted)}; ${latest === undefined ? "nothing is released yet" : `the releases are ${releases.map(({ version }) => formatVersion(version)).join(", ")}`}`);
    if (!holds(installed, found)) return found;
    out(`okala ${now} is installed already`);
    return null;
  }
  if (latest === undefined) out(`okala has no release yet; ${now} is installed`);
  else if (holds(installed, latest)) out(`okala ${now} is installed, the latest version`);
  else if (compareVersions(latest.version, current) < 0) out(`okala ${now} is installed, newer than the latest release, ${formatVersion(latest.version)}`);
  else return latest;
  return null;
}

function announce(host: UpgradeHost, from: Version, to: Version, changelog: string): void {
  const notes = notesBetween(plainText(changelog), from, to);
  if (notes !== "") host.out(`${notes}\n`, "notes");
  if (compareVersions(to, from) < 0) {
    host.out(`This goes back from ${formatVersion(from)} to ${formatVersion(to)}. A job written in a newer format is skipped until you install the newer version again.`, "warn");
  }
  if (skipsMinor(from, to)) {
    host.out(`${formatVersion(to)} is more than one minor version after ${formatVersion(from)}: it may not read the jobs in progress or your configs. Finish the jobs first, or go through each minor version with \`--to\`.`, "warn");
  }
}

async function buildAndInstall(host: UpgradeHost, git: Git, { clone, installed, target }: { readonly clone: string; readonly installed: string; readonly target: Release }): Promise<void> {
  const number = formatVersion(target.version);
  const branch = await host.run("git", ["-C", clone, "symbolic-ref", "--short", "--quiet", "HEAD"]);
  const start = branch.code === 0 ? [branch.stdout.trim()] : ["--detach", await git("rev-parse", "HEAD")];
  const build = async (): Promise<boolean> => (await host.show("corepack", ["pnpm", "install", "--frozen-lockfile"], clone)) === 0 && (await host.show("corepack", ["pnpm", "build"], clone)) === 0;

  await git("switch", "--quiet", "--detach", `v${number}`);
  host.out(`Building okala ${number}`, "step");
  let failure = `okala ${number} could not be built`;
  if (await build()) {
    host.out(`Installing okala ${number}`, "step");
    host.out(`sudo node ${clone}/dist/cli/index.js install`, "command");
    if ((await host.show("sudo", ["node", join(clone, "dist/cli/index.js"), "install"], clone)) === 0) return;
    if (holds(installed, target)) throw new SetupError(`okala ${number} is installed, but okala install did not reach its end: see its message above`);
    failure = `okala ${number} was not installed`;
  }

  host.out(`${failure}. Putting ${clone} back as it was.`, "fail");
  await git("switch", "--quiet", ...start);
  const rebuilt = await build();
  throw new SetupError(`${failure}, see the message above. ${versionOf(installed) ?? "The previous version"} is still installed${rebuilt ? "" : `; build it again before you use the clone: cd ${clone} && corepack pnpm install && corepack pnpm build`}`);
}

async function finish(system: System, host: UpgradeHost, number: string): Promise<boolean> {
  host.out("Checking the machine", "step");
  // The checks of the projects do not depend on okala, and can take long.
  const healthy = (await host.show("sudo", ["node", `${installRoot}/dist/cli/index.js`, "doctor", "--no-checks"], "/")) === 0;
  host.out("");
  if (healthy) host.out(`okala ${number} is installed`, "done");
  else host.out(`okala ${number} is installed, but doctor found a problem. The → under it, above, says how to fix it.`, "warn");
  const repos = await readRegistry(join(system.root, REGISTRY_PATH), system.trustedUid);
  host.out("\nIt may bring new labels:", "text");
  for (const { owner, repo } of repos) host.out(`sudo okala labels --repo ${owner}/${repo}`, "command");
  host.out("It may also bring new rules for the agents. In the folder of each project, this shows what differs in CLAUDE.md:", "text");
  host.out("okala init", "command");
  return healthy;
}
