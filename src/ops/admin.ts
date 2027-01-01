/**
 * What `okala auth` and `okala doctor` do inside the okala accounts. Root
 * starts `okala-admin` as one of them, so a secret is written, read and
 * checked only by the user it belongs to, and never printed.
 */
import { randomBytes } from "node:crypto";
import { access, constants, open } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { factoryLabels, type FactoryLabel } from "../core/labels.js";
import type { GitHubPort } from "../github/port.js";
import { ProbeUnavailable, probeToken, type TokenReport } from "../github/probe.js";
import { githubHttpsUrl } from "../github/remote.js";
import type { ChecksRunner } from "../io/checks-runner.js";
import { ExchangeError, type Frame } from "../io/frame.js";
import { git, isWellFormedToken, showFile } from "../io/git.js";
import { ConfigMissing, readToken, tokenPath, trustedConfig, type RegisteredRepo } from "../io/installed.js";
import { jobStore, writeAtomic } from "../io/job-store.js";
import { AGENT_USER, CHECKS_USER, SPINE_USER, homeOf, programPath } from "../io/layout.js";
import { ConfigError, DEFAULT_QUEUE_LABEL, type OkalaConfig } from "../config/schema.js";
import type { Channel } from "./build.js";
import { fail, messageOf, ok, warn, withId, type Finding } from "./report.js";
import type { System } from "./system.js";

const slug = z.string().regex(/^[\w-][\w.-]*$/);
const repoSchema = z.object({ owner: slug, repo: slug, baseBranch: z.string().min(1) }).strict();

export const adminRequest = z.discriminatedUnion("op", [
  z.object({ op: z.literal("store-github"), repo: repoSchema }).strict(),
  z.object({ op: z.literal("store-claude") }).strict(),
  z.object({ op: z.literal("labels"), repo: repoSchema }).strict(),
  z.object({ op: z.literal("configs"), repos: z.array(repoSchema) }).strict(),
  z.object({ op: z.literal("doctor"), repos: z.array(repoSchema), checks: z.boolean(), machine: z.boolean().optional() }).strict(),
]);
export type AdminRequest = z.infer<typeof adminRequest>;

/** What a version thinks of the config of one repository, before it is installed. */
export const configAnswer = z.object({
  configs: z.array(z.object({ repo: z.string(), state: z.enum(["valid", "invalid", "unknown"]), detail: z.string() })),
});
type ConfigState = z.infer<typeof configAnswer>["configs"][number];

export interface AdminDeps {
  readonly user: string;
  readonly home: string;
  readonly system: System;
  readonly runner: ChecksRunner;
  readonly now: () => number;
  readonly github: (repo: RegisteredRepo, token: string) => Pick<GitHubPort, "labelNames" | "ensureLabel">;
  readonly probe?: typeof probeToken;
  /** Where the installed okala takes its upgrades: in the Docker image, Claude Code comes with the start. */
  readonly channel?: Channel | null;
}

/** First version the headless run was proven on (phase 0 spike). */
const MIN_CLAUDE = "2.1.339";
const EXPIRY_WARNING_DAYS = 14;

export const claudeTokenPath = (home: string): string => join(home, ".config", "okala", "claude-token");
const nameOf = (repo: RegisteredRepo): string => `${repo.owner}/${repo.repo}`;

export async function serveAdmin(deps: AdminDeps, frame: Frame): Promise<{ head: unknown }> {
  const parsed = adminRequest.safeParse(frame.head);
  if (!parsed.success) throw new ExchangeError(`invalid request: ${z.prettifyError(parsed.error)}`);
  const request = parsed.data;
  const mustBe = (user: string): void => {
    if (deps.user !== user) throw new ExchangeError(`${request.op} runs as ${user}, not ${deps.user}`);
  };
  const secret = (): string => {
    const text = frame.payload.toString("utf8").trim();
    if (!isWellFormedToken(text)) throw new ExchangeError("the token is empty or not a single word");
    return text;
  };
  switch (request.op) {
    case "store-github": {
      mustBe(SPINE_USER);
      const token = secret();
      const report = await (deps.probe ?? probeToken)({ ...request.repo, token });
      if (report.missing.length > 0) throw new ExchangeError(`the token cannot read: ${report.missing.join(", ")}`);
      await writeAtomic(tokenPath(deps.home, request.repo), `${token}\n`);
      return { head: { detail: describeToken(report) } };
    }
    case "store-claude": {
      mustBe(AGENT_USER);
      const token = secret();
      if (!token.startsWith("sk-ant-oat")) throw new ExchangeError("this is not a token from `claude setup-token` (sk-ant-oat…)");
      await writeAtomic(claudeTokenPath(deps.home), `${token}\n`);
      return { head: { detail: "Claude itself is only contacted at the first run" } };
    }
    case "labels": {
      mustBe(SPINE_USER);
      const token = await readToken(deps.home, request.repo);
      const queueLabel = await queueLabelOf(deps, request.repo, token);
      const github = deps.github(request.repo, token);
      const missing = await missingLabels(github, queueLabel);
      for (const label of missing) await github.ensureLabel(label);
      return { head: { created: missing.map((label) => label.name) } };
    }
    case "configs": {
      mustBe(SPINE_USER);
      const configs: ConfigState[] = [];
      for (const repo of request.repos) configs.push(await configState(deps, repo));
      return { head: { configs } };
    }
    case "doctor":
      return { head: { findings: await findingsFor(deps, request) } };
  }
}

