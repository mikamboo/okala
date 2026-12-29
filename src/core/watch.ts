/**
 * What `okala watch` shows, computed from what `okala run` left behind: its
 * journal, the session files and the last reading of the jobs. Every view, in a
 * terminal or a page, draws this same object.
 *
 * The journal belongs to `okala-agent`, so an agent could write in it: text is
 * cleaned when it is read, whoever wrote it, and nothing here decides anything.
 */
import { z } from "zod";
import { ACTIVITY_VERSION, plain, plainText, type ActivityEvent } from "./activity.js";
import { boardSchema, type Board } from "./board.js";
import { STAGES, type PauseCause, type Stage } from "./types.js";
import { fileOf } from "./work.js";

/** Changes when a view of an older version would misread the state. */
export const WATCH_VERSION = 3;

const text = z.string().transform((value) => plain(value));
const time = z.iso.datetime();

const stepId = { job: text, stage: z.enum(STAGES), round: z.number(), agent: text.nullable() };
const eventSchema: z.ZodType<ActivityEvent> = z.discriminatedUnion("type", [
  z.object({ at: time, type: z.literal("run-started"), v: z.literal(ACTIVITY_VERSION) }),
  z.object({ at: time, type: z.literal("jobs"), board: boardSchema }),
  z.object({ at: time, type: z.literal("step-started"), ...stepId, model: text.nullable() }),
  z.object({ at: time, type: z.literal("action"), job: text, agent: text, tool: text, target: text }),
  z.object({ at: time, type: z.literal("step-ended"), ...stepId, ok: z.boolean(), reason: text, costUsd: z.number().nullable() }),
  z.object({ at: time, type: z.literal("run-ended"), healthy: z.boolean(), spentUsd: z.number() }),
]);

/** One line of the journal; `undefined` when it is damaged, cut, or of another version. */
export function parseEvent(line: string): ActivityEvent | undefined {
  try {
    return eventSchema.safeParse(JSON.parse(line)).data;
  } catch {
    return undefined;
  }
}

/** The end of a session, from the file `okala run` keeps of it. */
export const pastSessionSchema = z.object({
  job: text, stage: z.enum(STAGES), round: z.number(), agent: text, model: text,
  startedAt: time, endedAt: time, ok: z.boolean(), reason: text, costUsd: z.number(),
});
export type PastSession = z.infer<typeof pastSessionSchema>;

const KEPT_ACTIONS = 6;

interface LoggedStep {
  readonly job: string;
  readonly stage: Stage;
  readonly round: number;
  readonly agent: string | null;
  readonly model: string | null;
  readonly startedAt: string;
  readonly endedAt: string | null;
  readonly ok: boolean;
  readonly reason: string;
  readonly costUsd: number | null;
  readonly actions: readonly { readonly at: string; readonly text: string }[];
}

interface Reading {
  readonly at: string;
  readonly board: Board;
}

/** The journal so far, without the actions nobody will see again. */
export interface ActivityLog {
  readonly startedAt: string | null;
  readonly lastAt: string | null;
  readonly ended: { readonly at: string; readonly healthy: boolean; readonly spentUsd: number } | null;
  readonly read: Reading | null;
  readonly steps: readonly LoggedStep[];
}
export const EMPTY_LOG: ActivityLog = { startedAt: null, lastAt: null, ended: null, read: null, steps: [] };

/** `steps` with the open step of this agent (`null`: of the spine) changed. */
function changeOpen(steps: readonly LoggedStep[], job: string, agent: string | null, change: (step: LoggedStep) => LoggedStep): readonly LoggedStep[] {
  const index = steps.findLastIndex((step) => step.job === job && step.agent === agent && step.endedAt === null);
  return steps.map((step, i) => (i === index ? change(step) : step));
}

