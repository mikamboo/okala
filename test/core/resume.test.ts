/**
 * Decision 021: a paused job resumes at the step where it stopped when the
 * pause says nothing about the code, and goes back to build otherwise.
 */
import { describe, expect, it } from "vitest";
import {
  advance,
  newJob,
  pausedAt,
  recordGate,
  retryPlan,
  reviseTarget,
  Refused,
  type AdvanceContext,
  type Job,
} from "../../src/core/state.js";
import { PAUSE_CAUSES, RESUMABLE_CAUSES, type PauseCause, type RouteDecision, type Stage } from "../../src/core/types.js";

const ctx: AdvanceContext = { maxRounds: 3, maxUsdPerJob: 5, mergeMode: "auto", now: "2026-12-10T00:00:00Z" };
const SHA = "1111111111111111111111111111111111111111";
const OTHER = "2222222222222222222222222222222222222222";

const lowChore: RouteDecision = { risk: "low", g1: "auto", design: "skip", reviewers: { code: "haiku" } };
const highFeature: RouteDecision = { risk: "high", g1: "human", design: "human", reviewers: { code: "sonnet" } };

function expectRefused(fn: () => unknown, reason: RegExp): void {
  expect(fn).toThrow(Refused);
  expect(fn).toThrow(reason);
}

function at(stage: Stage, overrides: Partial<Job> = {}): Job {
  return { ...newJob({ id: "issue-1", issue: 1, kind: "chore", now: ctx.now }), routing: lowChore, round: 1, stage, ...overrides };
}

/** A job at `stage` before routing (intake). */
function unrouted(stage: Stage): Job {
  const routed: Record<string, unknown> = { ...at(stage, { round: 0 }) };
  Reflect.deleteProperty(routed, "routing");
  return routed as unknown as Job;
}

/** A job at `stage`, paused for `cause`. */
function paused(stage: Stage, cause: PauseCause, overrides: Partial<Job> = {}, file?: string): Job {
  return advance(at(stage, overrides), "needs-human", { reason: `paused: ${cause}`, cause, ...(file === undefined ? {} : { file }) }, ctx);
}

describe("pause causes", () => {
  it("splits every cause into resumable or not", () => {
    expect([...RESUMABLE_CAUSES].sort()).toEqual(["budget", "invalid-output", "merge-ci", "merge-hold", "merge-no-pr", "merge-refused", "no-diff"]);
    expect(PAUSE_CAUSES.filter((c) => !RESUMABLE_CAUSES.has(c)).sort()).toEqual(["base-conflict", "builder-blocked", "head-moved", "max-rounds", "sync-checks-failed"]);
  });
});

describe("escalating with a cause", () => {
  it("records where and why the job paused", () => {
    const j = paused("review", "invalid-output", { gatedSha: SHA }, "round-1/review-code.md");
    expect(j.pause).toEqual({ at: "review", cause: "invalid-output", file: "round-1/review-code.md" });
    expect(j.pendingGate).toBeNull();
  });

  it("records no pause at a human gate", () => {
    const j = advance(at("spec", { routing: highFeature }), "needs-human", { specWritten: true, gate: "g1" }, ctx);
    expect(j.pause).toBeUndefined();
  });

  it("clears the pause once the job leaves needs-human", () => {
    const j = advance(paused("build", "builder-blocked"), "build", { feedback: true }, ctx);
    expect(j.pause).toBeUndefined();
    expect("pause" in j).toBe(false);
  });
});

describe("pausedAt", () => {
  it("reads the recorded pause, else the last move into needs-human", () => {
    expect(pausedAt(paused("approve", "invalid-output"))).toBe("approve");
    const legacy = advance(at("spec"), "needs-human", { reason: "invalid agent output: missing verdict" }, ctx);
    expect(legacy.pause).toBeUndefined();
    expect(pausedAt(legacy)).toBe("spec");
    expect(pausedAt(at("needs-human"))).toBeUndefined();
  });
});

