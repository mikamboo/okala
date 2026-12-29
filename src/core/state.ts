/**
 * The okala state machine: the only code allowed to change a job's stage.
 *
 * `advance` is pure. It takes a job, a target stage and the evidence that
 * justifies the move, and returns the next job or throws `Refused` with the
 * reason. Side effects (labels, comments, merges) belong to the callers that
 * persist the returned job, never to this module.
 */
import { Refused } from "./errors.js";
import { RESUMABLE_CAUSES, type GateId, type Kind, type Pause, type PauseCause, type RouteDecision, type Stage } from "./types.js";

export { Refused };

export type IntakeVerdict = "ACCEPT" | "NEEDS-INFO" | "REJECT";
export type BuildVerdict = "READY" | "BLOCKED";
export type GateVerdict = "PASS" | "FAIL";
export type ReviewVerdict = "PASS" | "CHANGES";
export type ApproverVerdict = "APPROVE" | "ESCALATE";

export interface Transition {
  readonly from: Stage;
  readonly to: Stage;
  readonly at: string;
  readonly reason?: string;
}

export interface Job {
  readonly id: string;
  readonly issue: number;
  readonly kind: Kind;
  readonly stage: Stage;
  /** Build round, 0 until the first build starts. */
  readonly round: number;
  readonly routing?: RouteDecision;
  readonly approvals: { readonly g1?: true; readonly g2?: true };
  /** The human gate a `needs-human` job is waiting on, if any. */
  readonly pendingGate: GateId | null;
  /** Where and why a `needs-human` job paused outside a human gate (decision 021). */
  readonly pause?: Pause;
  /** The commit the last passing gate ran on; nothing past the gate moves on another one. */
  readonly gatedSha?: string;
  /** API-equivalent cost of every agent run so far, in USD. */
  readonly costUsd: number;
  readonly createdAt: string;
  readonly updatedAt: string;
  readonly history: readonly Transition[];
}

/** Facts gathered by the caller (files read, GitHub state, commands). */
export interface Evidence {
  readonly intakeVerdict?: IntakeVerdict;
  readonly route?: RouteDecision;
  readonly authorReplied?: boolean;
  readonly specWritten?: boolean;
  readonly designWritten?: boolean;
  readonly buildVerdict?: BuildVerdict;
  readonly prOpened?: boolean;
  readonly gateVerdict?: GateVerdict;
  readonly reviewVerdicts?: Readonly<Record<string, ReviewVerdict>>;
  readonly approverVerdict?: ApproverVerdict;
  /** Output of the deterministic guards; `undefined` means "not computed". */
  readonly guardViolations?: readonly string[];
  readonly hold?: boolean;
  /** The PR was merged on GitHub (by okala or by a person). */
  readonly merged?: boolean;
  /** `/approve` from an owner on the pending human gate. */
  readonly humanApproval?: boolean;
  /** `/revise` feedback from an owner. */
  readonly feedback?: boolean;
  /** Escalate at this human gate. */
  readonly gate?: GateId;
  /** Why the spine pauses the job, when it is not a human gate. */
  readonly cause?: PauseCause;
  /** The agent file behind an `invalid-output` pause. */
  readonly file?: string;
  /** `/retry` asked to resume at the stage where the job paused. */
  readonly resume?: boolean;
  /** HEAD of the job worktree, read by the caller. */
  readonly headSha?: string;
  readonly reason?: string;
  readonly rejectReason?: string;
}

export interface AdvanceContext {
  readonly maxRounds: number;
  readonly maxUsdPerJob: number;
  readonly mergeMode: "auto" | "manual";
  /** ISO timestamp, injected so `advance` stays pure. */
  readonly now: string;
}

const TERMINAL: ReadonlySet<Stage> = new Set<Stage>(["merged", "rejected"]);

/** Moves other than the two universal ones (`needs-human`, `merged`). */
const TRANSITIONS: Readonly<Record<Stage, readonly Stage[]>> = {
  intake: ["spec", "needs-info", "rejected"],
  "needs-info": ["intake", "rejected"],
  spec: ["design", "build"],
  design: ["build"],
  build: ["gate"],
  gate: ["review", "build"],
  review: ["approve", "build"],
  approve: ["merging"],
  merging: [],
  "needs-human": ["intake", "spec", "design", "build", "gate", "review", "approve", "merging", "rejected"],
  merged: [],
  rejected: [],
};

