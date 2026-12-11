import { describe, expect, it } from "vitest";
import { advance, newJob, reroute, Refused, type AdvanceContext, type Job } from "../../src/core/state.js";
import type { RouteDecision } from "../../src/core/types.js";

const ctx: AdvanceContext = {
  maxRounds: 3,
  maxUsdPerJob: 5,
  mergeMode: "auto",
  now: "2026-12-08T00:00:00Z",
};

const SHA = "a1b2c3d4e5f6a1b2c3d4e5f6a1b2c3d4e5f6a1b2";

const lowChore: RouteDecision = { risk: "low", g1: "auto", design: "skip", reviewers: { code: "haiku" } };
const highFeature: RouteDecision = {
  risk: "high",
  g1: "human",
  design: "human",
  reviewers: { code: "sonnet", security: "opus" },
};

function job(overrides: Partial<Job> = {}): Job {
  return { ...newJob({ id: "007-add-thing", issue: 7, kind: "chore", now: ctx.now }), ...overrides };
}

function expectRefused(fn: () => unknown, reason: RegExp): void {
  expect(fn).toThrow(Refused);
  expect(fn).toThrow(reason);
}

describe("newJob", () => {
  it("starts at intake, round 0, no cost", () => {
    const j = newJob({ id: "001-x", issue: 1, kind: "bug", now: ctx.now });
    expect(j).toMatchObject({ stage: "intake", round: 0, costUsd: 0, approvals: {}, pendingGate: null });
    expect(j.history).toEqual([]);
  });
});

describe("advance: happy path of a low-risk chore", () => {
  it("goes intake → spec → build → gate → review → approve → merging → merged", () => {
    let j = job();
    j = advance(j, "spec", { intakeVerdict: "ACCEPT", route: lowChore }, ctx);
    expect(j.routing).toEqual(lowChore);
    j = advance(j, "build", { specWritten: true }, ctx);
    expect(j.round).toBe(1);
    j = advance(j, "gate", { buildVerdict: "READY", prOpened: true }, ctx);
    j = advance(j, "review", { gateVerdict: "PASS", headSha: SHA }, ctx);
    j = advance(j, "approve", { reviewVerdicts: { code: "PASS" } }, ctx);
    j = advance(j, "merging", { approverVerdict: "APPROVE", guardViolations: [], hold: false, headSha: SHA }, ctx);
    j = advance(j, "merged", { merged: true }, ctx);
    expect(j.stage).toBe("merged");
    expect(j.history.map((h) => h.to)).toEqual([
      "spec",
      "build",
      "gate",
      "review",
      "approve",
      "merging",
      "merged",
    ]);
  });
});

describe("advance: intake", () => {
  it("refuses spec without an ACCEPT verdict", () => {
    expectRefused(() => advance(job(), "spec", { intakeVerdict: "REJECT", route: lowChore }, ctx), /ACCEPT/);
  });
  it("refuses spec without a routing decision", () => {
    expectRefused(() => advance(job(), "spec", { intakeVerdict: "ACCEPT" }, ctx), /route/);
  });
  it("parks on NEEDS-INFO and resumes only once the author replied", () => {
    const parked = advance(job(), "needs-info", { intakeVerdict: "NEEDS-INFO" }, ctx);
    expectRefused(() => advance(parked, "intake", {}, ctx), /author/);
    expect(advance(parked, "intake", { authorReplied: true }, ctx).stage).toBe("intake");
  });
  it("rejects only on a REJECT verdict", () => {
    expectRefused(() => advance(job(), "rejected", {}, ctx), /REJECT/);
    expect(advance(job(), "rejected", { intakeVerdict: "REJECT" }, ctx).stage).toBe("rejected");
  });
});