describe("resuming in place", () => {
  it("resumes review in the same round when only a reviewer file was invalid (the M2 case)", () => {
    const j = paused("review", "invalid-output", { round: 1, gatedSha: SHA }, "round-1/review-code.md");
    const resumed = advance(j, "review", { resume: true, headSha: SHA }, ctx);
    expect(resumed).toMatchObject({ stage: "review", round: 1, pendingGate: null, gatedSha: SHA });
    expect(resumed.history.at(-1)?.reason).toMatch(/resumed at review/);
  });

  it("resumes intake without a routing decision (no more dead end)", () => {
    const j = advance(unrouted("intake"), "needs-human", { reason: "invalid", cause: "invalid-output", file: "intake.md" }, ctx);
    expect(advance(j, "intake", { resume: true }, ctx).stage).toBe("intake");
  });

  it("resumes build in the same round after an empty build", () => {
    const j = paused("build", "no-diff", { round: 2 });
    expect(advance(j, "build", { resume: true }, ctx).round).toBe(2);
  });

  it("resumes merging after a hold, failed CI or a refused merge", () => {
    for (const cause of ["merge-hold", "merge-ci", "merge-refused", "merge-no-pr"] as const) {
      const j = paused("merging", cause, { gatedSha: SHA });
      expect(advance(j, "merging", { resume: true, headSha: SHA }, ctx).stage).toBe("merging");
    }
  });

  it("resumes only at the stage where the job paused", () => {
    const j = paused("spec", "invalid-output", { routing: highFeature, round: 0 });
    expectRefused(() => advance(j, "build", { resume: true }, ctx), /paused at spec/);
    expectRefused(() => advance(j, "design", { resume: true }, ctx), /paused at spec/);
    expect(advance(j, "spec", { resume: true }, ctx).stage).toBe("spec");
  });

  it("refuses to resume a cause that is a verdict on the code", () => {
    expectRefused(() => advance(paused("build", "builder-blocked"), "build", { resume: true }, ctx), /builder-blocked.*cannot resume/);
    expectRefused(() => advance(paused("gate", "max-rounds", { round: 3 }), "gate", { resume: true }, ctx), /cannot resume/);
  });

  it("refuses to resume past the gate on a commit the gate did not pass", () => {
    const j = paused("approve", "invalid-output", { gatedSha: SHA });
    expectRefused(() => advance(j, "approve", { resume: true, headSha: OTHER }, ctx), /HEAD .* not the commit the gate passed/);
    expectRefused(() => advance(j, "approve", { resume: true }, ctx), /HEAD/);
    const ungated = paused("review", "invalid-output");
    expectRefused(() => advance(ungated, "review", { resume: true, headSha: SHA }, ctx), /HEAD/);
  });

  it("refuses to resume a job that has no recorded pause", () => {
    expectRefused(() => advance(at("needs-human"), "build", { resume: true }, ctx), /no recorded pause/);
  });

  it("refuses to resume a job waiting at a human gate", () => {
    const j = advance(at("spec", { routing: highFeature }), "needs-human", { specWritten: true, gate: "g1" }, ctx);
    expectRefused(() => advance(j, "spec", { resume: true }, ctx), /G1/);
  });
});

describe("feedback after a pause before build (G1/G2 bypass fix)", () => {
  it("sends an invalid spec back to spec, never to build", () => {
    const j = paused("spec", "invalid-output", { routing: highFeature, round: 0 }, "spec.md");
    expectRefused(() => advance(j, "build", { feedback: true }, ctx), /back to spec/);
    const back = advance(j, "spec", { feedback: true }, ctx);
    expect(back).toMatchObject({ stage: "spec", round: 0, approvals: {} });
  });

  it("sends an invalid design back to design, never to build", () => {
    const j = paused("design", "invalid-output", { routing: highFeature, round: 0, approvals: { g1: true } }, "design.md");
    expectRefused(() => advance(j, "build", { feedback: true }, ctx), /back to design/);
    expect(advance(j, "design", { feedback: true }, ctx).stage).toBe("design");
  });

  it("applies to jobs paused before this change too (no recorded pause)", () => {
    const legacy = advance(at("spec", { routing: highFeature, round: 0 }), "needs-human", { reason: "invalid agent output: x" }, ctx);
    expectRefused(() => advance(legacy, "build", { feedback: true }, ctx), /back to spec/);
    const intake = advance(unrouted("intake"), "needs-human", { reason: "invalid agent output: x" }, ctx);
    expect(advance(intake, "intake", { feedback: true }, ctx).stage).toBe("intake");
  });
});

