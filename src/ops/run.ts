/**
 * `okala run`, `status` and `chat`, inside the `okala-agent` account.
 *
 * `run` takes every job as far as it goes: it lets the spine do what it can do
 * alone, and starts one Claude session per agent a job waits for (decision
 * 029). Nothing here is trusted: jobs move, and costs are booked, through
 * `okala-job` only.
 */
import { clock, duration, usd } from "../core/present.js";
import { spoken, spokenJob, wait } from "./spoken.js";
import type { Out } from "./terminal.js";
import { mkdir, readFile, readdir, rm } from "node:fs/promises";
import { join, relative } from "node:path";
import { z } from "zod";
import { ACTIVITY_VERSION, plain, type ActivityEvent } from "../core/activity.js";
import { boardSchema } from "../core/board.js";
import { MIN_SESSION_USD, sessionCost } from "../core/cost.js";
import { lastResult, readLine } from "../core/stream.js";
import { stepsOf, type AgentRun, type AgentWork, type RunSettings, type Step, type WorkReport } from "../core/work.js";
import { STAGES } from "../core/types.js";
import { openJournal } from "../io/activity.js";
import type { ChildResult } from "../io/child.js";
import type { RegisteredRepo } from "../io/installed.js";
import { LockHeld, jobStore, writeAtomic } from "../io/job-store.js";
import { AGENT_USER, MIXED_VERSIONS } from "../io/layout.js";
import { agentSession, chatSession, type AgentSession } from "./agent-session.js";
import { claudeTokenPath, findClaude, readPrivate } from "./admin.js";
import { messageOf } from "./report.js";
import { SetupError, type RunResult } from "./system.js";

export interface LaunchRequest {
  readonly file: string;
  readonly args: readonly string[];
  readonly env: Readonly<Record<string, string>>;
  readonly cwd: string;
  readonly timeoutMs: number;
}
export type LaunchResult = ChildResult;

export interface RunDeps {
  /** Home of `okala-agent`. */
  readonly home: string;
  readonly repo: RegisteredRepo;
  readonly now: () => number;
  readonly out: Out;
  /** Calls the spine (`okala-job`). */
  readonly job: (args: readonly string[]) => Promise<RunResult>;
  /**
   * Runs a Claude session to its end; several can run at the same time. `onLine`
   * sees what it prints as it comes, and says which lines the result keeps.
   */
  readonly launch: (request: LaunchRequest, onLine: (line: string) => boolean) => Promise<LaunchResult>;
}

const EXIT_REFUSED = 3;
const MINUTE = 60_000;
const FIRST_PAUSE_MS = 10 * MINUTE;
const LONGEST_PAUSE_MS = 6 * 60 * MINUTE;
const KEPT_SESSIONS = 200;

const workSchema = z.object({
  gate: z.array(z.string()),
  merge: z.array(z.string()),
  agents: z.array(z.object({
    id: z.string(),
    stage: z.enum(STAGES),
    round: z.number(),
    runs: z.array(z.object({ agent: z.string(), model: z.string(), file: z.string() })),
    leftUsd: z.number(),
  })),
  start: z.array(z.number()),
  board: boardSchema,
});
const settingsSchema = z.object({
  orchestrator: z.string(),
  model: z.string(),
  maxUsdPerRun: z.number(),
  stepTimeoutMinutes: z.number(),
  scheduleEvery: z.string(),
  baseBranch: z.string(),
  checks: z.string(),
  maxRounds: z.number(),
  maxChangedLines: z.number(),
  protectedPaths: z.array(z.string()),
  surfaces: z.array(z.string()),
});
const sessionSchema = z.object({ startedAt: z.string(), job: z.string(), agent: z.string(), ok: z.boolean(), reason: z.string(), costUsd: z.number() });
/** Steps whose sessions moved nothing, how many times in a row, and when to try again. */
export const stallsSchema = z.record(z.string(), z.object({ count: z.number(), until: z.number() }));
type Stalls = z.infer<typeof stallsSchema>;

const rootOf = (home: string, repo: RegisteredRepo): string => jobStore({ home, owner: repo.owner, repo: repo.repo }).root;
export const sessionsDir = (home: string, repo: RegisteredRepo): string => join(rootOf(home, repo), "sessions");
/** Journal of the last run, which other programs read while it grows. */
export const activityPath = (home: string, repo: RegisteredRepo): string => join(rootOf(home, repo), "activity.jsonl");
export const stallsPath = ({ home, repo }: { readonly home: string; readonly repo: RegisteredRepo }): string => join(rootOf(home, repo), "stalls.json");