/** The spine's clone and the config on the base branch, as GitHub has it now. */
async function baseConfig(deps: AdminDeps, repo: RegisteredRepo, token: string): Promise<{ root: string; clone: string; config: OkalaConfig }> {
  const { root } = jobStore({ home: deps.home, owner: repo.owner, repo: repo.repo });
  const clone = join(root, "repo");
  return { root, clone, config: await trustedConfig(clone, repo.baseBranch, { url: githubHttpsUrl(repo), token }) };
}

/** The labels do not wait for the project to be prepared. A config that is there but wrong is still an error. */
async function queueLabelOf(deps: AdminDeps, repo: RegisteredRepo, token: string): Promise<string> {
  try {
    return (await baseConfig(deps, repo, token)).config.queueLabel;
  } catch (error) {
    if (error instanceof ConfigMissing) return DEFAULT_QUEUE_LABEL;
    throw error;
  }
}

/** Only a config that was read can be wrong; without a token or GitHub, nothing is known. */
async function configState(deps: AdminDeps, repo: RegisteredRepo): Promise<ConfigState> {
  try {
    await baseConfig(deps, repo, await readToken(deps.home, repo));
    return { repo: nameOf(repo), state: "valid", detail: "" };
  } catch (error) {
    return { repo: nameOf(repo), state: error instanceof ConfigError ? "invalid" : "unknown", detail: messageOf(error) };
  }
}

/** GitHub compares label names without case; a label that exists is never changed. */
async function missingLabels(github: Pick<GitHubPort, "labelNames">, queueLabel: string): Promise<FactoryLabel[]> {
  const present = new Set((await github.labelNames()).map((name) => name.toLowerCase()));
  return factoryLabels(queueLabel).filter((label) => !present.has(label.name.toLowerCase()));
}

function describeToken(report: TokenReport): string {
  const reads = report.privateRepo ? "every read permission is there" : "public repository, so reading proves no permission";
  return `acts as ${report.login}; ${reads}; write access is only seen at the first write${report.expiresAt === null ? "" : `; expires ${report.expiresAt}`}`;
}

async function findingsFor(deps: AdminDeps, { repos, checks, machine = false }: Extract<AdminRequest, { op: "doctor" }>): Promise<Finding[]> {
  if (deps.user === SPINE_USER) {
    const findings: Finding[] = [];
    for (const repo of repos) findings.push(...(await spineFindings(deps, repo, { checks, machine })));
    return findings;
  }
  const shut = await boundaryFindings(deps, repos);
  return deps.user === AGENT_USER ? [...shut, ...(await claudeFindings(deps))] : [...shut, ...(await toolFindings(deps))];
}