export function addEvent(log: ActivityLog, event: ActivityEvent): ActivityLog {
  const next = { ...log, lastAt: event.at };
  switch (event.type) {
    case "run-started":
      return { ...EMPTY_LOG, startedAt: event.at, lastAt: event.at };
    case "jobs":
      return { ...next, read: { at: event.at, board: event.board } };
    case "step-started": {
      const { job, stage, round, agent, model } = event;
      return { ...next, steps: [...log.steps, { job, stage, round, agent, model, startedAt: event.at, endedAt: null, ok: false, reason: "", costUsd: null, actions: [] }] };
    }
    case "action": {
      const action = { at: event.at, text: `${event.tool} ${event.target}`.trim() };
      return { ...next, steps: changeOpen(log.steps, event.job, event.agent, (step) => ({ ...step, actions: [...step.actions, action].slice(-KEPT_ACTIONS) })) };
    }
    case "step-ended": {
      const { ok, reason, costUsd } = event;
      return { ...next, steps: changeOpen(log.steps, event.job, event.agent, (step) => ({ ...step, endedAt: event.at, ok, reason, costUsd })) };
    }
    case "run-ended":
      return { ...next, ended: { at: event.at, healthy: event.healthy, spentUsd: event.spentUsd } };
  }
}

/** The steps a person sees, in order; the spine's stages have other names. */
const STEP_NAMES = ["intake", "spec", "design", "build", "checks", "review", "approve", "merge"] as const;
type StepName = (typeof STEP_NAMES)[number];

const stepSchema = z.object({
  name: z.enum(STEP_NAMES),
  /** `you`: the job waits there for a person. `idle`: not started. */
  state: z.enum(["done", "live", "bad", "you", "idle"]),
  /** `null` when the spine works alone, or for a step that has not started. */
  agent: text.nullable(),
  model: text.nullable(),
  round: z.number().nullable(),
  startedAt: time.nullable(),
  endedAt: time.nullable(),
  costUsd: z.number().nullable(),
  reason: text,
  /** What the agent wrote, in the job folder; `null` when there is nothing to open. */
  file: z.string().regex(/^(?:round-\d+\/)?[a-z0-9-]+\.md$/).nullable(),
  actions: z.array(z.object({ at: time, text })),
});
export type StepView = z.infer<typeof stepSchema>;

const askSchema = z.object({
  title: text,
  why: text,
  /** What to answer, and what it does. */
  answers: z.array(z.object({ say: text, effect: text })),
  /** Where the reading is; commands are read on both. */
  on: z.enum(["issue", "pr"]),
});
export type Ask = z.infer<typeof askSchema>;

const jobSchema = z.object({
  id: text,
  issue: z.number().int().positive(),
  title: text.nullable(),
  state: z.enum(["you", "live", "idle", "queued", "merged", "rejected"]),
  /** The human gate the job waits at; `null` when it moves, or when okala paused it elsewhere. */
  gate: z.enum(["g1", "g2", "g3"]).nullable(),
  /** Where the job is; `null` before it starts and once it ended. */
  stage: z.enum(STEP_NAMES).nullable(),
  round: z.number(),
  maxRounds: z.number(),
  risk: text.nullable(),
  pr: z.number().int().positive().nullable(),
  costUsd: z.number(),
  maxUsd: z.number(),
  steps: z.array(stepSchema),
  ask: askSchema.nullable(),
  /** When okala tries a step that moved nothing again; it may be past. */
  nextTry: time.nullable(),
});
export type JobView = z.infer<typeof jobSchema>;

export const watchStateSchema = z.object({
  v: z.literal(WATCH_VERSION),
  repo: text,
  /** When the jobs were last read from GitHub and the spine. */
  readAt: time,
  run: z.object({
    /** `stopped`: it ended without a word, killed or cut off. */
    state: z.enum(["none", "running", "finished", "failed", "stopped"]),
    startedAt: time.nullable(),
    endedAt: time.nullable(),
    spentUsd: z.number(),
    maxUsd: z.number(),
  }),
  jobs: z.array(jobSchema),
  /** Something the view could not do, in one line. */
  notice: text.nullable(),
});
export type WatchState = z.infer<typeof watchStateSchema>;

const NAME_OF: Readonly<Partial<Record<Stage, StepName>>> = {
  intake: "intake", "needs-info": "intake", spec: "spec", design: "design", build: "build", gate: "checks", review: "review", approve: "approve", merging: "merge",
};
const nameOf = (stage: Stage): StepName => NAME_OF[stage] ?? "build";

type BoardJob = Board["jobs"][number];

const idleStep = (name: StepName, state: "idle" | "you" = "idle", reason = ""): StepView => ({ name, state, agent: null, model: null, round: null, startedAt: null, endedAt: null, costUsd: null, reason, file: null, actions: [] });