function parseAnswer<T>(schema: z.ZodType<T>, text: string): T {
  try {
    return schema.parse(JSON.parse(text));
  } catch {
    throw new SetupError(`unexpected answer from okala-job: ${MIXED_VERSIONS}`);
  }
}
export const parseSettings = (text: string): RunSettings => parseAnswer(settingsSchema, text);

async function spine(deps: RunDeps, ...args: string[]): Promise<string> {
  const { code, stdout, stderr } = await deps.job(args);
  if (code !== 0 && code !== EXIT_REFUSED) throw new SetupError(stderr.trim() || `okala-job ${args.join(" ")} failed (exit ${String(code)})`);
  return stdout;
}
const readWork = async (deps: RunDeps): Promise<WorkReport> => parseAnswer(workSchema, await spine(deps, "work"));
const say = (deps: RunDeps, text: string): void => {
  for (const line of text.split("\n")) if (line.trim() !== "") deps.out(...spoken(line));
};
const nameOf = ({ repo }: RunDeps): string => `${repo.owner}/${repo.repo}`;

/** One pass over a repository. `false` when something went wrong; a second pass at the same time does nothing. */
export async function runRepo(deps: RunDeps, options: { readonly force: boolean }): Promise<boolean> {
  let release: () => Promise<void>;
  try {
    release = await jobStore({ home: deps.home, owner: deps.repo.owner, repo: deps.repo.repo }).acquireRunLock();
  } catch (error) {
    if (!(error instanceof LockHeld)) throw error;
    deps.out(`okala run is already running for **${nameOf(deps)}**. Follow it with \`okala watch\`.`, "info");
    return true;
  }
  const reporter = startReport(deps);
  try {
    deps.out(`okala run on ${nameOf(deps)}`, "title");
    const healthy = await pass(deps, options.force, reporter);
    reporter.end(healthy);
    return healthy;
  } catch (error) {
    reporter.end(false);
    throw error;
  } finally {
    await release();
  }
}

/** Something that happened, without its time. */
type Told = ActivityEvent extends infer Event ? (Event extends ActivityEvent ? Omit<Event, "at"> : never) : never;

/** Tells what the pass does, for whoever watches. */
interface Reporter {
  tell(event: Told): void;
  /** The jobs as they are now; told only when they changed. */
  board(work: WorkReport): void;
  /** What the run spent so far, for its last event. */
  spent(usd: number): void;
  end(healthy: boolean): void;
}

function startReport(deps: RunDeps): Reporter {
  const journal = openJournal(activityPath(deps.home, deps.repo), (problem) => { deps.out(`\`okala watch\` will miss this run, its activity journal is not written: ${problem}`, "warn"); });
  let shown = "";
  let spentUsd = 0;
  const tell = (event: Told): void => { journal.write({ at: new Date(deps.now()).toISOString(), ...event }); };
  tell({ type: "run-started", v: ACTIVITY_VERSION });
  return {
    tell,
    board({ board }) {
      const text = JSON.stringify(board);
      if (text !== shown) tell({ type: "jobs", board });
      shown = text;
    },
    spent(usd) { spentUsd = usd; },
    end(healthy) {
      tell({ type: "run-ended", healthy, spentUsd });
      journal.close();
    },
  };
}

/** What one pass carries from step to step. */
interface Pass {
  readonly deps: RunDeps;
  readonly reporter: Reporter;
  readonly force: boolean;
  readonly settings: RunSettings;
  readonly claude: ClaudeAccess;
  stalls: Stalls;
  spentUsd: number;
  healthy: boolean;
}

/** `worked`: agents had their turn, so the job should have moved. `stopped`: someone ended the pass. */
type StepResult = "done" | "worked" | "stopped";