describe("advance: G1 and G2 human gates", () => {
  const atSpec = (): Job => advance(job({ kind: "feature" }), "spec", { intakeVerdict: "ACCEPT", route: highFeature }, ctx);

  it("refuses to leave spec past a blocking G1", () => {
    expectRefused(() => advance(atSpec(), "design", { specWritten: true }, ctx), /G1/);
  });

  it("escalates at G1, then /approve moves on to design", () => {
    const waiting = advance(atSpec(), "needs-human", { specWritten: true, gate: "g1" }, ctx);
    expect(waiting.pendingGate).toBe("g1");
    expectRefused(() => advance(waiting, "design", {}, ctx), /approval/);
    const approved = advance(waiting, "design", { humanApproval: true }, ctx);
    expect(approved.stage).toBe("design");
    expect(approved.approvals.g1).toBe(true);
    expect(approved.pendingGate).toBeNull();
  });

  it("refuses to escalate at G1 before the spec exists", () => {
    expectRefused(() => advance(atSpec(), "needs-human", { gate: "g1" }, ctx), /spec/);
  });

  it("refuses an approval aimed at the wrong next stage", () => {
    const waiting = advance(atSpec(), "needs-human", { specWritten: true, gate: "g1" }, ctx);
    expectRefused(() => advance(waiting, "build", { humanApproval: true }, ctx), /design/);
  });

  it("blocks G2 after design on high risk, then /approve starts round 1", () => {
    const atDesign = advance(advance(atSpec(), "needs-human", { specWritten: true, gate: "g1" }, ctx), "design", { humanApproval: true }, ctx);
    expectRefused(() => advance(atDesign, "build", { designWritten: true }, ctx), /G2/);
    const waiting = advance(atDesign, "needs-human", { designWritten: true, gate: "g2" }, ctx);
    const building = advance(waiting, "build", { humanApproval: true }, ctx);
    expect(building.round).toBe(1);
    expect(building.approvals.g2).toBe(true);
  });

  it("goes straight from spec to build when design is skipped and refuses design", () => {
    const j = advance(job(), "spec", { intakeVerdict: "ACCEPT", route: lowChore }, ctx);
    expectRefused(() => advance(j, "design", { specWritten: true }, ctx), /skip/);
  });

  it("refuses to skip design when it is required", () => {
    const route: RouteDecision = { ...lowChore, design: "auto" };
    const j = advance(job(), "spec", { intakeVerdict: "ACCEPT", route }, ctx);
    expectRefused(() => advance(j, "build", { specWritten: true }, ctx), /design/);
    expect(advance(j, "design", { specWritten: true }, ctx).stage).toBe("design");
  });
});

describe("advance: rounds", () => {
  const building = (): Job => {
    const j = advance(job(), "spec", { intakeVerdict: "ACCEPT", route: lowChore }, ctx);
    return advance(j, "build", { specWritten: true }, ctx);
  };

  it("refuses gate when the builder is not READY or nothing was pushed", () => {
    expectRefused(() => advance(building(), "gate", { buildVerdict: "READY", prOpened: false }, ctx), /PR/);
    expectRefused(() => advance(building(), "gate", { buildVerdict: "BLOCKED", prOpened: true }, ctx), /READY/);
  });

  it("sends a failing gate back to build with a new round, until max_rounds", () => {
    let j = advance(building(), "gate", { buildVerdict: "READY", prOpened: true }, ctx);
    j = advance(j, "build", { gateVerdict: "FAIL" }, ctx);
    expect(j.round).toBe(2);
    j = advance(j, "gate", { buildVerdict: "READY", prOpened: true }, ctx);
    j = advance(j, "build", { gateVerdict: "FAIL" }, ctx);
    expect(j.round).toBe(3);
    j = advance(j, "gate", { buildVerdict: "READY", prOpened: true }, ctx);
    expectRefused(() => advance(j, "build", { gateVerdict: "FAIL" }, ctx), /max_rounds/);
    expect(advance(j, "needs-human", { reason: "gate failed 3 rounds" }, ctx).stage).toBe("needs-human");
  });

  it("refuses review on a failing gate", () => {
    const j = advance(building(), "gate", { buildVerdict: "READY", prOpened: true }, ctx);
    expectRefused(() => advance(j, "review", { gateVerdict: "FAIL" }, ctx), /PASS/);
  });

  it("waits for every routed reviewer before approving", () => {
    let j = advance(building(), "gate", { buildVerdict: "READY", prOpened: true }, ctx);
    j = advance(j, "review", { gateVerdict: "PASS", headSha: SHA }, ctx);
    expectRefused(() => advance(j, "approve", { reviewVerdicts: {} }, ctx), /code/);
  });

  it("sends CHANGES back to build and refuses approve", () => {
    let j = advance(building(), "gate", { buildVerdict: "READY", prOpened: true }, ctx);
    j = advance(j, "review", { gateVerdict: "PASS", headSha: SHA }, ctx);
    expectRefused(() => advance(j, "approve", { reviewVerdicts: { code: "CHANGES" } }, ctx), /CHANGES/);
    expectRefused(() => advance(j, "build", { reviewVerdicts: { code: "PASS" } }, ctx), /CHANGES/);
    expect(advance(j, "build", { reviewVerdicts: { code: "CHANGES" } }, ctx).round).toBe(2);
  });
});

