/**
 * What the page of `okala watch --web` shows, from the state every view shares.
 * Everything here is text, numbers and names of looks; `page.ts` puts them in
 * the document. Runs in the browser: it imports nothing from a package.
 */
import { clock, duration, issueUrl, jobUrl, prUrl, progress, shownJob, usd, waitsUntil } from "../core/present.js";
import type { JobView, StepView, WatchState } from "../core/watch.js";

/** `live`: at work. `you`: waits for a person. `past` and `ahead`: done and not started. */
export type Look = "live" | "you" | "bad" | "past" | "ahead";

type StepName = StepView["name"];

/** Eleven places on the line, from left to right: seven stations and the four gates between them. */
const PLACES = ["intake", "spec", "g1", "design", "g2", "build", "checks", "review", "approve", "g3", "merge"] as const;
type Place = (typeof PLACES)[number];
const xOf = (place: Place): number => 78 + PLACES.indexOf(place) * 102;

const STATIONS = [["intake", "intake"], ["spec", "spec-writer"], ["design", "architect"], ["build", "builder"], ["review", "reviewer"], ["approve", "approver"], ["merge", "merge"]] as const satisfies readonly (readonly [Place & StepName, string])[];

export interface Station { readonly id: string; readonly name: string; readonly x: number; readonly icon: string; readonly look: Look; readonly sub: string; /** Whether an agent works there, or code alone. */ readonly agent: boolean }
export interface Gate { readonly id: string; readonly name: string; readonly x: number; readonly look: Look; readonly open: boolean; readonly sub: string }
/** A job on the line, or below it when it is queued or merged. */
export interface Capsule { readonly id: string; readonly name: string; readonly x: number; readonly y: number; readonly look: Look; readonly chosen: boolean }
/** `failed`: its agent failed, and okala waits before a new try. */
export type Status = JobView["state"] | "failed";
export interface JobRow { readonly id: string; readonly title: string; readonly status: Status; readonly label: string; readonly icon: string; readonly text: string; readonly cost: string; readonly chosen: boolean }
/** `file`: what the agent wrote, opened from `text`. */
export interface StepRow { readonly icon: string; readonly who: string; readonly text: string; readonly took: string; readonly cost: string; readonly look: Look; readonly file: Link | null }
export interface Worker { readonly icon: string; readonly who: string; readonly took: string; readonly actions: readonly string[] }
export interface Link { readonly text: string; readonly href: string }

export interface PageView {
  readonly title: string;
  readonly repo: string;
  readonly run: { readonly text: string; readonly look: Look };
  readonly spent: string;
  readonly budget: string;
  /** The run the money is for. */
  readonly which: string;
  readonly readAt: string;
  readonly notice: string;
  readonly stations: readonly Station[];
  readonly gates: readonly Gate[];
  /** How far the chosen job went on the line. */
  readonly trail: { readonly to: number; readonly look: Look };
  readonly capsules: readonly Capsule[];
  readonly jobs: readonly JobRow[];
  readonly job: {
    readonly title: string;
    readonly meta: string;
    readonly issue: Link;
    readonly pr: Link | null;
    readonly steps: readonly StepRow[];
    readonly note: string;
    readonly workers: readonly Worker[];
    readonly ask: { readonly title: string; readonly why: string; readonly answers: readonly { readonly say: string; readonly effect: string }[]; readonly link: Link } | null;
    readonly spent: string;
    readonly budget: string;
    /** Of the budget, from 0 to 1. */
    readonly share: number;
  } | null;
}

const EYE = "M2 12q5-7 10-7t10 7q-5 7-10 7T2 12M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6";
const ICONS: Readonly<Record<StepName, string>> = {
  intake: "M4 13h4l2 3h4l2-3h4M4 13l3-8h10l3 8v6H4z",
  spec: "M5 19l1-4L16 5l3 3L9 18zM14 7l3 3",
  design: "M4 20L20 4v16zM14 16h2v-2",
  build: "M8 7l-5 5 5 5M16 7l5 5-5 5M13 5l-2 14",
  checks: "M5 4v16l14-8z",
  review: EYE,
  approve: "M5 13l5 5L20 6",
  merge: "M6 4v16M6 8q0 6 12 6M15 11l3 3-3 3",
};
const SHIELD = "M12 3l8 3v6q0 6-8 9-8-3-8-9V6z";
const iconOf = (step: Pick<StepView, "name" | "agent">): string => (step.agent === "reviewer-security" ? SHIELD : ICONS[step.name]);