/** Where a job is, or where it stopped. */
function placeOf(job: BoardJob): StepName | null {
  if (job.stage === "merged" || job.stage === "rejected") return null;
  if (job.stage !== "needs-human") return nameOf(job.stage);
  if (job.pause !== null) return nameOf(job.pause.at);
  if (job.waiting !== null) return ({ g1: "spec", g2: "design", g3: "approve" } as const)[job.waiting];
  return nameOf(job.history.findLast(({ to }) => to !== "needs-human")?.to ?? "intake");
}

/**
 * The checks and the merge, from the moves of the job: no file is kept of them,
 * and the next move tells their result.
 */
function spineSteps(job: BoardJob): StepView[] {
  return job.history.flatMap(({ to: stage, at }, index): StepView[] => {
    const next = job.history[index + 1];
    if ((stage !== "gate" && stage !== "merging") || next === undefined) return [];
    const ok = next.to === "merged" || (stage === "gate" && next.to === "review");
    return [{ ...idleStep(nameOf(stage)), state: ok ? "done" : "bad", startedAt: at, endedAt: next.at }];
  });
}

/** Everything that happened to a job, oldest first. */
function pastOf(job: BoardJob, input: WatchInput, readAt: string, live: boolean): StepView[] {
  const { log } = input;
  const sessions = input.sessions
    // The journal tells the sessions of its run, as long as it could be written.
    .filter((one) => one.job === job.id && (log.startedAt === null || one.startedAt < log.startedAt || one.startedAt > (log.lastAt ?? "")))
    .map((one): StepView => ({ name: nameOf(one.stage), state: one.ok ? "done" : "bad", agent: one.agent, model: one.model, round: one.round, startedAt: one.startedAt, endedAt: one.endedAt, costUsd: one.costUsd, reason: one.reason, file: fileOf(one.stage, one.round, one.agent), actions: [] }));
  const logged = log.steps
    // Once the jobs were read again, their moves tell how the spine's work ended.
    .filter((one) => one.job === job.id && (one.agent !== null || one.endedAt === null || one.endedAt > readAt))
    .map((one): StepView => {
      const cut = one.endedAt === null && !live;
      return {
        name: nameOf(one.stage), agent: one.agent, model: one.model, round: one.round, startedAt: one.startedAt, costUsd: one.costUsd, actions: [...one.actions],
        state: cut ? "bad" : one.endedAt === null ? "live" : one.ok ? "done" : "bad",
        endedAt: cut ? log.lastAt : one.endedAt,
        reason: cut ? "stopped with the run" : one.reason,
        file: one.agent === null ? null : fileOf(one.stage, one.round, one.agent),
      };
    });
  const steps = [...sessions, ...logged, ...spineSteps(job)].sort((a, b) => (a.startedAt ?? "").localeCompare(b.startedAt ?? ""));
  // An agent that starts again replaces its file: only its last step can open it.
  const lastOf = new Map(steps.map((step, index) => [step.file, index]));
  // The moves of a job do not say in which round they happened: the step before does.
  let round: number | null = null;
  return steps.map((step, index) => ({ ...step, file: step.state === "live" || lastOf.get(step.file) !== index ? null : step.file, round: (round = step.round ?? round) }));
}

function jobView(job: BoardJob, input: WatchInput, readAt: string, limits: Board["limits"], live: boolean): JobView {
  const place = placeOf(job);
  const steps = pastOf(job, input, readAt, live);
  const mine = input.log.steps.filter((one) => one.job === job.id);
  const waits = job.stage === "needs-human" || job.stage === "needs-info";
  const last = mine.findLast((one) => one.stage === job.stage && one.round === job.round);
  // The agent is done and the spine reads its file: the job still moves.
  const settling = live && last?.endedAt != null && last.ok && last.endedAt > readAt;
  const working = steps.some(({ state }) => state === "live") || settling;

  if (place !== null && waits) {
    const index = steps.findLastIndex(({ name }) => name === place);
    const step = steps[index];
    if (step === undefined) steps.push(idleStep(place, "you"));
    else steps[index] = { ...step, state: "you" };
  }
  if (place !== null) {
    if (!waits && !working) steps.push(idleStep(place, "idle", last?.agent === null && !last.ok ? last.reason : ""));
    const planned = STEP_NAMES.slice(STEP_NAMES.indexOf(place) + 1).filter((name) => name !== "design" || (job.design !== null && job.design !== "skip"));
    steps.push(...planned.map((name) => idleStep(name)));
  }
  const unbooked = mine.reduce((sum, one) => sum + (one.endedAt !== null && one.endedAt > readAt ? (one.costUsd ?? 0) : 0), 0);
  const nextTry = input.stalls[`${job.id} ${job.stage} ${String(job.round)}`];
  return {
    id: job.id, issue: job.issue, title: job.title, round: job.round, maxRounds: limits.maxRounds, risk: job.risk, pr: job.pr,
    state: job.stage === "merged" || job.stage === "rejected" ? job.stage : waits ? "you" : working ? "live" : "idle",
    stage: place,
    gate: job.waiting,
    costUsd: job.costUsd + unbooked,
    maxUsd: limits.maxUsdPerJob,
    steps,
    ask: waits ? askOf(job) : null,
    nextTry: nextTry === undefined || working ? null : new Date(nextTry).toISOString(),
  };
}