describe("advance: G3", () => {
  const approving = (): Job => {
    let j = advance(job(), "spec", { intakeVerdict: "ACCEPT", route: lowChore }, ctx);
    j = advance(j, "build", { specWritten: true }, ctx);
    j = advance(j, "gate", { buildVerdict: "READY", prOpened: true }, ctx);
    j = advance(j, "review", { gateVerdict: "PASS", headSha: SHA }, ctx);
    return advance(j, "approve", { reviewVerdicts: { code: "PASS" } }, ctx);
  };

  it("refuses to merge on ESCALATE, a guard, a hold or manual mode", () => {
    expectRefused(() => advance(approving(), "merging", { approverVerdict: "ESCALATE", guardViolations: [], hold: false }, ctx), /APPROVE/);
    expectRefused(() => advance(approving(), "merging", { approverVerdict: "APPROVE", guardViolations: ["CLAUDE.md"], hold: false, headSha: SHA }, ctx), /guard/);
    expectRefused(() => advance(approving(), "merging", { approverVerdict: "APPROVE", guardViolations: [], hold: true, headSha: SHA }, ctx), /hold/);
    expectRefused(
      () => advance(approving(), "merging", { approverVerdict: "APPROVE", guardViolations: [], hold: false, headSha: SHA }, { ...ctx, mergeMode: "manual" }),
      /manual/,
    );
  });

  it("refuses to merge when guard results are missing", () => {
    expectRefused(() => advance(approving(), "merging", { approverVerdict: "APPROVE", hold: false, headSha: SHA }, ctx), /guard/);
  });

  it("escalates at G3 and a manual merge on GitHub finishes the job", () => {
    const waiting = advance(approving(), "needs-human", { gate: "g3" }, ctx);
    expect(waiting.pendingGate).toBe("g3");
    expect(advance(waiting, "merged", { merged: true }, ctx).stage).toBe("merged");
  });

  it("refuses an escalation at a gate that does not belong to the current stage", () => {
    expectRefused(() => advance(approving(), "needs-human", { gate: "g1" }, ctx), /g1/);
  });
});

describe("advance: cross-cutting rules", () => {
  it("never moves a terminal job", () => {
    const merged = job({ stage: "merged" });
    expectRefused(() => advance(merged, "build", {}, ctx), /terminal/);
  });

  it("refuses transitions not in the table", () => {
    expectRefused(() => advance(job(), "review", {}, ctx), /intake → review/);
  });

  it("accepts a manual merge from any non-terminal stage", () => {
    expect(advance(job({ stage: "review" }), "merged", { merged: true }, ctx).stage).toBe("merged");
    expectRefused(() => advance(job({ stage: "review" }), "merged", {}, ctx), /merged/);
  });

  it("forces needs-human once the job is over budget", () => {
    const expensive = job({ stage: "spec", costUsd: 6, routing: lowChore });
    expectRefused(() => advance(expensive, "build", { specWritten: true }, ctx), /budget/);
    expect(advance(expensive, "needs-human", { reason: "budget" }, ctx).stage).toBe("needs-human");
  });

  it("requires a reason or a gate to escalate", () => {
    expectRefused(() => advance(job({ stage: "build" }), "needs-human", {}, ctx), /reason/);
  });

  it("lets human feedback start a new build round even past max_rounds", () => {
    const stuck = job({ stage: "needs-human", round: 3, routing: lowChore, pendingGate: null });
    expectRefused(() => advance(stuck, "build", {}, ctx), /feedback/);
    expect(advance(stuck, "build", { feedback: true }, ctx).round).toBe(4);
  });

  it("rejects a waiting job only with a reason", () => {
    const waiting = job({ stage: "needs-human", routing: lowChore });
    expectRefused(() => advance(waiting, "rejected", {}, ctx), /reason/);
    expect(advance(waiting, "rejected", { rejectReason: "out of scope" }, ctx).stage).toBe("rejected");
  });

  it("does not mutate the input job", () => {
    const before = job();
    const snapshot = structuredClone(before);
    advance(before, "spec", { intakeVerdict: "ACCEPT", route: lowChore }, ctx);
    expect(before).toEqual(snapshot);
  });

  it("records who moved what, when and why", () => {
    const j = advance(job({ stage: "build", routing: lowChore }), "needs-human", { reason: "blocked on API key" }, ctx);
    expect(j.history.at(-1)).toEqual({ from: "build", to: "needs-human", at: ctx.now, reason: "blocked on API key" });
  });
});

