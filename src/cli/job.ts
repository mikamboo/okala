/**
 * `okala job …`: the spine commands. Each prints one line per result and
 * exits 0 (ok or waiting), 3 (refused by the spine) or 1 (unexpected error).
 */
import { homedir } from "node:os";
import { join } from "node:path";
import type { Command } from "commander";
import { DEFAULT_CONFIG_PATH, loadConfig } from "../config/load.js";
import { STAGES, type Stage } from "../core/types.js";
import { OctokitGitHub } from "../github/octokit.js";
import { githubHttpsUrl, parseGitHubRemote } from "../github/remote.js";
import { FACTORY_TOKEN_ENV, git, isWellFormedToken } from "../io/git.js";
import { jobStore } from "../io/job-store.js";
import { Spine, type Outcome } from "../spine/spine.js";

export const EXIT_REFUSED = 3;

export class UsageError extends Error {
  override readonly name = "UsageError";
}

export interface JobIo {
  out(line: string): void;
  setExitCode(code: number): void;
}

/** Builds the spine for the repository in the current directory. */
export async function spineFromEnvironment(configPath: string): Promise<Spine> {
  const config = await loadConfig(configPath);
  const token = process.env[FACTORY_TOKEN_ENV]?.trim() ?? "";
  if (token === "") {
    throw new UsageError(`${FACTORY_TOKEN_ENV} is not set; the spine needs the factory's GitHub token`);
  }
  if (!isWellFormedToken(token)) {
    throw new UsageError(`${FACTORY_TOKEN_ENV} is malformed: a GitHub token is one word without spaces`);
  }
  const repoDir = process.cwd();
  const remote = parseGitHubRemote(await git(repoDir, ["remote", "get-url", "origin"]));
  const { owner, repo } = remote;
  const store = jobStore({ home: homedir(), owner, repo });
  return new Spine({
    config,
    store,
    github: new OctokitGitHub({ owner, repo, token }),
    remoteAuth: { url: githubHttpsUrl(remote), token },
    repoDir,
    worktreesDir: join(store.root, "worktrees"),
    now: () => new Date().toISOString(),
  });
}

function report(io: JobIo, outcome: Outcome): void {
  io.out(outcome.line);
  if (outcome.kind === "refused") io.setExitCode(EXIT_REFUSED);
}

function issueNumber(value: string): number {
  const n = Number(value.replace(/^#/, ""));
  if (!Number.isInteger(n) || n <= 0) throw new UsageError(`${value} is not an issue number`);
  return n;
}

function stage(value: string): Stage {
  const found = STAGES.find((s) => s === value);
  if (found === undefined) throw new UsageError(`${value} is not a stage (${STAGES.join(", ")})`);
  return found;
}

export function registerJobCommands(
  program: Command,
  io: JobIo,
  makeSpine: (configPath: string) => Promise<Spine> = spineFromEnvironment,
): void {
  const job = program
    .command("job")
    .description("spine commands: the only way a job moves (run as the okala user)")
    .option("-c, --config <path>", "okala config", DEFAULT_CONFIG_PATH);
  const spine = (): Promise<Spine> => makeSpine((job.opts<{ config: string }>()).config);

  job.command("queue").description("new issues to start, then active jobs").action(async () => {
    for (const line of await (await spine()).queue()) io.out(line);
  });
  job.command("summary").description("every job with its stage, round and cost").action(async () => {
    for (const line of await (await spine()).summary()) io.out(line);
  });
  job.command("sync").description("read owner commands, author replies and manual merges").action(async () => {
    for (const line of await (await spine()).sync()) io.out(line);
  });
  job.command("create").argument("<issue>", "issue number").description("start a job for an issue").action(async (issue: string) => {
    report(io, await (await spine()).create(issueNumber(issue)));
  });
  job.command("route").argument("<id>", "job id, e.g. issue-12").description("apply the intake verdict").action(async (id: string) => {
    report(io, await (await spine()).route(id));
  });
  job
    .command("advance")
    .argument("<id>", "job id")
    .argument("[to]", "expected target stage")
    .description("move a job out of an agent stage, from the files its agents wrote")
    .action(async (id: string, to: string | undefined) => {
      report(io, await (await spine()).advance(id, to === undefined ? undefined : stage(to)));
    });
  job.command("gate").argument("<id>", "job id").description("run the checks gate").action(async (id: string) => {
    report(io, await (await spine()).gate(id));
  });
  job.command("merge").argument("<id>", "job id").description("G3: sync, re-check, wait for CI, merge").action(async (id: string) => {
    report(io, await (await spine()).merge(id));
  });
  job.command("feedback").argument("<id>", "job id").description("where the owner feedback for a job is").action(async (id: string) => {
    report(io, await (await spine()).feedback(id));
  });
  job
    .command("reject")
    .argument("<id>", "job id")
    .requiredOption("-r, --reason <text>", "why the job ends")
    .description("end a job")
    .action(async (id: string, options: { reason: string }) => {
      report(io, await (await spine()).reject(id, options.reason));
    });
}