async function spineFindings(deps: AdminDeps, repo: RegisteredRepo, { checks, machine }: { readonly checks: boolean; readonly machine: boolean }): Promise<Finding[]> {
  const name = nameOf(repo);
  const id = `github-token:${name}`;
  const findings: Finding[] = [];
  let token: string;
  try {
    token = await readToken(deps.home, repo);
    const report = await (deps.probe ?? probeToken)({ ...repo, token });
    if (report.missing.length > 0) {
      findings.push(withId(id, fail(`GitHub token for ${name}`, `cannot read ${report.missing.join(", ")}`, "add the permission in GitHub's token settings; it applies at once")));
    } else {
      const left = report.expiresAt === null ? Infinity : (Date.parse(report.expiresAt.replace(" UTC", "Z").replace(" ", "T")) - deps.now()) / 86_400_000;
      findings.push(withId(id,
        left < EXPIRY_WARNING_DAYS
          ? warn(`GitHub token for ${name}`, `expires in ${String(Math.max(0, Math.floor(left)))} days`, `create a new one, then: sudo okala auth github --repo ${name}`)
          : ok(`GitHub token for ${name}`, describeToken(report)),
      ));
    }
  } catch (error) {
    const finding = (fix: string): Finding => fail(`GitHub token for ${name}`, messageOf(error), fix);
    return [error instanceof ProbeUnavailable ? withId(`github-unavailable:${name}`, finding("run okala doctor again once GitHub answers")) : withId(id, finding(`sudo okala auth github --repo ${name}`))];
  }
  if (machine) return findings;

  const base = `origin/${repo.baseBranch}`;
  try {
    const { root, clone, config } = await baseConfig(deps, repo, token);
    findings.push(ok(`config of ${name}`, `valid on ${repo.baseBranch}`));
    findings.push(await labelsFinding(deps, repo, token, config.queueLabel));
    const script = await showFile(clone, base, config.checks);
    if (script === null) {
      findings.push(fail(`checks of ${name}`, `no ${config.checks} on ${repo.baseBranch}`, `add ${config.checks} to ${repo.baseBranch}`));
    } else if (checks) {
      findings.push(await checksFinding(deps, name, { clone, base, script, timeoutMs: config.stepTimeoutMinutes * 60_000, tree: join(root, `doctor-${randomBytes(4).toString("hex")}`) }));
    }
  } catch (error) {
    findings.push(fail(`config of ${name}`, messageOf(error), `fix .okala/config.yml on ${repo.baseBranch}`));
  }
  return findings;
}

async function labelsFinding(deps: AdminDeps, repo: RegisteredRepo, token: string, queueLabel: string): Promise<Finding> {
  const title = `labels of ${nameOf(repo)}`;
  const fix = `sudo okala labels --repo ${nameOf(repo)}`;
  try {
    const missing = await missingLabels(deps.github(repo, token), queueLabel);
    return missing.length === 0 ? ok(title, "all there") : warn(title, `missing ${missing.map((label) => label.name).join(", ")}`, fix);
  } catch (error) {
    return warn(title, messageOf(error), "run okala doctor again once GitHub answers");
  }
}

/** Runs the project's checks on the base branch: a red base sends every job back to its builder. */
async function checksFinding(deps: AdminDeps, name: string, run: { clone: string; base: string; script: string; timeoutMs: number; tree: string }): Promise<Finding> {
  const title = `checks of ${name}`;
  let release: (() => Promise<void>) | undefined;
  try {
    release = await deps.runner.reserve();
    await git(run.clone, ["worktree", "add", "--quiet", "--detach", run.tree, run.base]);
    const outcome = await deps.runner.run({ worktree: run.tree, baseRef: run.base, script: run.script, timeoutMs: run.timeoutMs });
    if (outcome.exitCode === 0 && !outcome.timedOut) return ok(title, `green on ${run.base}`);
    const why = outcome.timedOut ? "timed out" : `exit ${String(outcome.exitCode)}`;
    const tail = outcome.log.trim().split("\n").slice(-5).join(" | ");
    return fail(title, `red on ${run.base} (${why}): ${tail}`, "fix the base branch, or the checks script if it needs a tool okala-checks does not have");
  } catch (error) {
    return fail(title, messageOf(error), "run okala doctor again once no job is at its gate");
  } finally {
    await git(run.clone, ["worktree", "remove", "--force", run.tree]).catch(() => undefined);
    await release?.();
  }
}