const LOOKS: Readonly<Record<StepView["state"], Look>> = { live: "live", you: "you", bad: "bad", done: "past", idle: "ahead" };
const JOB_LOOKS: Readonly<Record<JobView["state"], Look>> = { live: "live", you: "you", idle: "past", queued: "ahead", merged: "past", rejected: "ahead" };

const STATUS: Readonly<Record<Status, readonly [label: string, icon: string]>> = {
  you: ["Your turn", "M4 5h16v11H9l-5 4zM12 8v3M12 13.2v.1"],
  live: ["In progress", "M12 3a9 9 0 1 1-9 9"],
  failed: ["Failed", "M6 6l12 12M18 6L6 18"],
  idle: ["Waiting", "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M12 7v5l3 2"],
  queued: ["Queued", "M5 7h14M5 12h14M5 17h8"],
  merged: ["Merged", "M5 13l5 5L20 6"],
  rejected: ["Rejected", "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M6 6l12 12"],
};
function statusOf(job: JobView): Status {
  const last = job.steps.findLast((step) => step.state !== "idle");
  // Red checks are part of a round: the job is back at its builder.
  return job.state === "idle" && last?.state === "bad" && last.name === job.stage ? "failed" : job.state;
}
function rowOf(state: WatchState, job: JobView, now: number): Omit<JobRow, "chosen"> {
  const status = statusOf(job);
  const [label, icon] = STATUS[status];
  const text = status === "you" ? job.stage ?? "" : job.state === "idle" || job.state === "live" ? progress(state, job, now) : "";
  return { id: job.id, title: job.title ?? "", status, label, icon, text, cost: costOf(job.costUsd) };
}

const tookOf = (step: StepView, now: number): string => (step.startedAt === null ? "" : duration((step.endedAt === null ? now : Date.parse(step.endedAt)) - Date.parse(step.startedAt)));
const costOf = (usdSpent: number | null): string => (usdSpent === null || usdSpent === 0 ? "" : usd(usdSpent));
const liveAt = (job: JobView, name: StepName): readonly StepView[] => job.steps.filter((step) => step.name === name && step.state === "live");

/** Whether `job` went through `place`. */
function passed(job: JobView, place: Place): boolean {
  if (job.state === "merged") return true;
  if (job.stage === null) return false;
  const at: Place = job.gate ?? job.stage;
  return PLACES.indexOf(at) > PLACES.indexOf(place);
}
const designed = (job: JobView): boolean => job.steps.some(({ name }) => name === "design");

function stationOf(state: WatchState, job: JobView | undefined, now: number, [id, name]: (typeof STATIONS)[number]): Station {
  const base = { id, name, x: xOf(id), icon: ICONS[id], agent: id !== "merge" };
  const worker = [job, ...state.jobs].find((one) => one !== undefined && liveAt(one, id).length > 0);
  if (worker !== undefined) {
    const live = liveAt(worker, id);
    const first = live[0];
    return { ...base, look: "live", sub: `${first === undefined ? "" : tookOf(first, now)}${live.length > 1 ? `, ${String(live.length)} agents` : ""}` };
  }
  if (job === undefined) return { ...base, look: "ahead", sub: "" };
  const steps = job.steps.filter((step) => step.name === id && step.state !== "idle");
  const last = steps.at(-1);
  // A pause outside a gate stands at its station.
  if (last?.state === "you" && job.gate === null) return { ...base, look: "you", sub: "your turn" };
  if (last?.state === "bad" && job.state === "idle") return { ...base, look: "bad", sub: "failed" };
  if (id === "design" && passed(job, "design") && !designed(job)) return { ...base, look: "ahead", sub: "skipped" };
  return { ...base, look: steps.length > 0 || passed(job, id) ? "past" : "ahead", sub: "" };
}