const REVISE = { say: "/revise <feedback>", effect: "ask for changes" };
const RETRY = { say: "/retry", effect: "try this step again" };

/** Why okala paused, and what else than `/revise` ends the pause. */
const PAUSES: Readonly<Record<PauseCause, { readonly why: string; readonly answers: Ask["answers"] }>> = {
  "invalid-output": { why: "An agent wrote a file okala cannot read.", answers: [RETRY] },
  "no-diff": { why: "The builder said it was ready, but it changed nothing.", answers: [RETRY] },
  "merge-hold": { why: "The pull request is on hold.", answers: [{ say: "/hold cancel", effect: "remove the hold: okala goes on to the merge" }] },
  "merge-ci": { why: "The project's CI failed on the pull request.", answers: [RETRY] },
  "merge-refused": { why: "GitHub refused the merge.", answers: [RETRY] },
  "merge-no-pr": { why: "okala has no pull request for this job.", answers: [RETRY] },
  budget: { why: "The job used its budget: raise budget.max_usd_per_job first.", answers: [RETRY] },
  "builder-blocked": { why: "The builder is blocked and needs your guidance.", answers: [] },
  "max-rounds": { why: "The change is still not accepted after the last round.", answers: [] },
  "base-conflict": { why: "The base branch moved and conflicts with this change.", answers: [] },
  "sync-checks-failed": { why: "The checks fail once the change is up to date with the base branch.", answers: [] },
  "head-moved": { why: "The branch changed after its checks passed.", answers: [] },
};

function askOf(job: BoardJob): Ask {
  if (job.stage === "needs-info") {
    return { title: "answer a question", why: "Intake needs more information before okala can start.", answers: [{ say: "your answer", effect: "okala reads it at its next run" }], on: "issue" };
  }
  if (job.waiting === "g1") return { title: "read the spec", why: "The work goes on once you approve it.", answers: [{ say: "/approve", effect: "go on" }, REVISE], on: "issue" };
  if (job.waiting === "g2") return { title: "read the design", why: "The build starts once you approve it.", answers: [{ say: "/approve", effect: "build it" }, REVISE], on: "issue" };
  const pause = job.pause === null ? undefined : PAUSES[job.pause.cause];
  if (job.waiting === "g3") {
    return {
      title: "review the pull request",
      why: pause?.why ?? "okala does not merge it alone; its last comment on the issue says why.",
      answers: [...(pause?.answers ?? []), { say: "merge the PR", effect: "accept it" }, REVISE],
      on: job.pr === null ? "issue" : "pr",
    };
  }
  const file = job.pause?.file;
  const why = pause?.why ?? "okala paused this job; its last comment on the issue says why.";
  return { title: "help okala go on", why: file === undefined ? why : `${why.slice(0, -1)}: ${file}.`, answers: [...(pause?.answers ?? []), REVISE], on: "issue" };
}

const ORDER: readonly JobView["state"][] = ["you", "live", "idle", "queued", "merged", "rejected"];

export interface WatchInput {
  /** `owner/repo`. */
  readonly repo: string;
  /** The jobs as the spine told them; the journal may hold a newer reading. */
  readonly read: Reading;
  readonly log: ActivityLog;
  /** Whether a run holds the repository's lock. */
  readonly running: boolean;
  readonly sessions: readonly PastSession[];
  /** Steps that moved nothing, and when each can be tried again. */
  readonly stalls: Readonly<Record<string, number>>;
  readonly notice: string | null;
}