/** The stage at which each human gate is checked. */
const GATE_STAGE: Readonly<Record<GateId, Stage>> = { g1: "spec", g2: "design", g3: "approve" };

/** Stages that act on gated code: a resume there needs HEAD to be the gated commit. */
const PAST_GATE: ReadonlySet<Stage> = new Set<Stage>(["review", "approve", "merging"]);

/** Stages before any code exists: feedback after a pause there goes back to them, never to build. */
const PRE_BUILD: ReadonlySet<Stage> = new Set<Stage>(["intake", "spec", "design"]);

/** Stages that are always reachable, regardless of budget. */
const BUDGET_EXEMPT: ReadonlySet<Stage> = new Set<Stage>(["needs-human", "merged", "rejected"]);

export function newJob(input: { id: string; issue: number; kind: Kind; now: string }): Job {
  return {
    id: input.id,
    issue: input.issue,
    kind: input.kind,
    stage: "intake",
    round: 0,
    approvals: {},
    pendingGate: null,
    costUsd: 0,
    createdAt: input.now,
    updatedAt: input.now,
    history: [],
  };
}

function refuse(message: string): never {
  throw new Refused(message);
}

function requireRouting(job: Job): RouteDecision {
  return job.routing ?? refuse(`${job.id} has no routing decision; run \`okala job route\` first`);
}

type Patch = Partial<Pick<Job, "round" | "routing" | "approvals" | "pendingGate" | "pause" | "gatedSha">> & {
  readonly reason?: string;
  /** Optional fields to remove from the job. */
  readonly drop?: readonly ("pause" | "gatedSha")[];
};

function short(sha: string | undefined): string {
  return sha?.slice(0, 7) ?? "unknown";
}

function checkEscalation(job: Job, evidence: Evidence): Patch {
  if (evidence.gate !== undefined) {
    const gate = evidence.gate;
    if (GATE_STAGE[gate] !== job.stage) {
      refuse(`gate ${gate} is checked at ${GATE_STAGE[gate]}, not at ${job.stage}`);
    }
    if (gate === "g1" && evidence.specWritten !== true) refuse("G1 needs the spec to be written first");
    if (gate === "g2" && evidence.designWritten !== true) refuse("G2 needs the design to be written first");
    return { pendingGate: gate, reason: evidence.reason ?? `waiting on ${gate.toUpperCase()}` };
  }
  const reason = evidence.reason?.trim();
  if (reason === undefined || reason === "") refuse("escalating to needs-human needs a reason or a gate");
  if (evidence.cause === undefined || job.stage === "needs-human") return { pendingGate: null, reason };
  const pause: Pause = evidence.file === undefined
    ? { at: job.stage, cause: evidence.cause }
    : { at: job.stage, cause: evidence.cause, file: evidence.file };
  return { pendingGate: null, pause, reason };
}

/** The stage a `needs-human` job paused at: its recorded pause, else its last move into needs-human. */
export function pausedAt(job: Job): Stage | undefined {
  if (job.stage !== "needs-human") return undefined;
  if (job.pause !== undefined) return job.pause.at;
  return [...job.history].reverse().find((t) => t.to === "needs-human" && t.from !== "needs-human")?.from;
}

/** Where `/revise` sends a waiting job: its gate's stage, the stage it paused at before build, else build. */
export function reviseTarget(job: Job): Stage {
  if (job.pendingGate === "g1") return "spec";
  if (job.pendingGate === "g2") return "design";
  const at = pausedAt(job);
  return at !== undefined && PRE_BUILD.has(at) ? at : "build";
}

export type RetryPlan =
  | { readonly kind: "resume"; readonly to: Stage }
  | { readonly kind: "rebuild"; readonly to: Stage; readonly why: string };

