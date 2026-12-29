/**
 * Runs a checks script. `directRunner` runs it as the current OS user (the
 * manual setup). `isolatedRunner` sends the exact commit to `serveChecks`,
 * running as `okala-checks`: an OS user with no token, no Claude login and no
 * sudo rule, because the checks execute code an agent wrote (decision 023).
 */
import { spawn } from "node:child_process";
import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { shaSchema } from "./exchange.js";
import { ExchangeError, type Call, type Frame } from "./frame.js";
import { createBundle, git, hasCommit, headSha, importBundle, resolveCommit, updateRef } from "./git.js";
import { acquireLock } from "./job-store.js";

export const TAIL_LINES = 200;
const TAIL_BYTES = 64 * 1024;
const SAFE_ENV = ["PATH", "HOME", "USER", "LANG", "LC_ALL", "TMPDIR", "SHELL", "TERM"] as const;

export interface RunOutcome {
  readonly exitCode: number | null;
  readonly timedOut: boolean;
  /** Last lines of stdout and stderr. */
  readonly log: string;
}

export interface ChecksRequest {
  readonly worktree: string;
  readonly baseRef: string;
  /** Content of the checks script, read from the base branch. */
  readonly script: string;
  readonly timeoutMs: number;
  /** Ends the checks early; only `directRunner` listens to it. */
  readonly signal?: AbortSignal | undefined;
}

export interface ChecksRunner {
  /**
   * Claims the runner before any side effect; rejects with `LockHeld` when
   * another gate is using it. Resolves to the release function.
   */
  reserve(): Promise<() => Promise<void>>;
  run(request: ChecksRequest): Promise<RunOutcome>;
}

function checksEnv(overrides: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = { CI: "true" };
  for (const key of SAFE_ENV) {
    const value = process.env[key];
    if (value !== undefined) env[key] = value;
  }
  return { ...env, ...overrides };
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

function runScript(script: string, cwd: string, timeoutMs: number, env: NodeJS.ProcessEnv, signal?: AbortSignal): Promise<RunOutcome> {
  return new Promise((resolve, reject) => {
    const child = spawn("bash", [script], { cwd, env, detached: true, stdio: ["ignore", "pipe", "pipe"] });
    const tail = new Tail();
    let timedOut = false;
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      tail.push(chunk);
    });
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => {
      tail.push(chunk);
    });
    const cut = (): void => {
      timedOut = true;
      if (child.pid !== undefined) {
        try {
          process.kill(-child.pid, "SIGKILL");
        } catch {
          child.kill("SIGKILL");
        }
      }
      // A process that left the group may still hold the pipes: stop waiting for it.
      child.stdout.destroy();
      child.stderr.destroy();
    };
    const timer = setTimeout(cut, timeoutMs);
    signal?.addEventListener("abort", cut, { once: true });
    const settle = (): void => {
      clearTimeout(timer);
      signal?.removeEventListener("abort", cut);
    };
    if (signal?.aborted === true) cut();
    child.on("error", (error) => {
      settle();
      reject(error);
    });
    child.on("close", (code) => {
      settle();
      resolve({ exitCode: code, timedOut, log: tail.text() });
    });
  });
}

export const directRunner: ChecksRunner = {
  reserve: () => Promise.resolve(() => Promise.resolve()),
  async run({ worktree, script, timeoutMs, signal }) {
    const dir = await mkdtemp(join(tmpdir(), "okala-checks-"));
    try {
      const path = join(dir, "checks.sh");
      await writeFile(path, script, { mode: 0o700 });
      await chmod(path, 0o700);
      return await runScript(path, worktree, timeoutMs, checksEnv({}), signal);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  },
};

const checksRequestSchema = z
  .object({
    head: shaSchema,
    baseRef: z.string().regex(/^refs\/remotes\/origin\/[\w][\w./-]*$/),
    base: shaSchema,
    script: z.string(),
    timeoutMs: z.number().int().positive(),
  })
  .strict();

const outcomeSchema = z.object({
  exitCode: z.number().int().nullable(),
  timedOut: z.boolean(),
  log: z.string().max(TAIL_BYTES),
});

export function isolatedRunner(options: { call: (timeoutMs: number) => Call; lockPath: string }): ChecksRunner {
  return {
    reserve: () => acquireLock(options.lockPath),
    async run({ worktree, baseRef, script, timeoutMs }) {
      const fullBaseRef = `refs/remotes/${baseRef}`;
      const base = await resolveCommit(worktree, fullBaseRef);
      if (base === null) throw new ExchangeError(`the spine has no ${fullBaseRef}`);
      const bundle = await createBundle(worktree, ["HEAD", fullBaseRef]);
      if (bundle === null) throw new ExchangeError("nothing to check: the branch has no commit");
      const answer = await options.call(timeoutMs)({ head: await headSha(worktree), baseRef: fullBaseRef, base, script, timeoutMs }, bundle);
      const parsed = outcomeSchema.safeParse(answer.head);
      if (!parsed.success) throw new ExchangeError("unexpected answer from the checks runner");
      return parsed.data;
    },
  };
}

/**
 * Serves one checks run with the rights of the current OS user. The commit is
 * checked out in a new folder with an empty home, so nothing an earlier run
 * left behind (a poisoned package store, a shell profile) can change the result.
 */
export async function serveChecks(frame: Frame, afterRun: () => void = () => undefined): Promise<RunOutcome> {
  const parsed = checksRequestSchema.safeParse(frame.head);
  if (!parsed.success) throw new ExchangeError(`invalid request: ${z.prettifyError(parsed.error)}`);
  const { head, baseRef, base, script, timeoutMs } = parsed.data;
  const dir = await mkdtemp(join(tmpdir(), "okala-checks-"));
  try {
    const [tree, home, temp] = [join(dir, "tree"), join(dir, "home"), join(dir, "tmp")];
    for (const folder of [tree, home, temp]) await mkdir(folder);
    await git(tree, ["init", "--quiet"]);
    await importBundle(tree, frame.payload);
    for (const sha of [head, base]) if (!(await hasCommit(tree, sha))) throw new ExchangeError(`commit ${sha} was not sent`);
    await updateRef(tree, baseRef, base);
    await git(tree, ["checkout", "--quiet", "--detach", head]);
    const path = join(dir, "checks.sh");
    await writeFile(path, script, { mode: 0o700 });
    return await runScript(path, tree, timeoutMs, checksEnv({ HOME: home, TMPDIR: temp }));
  } finally {
    afterRun();
    await rm(dir, { recursive: true, force: true });
  }
}