/** One line for every job okala left out; `okala status` names them all. */
function leftOut([first, ...others]: readonly string[]): string | null {
  if (first === undefined) return null;
  return `skipped: ${first}${others.length === 0 ? "" : ` (and ${String(others.length)} more, see okala status)`}`;
}

export function watchState(input: WatchInput): WatchState {
  const { log } = input;
  const { at: readAt, board } = log.read !== null && log.read.at > input.read.at ? log.read : input.read;
  const live = input.running && log.ended === null;
  const jobs = board.jobs.map((job) => jobView(job, input, readAt, board.limits, live));
  const queued = board.queued.map(({ issue, title }): JobView => ({
    id: `issue-${String(issue)}`, issue, title, state: "queued", stage: null, gate: null, round: 0, maxRounds: board.limits.maxRounds, risk: null, pr: null,
    costUsd: 0, maxUsd: board.limits.maxUsdPerJob, steps: [], ask: null, nextTry: null,
  }));
  const movedAt = new Map(board.jobs.map(({ id, history }) => [id, history.at(-1)?.at ?? ""]));
  const rank = ({ state }: JobView): number => Math.min(ORDER.indexOf(state), ORDER.indexOf("merged"));
  const hasEnded = ({ state }: JobView): boolean => state === "merged" || state === "rejected";
  return {
    v: WATCH_VERSION,
    repo: input.repo,
    readAt,
    run: {
      state: live ? "running" : log.startedAt === null ? "none" : log.ended === null ? "stopped" : log.ended.healthy ? "finished" : "failed",
      startedAt: log.startedAt,
      endedAt: live ? null : (log.ended?.at ?? log.lastAt),
      spentUsd: log.ended?.spentUsd ?? log.steps.reduce((sum, { costUsd }) => sum + (costUsd ?? 0), 0),
      maxUsd: board.limits.maxUsdPerRun,
    },
    jobs: [...jobs, ...queued].sort((a, b) => rank(a) - rank(b) || (hasEnded(a) ? (movedAt.get(b.id) ?? "").localeCompare(movedAt.get(a.id) ?? "") : 0)),
    notice: input.notice ?? leftOut(board.unreadable),
  };
}

/** A file to open, as a view asks for it: one JSON object per line. */
export const fileRequestSchema = z.object({ job: z.string(), path: z.string() });
export type FileRequest = z.infer<typeof fileRequestSchema>;

/** What the reader answers, between two states; `text` is `null` when there is nothing to show. */
export const fileAnswerSchema = z.object({
  v: z.literal(WATCH_VERSION),
  file: z.object({ job: z.string(), path: z.string(), text: z.string().transform(plainText).nullable() }),
});
export type FileAnswer = z.infer<typeof fileAnswerSchema>;

/** Whether the state offers this file: a view can ask for nothing else. */
export const offers = (state: WatchState, { job, path }: FileRequest): boolean => state.jobs.some(({ id, steps }) => id === job && steps.some(({ file }) => file === path));

/** Where a step stands on a job's timeline, in milliseconds. */
export interface Span {
  readonly from: number;
  readonly took: number;
}

/**
 * The timeline of a job without the time when nothing worked: a night between
 * two runs would crush the minutes that matter. Steps are oldest first.
 */
export function busySpans(steps: readonly Pick<StepView, "startedAt" | "endedAt">[], now: number): { readonly spans: readonly (Span | null)[]; readonly total: number } {
  let busyUntil: number | undefined;
  /** The first start, plus every pause: what stands at zero. */
  let origin: number | undefined;
  let total = 0;
  const spans = steps.map(({ startedAt, endedAt }): Span | null => {
    if (startedAt === null) return null;
    const start = Date.parse(startedAt);
    const end = Math.max(start, endedAt === null ? now : Date.parse(endedAt));
    busyUntil ??= start;
    origin = (origin ?? start) + Math.max(0, start - busyUntil);
    busyUntil = Math.max(busyUntil, end);
    total = busyUntil - origin;
    return { from: start - origin, took: end - start };
  });
  return { spans, total };
}