/**
 * What `/retry` does for a job paused outside a human gate (decision 021):
 * resume at the stage where it stopped when the cause says nothing about the
 * code and, past the gate, HEAD is still the gated commit; otherwise restart
 * like `/revise` (a new build round, or the planning stage it paused at).
 */
export function retryPlan(job: Job, headSha?: string): RetryPlan {
  if (job.stage !== "needs-human" || job.pendingGate !== null) refuse("nothing failed; use /approve or /revise at a gate");
  const pause = job.pause;
  if (pause !== undefined && RESUMABLE_CAUSES.has(pause.cause)) {
    if (!PAST_GATE.has(pause.at) || (job.gatedSha !== undefined && headSha === job.gatedSha)) {
      return { kind: "resume", to: pause.at };
    }
    return { kind: "rebuild", to: "build", why: "HEAD moved since the gate passed" };
  }
  const why = pause === undefined ? "no recorded pause" : `${pause.cause} is a verdict on the code`;
  return { kind: "rebuild", to: reviseTarget(job), why };
}

function checkResume(job: Job, to: Stage, evidence: Evidence): Patch {
  if (job.pendingGate !== null) refuse(`${job.id} waits at ${job.pendingGate.toUpperCase()}; use /approve or /revise`);
  const pause = job.pause ?? refuse(`${job.id} has no recorded pause to resume`);
  if (!RESUMABLE_CAUSES.has(pause.cause)) refuse(`${pause.cause} is a verdict on the code; it cannot resume in place`);
  if (to !== pause.at) refuse(`${job.id} paused at ${pause.at}; it resumes only there`);
  if (PAST_GATE.has(to) && (job.gatedSha === undefined || evidence.headSha !== job.gatedSha)) {
    refuse(`HEAD ${short(evidence.headSha)} is not the commit the gate passed (${short(job.gatedSha)})`);
  }
  return { pendingGate: null, reason: evidence.reason ?? `resumed at ${to}` };
}

function firstRound(job: Job): number {
  return job.round === 0 ? 1 : job.round;
}

function nextRound(job: Job, ctx: AdvanceContext): number {
  if (job.round >= ctx.maxRounds) {
    refuse(`${job.id} used all ${ctx.maxRounds} rounds (max_rounds); escalate to needs-human`);
  }
  return job.round + 1;
}

function checkFromNeedsHuman(job: Job, to: Stage, evidence: Evidence): Patch {
  if (to === "rejected") {
    const reason = evidence.rejectReason?.trim();
    if (reason === undefined || reason === "") refuse("rejecting a job needs a reason");
    return { pendingGate: null, reason };
  }
  if (evidence.resume === true) return checkResume(job, to, evidence);

  const gate = job.pendingGate;
  const approved = evidence.humanApproval === true;
  const feedback = evidence.feedback === true;

  if (gate === "g1") {
    const routing = requireRouting(job);
    if (feedback) {
      if (to !== "spec") refuse("feedback at G1 goes back to spec");
      return { pendingGate: null, reason: evidence.reason ?? "revise spec" };
    }
    if (!approved) refuse("leaving G1 needs an owner's approval (/approve) or feedback (/revise)");
    const expected: Stage = routing.design === "skip" ? "build" : "design";
    if (to !== expected) refuse(`after G1 this job goes to ${expected}`);
    return {
      pendingGate: null,
      approvals: { ...job.approvals, g1: true },
      ...(expected === "build" ? { round: firstRound(job) } : {}),
      reason: "G1 approved",
    };
  }

  if (gate === "g2") {
    if (feedback) {
      if (to !== "design") refuse("feedback at G2 goes back to design");
      return { pendingGate: null, reason: evidence.reason ?? "revise design" };
    }
    if (!approved) refuse("leaving G2 needs an owner's approval (/approve) or feedback (/revise)");
    if (to !== "build") refuse("after G2 this job goes to build");
    return { pendingGate: null, approvals: { ...job.approvals, g2: true }, round: firstRound(job), reason: "G2 approved" };
  }

  // Escalated outside G1/G2 (G3, failed rounds, blocked builder…): only feedback restarts it.
  if (!feedback) refuse("this job restarts only with an owner's feedback (/revise) or /retry");
  const at = pausedAt(job);
  if (gate === null && at !== undefined && PRE_BUILD.has(at)) {
    // Paused before any code exists: going to build would skip the stages and gates after `at`.
    if (to !== at) refuse(`feedback on a job paused at ${at} goes back to ${at}`);
    return { pendingGate: null, reason: evidence.reason ?? "owner feedback" };
  }
  if (to !== "build") refuse("feedback on an escalated job goes to build");
  return { pendingGate: null, round: job.round + 1, drop: ["gatedSha"], reason: evidence.reason ?? "owner feedback" };
}

