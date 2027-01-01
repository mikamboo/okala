/** `okala doctor`: checks the whole installation, from root's side and from inside each account. */
import { lstat, readFile, readdir, stat } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { ExchangeError, type Call } from "../io/frame.js";
import { readRegistry, type RegisteredRepo } from "../io/installed.js";
import { AGENT_USER, CHECKS_USER, PROGRAMS, REGISTRY_PATH, SPINE_USER, homeOf, installRoot, sudoRules } from "../io/layout.js";
import type { AdminRequest } from "./admin.js";
import { passwordlessFinding } from "./passwordless.js";
import { fail, findingSchema, messageOf, ok, warn, type Finding } from "./report.js";
import { compareVersions, formatVersion, parseVersion, releasesFrom, releasesIn, type Release } from "../core/version.js";
import { channelOf, numberOf, versionOf } from "./build.js";
import { SUDOERS_PATH, findAccount, installCommandOf, installedPrograms, recordedSource, unsafeAccount } from "./install.js";
import { untrusted, type System } from "./system.js";
import { holds, listReleases } from "./upgrade.js";

const SETUP = "sudo okala install";
const answerSchema = z.object({ findings: z.array(findingSchema) });

export interface DoctorOptions {
  /** Runs `okala-admin` as one of the okala users. */
  readonly admin: (user: string) => Call;
  /** Version and commit of the running okala, to compare with the installed one. */
  readonly version: string;
  /** The number of the latest release on npm. */
  readonly published: () => Promise<string>;
  /** Whether to run each project's checks on its base branch. */
  readonly checks: boolean;
  /** Leaves out what needs the projects to be prepared: config, labels and checks. */
  readonly machine?: boolean;
}

export async function doctor(system: System, options: DoctorOptions, report: (finding: Finding) => void): Promise<boolean> {
  let healthy = true;
  const add = (finding: Finding): void => {
    if (finding.status === "fail") healthy = false;
    report(finding);
  };

  let accounts = true;
  for (const user of [SPINE_USER, AGENT_USER, CHECKS_USER]) {
    const finding = await accountFinding(system, user);
    if (finding.status === "fail") accounts = false;
    add(finding);
  }
  const installed = await installFinding(system, options.version);
  add(installed);
  add(await sudoFinding(system));
  const release = await releaseFinding(system, options.published);
  if (release !== null) add(release);

  let repos: RegisteredRepo[] = [];
  try {
    repos = await readRegistry(join(system.root, REGISTRY_PATH), system.trustedUid);
    add(ok("repositories", repos.map((r) => `${r.owner}/${r.repo}`).join(", ")));
    add(await passwordlessFinding(system, repos));
  } catch (error) {
    add(fail("repositories", messageOf(error), `${SETUP} --repo owner/repo`));
  }

  // Without the accounts or the programs, the rest would only repeat the same failure.
  if (!accounts || installed.status === "fail") return healthy;
  for (const user of [CHECKS_USER, AGENT_USER, SPINE_USER]) {
    try {
      const request: AdminRequest = { op: "doctor", repos, checks: options.checks, ...(options.machine === true ? { machine: true } : {}) };
      const answer = answerSchema.safeParse((await options.admin(user)(request)).head);
      if (!answer.success) throw new ExchangeError("unexpected answer from okala-admin");
      answer.data.findings.forEach(add);
    } catch (error) {
      add(fail(`inside ${user}`, messageOf(error), SETUP));
    }
  }
  return healthy;
}

async function accountFinding(system: System, user: string): Promise<Finding> {
  const name = `user ${user}`;
  const account = await findAccount(system, user);
  if (account === null) return fail(name, "does not exist", SETUP);
  const problem = await unsafeAccount(system, user, account);
  if (problem !== null) return fail(name, problem, "remove those rights, or delete the account and run okala install");
  const mode = (await stat(join(system.root, homeOf(user))).catch(() => null))?.mode;
  if (mode === undefined) return fail(name, "has no home folder", SETUP);
  return (mode & 0o077) === 0 ? ok(name, "unprivileged, private home") : fail(name, "its home is open to other users", SETUP);
}

