/**
 * The checks gate: runs the repository's own checks on an agent branch.
 *
 * The script is read from the base branch (`git show <base>:<checks>`), never
 * from the branch under test, so an agent cannot weaken the gate by editing
 * it; touching it is also a protected-path failure. The script runs with a
 * minimal environment (no tokens) and a hard timeout that kills its whole
 * process group.
 */
import { spawn } from "node:child_process";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { evaluateGuards } from "../core/guards.js";
import type { GateVerdict } from "../core/state.js";
import { collectChangeSet, showFile } from "./git.js";
import type { JobStore } from "./job-store.js";

export interface GateOptions {
  readonly worktree: string;
  /** Usually `origin/<base_branch>`, freshly fetched by the caller. */
  readonly baseRef: string;
  readonly checksPath: string;
  readonly timeoutMs: number;
  readonly protectedPaths: readonly string[];
  readonly store: JobStore;
  readonly jobId: string;
  readonly round: number;
}

export interface GateResult {
  readonly verdict: GateVerdict;
  /** One line, for the orchestrator and the PR status. */
  readonly summary: string;
}

const TAIL_LINES = 200;
const TAIL_BYTES = 64 * 1024;
const SAFE_ENV = ["PATH", "HOME", "USER", "LANG", "LC_ALL", "TMPDIR", "SHELL", "TERM"] as const;

interface RunOutcome {
  readonly exitCode: number | null;
  readonly timedOut: boolean;
  readonly log: string;
}

function checksEnv(): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { CI: "true" };
  for (const key of SAFE_ENV) {
    const value = process.env[key];
    if (value !== undefined) env[key] = value;
  }
  return env;
}

/** Keeps the last lines of a stream without holding all of it in memory. */
class Tail {
  private buffer = "";

  push(chunk: string): void {
    this.buffer += chunk;
    if (this.buffer.length > TAIL_BYTES * 2) this.buffer = this.buffer.slice(-TAIL_BYTES);
  }

  text(): string {
    const lines = this.buffer.slice(-TAIL_BYTES).split("\n");
    return lines.slice(-TAIL_LINES).join("\n");
  }
}

function runScript(script: string, cwd: string, timeoutMs: number): Promise<RunOutcome> {
  return new Promise((resolve, reject) => {
    const child = spawn("bash", [script], { cwd, env: checksEnv(), detached: true, stdio: ["ignore", "pipe", "pipe"] });
    const tail = new Tail();
    let timedOut = false;
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      tail.push(chunk);
    });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      tail.push(chunk);
    });
    const timer = setTimeout(() => {
      timedOut = true;
      if (child.pid !== undefined) {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          child.kill("SIGKILL");
        }
      }
    }, timeoutMs);
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ exitCode: code, timedOut, log: tail.text() });
    });
  });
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

export async function runChecksGate(options: GateOptions): Promise<GateResult> {
  const problems: string[] = [];

  const changes = await collectChangeSet(options.worktree, options.baseRef);
  for (const violation of evaluateGuards(changes, {
    protectedPaths: options.protectedPaths,
    maxChangedLines: Number.MAX_SAFE_INTEGER,
  })) {
    if (violation.code === "protected-path") problems.push(violation.message);
  }

  let log = "";
  const script = await showFile(options.worktree, options.baseRef, options.checksPath);
  if (script === null) {
    problems.push(`no ${options.checksPath} on ${options.baseRef}`);
  } else {
    const dir = await mkdtemp(join(tmpdir(), "okala-checks-"));
    try {
      const path = join(dir, "checks.sh");
      await writeFile(path, script, { mode: 0o700 });
      await chmod(path, 0o700);
      const outcome = await runScript(path, options.worktree, options.timeoutMs);
      log = outcome.log;
      if (outcome.timedOut) {
        problems.push(`checks timed out after ${String(options.timeoutMs)} ms`);
      } else if (outcome.exitCode !== 0) {
        problems.push(`checks exited with code ${String(outcome.exitCode)}`);
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  const verdict: GateVerdict = problems.length === 0 ? "PASS" : "FAIL";
  const summary = verdict === "PASS" ? "checks passed" : `checks failed: ${problems.join("; ")}`;
  await options.store.writeFile(
    options.jobId,
    `round-${String(options.round)}/checks.md`,
    renderReport(verdict, summary, problems, log),
  );
  return { verdict, summary };
}