describe("advance: revisions at human gates", () => {
  const atG1 = (): Job =>
    advance(
      advance(job({ kind: "feature" }), "spec", { intakeVerdict: "ACCEPT", route: highFeature }, ctx),
      "needs-human",
      { specWritten: true, gate: "g1" },
      ctx,
    );

  it("sends /revise at G1 back to spec only", () => {
    expectRefused(() => advance(atG1(), "build", { feedback: true }, ctx), /spec/);
    const back = advance(atG1(), "spec", { feedback: true }, ctx);
    expect(back.stage).toBe("spec");
    expect(back.pendingGate).toBeNull();
    expect(back.approvals.g1).toBeUndefined();
  });

  it("sends /revise at G2 back to design only", () => {
    const atDesign = advance(atG1(), "design", { humanApproval: true }, ctx);
    const atG2 = advance(atDesign, "needs-human", { designWritten: true, gate: "g2" }, ctx);
    expectRefused(() => advance(atG2, "build", { feedback: true }, ctx), /design/);
    expectRefused(() => advance(atG2, "design", {}, ctx), /G2/);
    expect(advance(atG2, "design", { feedback: true }, ctx).stage).toBe("design");
  });

  it("refuses G2 escalation before the design exists", () => {
    const atDesign = advance(atG1(), "design", { humanApproval: true }, ctx);
    expectRefused(() => advance(atDesign, "needs-human", { gate: "g2" }, ctx), /design/);
  });

  it("sends an approved G1 straight to build when design is skipped", () => {
    const route: RouteDecision = { ...highFeature, design: "skip" };
    const j = advance(job({ kind: "feature" }), "spec", { intakeVerdict: "ACCEPT", route }, ctx);
    const waiting = advance(j, "needs-human", { specWritten: true, gate: "g1" }, ctx);
    const building = advance(waiting, "build", { humanApproval: true }, ctx);
    expect(building.round).toBe(1);
  });

  it("refuses feedback on an escalated job aimed anywhere but build", () => {
    const stuck = job({ stage: "needs-human", round: 2, routing: lowChore });
    expectRefused(() => advance(stuck, "spec", { feedback: true }, ctx), /build/);
  });
});

describe("advance: needs-info", () => {
  it("rejects a parked job only with a reason", () => {
    const parked = advance(job(), "needs-info", { intakeVerdict: "NEEDS-INFO" }, ctx);
    expectRefused(() => advance(parked, "rejected", {}, ctx), /reason/);
    expect(advance(parked, "rejected", { rejectReason: "no answer" }, ctx).stage).toBe("rejected");
  });

  it("refuses needs-info without a NEEDS-INFO verdict", () => {
    expectRefused(() => advance(job(), "needs-info", { intakeVerdict: "ACCEPT" }, ctx), /NEEDS-INFO/);
  });

  it("omits the reason from history when none applies", () => {
    const parked = advance(job(), "needs-info", { intakeVerdict: "NEEDS-INFO" }, ctx);
    expect(parked.history.at(-1)).toEqual({ from: "intake", to: "needs-info", at: ctx.now });
  });
});

describe("advance: missing routing", () => {
  it("refuses to leave spec without a routing decision", () => {
    expectRefused(() => advance(job({ stage: "spec" }), "build", { specWritten: true }, ctx), /route/);
  });

  it("refuses design/build without the written artifact", () => {
    const route: RouteDecision = { ...lowChore, design: "auto" };
    expectRefused(() => advance(job({ stage: "spec", routing: route }), "design", {}, ctx), /spec/);
    expectRefused(() => advance(job({ stage: "design", routing: route }), "build", {}, ctx), /design/);
  });

  it("refuses a gate→build move on a passing gate", () => {
    expectRefused(() => advance(job({ stage: "gate", round: 1 }), "build", { gateVerdict: "PASS" }, ctx), /FAIL/);
  });
});

describe("reroute", () => {
  it("replaces routing and kind before build, and records why", () => {
    const j = reroute(job({ stage: "spec", routing: highFeature, kind: "feature" }), lowChore, "chore", ctx.now);
    expect(j.routing).toEqual(lowChore);
    expect(j.kind).toBe("chore");
    expect(j.stage).toBe("spec");
    expect(j.history.at(-1)).toEqual({ from: "spec", to: "spec", at: ctx.now, reason: "rerouted: risk low, kind chore" });
  });

  it("lets an owner lower the risk while a job waits at G1 or G2", () => {
    const waiting = job({ stage: "needs-human", pendingGate: "g1", routing: highFeature });
    expect(reroute(waiting, lowChore, "chore", ctx.now).routing).toEqual(lowChore);
  });

  it("refuses once the build started, or at intake before any routing", () => {
    expectRefused(() => reroute(job({ stage: "build", routing: lowChore }), highFeature, "feature", ctx.now), /before build/);
    expectRefused(() => reroute(job({ stage: "needs-human", pendingGate: "g3", routing: lowChore }), highFeature, "feature", ctx.now), /before build/);
    expectRefused(() => reroute(job({ stage: "intake" }), lowChore, "chore", ctx.now), /before build/);
  });
});

describe("rejecting an unrouted job", () => {
  it("lets a job escalated at intake be rejected without a routing decision", () => {
    const waiting = advance(job({ stage: "intake" }), "needs-human", { reason: "issue closed" }, ctx);
    expect(advance(waiting, "rejected", { rejectReason: "issue closed" }, ctx).stage).toBe("rejected");
  });
});
