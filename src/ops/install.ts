/**
 * `okala install`: the three OS users, the root-owned installation, the
 * repository registry and the sudo rules (decision 023). Every step can run
 * again: a second run leaves the machine as the first one did.
 */
import type { Out } from "./terminal.js";
import { chmod, mkdir, readFile, readdir, realpath, rename, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { z } from "zod";
import { AGENT_USER, CHECKS_USER, PROGRAMS, REGISTRY_PATH, SOURCE_PATH, SPINE_USER, homeOf, installRoot, sudoRules } from "../io/layout.js";
import { parseRegistry, readRegistry, type RegisteredRepo } from "../io/installed.js";
import type { Call } from "../io/frame.js";
import { plain } from "../core/activity.js";
import { configAnswer, type AdminRequest } from "./admin.js";
import { channelOf, readBuild, shortCommit, versionOf } from "./build.js";
import { copyPackage } from "./package-copy.js";
import { runningPrograms } from "./processes.js";
import { messageOf } from "./report.js";
import { pauseTimers } from "./schedule.js";
import { SetupError, installFile, untrusted, type Change, type System } from "./system.js";

/** Groups that amount to administrator rights. */
const ADMIN_GROUPS = ["root", "sudo", "wheel", "admin", "docker", "lxd", "incus-admin"];
/** Where a Node.js that every okala user can run may be. */
export const NODE_CANDIDATES: readonly string[] = ["/usr/bin/node", "/usr/local/bin/node", process.execPath];
export const SUDOERS_PATH = "/etc/sudoers.d/okala";
const COMMAND_PATH = "/usr/local/bin/okala";
const MIN_NODE = [22, 12] as const;

export interface InstallOptions {
  /** `owner/repo` to add to the registry; required the first time. */
  readonly repo?: string;
  readonly baseBranch?: string;
  /** Folder of the okala package to install. */
  readonly source: string;
  readonly nodeCandidates?: readonly string[];
  /** Asks the new version, in the folder `dir` and as the spine's user, about the projects' configs. Without it they are not checked. */
  readonly newAdmin?: (node: string, dir: string) => Call;
  /** The guide says what comes next, not this command. */
  readonly guided?: boolean;
  readonly out: Out;
}

export interface Account {
  readonly uid: number;
  readonly home: string;
}

export async function findAccount(system: System, name: string): Promise<Account | null> {
  const { code, stdout } = await system.run("getent", ["passwd", name]);
  if (code !== 0) return null;
  const fields = stdout.trim().split(":");
  return { uid: Number(fields[2]), home: fields[5] ?? "" };
}

/** Why an existing account must not be used by okala, or `null`. */
export async function unsafeAccount(system: System, name: string, account: Account): Promise<string | null> {
  if (account.uid === 0) return `${name} is root`;
  if (account.home !== homeOf(name)) return `the home of ${name} is ${account.home}, not ${homeOf(name)}`;
  const groups = (await system.run("id", ["-Gn", name])).stdout.trim().split(/\s+/);
  const admin = groups.filter((group) => ADMIN_GROUPS.includes(group));
  return admin.length === 0 ? null : `${name} has administrator rights (${admin.join(", ")})`;
}

async function ensureAccount(system: System, name: string): Promise<Change> {
  let account = await findAccount(system, name);
  const created = account === null;
  if (account === null) {
    const { code, stderr } = await system.run("useradd", ["--create-home", "--home-dir", homeOf(name), "--user-group", "--shell", "/bin/bash", name]);
    if (code !== 0) throw new SetupError(`cannot create the user ${name}: ${stderr.trim()}`);
    account = await findAccount(system, name);
    if (account === null) throw new SetupError(`the user ${name} was not created`);
  }
  const problem = await unsafeAccount(system, name, account);
  if (problem !== null) throw new SetupError(`${problem}; okala needs a dedicated, unprivileged account`);
  const home = join(system.root, homeOf(name));
  if (!(await stat(home).then(() => true, () => false))) {
    const { code, stderr } = await system.run("install", ["-d", "-m", "0700", "-o", name, "-g", name, home]);
    if (code !== 0) throw new SetupError(`cannot create ${home}: ${stderr.trim()}`);
  }
  const open = ((await stat(home)).mode & 0o7777) !== 0o700;
  if (open) await chmod(home, 0o700);
  return created ? "created" : open ? "updated" : "unchanged";
}

/** A Node.js that every okala user can run and only root can replace. */
export async function trustedNode(system: System, candidates: readonly string[]): Promise<string> {
  const reasons: string[] = [];
  for (const candidate of new Set(candidates)) {
    const problem = await untrusted(system, join(system.root, candidate));
    if (problem !== null) {
      reasons.push(problem);
      continue;
    }
    const { code, stdout } = await system.run(candidate, ["--version"]);
    const [major = 0, minor = 0] = stdout.trim().replace(/^v/, "").split(".").map(Number);
    if (code === 0 && (major > MIN_NODE[0] || (major === MIN_NODE[0] && minor >= MIN_NODE[1]))) return candidate;
    reasons.push(`${candidate} is ${stdout.trim() || "not working"}, okala needs ${MIN_NODE.join(".")} or later`);
  }
  throw new SetupError(`no system-wide Node.js (a version under nvm cannot be used): ${reasons.join("; ")}`);
}

const wrapper = (node: string, script: string): string => `#!/bin/sh\nexec ${node} ${installRoot}/dist/cli/${script}.js "$@"\n`;

/** A config the new version refuses would stop every job of its repository at the next run. */
async function refuseBadConfigs(system: System, admin: Call, out: InstallOptions["out"]): Promise<void> {
  const repos = await readRegistry(join(system.root, REGISTRY_PATH), system.trustedUid);
  const request: AdminRequest = { op: "configs", repos };
  let configs: z.infer<typeof configAnswer>["configs"];
  try {
    ({ configs } = configAnswer.parse((await admin(request)).head));
  } catch (error) {
    configs = repos.map(({ owner, repo }) => ({ repo: `${owner}/${repo}`, state: "unknown", detail: messageOf(error) }));
  }
  const invalid = configs.filter(({ state }) => state === "invalid");
  if (invalid.length > 0) {
    throw new SetupError(`the new okala refuses a project's config, nothing was replaced. Fix it on the base branch, then run this command again:\n${invalid.map(({ repo, detail }) => `  ${plain(repo)}: ${plain(detail)}`).join("\n")}`);
  }
  for (const { repo, state, detail } of configs) out(`config of **${plain(repo)}**: ${state === "valid" ? "valid for the new version" : `not checked (${plain(detail)})`}`, state === "valid" ? "ok" : "warn");
}

async function installPackage(system: System, source: string, node: string, check: (dir: string) => Promise<void>): Promise<void> {
  const target = join(system.root, installRoot);
  const next = `${target}.new`;
  const old = `${target}.old`;
  await rm(next, { recursive: true, force: true });
  await rm(old, { recursive: true, force: true });
  await copyPackage(source, next);
  await mkdir(join(next, "bin"), { mode: 0o755 });
  await chmod(join(next, "bin"), 0o755);
  for (const [program, script] of Object.entries(PROGRAMS)) {
    await writeFile(join(next, "bin", program), wrapper(node, script));
    await chmod(join(next, "bin", program), 0o755);
  }
  // The installed version stays until the new one has started once.
  const { code, stderr } = await system.run(node, [join(next, "dist/cli/index.js"), "--version"]);
  if (code !== 0) {
    await rm(next, { recursive: true, force: true });
    throw new SetupError(`the new okala does not start, nothing was replaced: ${stderr.trim().slice(0, 500) || `exit ${String(code)}`}`);
  }
  try {
    await check(next);
  } catch (error) {
    await rm(next, { recursive: true, force: true });
    throw error;
  }
  const replaced = await rename(target, old).then(() => true, () => false);
  try {
    await rename(next, target);
  } catch (error) {
    if (replaced) await rename(old, target);
    throw error;
  }
  if (replaced) await rm(old, { recursive: true, force: true });
}

/** The command that installs the okala built in `source`. */
export const installCommandOf = (source: string): string => `sudo node ${/^[\w./+-]+$/.test(source) ? source : `'${source.replaceAll("'", "'\\''")}'`}/dist/cli/index.js install`;

/** Folder of the last installation, if it was recorded. */
export async function recordedSource(system: System): Promise<string | null> {
  const text = await readFile(join(system.root, SOURCE_PATH), "utf8").catch(() => "");
  return text.trim() || null;
}

/** Whether `dir` is a git clone of okala itself, and not a package, even inside someone's repository. */
const isClone = (dir: string): Promise<boolean> => stat(join(dir, ".git")).then(() => true, () => false);

/** A clone that moved since its last build would install the old version in silence. */
async function refuseStaleBuild(system: System, source: string): Promise<void> {
  const build = readBuild(source);
  if (build === null) return;
  // git refuses the repository of another user, except the one sudo came from.
  const uid = process.env.SUDO_UID;
  const { code, stdout } = await system.run("git", ["-C", source, "rev-parse", "HEAD"], uid === undefined ? {} : { SUDO_UID: uid });
  const head = stdout.trim();
  if (code !== 0 || !/^[0-9a-f]{40}$/.test(head) || head === build.commit) return;
  throw new SetupError(`${source} was built from ${shortCommit(build.commit)} but is now at ${shortCommit(head)}, nothing was changed. Build it first, as yourself:\n  cd ${source} && corepack pnpm install && corepack pnpm build`);
}

export const REPO_NAME = /^([\w-][\w.-]*)\/([\w-][\w.-]*)$/;

function parseRepo(name: string, baseBranch: string): RegisteredRepo {
  const match = REPO_NAME.exec(name);
  if (match?.[1] === undefined || match[2] === undefined) throw new SetupError(`${name} is not a repository name such as owner/repo`);
  return { owner: match[1], repo: match[2], baseBranch };
}

async function updateRegistry(system: System, options: InstallOptions): Promise<Change> {
  const path = join(system.root, REGISTRY_PATH);
  const text = await readFile(path, "utf8").catch(() => null);
  let repos = text === null ? [] : parseRegistry(text, REGISTRY_PATH);
  if (options.repo !== undefined) {
    const same = (r: RegisteredRepo): boolean => `${r.owner}/${r.repo}`.toLowerCase() === options.repo?.toLowerCase();
    const added = parseRepo(options.repo, options.baseBranch ?? repos.find(same)?.baseBranch ?? "main");
    repos = [...repos.filter((r) => !same(r)), added];
  } else if (options.baseBranch !== undefined) {
    throw new SetupError("--base-branch needs --repo");
  }
  if (repos.length === 0) {
    // In the Docker image, the entrypoint passes the repository from OKALA_REPO: nobody types --repo there.
    const how = channelOf(options.source) === "docker" ? "set OKALA_REPO=owner/repo (in .env next to compose.yaml, or with docker run -e)" : "--repo owner/repo";
    throw new SetupError(`name the repository okala works on: ${how}`);
  }
  repos.sort((a, b) => (`${a.owner}/${a.repo}` < `${b.owner}/${b.repo}` ? -1 : 1));
  const content = `${JSON.stringify({ repos: repos.map((r) => ({ owner: r.owner, repo: r.repo, base_branch: r.baseBranch })) }, null, 2)}\n`;
  parseRegistry(content, REGISTRY_PATH);
  return installFile(path, content, 0o644);
}

async function installSudoRules(system: System): Promise<Change> {
  const draft = join(system.root, "/etc/okala/sudoers.draft");
  await installFile(draft, sudoRules, 0o440);
  try {
    const { code, stdout, stderr } = await system.run("visudo", ["-c", "-f", draft]);
    if (code !== 0) throw new SetupError(`visudo rejects the sudo rules, nothing was installed: ${`${stdout}${stderr}`.trim()}`);
  } finally {
    await rm(draft, { force: true });
  }
  return installFile(join(system.root, SUDOERS_PATH), sudoRules, 0o440);
}

/** Links `okala` into the system path, unless something else already has that name. */
async function installCommand(system: System, node: string): Promise<Change | "kept"> {
  const path = join(system.root, COMMAND_PATH);
  const current = await readFile(path, "utf8").catch(() => null);
  if (current !== null && !current.includes(installRoot)) return "kept";
  return installFile(path, wrapper(node, "index"), 0o755);
}

export async function installOkala(system: System, options: InstallOptions): Promise<void> {
  // Checked first: a refusal here must leave nothing half done.
  const node = await trustedNode(system, options.nodeCandidates ?? NODE_CANDIDATES);
  for (const folder of ["/usr/local/lib", "/usr/local/bin", "/etc/sudoers.d"]) {
    const problem = await untrusted(system, join(system.root, folder));
    if (problem !== null) throw new SetupError(`${problem}: anyone who can write there could replace okala`);
  }
  const source = await realpath(options.source);
  const installed = join(system.root, installRoot);
  // The installed copy can repair the machine or add a repository, not upgrade itself.
  const own = source === (await realpath(installed).catch(() => null));
  const clone = !own && (await isClone(source));
  if (clone) await refuseStaleBuild(system, source);

  const timers = own ? null : await pauseTimers(system);
  try {
    const busy = own ? [] : await runningPrograms(system);
    if (busy.length > 0) throw new SetupError(`okala is working (${busy.join(", ")}), nothing was changed. Wait for its end, or stop it with Ctrl-C where you started it, then run this command again`);
    await install(system, options, { source, own, clone, node });
  } catch (error) {
    await timers?.restart().catch((problem: unknown) => { options.out(`The timers are stopped: ${messageOf(problem)}. Start them again with \`sudo okala schedule\`.`, "warn"); });
    throw error;
  }
  await timers?.renew().catch((problem: unknown) => {
    throw new SetupError(`the new version is installed, but its timer did not start: ${messageOf(problem)}. Run sudo okala schedule for each repository`);
  });
}

async function install(system: System, options: InstallOptions, { source, own, clone, node }: { readonly source: string; readonly own: boolean; readonly clone: boolean; readonly node: string }): Promise<void> {
  const { out } = options;
  await mkdir(join(system.root, "/etc/okala"), { recursive: true });
  await chmod(join(system.root, "/etc/okala"), 0o755);
  const registry = await updateRegistry(system, options);
  out(`**Repositories**: ${registry} (${REGISTRY_PATH})`, "ok");

  for (const user of [SPINE_USER, AGENT_USER, CHECKS_USER]) out(`**Account ${user}**: ${await ensureAccount(system, user)}`, "ok");
  const target = join(system.root, installRoot);
  const before = versionOf(target);
  const { newAdmin } = options;
  await installPackage(system, source, node, async (dir) => {
    if (!own && before !== null && newAdmin !== undefined) await refuseBadConfigs(system, newAdmin(node, dir), out);
  });
  const now = versionOf(target) ?? "unknown version";
  if (own) {
    out(`**okala**: repaired, still ${now}\nin ${installRoot}, run by ${node}`, "ok");
    out("To get a new version instead: `okala upgrade`, without sudo.", "info");
  } else {
    // Only a clone can be built again; a package leaves nothing to come back to.
    if (clone) await installFile(join(system.root, SOURCE_PATH), `${source}\n`, 0o644);
    else await rm(join(system.root, SOURCE_PATH), { force: true });
    out(`**okala**: ${before === null ? `installed ${now}` : before === now ? `installed again, ${now}` : `${before} replaced by ${now}`}\nin ${installRoot}, run by ${node}`, "ok");
  }
  const command = await installCommand(system, node);
  out(`**Command okala**: ${command === "kept" ? "kept, it belongs to another installation" : command} (${COMMAND_PATH})`, command === "kept" ? "warn" : "ok");
  out(`**Sudo rules**: ${await installSudoRules(system)} (${SUDOERS_PATH})`, "ok");
  if (options.guided === true) return;
  const credentials = registry === "created" ? ["sudo okala auth github", "sudo okala auth claude"] : registry === "updated" && options.repo !== undefined ? [`sudo okala auth github --repo ${options.repo}`] : [];
  out("\nokala is installed. Next:", "text");
  for (const command of [...credentials, "sudo okala doctor"]) out(command, "command");
}

export interface PersonInstall {
  /** Folder of the okala package to install. */
  readonly source: string;
  /** Options of `okala install`, passed on. */
  readonly args: readonly string[];
  readonly nodeCandidates?: readonly string[];
  readonly out: Out;
}

/** `okala install` without sudo, as `npx` runs it: starts itself again with sudo. Resolves to its exit code. */
export async function installAsPerson(system: System, show: (file: string, args: readonly string[], cwd: string) => Promise<number>, options: PersonInstall): Promise<number> {
  // Not the Node.js of the person, which may be under nvm: root must not run what they can change.
  const node = await trustedNode(system, options.nodeCandidates ?? NODE_CANDIDATES);
  options.out("okala installs its accounts, its programs and its sudo rules. `sudo` may ask for your password.", "info");
  return show("sudo", [node, join(options.source, "dist/cli/index.js"), "install", ...options.args], "/");
}

/** Files of a folder, for `doctor` to compare names only. */
export async function installedPrograms(system: System): Promise<string[]> {
  return (await readdir(join(system.root, installRoot, "bin")).catch(() => [])).sort();
}
