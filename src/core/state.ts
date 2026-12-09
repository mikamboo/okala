/**
 * The okala state machine: the only code allowed to change a job's stage.
 *
 * `advance` is pure. It takes a job, a target stage and the evidence that
 * justifies the move, and returns the next job or throws `Refused` with the
 * reason. Side effects (labels, comments, merges) belong to the callers that
 * persist the returned job, never to this module.
 */
import { Refused } from "./errors.js";
import type { GateId, Kind, RouteDecision, Stage } from "./types.js";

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
  "needs-human": ["spec", "design", "build", "rejected"],
  merged: [],
  rejected: [],
};

/** The stage at which each human gate is checked. */
const GATE_STAGE: Readonly<Record<GateId, Stage>> = { g1: "spec", g2: "design", g3: "approve" };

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

type Patch = Partial<Pick<Job, "round" | "routing" | "approvals" | "pendingGate">> & {
  readonly reason?: string;
};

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
  return { pendingGate: null, reason };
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

  const routing = requireRouting(job);
  const gate = job.pendingGate;
  const approved = evidence.humanApproval === true;
  const feedback = evidence.feedback === true;

  if (gate === "g1") {
    if (feedback) {
      if (to !== "spec") refuse("feedback at G1 goes back to spec");
      return { pendingGate: null, reason: "revise spec" };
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
      return { pendingGate: null, reason: "revise design" };
    }
    if (!approved) refuse("leaving G2 needs an owner's approval (/approve) or feedback (/revise)");
    if (to !== "build") refuse("after G2 this job goes to build");
    return { pendingGate: null, approvals: { ...job.approvals, g2: true }, round: firstRound(job), reason: "G2 approved" };
  }

  // Escalated outside G1/G2 (G3, failed rounds, blocked builder…): only feedback restarts it.
  if (!feedback) refuse("this job restarts only with an owner's feedback (/revise)");
  if (to !== "build") refuse("feedback on an escalated job goes to build");
  return { pendingGate: null, round: job.round + 1, reason: "owner feedback" };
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
        return {};
      }
      if (evidence.gateVerdict !== "FAIL") refuse("back to build needs a FAIL from the gate");
      return { round: nextRound(job, ctx) };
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
      return { round: nextRound(job, ctx) };
    }
    case "approve": {
      if (evidence.approverVerdict !== "APPROVE") refuse("merging needs an APPROVE from the approver");
      if (evidence.guardViolations === undefined) refuse("merging needs the guard results");
      if (evidence.guardViolations.length > 0) {
        refuse(`guard violations: ${evidence.guardViolations.join(", ")}`);
      }
      if (evidence.hold === true) refuse("the PR is on hold (do-not-merge/hold)");
      if (ctx.mergeMode === "manual") refuse("merge.mode is manual; escalate at G3");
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
    refuse(`${job.id} is over budget ($${job.costUsd.toFixed(2)} > $${ctx.maxUsdPerJob}); escalate`);
  }

  const { reason, ...patch } = check(job, to, evidence, ctx);
  const transition: Transition = reason === undefined
    ? { from: job.stage, to, at: ctx.now }
    : { from: job.stage, to, at: ctx.now, reason };

  return {
    ...job,
    ...patch,
    stage: to,
    updatedAt: ctx.now,
    history: [...job.history, transition],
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
