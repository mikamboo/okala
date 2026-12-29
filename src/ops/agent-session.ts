/**
 * One Claude Code session per agent: what it is told, what it may do.
 *
 * Everything here comes from okala's own, root-owned copy and is passed on the
 * command line, so nothing an agent wrote earlier can change it. The rights
 * are Claude Code's own rules: they stop its tools, not the programs the
 * builder's shell runs (decision 029).
 */
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import type { AgentRun, AgentWork, RunSettings } from "../core/work.js";
import type { RegisteredRepo } from "../io/installed.js";
import { SPINE_USER, asUser, programPath } from "../io/layout.js";

/** Next to `dist/` once installed, next to `src/` in the repository. */
const PROMPTS = new URL("../../agents/", import.meta.url);

export const BUILDER_NAME = "okala builder";
const BUILDER_EMAIL = "okala-builder@localhost";

/** Left out of every session: the project's own Claude settings, hooks, MCP servers and skills, which a job branch could change. */
const ISOLATED = ["--setting-sources", "", "--strict-mcp-config", "--disable-slash-commands"] as const;

export interface AgentTask {
  readonly repo: RegisteredRepo;
  readonly settings: RunSettings;
  readonly job: AgentWork;
  readonly run: AgentRun;
  /** Folder of the job on the agent's side. */
  readonly jobDir: string;
  readonly worktree: string;
  /** What the job folder holds, as relative paths. */
  readonly files: readonly string[];
  readonly maxUsd: number;
}

/** The part of a session that depends on the agent. */
export interface AgentSession {
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  readonly cwd: string;
  readonly timeoutMs: number;
}

const readPrompt = (name: string): Promise<string> => readFile(new URL(`${name}.md`, PROMPTS), "utf8");

/** What the agent is told about this job. The role itself is in the system prompt. */
export function taskMessage({ settings, job, run, jobDir, worktree, files }: AgentTask): string {
  const forBuilder = run.agent === "builder";
  return [
    `Agent: ${run.agent}`,
    `Job: ${job.id}, stage ${job.stage}${job.round > 0 ? `, round ${String(job.round)} of ${String(settings.maxRounds)}` : ""}`,
    `Job folder: ${jobDir}`,
    `Repository: ${worktree} (your current folder), base branch origin/${settings.baseBranch}`,
    `Write your file to: ${join(jobDir, run.file)}`,
    "",
    "Files in the job folder:",
    ...[...files].sort().map((file) => `- ${file}`),
    "",
    ...(run.agent === "intake" ? [`Surfaces this project knows: ${settings.surfaces.length === 0 ? "none" : settings.surfaces.join(", ")}`] : []),
    ...(forBuilder || run.agent === "architect"
      ? [`Protected paths: ${settings.protectedPaths.join(", ")}`, `Largest diff okala merges alone: ${String(settings.maxChangedLines)} changed lines, tests included`]
      : []),
    ...(forBuilder ? [`Checks script: bash ${settings.checks}`, "Trailers of your commits:", `Okala-Job: ${job.id}`, `Okala-Round: ${String(job.round)}`] : []),
  ].join("\n").trimEnd();
}

/** Claude Code reads `//path` in a rule as an absolute path. */
const rule = (tool: string, path: string): string => `${tool}(/${path})`;

function rights({ repo, settings, job, run, jobDir, worktree }: AgentTask, minutes: number): object {
  const output = rule("Edit", join(jobDir, run.file));
  const builder = run.agent === "builder";
  return {
    permissions: {
      // `Edit` rules cover every tool that writes files.
      allow: builder ? ["Bash", rule("Edit", `${worktree}/**`), output] : [output],
      deny: [
        ...(builder ? ["Bash(sudo *)", "Bash(git push *)"] : []),
        "Read(~/.config/**)",
        "Read(~/.claude/**)",
      ],
      blockReadsOutsideWorkingDirectories: true,
      blockWritesOutsideWorkingDirectories: true,
      disableBypassPermissionsMode: "disable",
    },
    hooks: {
      Stop: [
        {
          hooks: [
            {
              type: "command",
              command: programPath("okala-session"),
              args: ["verify", "--repo", `${repo.owner}/${repo.repo}`, "--job", job.id, "--agent", run.agent, "--file", run.file, "--checks", settings.checks, "--minutes", String(minutes)],
              // Its own time limit ends the checks; this one only ends a hook that hangs.
              timeout: (minutes + 2) * 60,
            },
          ],
        },
      ],
    },
  };
}

export async function agentSession(task: AgentTask): Promise<AgentSession> {
  const { settings, run, jobDir, worktree, maxUsd } = task;
  const builder = run.agent === "builder";
  const prompt = `${await readPrompt("common")}\n${await readPrompt(run.agent)}`;
  const minutes = settings.stepTimeoutMinutes;
  const stepMs = String(minutes * 60_000);
  return {
    cwd: worktree,
    // The builder also runs the checks, which have the same limit of their own.
    timeoutMs: (builder ? 2 : 1) * minutes * 60_000,
    args: [
      "-p", taskMessage(task),
      // One message per line as the agent works; Claude Code refuses it without --verbose.
      "--output-format", "stream-json", "--verbose",
      "--model", run.model,
      // The builder keeps Claude Code's own coding instructions; the others only read and write one file.
      builder ? "--append-system-prompt" : "--system-prompt", prompt,
      "--tools", builder ? "Bash,Read,Edit,Write" : "Read,Grep,Glob,Write,Edit",
      "--add-dir", jobDir,
      "--permission-mode", "dontAsk",
      ...ISOLATED,
      "--settings", JSON.stringify(rights(task, minutes)),
      "--max-budget-usd", maxUsd.toFixed(2),
    ],
    env: {
      // What an agent learned on one job must not reach the next one.
      CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1",
      CLAUDE_CODE_DISABLE_BACKGROUND_TASKS: "1",
      ...(builder
        ? {
            BASH_DEFAULT_TIMEOUT_MS: stepMs,
            BASH_MAX_TIMEOUT_MS: stepMs,
            GIT_AUTHOR_NAME: BUILDER_NAME,
            GIT_AUTHOR_EMAIL: BUILDER_EMAIL,
            GIT_COMMITTER_NAME: BUILDER_NAME,
            GIT_COMMITTER_EMAIL: BUILDER_EMAIL,
          }
        : {}),
    },
  };
}

/** `okala chat`: a person is there to answer, so anything beyond reading is asked. */
export async function chatSession(repo: RegisteredRepo, settings: RunSettings, cwd: string): Promise<Pick<AgentSession, "args" | "env" | "cwd">> {
  const spine = `${asUser(SPINE_USER, "okala-job").slice(1).join(" ")} --repo ${repo.owner}/${repo.repo}`;
  return {
    cwd,
    args: [
      "--model", settings.model,
      "--append-system-prompt", `${await readPrompt("chat")}\nThe repository is ${repo.owner}/${repo.repo}.`,
      "--tools", "Bash,Read",
      "--permission-mode", "default",
      ...ISOLATED,
      "--settings", JSON.stringify({ permissions: { allow: ["summary", "queue"].map((command) => `Bash(sudo ${spine} ${command})`), disableBypassPermissionsMode: "disable" } }),
    ],
    env: { CLAUDE_CODE_DISABLE_AUTO_MEMORY: "1" },
  };
}