function gateOf(state: WatchState, job: JobView | undefined, id: "g1" | "g2" | "checks" | "g3"): Gate {
  const base = { id, name: id === "checks" ? "checks" : id.toUpperCase(), x: xOf(id) };
  if (id === "checks") {
    if ([job, ...state.jobs].some((one) => one !== undefined && liveAt(one, "checks").length > 0)) return { ...base, look: "live", open: false, sub: "running" };
    const last = job?.steps.findLast((step) => step.name === "checks" && step.state !== "idle");
    if (last?.state === "you") return { ...base, look: "you", open: false, sub: "your turn" };
    if (last?.state === "bad") return { ...base, look: "bad", open: false, sub: "failed" };
  } else {
    if (job?.gate === id) return { ...base, look: "you", open: false, sub: "your turn" };
    const waiting = state.jobs.filter(({ gate }) => gate === id);
    const [first] = waiting;
    if (first !== undefined) return { ...base, look: "you", open: false, sub: waiting.length > 1 ? `${String(waiting.length)} jobs wait` : `#${String(first.issue)} waits` };
  }
  const open = job !== undefined && passed(job, id) && (id !== "g2" || designed(job));
  return { ...base, look: open ? "past" : "ahead", open, sub: open && id === "checks" ? "passed" : "" };
}

/** Room for two capsules next to each other; more become a number. */
const SIDE_BY_SIDE = 2;
const BELOW = 289;
const ON_LINE = 74;
const KEPT_BELOW = 4;

function capsulesOf(state: WatchState, chosen: JobView | undefined): Capsule[] {
  const capsule = (job: JobView, x: number, y: number): Capsule => ({ id: job.id, name: `#${String(job.issue)}`, x, y, look: JOB_LOOKS[job.state], chosen: job === chosen });
  const on = PLACES.flatMap((place) => {
    const here = state.jobs.filter((job) => job.stage !== null && (job.gate ?? job.stage) === place).sort((a, b) => Number(b === chosen) - Number(a === chosen));
    const shown = here.length > SIDE_BY_SIDE ? here.slice(0, SIDE_BY_SIDE - 1) : here;
    const count = Math.min(here.length, SIDE_BY_SIDE);
    const x = (i: number): number => xOf(place) + (i - (count - 1) / 2) * 52;
    const more = here.length - shown.length;
    return [
      ...shown.map((job, i) => capsule(job, x(i), ON_LINE)),
      ...(more === 0 ? [] : [{ id: `more-${place}`, name: `+${String(more)}`, x: x(SIDE_BY_SIDE - 1), y: ON_LINE, look: "past", chosen: false } as const]),
    ];
  });
  const queued = state.jobs.filter((job) => job.state === "queued").slice(0, KEPT_BELOW).map((job, i) => capsule(job, 78 + i * 54, BELOW));
  const merged = state.jobs.filter((job) => job.state === "merged").slice(0, KEPT_BELOW).map((job, i) => capsule(job, 1098 - i * 54, BELOW));
  return [...on, ...queued, ...merged];
}

function resultOf(step: StepView, job: JobView): string {
  if (step.state === "live") return "working now";
  if (step.state === "you") return "waits for you";
  if (step.state === "bad") return step.reason !== "" ? step.reason : step.name === "checks" ? "the checks failed" : "failed";
  switch (step.name) {
    case "intake": return job.risk === null ? "read the issue" : `accepted, ${job.risk} risk`;
    case "spec": return "wrote the spec";
    case "design": return "wrote the design";
    case "build": return (step.round ?? 1) > 1 ? `fixed the code, round ${String(step.round)}` : "committed the code";
    case "checks": return "all checks pass";
    case "review": return "gave its review";
    case "approve": return "gave its verdict";
    case "merge": return "merged";
  }
}

function noteOf(state: WatchState, job: JobView, now: number): string {
  if (job.state === "queued") return "okala starts this issue at a run with a free place: other jobs come first.";
  if (job.state !== "idle") return "";
  const until = waitsUntil(job, now);
  const reason = job.steps.find((step) => step.state === "idle" && step.reason !== "")?.reason;
  return [reason, until ?? (state.run.state === "running" ? undefined : "It goes on at the next run.")].filter((part) => part !== undefined).join(" · ");
}