describe("rounds and the gated commit", () => {
  it("records the gated commit on a PASS and requires it", () => {
    const gating = at("gate");
    expectRefused(() => advance(gating, "review", { gateVerdict: "PASS" }, ctx), /gated commit/);
    expect(advance(gating, "review", { gateVerdict: "PASS", headSha: SHA }, ctx).gatedSha).toBe(SHA);
  });

  it("forgets the gated commit when a new round starts", () => {
    const changes = advance(at("review", { gatedSha: SHA }), "build", { reviewVerdicts: { code: "CHANGES" } }, ctx);
    expect(changes.gatedSha).toBeUndefined();
    const rebuilt = advance(paused("build", "builder-blocked", { gatedSha: SHA }), "build", { feedback: true }, ctx);
    expect(rebuilt).toMatchObject({ round: 2 });
    expect(rebuilt.gatedSha).toBeUndefined();
  });

  it("refuses merging when HEAD is not the gated commit", () => {
    const approving = at("approve", { gatedSha: SHA });
    const evidence = { approverVerdict: "APPROVE", guardViolations: [], hold: false } as const;
    expectRefused(() => advance(approving, "merging", { ...evidence, headSha: OTHER }, ctx), /not the commit the gate passed/);
    expectRefused(() => advance(at("approve"), "merging", { ...evidence, headSha: SHA }, ctx), /not the commit the gate passed/);
    expect(advance(approving, "merging", { ...evidence, headSha: SHA }, ctx).stage).toBe("merging");
  });

  it("re-records the gated commit after the merge re-ran the gate", () => {
    const merging = at("merging", { gatedSha: SHA });
    const next = recordGate(merging, OTHER, ctx.now);
    expect(next.gatedSha).toBe(OTHER);
    expect(next.history.at(-1)).toMatchObject({ from: "merging", to: "merging", reason: `gate passed on ${OTHER.slice(0, 7)}` });
    expectRefused(() => recordGate(at("review"), OTHER, ctx.now), /merging/);
  });
});

describe("retryPlan", () => {
  it("resumes in place when the cause allows and the commit is still gated", () => {
    expect(retryPlan(paused("review", "invalid-output", { gatedSha: SHA }), SHA)).toEqual({ kind: "resume", to: "review" });
    expect(retryPlan(paused("build", "no-diff"))).toEqual({ kind: "resume", to: "build" });
  });

  it("falls back to a new build round otherwise, saying why", () => {
    expect(retryPlan(paused("build", "builder-blocked"))).toEqual({ kind: "rebuild", to: "build", why: "builder-blocked is a verdict on the code" });
    expect(retryPlan(paused("review", "invalid-output", { gatedSha: SHA }), OTHER)).toEqual({ kind: "rebuild", to: "build", why: "HEAD moved since the gate passed" });
  });

  it("restarts a pre-build stage at that stage", () => {
    const legacy = advance(at("design", { round: 0 }), "needs-human", { reason: "invalid agent output: x" }, ctx);
    expect(retryPlan(legacy)).toEqual({ kind: "rebuild", to: "design", why: "no recorded pause" });
  });

  it("refuses a job that is not paused outside a gate", () => {
    expectRefused(() => retryPlan(at("review")), /nothing failed/);
    const g1 = advance(at("spec", { routing: highFeature }), "needs-human", { specWritten: true, gate: "g1" }, ctx);
    expectRefused(() => retryPlan(g1), /nothing failed/);
  });

  it("applies cleanly with advance for every resumable cause", () => {
    for (const cause of RESUMABLE_CAUSES) {
      const stage: Stage = cause.startsWith("merge-") ? "merging" : cause === "no-diff" ? "build" : "review";
      const j = paused(stage, cause, { gatedSha: SHA });
      const plan = retryPlan(j, SHA);
      expect(plan.kind).toBe("resume");
      expect(advance(j, plan.to, { resume: true, headSha: SHA }, ctx).stage).toBe(stage);
    }
  });
});

describe("reviseTarget", () => {
  it("follows the gate, then the paused stage before build, then build", () => {
    expect(reviseTarget(advance(at("spec", { routing: highFeature }), "needs-human", { specWritten: true, gate: "g1" }, ctx))).toBe("spec");
    expect(reviseTarget(paused("design", "invalid-output", { routing: highFeature }))).toBe("design");
    expect(reviseTarget(paused("review", "invalid-output"))).toBe("build");
    expect(reviseTarget(at("needs-human"))).toBe("build");
  });
});
