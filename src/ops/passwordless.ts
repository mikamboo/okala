/**
 * `okala passwordless`: lets one person start `okala run`, `watch` and `status`
 * without a password (decision 039).
 *
 * The rules name whole command lines, never a pattern: `okala-session` with free
 * arguments would be a shell in the `okala-agent` account (`chat`, `verify`).
 */
import { readFile, rm } from "node:fs/promises";
import { join } from "node:path";
import type { RegisteredRepo } from "../io/installed.js";
import { AGENT_USER, CHECKS_USER, SPINE_USER, programPath } from "../io/layout.js";
import { fail, ok, warn, type Finding } from "./report.js";
import { SetupError, installFile, type Change, type System } from "./system.js";

/** Apart from the rules of `install`, which okala cannot work without. */
export const PASSWORDLESS_PATH = "/etc/sudoers.d/okala-passwordless";
const DRAFT_PATH = "/etc/okala/passwordless.draft";
const HEADER = "# Installed by okala passwordless; run it again instead of editing this file.";
const TURN_ON = "sudo okala passwordless";
/** Nothing sudoers reads as an alias, a group, a user id or a second word. */
const USER = /^[a-z_][\w.-]*$/;

const nameOf = ({ owner, repo }: RegisteredRepo): string => `${owner}/${repo}`;

/** The arguments of `okala-session`. A rule matches them to the word, so `okala` must type them in this order. */
export const sessionWords = (command: string, repo?: RegisteredRepo, flags: readonly string[] = []): string[] => [command, ...(repo === undefined ? [] : ["--repo", nameOf(repo)]), ...flags];

/** `chat` and `run --force` are left out on purpose: the first holds a shell, the second skips the pauses that spare the plan. */
const wordsFor = (repo: RegisteredRepo): string[][] => [sessionWords("status", repo), sessionWords("run", repo), sessionWords("watch", repo), sessionWords("watch", repo, ["--once"])];

const ruleOf = (user: string, words: readonly string[]): string => `${user} ALL=(${AGENT_USER}) NOPASSWD: ${programPath("okala-session")} ${words.join(" ")}`;
const rulesOf = (user: string, repos: readonly RegisteredRepo[]): string[] => [sessionWords("status"), ...repos.flatMap(wordsFor)].map((words) => ruleOf(user, words));

/** The rules in the file, or `null` without a file. */
async function readRules(system: System): Promise<string[] | null> {
  try {
    const text = await readFile(join(system.root, PASSWORDLESS_PATH), "utf8");
    return text.split("\n").filter((line) => line !== "" && line !== HEADER);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    throw error;
  }
}
const holderOf = (rules: readonly string[]): string => rules[0]?.split(" ")[0] ?? "";

/** Writes the rules for `user`, the person sudo was called by. */
export async function allowPasswordless(system: System, user: string | undefined, repos: readonly RegisteredRepo[]): Promise<Change> {
  if (user === undefined || !USER.test(user) || ["root", SPINE_USER, AGENT_USER, CHECKS_USER].includes(user)) {
    throw new SetupError(`run ${TURN_ON} from your own account: the right goes to whoever calls sudo${user === undefined ? "" : `, and ${JSON.stringify(user)} cannot have it`}`);
  }
  const holder = holderOf((await readRules(system)) ?? []);
  if (holder !== "" && holder !== user) throw new SetupError(`it is already on for ${holder}; to change that: ${TURN_ON} --off, then ${TURN_ON}`);

  const content = `${[HEADER, ...rulesOf(user, repos)].join("\n")}\n`;
  // A broken file in sudoers.d can lock everyone out of sudo: check it elsewhere first.
  const draft = join(system.root, DRAFT_PATH);
  try {
    await installFile(draft, content, 0o440);
    const { code, stdout, stderr } = await system.run("visudo", ["-c", "-f", draft]);
    if (code !== 0) throw new SetupError(`visudo rejects the rules, nothing was installed: ${`${stdout}${stderr}`.trim()}`);
  } finally {
    await rm(draft, { force: true });
  }
  return installFile(join(system.root, PASSWORDLESS_PATH), content, 0o440);
}

/** `false` when there was nothing to remove. */
export async function removePasswordless(system: System): Promise<boolean> {
  if ((await readRules(system)) === null) return false;
  await rm(join(system.root, PASSWORDLESS_PATH));
  return true;
}

/** For `doctor`: a rule okala would not write is a hole; a missing one only asks for a password. */
export async function passwordlessFinding(system: System, repos: readonly RegisteredRepo[]): Promise<Finding> {
  const name = "okala without password";
  const again = `${TURN_ON} --off, then ${TURN_ON}`;
  const rules = await readRules(system);
  if (rules === null) return ok(name, "off, sudo asks for your password");
  const user = holderOf(rules);
  const expected = new Set(rulesOf(user, repos));
  if (!USER.test(user) || rules.some((rule) => !expected.has(rule))) return fail(name, `${PASSWORDLESS_PATH} holds a rule okala would not write for the registered repositories`, again);
  if ((await system.run("visudo", ["-c", "-f", join(system.root, PASSWORDLESS_PATH)])).code !== 0) return fail(name, `visudo rejects ${PASSWORDLESS_PATH}`, again);
  const missing = repos.filter((repo) => wordsFor(repo).some((words) => !rules.includes(ruleOf(user, words))));
  if (missing.length > 0) return warn(name, `not on for ${missing.map(nameOf).join(", ")}`, TURN_ON);
  return ok(name, `run, watch and status, for ${user}`);
}