async function pass(deps: RunDeps, force: boolean, reporter: Reporter): Promise<boolean> {
  say(deps, await spine(deps, "sync"));
  let work = await readWork(deps);
  reporter.board(work);
  let state: Pass | undefined;
  let healthy = true;
  let agentsWorked = false;
  // Steps that did not move their job: only the next pass tries them again.
  let tried = new Set<string>();
  for (;;) {
    const step = stepsOf(work).find(({ key }) => !tried.has(key));
    if (step === undefined) break;
    tried.add(step.key);
    let result: StepResult = "done";
    try {
      if (step.does.type === "gate" || step.does.type === "merge") {
        const { type, id } = step.does;
        await spineStep(deps, reporter, type, { id, round: work.board.jobs.find((job) => job.id === id)?.round ?? 0 });
      } else {
        // Only now is Claude needed: a pass with nothing to judge must work without it.
        state ??= { deps, reporter, force, ...(await prepare(deps)), stalls: (await readJson(stallsPath(deps), stallsSchema)) ?? {}, spentUsd: 0, healthy: true };
        result = await agentStep(state, step);
      }
    } catch (error) {
      // What stops every session stops the pass; one job in trouble does not hold the others.
      if (state === undefined && step.does.type !== "gate" && step.does.type !== "merge") throw error;
      deps.out(`**${step.key}**: ${messageOf(error)}`, "fail");
      healthy = false;
    }
    if (result === "stopped") return false;
    work = await readWork(deps);
    reporter.board(work);
    // A job that left a step can come back to it: the gate runs once per round.
    const present = new Set(stepsOf(work).map(({ key }) => key));
    tried = new Set([...tried].filter((key) => present.has(key)));
    if (state !== undefined && result === "worked") {
      agentsWorked = true;
      await noteProgress(state, step.key, !present.has(step.key));
    }
  }
  if (!agentsWorked) deps.out("Nothing more to do for now.", "info");
  return healthy && (state?.healthy ?? true);
}

/** The checks gate or the merge: the spine works alone, and it can take long. */
async function spineStep(deps: RunDeps, reporter: Reporter, command: "gate" | "merge", job: { readonly id: string; readonly round: number }): Promise<void> {
  const step = { job: job.id, stage: command === "gate" ? "gate" : "merging", round: job.round, agent: null } as const;
  reporter.tell({ type: "step-started", ...step, model: null });
  let reason = "";
  try {
    const answer = await spine(deps, command, job.id);
    say(deps, answer);
    // `refused …` or `waiting …`: the job did not move.
    if (!answer.startsWith("ok ")) reason = plain(answer);
  } catch (error) {
    reason = plain(messageOf(error));
    throw error;
  } finally {
    reporter.tell({ type: "step-ended", ...step, ok: reason === "", reason, costUsd: null });
  }
}

/** Starts a job, or launches the agents a job waits for and lets the spine judge their files. */
async function agentStep(state: Pass, { key, does }: Step): Promise<StepResult> {
  const { deps } = state;
  if (does.type === "start") {
    say(deps, await spine(deps, "create", String(does.issue)));
    return "done";
  }
  if (does.type !== "agents") return "done";
  const { job } = does;
  if (job.runs.length > 0) {
    const stall = state.stalls[key];
    if (!state.force && stall !== undefined && deps.now() < stall.until) {
      deps.out(`**${key}**: no progress in the last ${stall.count === 1 ? "try" : `${String(stall.count)} tries`}. Next try in ${wait(stall.until - deps.now())}, or now with \`okala run --force\`.`, "wait");
      return "done";
    }
    const leftInRun = state.settings.maxUsdPerRun - state.spentUsd;
    const share = Math.min(job.leftUsd, leftInRun) / job.runs.length;
    if (share < MIN_SESSION_USD) {
      deps.out(leftInRun < job.leftUsd
        ? `**${key}**: the budget of this run is used ($${state.spentUsd.toFixed(2)} of $${String(state.settings.maxUsdPerRun)}). The next run goes on from here.`
        : `**${key}**: only ${usd(job.leftUsd)} left in the job's budget, not enough for ${job.runs.length === 1 ? "its agent" : `its ${String(job.runs.length)} agents`}. To go on, raise budget.max_usd_per_job on ${state.settings.baseBranch}.`, "warn");
      return "done";
    }
    const files = await jobFiles(deps, job.id);
    const ends = await Promise.all(job.runs.map((run) => runAgent(state, job, run, files, share)));
    // One call for all: the spine lets one command at a time change a job.
    const costUsd = ends.reduce((sum, end) => sum + end.costUsd, 0);
    const booked = costUsd === 0 ? "" : await spine(deps, "cost", job.id, String(costUsd));
    if (ends.some(({ stopped }) => stopped)) return "stopped";
    if (costUsd > 0 && !booked.startsWith(`ok ${job.id} cost=`)) {
      // The budget is used: the spine paused the job, there is nothing to advance.
      say(deps, booked);
      return "worked";
    }
  }
  say(deps, await spine(deps, job.stage === "intake" ? "route" : "advance", job.id));
  return "worked";
}

