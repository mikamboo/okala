/** What `okala run` can do now: which jobs the spine moves alone, and which need an agent. */
import type { Board } from "./board.js";
import type { Job } from "./state.js";
import type { Stage } from "./types.js";

/** One agent to launch: which, on which model, and the file it must write in the job folder. */
export interface AgentRun {
  readonly agent: string;
  readonly model: string;
  readonly file: string;
}

export interface AgentWork {
  readonly id: string;
  readonly stage: Stage;
  readonly round: number;
  /** Empty when every file is there: only the spine has to move the job. */
  readonly runs: readonly AgentRun[];
  /** What the job may still spend. */
  readonly leftUsd: number;
}

export interface Work {
  /** Jobs at the checks gate and jobs to merge: the spine moves them, without Claude. */
  readonly gate: readonly string[];
  readonly merge: readonly string[];
  /** Jobs at a stage where agents work. */
  readonly agents: readonly AgentWork[];
  /** Issues to start a job for, within `concurrency`. */
  readonly start: readonly number[];
}

/** What `okala job work` answers: what to do, and what to show. */
export interface WorkReport extends Work {
  readonly board: Board;
}

/** The part of the config `okala run` and its agents need. */
export interface RunSettings {
  readonly orchestrator: string;
  /** Model of `okala chat`. */
  readonly model: string;
  readonly maxUsdPerRun: number;
  readonly stepTimeoutMinutes: number;
  readonly scheduleEvery: string;
  readonly baseBranch: string;
  /** Path of the checks script, read from the base branch. */
  readonly checks: string;
  readonly maxRounds: number;
  readonly maxChangedLines: number;
  readonly protectedPaths: readonly string[];
  /** The surfaces that add a reviewer. */
  readonly surfaces: readonly string[];
}

/** Ended, or waiting for a person: such a job neither moves nor holds a slot. */
export const IDLE: ReadonlySet<Stage> = new Set<Stage>(["merged", "rejected", "needs-human", "needs-info"]);

const REVIEWER = /^reviewer-([a-z0-9][a-z0-9-]*)$/;

/** The file an agent writes in the job folder; `null` for a stage or a name okala does not know. */
export function fileOf(stage: Stage, round: number, agent: string): string | null {
  const dir = `round-${String(round)}`;
  switch (stage) {
    case "intake":
      return "intake.md";
    case "spec":
      return "spec.md";
    case "design":
      return "design.md";
    case "build":
      return `${dir}/build.md`;
    case "review": {
      const name = REVIEWER.exec(agent)?.[1];
      return name === undefined ? null : `${dir}/review-${name}.md`;
    }
    case "approve":
      return `${dir}/approve.md`;
    default:
      return null;
  }
}

/** Every agent the job's stage needs, whether or not its file is already there. */
export function runsFor(job: Job, largeModel: string): readonly AgentRun[] {
  const run = (agent: string, model = largeModel): readonly AgentRun[] => {
    const file = fileOf(job.stage, job.round, agent);
    return file === null ? [] : [{ agent, model, file }];
  };
  switch (job.stage) {
    case "intake":
      return run("intake");
    case "spec":
      return run("spec-writer");
    case "design":
      return run("architect");
    case "build":
      return run("builder");
    case "review":
      return Object.entries(job.routing?.reviewers ?? {}).flatMap(([name, model]) => run(`reviewer-${name}`, model));
    case "approve":
      return run("approver");
    default:
      return [];
  }
}

export function planWork(input: { readonly jobs: readonly Job[]; readonly newIssues: readonly number[]; readonly concurrency: number; readonly largeModel: string; readonly maxUsdPerJob: number }): Work {
  const active = input.jobs.filter((job) => !IDLE.has(job.stage));
  const free = Math.max(0, input.concurrency - active.length);
  return {
    gate: active.filter((job) => job.stage === "gate").map((job) => job.id),
    merge: active.filter((job) => job.stage === "merging").map((job) => job.id),
    agents: active.filter((job) => job.stage !== "gate" && job.stage !== "merging").map((job) => ({ id: job.id, stage: job.stage, round: job.round, runs: runsFor(job, input.largeModel), leftUsd: Math.max(0, input.maxUsdPerJob - job.costUsd) })),
    start: [...input.newIssues].sort((a, b) => a - b).slice(0, free),
  };
}

/** One thing `okala run` can try. `key` changes as soon as the job moves. */
export interface Step {
  readonly key: string;
  readonly does:
    | { readonly type: "merge" | "gate"; readonly id: string }
    | { readonly type: "agents"; readonly job: AgentWork }
    | { readonly type: "start"; readonly issue: number };
}

/** Every step, in order: what is nearest to a merge first, new issues last. */
export function stepsOf(work: Work): readonly Step[] {
  return [
    ...work.merge.map((id): Step => ({ key: `${id} merging`, does: { type: "merge", id } })),
    ...work.gate.map((id): Step => ({ key: `${id} gate`, does: { type: "gate", id } })),
    ...work.agents.map((job): Step => ({ key: `${job.id} ${job.stage} ${String(job.round)}`, does: { type: "agents", job } })),
    ...work.start.map((issue): Step => ({ key: `new ${String(issue)}`, does: { type: "start", issue } })),
  ];
}
