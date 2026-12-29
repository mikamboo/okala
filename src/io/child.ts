/** Runs one long child process that can always be stopped, with everything it started. */
import { spawn } from "node:child_process";

export interface ChildRequest {
  readonly file: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  readonly cwd: string;
  readonly timeoutMs: number;
  /** Time between the request to stop and the kill. */
  readonly graceMs: number;
  /** Stops the child when its caller is told to stop. */
  readonly signal?: AbortSignal;
  /** Sees each line of stdout as it arrives; `ChildResult.stdout` holds only the lines it returns `true` for. */
  readonly onLine?: (line: string) => boolean;
}

export interface ChildResult {
  /** `null` when a signal ended the child, or when it never started. */
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
  /** Who ended it: the child itself, the time limit, or the caller. */
  readonly ended: "exit" | "timeout" | "stopped";
}

/** How long output may still arrive once the child is gone. */
const DRAIN_MS = 1000;

export function runBounded(request: ChildRequest): Promise<ChildResult> {
  return new Promise((resolve) => {
    // Its own process group, so that a stop reaches the grandchildren too.
    const child = spawn(request.file, [...request.args], { cwd: request.cwd, env: { ...request.env }, stdio: ["ignore", "pipe", "pipe"], detached: true });
    let stdout = "";
    let stderr = "";
    /** The line `onLine` has not seen yet, still without its end. */
    let partial = "";
    let ended: ChildResult["ended"] = "exit";
    let kill: NodeJS.Timeout | undefined;
    let drain: NodeJS.Timeout | undefined;

    const signalGroup = (signal: NodeJS.Signals): void => {
      if (child.pid === undefined) return;
      try {
        process.kill(-child.pid, signal);
      } catch (error) {
        // ESRCH: nothing left. EPERM: only processes of another user are left (sudo), out of reach.
        const { code } = error as NodeJS.ErrnoException;
        if (code !== "ESRCH" && code !== "EPERM") throw error;
      }
    };
    const stop = (why: "timeout" | "stopped"): void => {
      if (ended !== "exit" || child.exitCode !== null || child.signalCode !== null) return;
      ended = why;
      signalGroup("SIGTERM");
      kill = setTimeout(() => { signalGroup("SIGKILL"); }, request.graceMs);
    };
    const onAbort = (): void => { stop("stopped"); };
    const limit = setTimeout(() => { stop("timeout"); }, request.timeoutMs);
    const { onLine } = request;
    const take = (line: string): void => {
      if (onLine?.(line) === true) stdout += `${line}\n`;
    };
    const onStdout = (chunk: string): void => {
      if (onLine === undefined) {
        stdout += chunk;
        return;
      }
      const lines = chunk.split("\n");
      const rest = lines.pop() ?? "";
      for (const line of lines) {
        const whole = partial + line;
        partial = "";
        take(whole);
      }
      partial += rest;
    };
    const settle = (code: number | null): void => {
      if (partial !== "") take(partial);
      clearTimeout(limit);
      clearTimeout(kill);
      clearTimeout(drain);
      request.signal?.removeEventListener("abort", onAbort);
      resolve({ code, stdout, stderr, ended });
    };

    child.stdout.setEncoding("utf8").on("data", onStdout);
    child.stderr.setEncoding("utf8").on("data", (chunk: string) => (stderr += chunk));
    child.on("error", (error) => {
      stderr += error.message;
      if (child.pid === undefined) settle(null);
    });
    child.on("exit", () => {
      signalGroup("SIGKILL");
      // A process that left the group could hold the pipes open for ever.
      drain = setTimeout(() => {
        child.stdout.destroy();
        child.stderr.destroy();
      }, DRAIN_MS);
    });
    child.on("close", (code) => {
      if (child.pid !== undefined) settle(code);
    });
    request.signal?.addEventListener("abort", onAbort, { once: true });
    if (request.signal?.aborted === true) stop("stopped");
  });
}