/** Tries, as this user, what decision 023 forbids. */
async function boundaryFindings(deps: AdminDeps, repos: readonly RegisteredRepo[]): Promise<Finding[]> {
  const rerun = "sudo okala install";
  const readable: string[] = [];
  const targets = [homeOf(SPINE_USER), ...repos.map((repo) => tokenPath(homeOf(SPINE_USER), repo)), ...(deps.user === CHECKS_USER ? [homeOf(AGENT_USER), claudeTokenPath(homeOf(AGENT_USER))] : [])];
  for (const target of targets) {
    const path = join(deps.system.root, target);
    if (await access(path, constants.R_OK).then(() => true, () => false)) readable.push(target);
  }
  const findings = [
    readable.length === 0
      ? ok(`secrets, seen by ${deps.user}`, "out of reach")
      : fail(`secrets, seen by ${deps.user}`, `can read ${readable.join(", ")}`, rerun),
  ];
  const escalate = await deps.system.run("/usr/bin/sudo", ["-n", "-u", SPINE_USER, "/bin/true"]);
  findings.push(escalate.code !== 0 ? ok(`sudo for ${deps.user}`, `cannot run other commands as ${SPINE_USER}`) : fail(`sudo for ${deps.user}`, `can run any command as ${SPINE_USER}`, "remove the extra rule from /etc/sudoers.d"));
  if (deps.user === AGENT_USER) {
    const job = ["-n", "-u", SPINE_USER, programPath("okala-job")];
    const usable = await deps.system.run("/usr/bin/sudo", [...job, "--help"]);
    const config = await deps.system.run("/usr/bin/sudo", [...job, "--config", "/dev/null", "summary"]);
    findings.push(
      usable.code !== 0
        ? fail("spine, called by okala-agent", usable.stderr.trim() || "does not start", rerun)
        : !config.stderr.includes("unknown option")
          ? fail("spine, called by okala-agent", "accepts a config chosen by the agent", rerun)
          : ok("spine, called by okala-agent", "starts, and refuses a config chosen by the agent"),
    );
  }
  return findings;
}

function atLeast(version: string, minimum: string): boolean {
  const [a, b] = [version, minimum].map((v) => v.split(".").map(Number));
  for (let i = 0; i < 3; i++) if (a?.[i] !== b?.[i]) return (a?.[i] ?? 0) > (b?.[i] ?? 0);
  return true;
}

/** Where Claude Code can be for the agent: its own install first, then the system's. */
export async function findClaude(home: string): Promise<string | null> {
  for (const path of [join(home, ".local/bin/claude"), "/usr/local/bin/claude", "/usr/bin/claude"]) {
    if (await access(path, constants.X_OK).then(() => true, () => false)) return path;
  }
  return null;
}

async function claudeFindings(deps: AdminDeps): Promise<Finding[]> {
  const claude = await findClaude(deps.home);
  if (claude === null) return [withId("claude-missing", fail("Claude Code", `not installed for ${AGENT_USER}`, deps.channel === "docker" ? "on the host: docker compose restart okala" : `sudo -iu ${AGENT_USER} bash -c 'curl -fsSL https://claude.ai/install.sh | bash'`))];
  const env = { HOME: deps.home };
  const version = /^\d+\.\d+\.\d+/.exec((await deps.system.run(claude, ["--version"], env)).stdout)?.[0] ?? "0.0.0";
  const findings = [
    withId("claude-code", atLeast(version, MIN_CLAUDE) ? ok("Claude Code", version) : fail("Claude Code", `${version}, okala needs ${MIN_CLAUDE} or later`, deps.channel === "docker" ? "on the host: docker compose pull && docker compose up --detach --wait (or a newer OKALA_CLAUDE_VERSION in compose.yaml)" : `sudo -iu ${AGENT_USER} ${claude} update`)),
  ];
  const token = await readPrivate(claudeTokenPath(deps.home));
  const status = await deps.system.run(claude, ["auth", "status"], { ...env, ...(token === null ? {} : { CLAUDE_CODE_OAUTH_TOKEN: token }) });
  findings.push(withId("claude-login",
    status.code !== 0
      ? fail("Claude login", "none", "run `claude setup-token` as yourself, then: sudo okala auth claude")
      : token === null
        ? warn("Claude login", "an interactive login, which ends after a while and would stop the timer", "run `claude setup-token` as yourself, then: sudo okala auth claude")
        : ok("Claude login", "a long-lived token is set; it is only tried at the first run"),
  ));
  return findings;
}

export async function readPrivate(path: string): Promise<string | null> {
  const handle = await open(path, "r").catch(() => null);
  if (handle === null) return null;
  try {
    return (await handle.readFile("utf8")).trim();
  } finally {
    await handle.close();
  }
}

async function toolFindings(deps: AdminDeps): Promise<Finding[]> {
  const missing: string[] = [];
  for (const tool of ["bash", "git", "node"]) if ((await deps.system.run(tool, ["--version"])).code !== 0) missing.push(tool);
  return [missing.length === 0 ? ok(`tools of ${CHECKS_USER}`, "bash, git and node") : fail(`tools of ${CHECKS_USER}`, `cannot run ${missing.join(", ")}`, "install them system-wide, not under your own nvm")];
}