/** Runs one agent and keeps its result. */
async function runAgent(state: Pass, job: AgentWork, run: AgentRun, files: readonly string[], maxUsd: number): Promise<{ readonly costUsd: number; readonly stopped: boolean }> {
  const { deps, reporter, settings, claude } = state;
  const jobDir = jobStoreOf(deps).jobDir(job.id);
  const worktree = join(rootOf(deps.home, deps.repo), "worktrees", job.id);
  const session = await agentSession({ repo: deps.repo, settings, job, run, files, maxUsd, jobDir, worktree });
  deps.out(`**${job.id}**: ${run.agent} is at work (${run.model}, up to ${usd(maxUsd)})`, "work");
  const startedAt = deps.now();
  const step = { job: job.id, stage: job.stage, round: job.round, agent: run.agent };
  reporter.tell({ type: "step-started", ...step, model: run.model });
  const result = await deps.launch(launchRequest(claude, session), (line) => {
    const { actions, keep } = readLine(line, [worktree, jobDir]);
    for (const action of actions) reporter.tell({ type: "action", job: job.id, agent: run.agent, ...action });
    return keep;
  });

  const failure = failureOf(result);
  const reported = sessionCost(result.stdout);
  const costUsd = reported ?? 0;
  // A session that was cut short reports nothing: the run counts all it could spend.
  state.spentUsd += reported === null ? maxUsd : costUsd;
  reporter.spent(state.spentUsd);
  reporter.tell({ type: "step-ended", ...step, ok: failure === null, reason: plain(failure ?? ""), costUsd: reported });
  if (failure !== null) state.healthy = false;
  await keepSession(deps, startedAt, run, {
    job: job.id,
    stage: job.stage,
    round: job.round,
    agent: run.agent,
    model: run.model,
    ok: failure === null,
    reason: failure ?? "",
    costUsd,
    stdout: result.stdout,
    stderr: result.stderr,
  });
  const spent = `${duration(deps.now() - startedAt)}, ${reported === null ? "cost unknown" : usd(costUsd)}`;
  if (failure === null) deps.out(`**${job.id}**: ${run.agent} is done (${spent})`, "ok");
  else deps.out(`**${job.id}**: ${run.agent} failed (${spent}): ${failure}`, "fail");
  return { costUsd, stopped: result.ended === "stopped" };
}

/** Waits longer and longer before a step that moved nothing is tried again. */
async function noteProgress(state: Pass, key: string, moved: boolean): Promise<void> {
  const { [key]: before, ...others } = state.stalls;
  // Old entries belong to steps that no longer exist: their longest pause is over.
  const kept = Object.fromEntries(Object.entries(others).filter(([, { until }]) => until + LONGEST_PAUSE_MS > state.deps.now()));
  const count = (before?.count ?? 0) + 1;
  const until = state.deps.now() + Math.min(FIRST_PAUSE_MS * 2 ** (count - 1), LONGEST_PAUSE_MS);
  state.stalls = moved ? kept : { ...kept, [key]: { count, until } };
  await writeAtomic(stallsPath(state.deps), `${JSON.stringify(state.stalls)}\n`);
}

const jobStoreOf = (deps: RunDeps): ReturnType<typeof jobStore> => jobStore({ home: deps.home, owner: deps.repo.owner, repo: deps.repo.repo });

/** The files the agents can read about a job. */
async function jobFiles(deps: RunDeps, id: string): Promise<string[]> {
  const dir = jobStoreOf(deps).jobDir(id);
  const entries = await readdir(dir, { recursive: true, withFileTypes: true }).catch(() => []);
  return entries.filter((entry) => entry.isFile()).map((entry) => relative(dir, join(entry.parentPath, entry.name)));
}

/** The program and the environment every session shares. */
interface ClaudeAccess {
  readonly file: string;
  readonly env: Readonly<Record<string, string>>;
}

