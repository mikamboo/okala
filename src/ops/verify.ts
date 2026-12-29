/**
 * What an agent must have done before its session ends. Claude Code asks
 * through a `Stop` hook; the answer sends the agent back to work with a reason.
 *
 * It saves rounds, it is not a gate: it runs in the agent's own account. The
 * spine reads the file again and runs the checks elsewhere (decision 023).
 */
import { join } from "node:path";
import { ContractError, parseAgentOutput } from "../core/contract.js";
import { jobDocsDir } from "../core/publish.js";
import { directRunner, type ChecksRunner } from "../io/checks-runner.js";
import { hasChanges, isClean, showFile } from "../io/git.js";
import type { RegisteredRepo } from "../io/installed.js";
import { jobStore } from "../io/job-store.js";

export interface VerifyRequest {
  /** Home of `okala-agent`. */
  readonly home: string;
  readonly repo: RegisteredRepo;
  readonly id: string;
  readonly agent: string;
  /** The agent's file, in the job folder. */
  readonly file: string;
  /** Path of the checks script in the repository. */
  readonly checks: string;
  readonly timeoutMs: number;
  /** Ends the checks when the session is stopped: they run in a process group of their own. */
  readonly signal?: AbortSignal;
  readonly runner?: ChecksRunner;
}

const LOG_CHARS = 6000;

/** Why the agent is not done, or `null`. */
export async function verify(request: VerifyRequest): Promise<string | null> {
  const { home, repo, id, agent, file } = request;
  const store = jobStore({ home, owner: repo.owner, repo: repo.repo });
  const path = join(store.jobDir(id), file);
  const text = await store.readFile(id, file);
  if (text === null) return `You have not written your file yet. Finish your work, then write ${path}.`;
  let verdict: string | undefined;
  try {
    const { meta } = parseAgentOutput(agent, text);
    verdict = "verdict" in meta ? meta.verdict : undefined;
  } catch (error) {
    if (!(error instanceof ContractError)) throw error;
    return `okala cannot read ${path}: ${error.message}. Write it again in the format of your role.`;
  }
  return agent === "builder" && verdict === "READY" ? verifyBuild(request, join(store.root, "worktrees", id)) : null;
}

async function verifyBuild({ repo, id, checks, timeoutMs, signal, runner = directRunner }: VerifyRequest, worktree: string): Promise<string | null> {
  const base = `origin/${repo.baseBranch}`;
  if (!(await isClean(worktree))) return "Your file says READY but `git status` shows uncommitted changes. Commit what the project needs and delete the rest.";
  const docs = ["spec.md", "design.md"].map((name) => `${jobDocsDir(id)}/${name}`);
  if (!(await hasChanges(worktree, base, docs))) return `Your file says READY but the branch changes nothing compared with ${base}. Commit your work, or write BLOCKED and say why.`;

  const script = await showFile(worktree, base, checks);
  // Without a script the gate fails, and no builder can do anything about it.
  if (script === null) return null;
  const { exitCode, timedOut, log } = await runner.run({ worktree, baseRef: base, script, timeoutMs, signal });
  if (timedOut || exitCode !== 0) {
    const how = timedOut ? "ran out of time" : `failed with exit code ${String(exitCode)}`;
    return `The checks (${checks}, as on ${base}) ${how}. Fix the cause and commit, without weakening any check. If only a person can settle it, write BLOCKED and say why.\n\nEnd of the log:\n${log.slice(-LOG_CHARS)}`;
  }
  if (!(await isClean(worktree))) return "The checks pass but leave new or changed files in the repository, which okala refuses. Delete them, and add generated files to `.gitignore`.";
  return null;
}
