/**
 * The checks gate: runs the repository's own checks on an agent branch.
 *
 * The script is read from the base branch (`git show <base>:<checks>`), never
 * from the branch under test, so an agent cannot weaken the gate by editing
 * it; touching it is also a protected-path failure. The script runs with a
 * minimal environment (no tokens) and a hard timeout that kills its whole
 * process group.
 */
import { evaluateGuards } from "../core/guards.js";
import type { GateVerdict } from "../core/state.js";
import { TAIL_LINES, directRunner, type ChecksRunner } from "./checks-runner.js";
import { collectChangeSet, showFile } from "./git.js";
import type { JobStore } from "./job-store.js";

export interface GateOptions {
  readonly worktree: string;
  /** Usually `origin/<base_branch>`, freshly fetched by the caller. */
  readonly baseRef: string;
  readonly checksPath: string;
  readonly timeoutMs: number;
  readonly protectedPaths: readonly string[];
  /** Files okala itself committed on the branch. */
  readonly ownFiles?: readonly string[];
  readonly store: JobStore;
  readonly jobId: string;
  readonly round: number;
  /** Who executes the script; the current OS user by default. */
  readonly runner?: ChecksRunner;
}

export interface GateResult {
  readonly verdict: GateVerdict;
  /** One line, for the orchestrator and the PR status. */
  readonly summary: string;
  /** Content of `round-N/checks.md`. */
  readonly report: string;
}

function renderReport(verdict: GateVerdict, summary: string, problems: readonly string[], log: string): string {
  const fence = log.includes("```") ? "~~~~" : "```";
  return [
    "---",
    `verdict: ${verdict}`,
    "---",
    "",
    "## Summary",
    "",
    summary,
    "",
    ...(problems.length > 0 ? ["## Problems", "", ...problems.map((p) => `- ${p}`), ""] : []),
    `## Log (last ${String(TAIL_LINES)} lines)`,
    "",
    fence,
    log.trimEnd(),
    fence,
    "",
  ].join("\n");
}

/** Path of a round's checks report in the job folder. */
export function checksFile(round: number): string {
  return `round-${String(round)}/checks.md`;
}

export async function runChecksGate(options: GateOptions): Promise<GateResult> {
  const problems: string[] = [];

  const changes = await collectChangeSet(options.worktree, options.baseRef);
  for (const violation of evaluateGuards(changes, {
    protectedPaths: options.protectedPaths,
    maxChangedLines: Number.MAX_SAFE_INTEGER,
    ownFiles: options.ownFiles ?? [],
  })) {
    if (violation.code === "protected-path") problems.push(violation.message);
  }

  let log = "";
  const script = await showFile(options.worktree, options.baseRef, options.checksPath);
  if (script === null) {
    problems.push(`no ${options.checksPath} on ${options.baseRef}`);
  } else {
    const runner = options.runner ?? directRunner;
    const outcome = await runner.run({ worktree: options.worktree, baseRef: options.baseRef, script, timeoutMs: options.timeoutMs });
    log = outcome.log;
    if (outcome.timedOut) {
      problems.push(`checks timed out after ${String(options.timeoutMs)} ms`);
    } else if (outcome.exitCode !== 0) {
      problems.push(`checks exited with code ${String(outcome.exitCode)}`);
    }
  }

  const verdict: GateVerdict = problems.length === 0 ? "PASS" : "FAIL";
  const summary = verdict === "PASS" ? "checks passed" : `checks failed: ${problems.join("; ")}`;
  const report = renderReport(verdict, summary, problems, log);
  await options.store.writeFile(options.jobId, checksFile(options.round), report);
  return { verdict, summary, report };
}