async function prepare(deps: RunDeps): Promise<{ settings: RunSettings; claude: ClaudeAccess }> {
  const settings = parseSettings(await spine(deps, "settings"));
  if (settings.orchestrator !== "claude-code") throw new SetupError(`orchestrator ${settings.orchestrator} is not available yet; use claude-code`);
  const file = await findClaude(deps.home);
  if (file === null) throw new SetupError(`Claude Code is not installed for ${AGENT_USER}; sudo okala doctor says how`);
  const token = await readPrivate(claudeTokenPath(deps.home));
  return {
    settings,
    claude: {
      file,
      env: {
        HOME: deps.home,
        USER: AGENT_USER,
        SHELL: "/bin/bash",
        LANG: "C.UTF-8",
        PATH: `${join(deps.home, ".local/bin")}:/usr/local/bin:/usr/bin:/bin`,
        ...(token === null || token === "" ? {} : { CLAUDE_CODE_OAUTH_TOKEN: token }),
      },
    },
  };
}

const launchRequest = ({ file, env }: ClaudeAccess, session: AgentSession): LaunchRequest => ({ ...session, file, env: { ...env, ...session.env } });

async function keepSession(deps: RunDeps, startedAt: number, run: AgentRun, session: object): Promise<void> {
  const started = new Date(startedAt).toISOString();
  const dir = sessionsDir(deps.home, deps.repo);
  await writeAtomic(join(dir, `${started.replace(/[:.]/g, "-")}-${run.agent}.json`), `${JSON.stringify({ startedAt: started, endedAt: new Date(deps.now()).toISOString(), ...session }, null, 2)}\n`);
  for (const old of (await readdir(dir)).filter((name) => name.endsWith(".json")).sort().slice(0, -KEPT_SESSIONS)) await rm(join(dir, old), { force: true });
}

const outcomeSchema = z.object({ is_error: z.boolean(), subtype: z.string().optional(), result: z.string().optional(), errors: z.array(z.string()).optional() });

function failureOf(result: LaunchResult): string | null {
  if (result.ended === "timeout") return "stopped at the time limit";
  if (result.ended === "stopped") return "stopped on request";
  const outcome = outcomeSchema.safeParse(lastResult(result.stdout)).data;
  if (result.code === 0 && outcome?.is_error === false) return null;
  const said = [outcome?.result, outcome?.errors?.join("; "), result.stderr, outcome?.subtype].map((text) => text?.trim() ?? "").find((text) => text !== "");
  return (said ?? `Claude Code ended with exit code ${String(result.code)} and no result`).slice(0, 500);
}

/** Shows the jobs and the last session; changes nothing. */
export async function status(deps: RunDeps): Promise<void> {
  const jobs = (await spine(deps, "summary")).split("\n").filter((line) => line !== "");
  deps.out(nameOf(deps), "title");
  if (jobs.length === 0) deps.out("No job yet. Put the label okala on an issue, then start `okala run`.", "info");
  for (const line of jobs) deps.out(...spokenJob(line));
  const dir = sessionsDir(deps.home, deps.repo);
  const last = (await readdir(dir).catch(() => [])).filter((name) => name.endsWith(".json")).sort().at(-1);
  const session = last === undefined ? undefined : await readJson(join(dir, last), sessionSchema);
  if (session !== undefined) {
    deps.out(`Last session: ${session.agent} on ${session.job}, ${clock(session.startedAt, deps.now())}, ${usd(session.costUsd)}, ${session.ok ? "done" : `failed: ${session.reason}`}`, session.ok ? "info" : "fail");
  }
  const stalls = (await readJson(stallsPath(deps), stallsSchema)) ?? {};
  for (const [key, { until }] of Object.entries(stalls)) {
    if (deps.now() < until) deps.out(`**${key}**: no progress. Next try in ${wait(until - deps.now())}, or now with \`okala run --force\`.`, "wait");
  }
}

/** The interactive session of `okala chat`: it reads, and asks before anything else. No budget. */
export async function chat(deps: RunDeps): Promise<Omit<LaunchRequest, "timeoutMs">> {
  const { settings, claude } = await prepare(deps);
  const cwd = rootOf(deps.home, deps.repo);
  await mkdir(cwd, { recursive: true });
  const session = await chatSession(deps.repo, settings, cwd);
  return { ...session, file: claude.file, env: { ...claude.env, ...session.env } };
}

/** A missing or damaged file counts as absent: it only holds bookkeeping. */
export async function readJson<T>(path: string, schema: z.ZodType<T>): Promise<T | undefined> {
  try {
    return schema.safeParse(JSON.parse(await readFile(path, "utf8"))).data;
  } catch {
    return undefined;
  }
}
