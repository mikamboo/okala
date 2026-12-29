/** `okala-session`: `okala run`, `status`, `chat` and `watch`, once inside the `okala-agent` account, and the hook of the sessions they start. */
import { printer } from "../ops/terminal.js";
import { spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { userInfo } from "node:os";
import { Command } from "commander";
import { runBounded } from "../io/child.js";
import type { FileAnswer, WatchState } from "../core/watch.js";
import { readRegistry, registeredRepo, type RegisteredRepo } from "../io/installed.js";
import { SPINE_USER, asUser } from "../io/layout.js";
import { chat, runRepo, status, type LaunchRequest, type RunDeps } from "../ops/run.js";
import { realSystem } from "../ops/system.js";
import { openFile, watchRepo } from "../ops/watch.js";
import { verify } from "../ops/verify.js";
import { ignoreClosedPipe, reportError } from "./errors.js";
import { enterTrustedProcess } from "./trusted-process.js";

const GRACE_MS = 10_000;
const EXIT_STOPPED = 130;

const terminal = process.env.TERM;
const out = printer(process.stdout, process.env);
enterTrustedProcess();
ignoreClosedPipe(process.stdout);

const stop = new AbortController();
let sessions = 0;

function depsFor(repo: RegisteredRepo): RunDeps {
  const [file, ...args] = asUser(SPINE_USER, "okala-job");
  return {
    home: userInfo().homedir,
    repo,
    now: () => Date.now(),
    out,
    job: (command) => realSystem.run(file, [...args, "--repo", `${repo.owner}/${repo.repo}`, ...command]),
    launch: async (request, onLine) => {
      sessions++;
      try {
        return await runBounded({ ...request, onLine, graceMs: GRACE_MS, signal: stop.signal });
      } finally {
        sessions--;
      }
    },
  };
}

function interactive(request: Omit<LaunchRequest, "timeoutMs">): Promise<number> {
  return new Promise((resolve, reject) => {
    const env = { ...request.env, ...(terminal === undefined ? {} : { TERM: terminal }) };
    const child = spawn(request.file, [...request.args], { cwd: request.cwd, env, stdio: "inherit" });
    child.on("error", reject);
    child.on("close", (code) => { resolve(code ?? 1); });
  });
}

const repoOption = ["--repo <owner/repo>", "registered repository; optional when there is only one"] as const;
const program = new Command().name("okala");
program
  .command("run")
  .option(...repoOption)
  .option("--force", "try again now what moved nothing last time")
  .action(async (options: { repo?: string; force?: boolean }) => {
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
      process.on(signal, () => {
        // Between sessions there is nothing to save: the next run resumes every job from its stage.
        if (sessions === 0) process.exit(EXIT_STOPPED);
        stop.abort();
      });
    }
    if (!(await runRepo(depsFor(await registeredRepo(options.repo)), { force: options.force ?? false }))) process.exitCode = 1;
  });
program
  .command("status")
  .option(...repoOption)
  .action(async (options: { repo?: string }) => {
    const repos = options.repo === undefined ? await readRegistry() : [await registeredRepo(options.repo)];
    for (const repo of repos) await status(depsFor(repo));
  });
program
  .command("watch")
  .option(...repoOption)
  .option("--once", "tell the state once")
  .action(async (options: { repo?: string; once?: boolean }) => {
    const deps = depsFor(await registeredRepo(options.repo));
    const print = (message: WatchState | FileAnswer): Promise<void> => new Promise((resolve) => process.stdout.write(`${JSON.stringify(message)}\n`, () => { resolve(); }));
    let last: WatchState | undefined;
    const emit = (state: WatchState): Promise<void> => {
      last = state;
      return print(state);
    };
    if (options.once !== true) {
      // Whoever watches closes this input to say they left, or it closes with their terminal.
      // There is nothing to save, so it ends at once.
      process.stdin.on("error", () => undefined).on("close", () => process.exit());
      createInterface({ input: process.stdin }).on("line", (line) => {
        if (last !== undefined) void openFile(deps, last, line).then((answer) => (answer === undefined ? undefined : print(answer)));
      });
    }
    await watchRepo({ ...deps, emit }, { once: options.once ?? false, signal: stop.signal });
    process.exit();
  });
program
  .command("chat")
  .option(...repoOption)
  .action(async (options: { repo?: string }) => {
    const request = await chat(depsFor(await registeredRepo(options.repo)));
    // Ctrl-C belongs to the conversation.
    process.on("SIGINT", () => undefined);
    process.exitCode = await interactive(request);
  });
program
  .command("verify", { hidden: true })
  .description("Stop hook of an agent's session: sends the agent back to work until its file is valid and its checks pass")
  .requiredOption("--repo <owner/repo>")
  .requiredOption("--job <id>")
  .requiredOption("--agent <name>")
  .requiredOption("--file <path>")
  .requiredOption("--checks <path>")
  .requiredOption("--minutes <n>")
  .action(async (options: { repo: string; job: string; agent: string; file: string; checks: string; minutes: string }) => {
    const { job: id, agent, file, checks } = options;
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"] as const) process.on(signal, () => { stop.abort(); });
    const reason = await verify({ home: userInfo().homedir, repo: await registeredRepo(options.repo), id, agent, file, checks, timeoutMs: Number(options.minutes) * 60_000, signal: stop.signal });
    if (reason !== null) process.stdout.write(`${JSON.stringify({ decision: "block", reason })}\n`);
  });
program.parseAsync().catch(reportError);