function detailsOf(state: WatchState, job: JobView, now: number): PageView["job"] {
  const { repo } = state;
  const round = job.round === 0 ? "" : `round ${String(job.round)} of ${String(job.maxRounds)}`;
  const onPr = job.ask?.on === "pr" && job.pr !== null;
  return {
    title: `${job.id}${job.title === null ? "" : ` ${job.title}`}`,
    meta: job.state === "queued" ? "not started" : [job.risk === null ? "" : `${job.risk} risk`, round].filter((part) => part !== "").join(", "),
    issue: { text: `Issue #${String(job.issue)}`, href: issueUrl(repo, job) },
    pr: job.pr === null ? null : { text: `PR #${String(job.pr)}`, href: prUrl(repo, job.pr) },
    steps: job.steps.filter((step) => step.state !== "idle").map((step) => ({
      icon: iconOf(step), who: step.agent ?? step.name, text: resultOf(step, job), took: tookOf(step, now), cost: costOf(step.costUsd), look: LOOKS[step.state],
      file: step.file === null ? null : { text: step.file.split("/").at(-1) ?? step.file, href: `file?${new URLSearchParams({ job: job.id, path: step.file }).toString()}` },
    })),
    note: noteOf(state, job, now),
    workers: job.steps.filter(({ state: is }) => is === "live").map((step) => ({
      icon: iconOf(step), who: step.agent ?? step.name, took: tookOf(step, now),
      actions: step.agent === null ? ["A script: no agent, no cost."] : step.actions.map(({ text }) => text).reverse().slice(0, 4),
    })),
    ask: job.ask === null ? null : {
      title: `Your turn: ${job.ask.title}`, why: job.ask.why, answers: job.ask.answers,
      link: { text: onPr ? `Open PR #${String(job.pr)} on GitHub` : `Open issue #${String(job.issue)} on GitHub`, href: jobUrl(repo, job) },
    },
    spent: usd(job.costUsd),
    budget: usd(job.maxUsd),
    share: job.maxUsd <= 0 ? 1 : Math.min(1, job.costUsd / job.maxUsd),
  };
}

function runOf({ run }: WatchState, now: number): PageView["run"] {
  if (run.startedAt === null) return { text: "No run yet", look: "ahead" };
  if (run.state === "running") return { text: `Running for ${duration(now - Date.parse(run.startedAt))}`, look: "live" };
  const last = clock(run.endedAt ?? run.startedAt, now);
  if (run.state === "finished") return { text: `No run in progress, last one at ${last}`, look: "past" };
  return { text: run.state === "failed" ? `No run in progress, the last one failed at ${last}` : `The run stopped at ${last}`, look: "bad" };
}

export function pageView(state: WatchState, chosenId: string | null, now: number): PageView {
  const job = shownJob(state, chosenId);
  const waiting = state.jobs.filter((one) => one.state === "you").length;
  const place = job === undefined || job.stage === null ? null : (job.gate ?? job.stage);
  return {
    // Seen from another tab: what waits comes first.
    title: `${waiting > 0 ? `(${String(waiting)}) ` : ""}okala watch, ${state.repo}`,
    repo: state.repo,
    run: runOf(state, now),
    spent: usd(state.run.spentUsd),
    budget: usd(state.run.maxUsd),
    which: state.run.state === "running" ? "this run" : "the last run",
    readAt: clock(state.readAt, now),
    notice: state.notice ?? "",
    stations: STATIONS.map((station) => stationOf(state, job, now, station)),
    gates: (["g1", "g2", "checks", "g3"] as const).map((id) => gateOf(state, job, id)),
    trail: { to: job?.state === "merged" ? xOf("merge") : place === null ? 0 : xOf(place), look: job === undefined ? "ahead" : JOB_LOOKS[job.state] },
    capsules: capsulesOf(state, job),
    jobs: state.jobs.map((one) => ({ ...rowOf(state, one, now), chosen: one === job })),
    job: job === undefined ? null : detailsOf(state, job, now),
  };
}