async function installFinding(system: System, version: string): Promise<Finding> {
  const name = `okala in ${installRoot}`;
  const programs = await installedPrograms(system);
  const missing = Object.keys(PROGRAMS).filter((program) => !programs.includes(program));
  if (missing.length > 0) return fail(name, `missing ${missing.join(", ")}`, SETUP);
  const root = join(system.root, installRoot);
  const problem = await untrusted(system, root);
  if (problem !== null) return fail(name, problem, SETUP);
  for (const path of await readdir(root, { recursive: true })) {
    const info = await lstat(join(root, path));
    if (info.uid !== system.trustedUid || (info.mode & 0o022) !== 0 || info.isSymbolicLink()) return fail(name, `${join(installRoot, path)} can be changed by someone other than root`, SETUP);
  }
  const installed = versionOf(root) ?? "unknown";
  const source = await recordedSource(system);
  if (installed !== version) return warn(name, `version ${installed}, this command is ${version}`, source === null ? "sudo node dist/cli/index.js install, in the folder of the newer one" : installCommandOf(source));
  // The clone belongs to a person: only its version is read, to compare it.
  const built = source === null ? null : versionOf(source);
  if (source !== null && built !== null && built !== installed) return warn(name, `version ${installed}, but ${source} holds ${built}`, installCommandOf(source));
  return ok(name, `version ${version}, writable by root only`);
}

/**
 * Compares with the releases, on npm or on the clone's remote. The remote is
 * read as the owner of the clone: their git access opens a private repository, and root runs nothing
 * that belongs to them. Never asks for a password, and never fails.
 */
async function releaseFinding(system: System, published: DoctorOptions["published"]): Promise<Finding | null> {
  const root = join(system.root, installRoot);
  const name = "okala release";
  const source = await recordedSource(system);
  if (source === null && channelOf(root) === "npm") {
    try {
      const [latest] = releasesFrom([await published()]);
      return latest === undefined ? warn(name, "not checked: npm names no release number", "okala upgrade --check") : compareRelease(root, latest);
    } catch (error) {
      return warn(name, `not checked: ${messageOf(error)}`, "okala upgrade --check");
    }
  }
  const owner = source === null ? null : await stat(source).then(({ uid }) => uid, () => null);
  if (source === null || owner === null || parseVersion(numberOf(root) ?? "") === null) return null;
  const quiet = ["GIT_TERMINAL_PROMPT=0", "GCM_INTERACTIVE=never", "SSH_ASKPASS=/bin/false", "SSH_ASKPASS_REQUIRE=force"];
  const { code, stdout } = await system.run("/usr/bin/sudo", ["-n", "-H", "-u", `#${String(owner)}`, "/usr/bin/env", ...quiet, "timeout", "20", "git", ...listReleases(source)]);
  if (code !== 0) return warn(name, `not checked: ${source} cannot read its remote without a question`, "okala upgrade --check");
  const [latest] = releasesIn(stdout);
  return latest === undefined ? ok(name, "none published yet") : compareRelease(root, latest);
}

function compareRelease(root: string, latest: Release): Finding {
  const name = "okala release";
  const current = parseVersion(numberOf(root) ?? "");
  const number = formatVersion(latest.version);
  if (holds(root, latest)) return ok(name, `${number}, the latest`);
  return current !== null && compareVersions(latest.version, current) < 0 ? ok(name, `newer than the latest, ${number}`) : warn(name, `${number} is available, ${versionOf(root) ?? "unknown"} is installed`, "okala upgrade");
}

async function sudoFinding(system: System): Promise<Finding> {
  const path = join(system.root, SUDOERS_PATH);
  const content = await readFile(path, "utf8").catch(() => null);
  if (content !== sudoRules) return fail("sudo rules", content === null ? `${SUDOERS_PATH} is missing` : `${SUDOERS_PATH} was changed`, SETUP);
  const { code } = await system.run("visudo", ["-c", "-f", path]);
  return code === 0 ? ok("sudo rules", "as installed") : fail("sudo rules", `visudo rejects ${SUDOERS_PATH}`, SETUP);
}