function check(job: Job, to: Stage, evidence: Evidence, ctx: AdvanceContext): Patch {
  if (to === "merged") {
    if (evidence.merged !== true) refuse("a job becomes merged only once its PR is merged on GitHub");
    return { pendingGate: null };
  }
  if (to === "needs-human") return checkEscalation(job, evidence);

  if (!TRANSITIONS[job.stage].includes(to)) refuse(`illegal move ${job.stage} → ${to}`);

  if (job.stage === "needs-human") return checkFromNeedsHuman(job, to, evidence);

  switch (job.stage) {
    case "intake": {
      if (to === "needs-info") {
        if (evidence.intakeVerdict !== "NEEDS-INFO") refuse("needs-info needs a NEEDS-INFO intake verdict");
        return {};
      }
      if (to === "rejected") {
        if (evidence.intakeVerdict !== "REJECT") refuse("rejecting at intake needs a REJECT verdict");
        return { reason: "rejected at intake" };
      }
      if (evidence.intakeVerdict !== "ACCEPT") refuse("spec needs an ACCEPT intake verdict");
      if (evidence.route === undefined) refuse("spec needs a route decision from `okala job route`");
      return { routing: evidence.route };
    }
    case "needs-info": {
      if (to === "rejected") {
        const reason = evidence.rejectReason?.trim();
        if (reason === undefined || reason === "") refuse("rejecting a job needs a reason");
        return { reason };
      }
      if (evidence.authorReplied !== true) refuse("intake resumes only once the author replied");
      return {};
    }
    case "spec": {
      const routing = requireRouting(job);
      if (evidence.specWritten !== true) refuse("leaving spec needs the spec to be written");
      if (routing.g1 === "human" && job.approvals.g1 !== true) {
        refuse("G1 blocks this job; escalate with gate g1 and wait for /approve");
      }
      if (to === "design") {
        if (routing.design === "skip") refuse("design is skipped for this risk level; go to build");
        return {};
      }
      if (routing.design !== "skip") refuse("this job needs a design before build");
      return { round: firstRound(job) };
    }
    case "design": {
      const routing = requireRouting(job);
      if (evidence.designWritten !== true) refuse("leaving design needs the design to be written");
      if (routing.design === "human" && job.approvals.g2 !== true) {
        refuse("G2 blocks this job; escalate with gate g2 and wait for /approve");
      }
      return { round: firstRound(job) };
    }
    case "build": {
      if (evidence.buildVerdict !== "READY") refuse("gate needs the builder to report READY");
      if (evidence.prOpened !== true) refuse("gate needs a pushed branch with an open PR");
      return {};
    }
    case "gate": {
      if (to === "review") {
        if (evidence.gateVerdict !== "PASS") refuse("review needs a PASS from the gate");
        if (evidence.headSha === undefined) refuse("review needs the gated commit (headSha)");
        return { gatedSha: evidence.headSha };
      }
      if (evidence.gateVerdict !== "FAIL") refuse("back to build needs a FAIL from the gate");
      return { round: nextRound(job, ctx), drop: ["gatedSha"] };
    }
    case "review": {
      const routing = requireRouting(job);
      const verdicts = evidence.reviewVerdicts ?? {};
      const missing = Object.keys(routing.reviewers).filter((name) => verdicts[name] === undefined);
      const changes = Object.entries(verdicts)
        .filter(([, verdict]) => verdict === "CHANGES")
        .map(([name]) => name);
      if (to === "approve") {
        if (missing.length > 0) refuse(`waiting for reviewers: ${missing.join(", ")}`);
        if (changes.length > 0) refuse(`reviewers asked for CHANGES: ${changes.join(", ")}`);
        return {};
      }
      if (changes.length === 0) refuse("back to build needs at least one CHANGES verdict");
      return { round: nextRound(job, ctx), drop: ["gatedSha"] };
    }
    case "approve": {
      if (evidence.approverVerdict !== "APPROVE") refuse("merging needs an APPROVE from the approver");
      if (evidence.guardViolations === undefined) refuse("merging needs the guard results");
      if (evidence.guardViolations.length > 0) {
        refuse(`guard violations: ${evidence.guardViolations.join(", ")}`);
      }
      if (evidence.hold === true) refuse("the PR is on hold (do-not-merge/hold)");
      if (ctx.mergeMode === "manual") refuse("merge.mode is manual; escalate at G3");
      if (job.gatedSha === undefined || evidence.headSha !== job.gatedSha) {
        refuse(`HEAD ${short(evidence.headSha)} is not the commit the gate passed (${short(job.gatedSha)})`);
      }
      return {};
    }
    case "merging":
    case "merged":
    case "rejected":
      return refuse(`illegal move ${job.stage} → ${to}`);
  }
}

/** Moves `job` to `to`, or throws `Refused` with the reason. Never mutates `job`. */
export function advance(job: Job, to: Stage, evidence: Evidence, ctx: AdvanceContext): Job {
  if (TERMINAL.has(job.stage)) refuse(`${job.id} is ${job.stage} (terminal)`);
  if (!BUDGET_EXEMPT.has(to) && job.costUsd > ctx.maxUsdPerJob) {
    refuse(`${job.id} is over budget ($${job.costUsd.toFixed(2)} > $${ctx.maxUsdPerJob}); raise budget.max_usd_per_job on the base branch to go on`);
  }

  const { reason, drop = [], ...patch } = check(job, to, evidence, ctx);
  const transition: Transition = reason === undefined
    ? { from: job.stage, to, at: ctx.now }
    : { from: job.stage, to, at: ctx.now, reason };

  const next: Job = {
    ...job,
    ...patch,
    stage: to,
    updatedAt: ctx.now,
    history: [...job.history, transition],
  };
  const leavingPause = job.stage === "needs-human" && to !== "needs-human";
  return omit(next, leavingPause ? [...drop, "pause"] : drop);
}

function omit(job: Job, keys: readonly ("pause" | "gatedSha")[]): Job {
  if (keys.length === 0) return job;
  const copy: Record<string, unknown> = { ...job };
  for (const key of keys) Reflect.deleteProperty(copy, key);
  return copy as unknown as Job;
}

/**
 * Records the commit a gate re-run passed on while merging (after syncing
 * with the base branch), so the merge only goes ahead on that commit.
 */
export function recordGate(job: Job, sha: string, now: string): Job {
  if (job.stage !== "merging") refuse(`the gate is re-recorded only while merging (${job.id} is ${job.stage})`);
  return {
    ...job,
    gatedSha: sha,
    updatedAt: now,
    history: [...job.history, { from: "merging", to: "merging", at: now, reason: `gate passed on ${short(sha)}` }],
  };
}

const REROUTABLE: ReadonlySet<Stage> = new Set<Stage>(["spec", "design"]);

/**
 * Applies `/risk` or `/kind` from an owner: replaces the routing decision.
 * Only before build, where a different risk can still change which gates
 * block; afterwards the work already done would not match the new route.
 */
export function reroute(job: Job, routing: RouteDecision, kind: Kind, now: string): Job {
  const waitingAtPlanningGate = job.stage === "needs-human" && (job.pendingGate === "g1" || job.pendingGate === "g2");
  if (!REROUTABLE.has(job.stage) && !waitingAtPlanningGate) {
    refuse(`risk and kind can change only before build and after intake (${job.id} is ${job.stage})`);
  }
  return {
    ...job,
    kind,
    routing,
    updatedAt: now,
    history: [
      ...job.history,
      { from: job.stage, to: job.stage, at: now, reason: `rerouted: risk ${routing.risk}, kind ${kind}` },
    ],
  };
}
