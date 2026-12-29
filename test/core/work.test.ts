import { describe, expect, it } from "vitest";
import { newJob } from "../../src/core/state.js";
import type { Job } from "../../src/core/state.js";
import type { Stage } from "../../src/core/types.js";
import { planWork as plan, runsFor, stepsOf, type Work } from "../../src/core/work.js";

const job = (issue: number, stage: Stage, round = 0): Job => ({ ...newJob({ id: `issue-${String(issue)}`, issue, kind: "feature", now: "2026-12-26T00:00:00Z" }), stage, round });

const planWork = (input: Omit<Parameters<typeof plan>[0], "largeModel" | "maxUsdPerJob">): Work => plan({ ...input, largeModel: "opus", maxUsdPerJob: 20 });

describe("runsFor", () => {
  it("names the agent, its model and its file at every stage an agent works", () => {
    const run = (stage: Stage, round = 0): unknown => runsFor(job(1, stage, round), "opus");
    expect(run("intake")).toEqual([{ agent: "intake", model: "opus", file: "intake.md" }]);
    expect(run("spec")).toEqual([{ agent: "spec-writer", model: "opus", file: "spec.md" }]);
    expect(run("design")).toEqual([{ agent: "architect", model: "opus", file: "design.md" }]);
    expect(run("build", 2)).toEqual([{ agent: "builder", model: "opus", file: "round-2/build.md" }]);
    expect(run("approve", 1)).toEqual([{ agent: "approver", model: "opus", file: "round-1/approve.md" }]);
    for (const stage of ["gate", "merging", "needs-human", "needs-info", "merged", "rejected"] as const) expect(run(stage, 1)).toEqual([]);
  });

  it("asks every routed reviewer, each on its own model", () => {
    const routed: Job = { ...job(1, "review", 1), routing: { risk: "low", g1: "auto", design: "skip", reviewers: { code: "haiku", security: "opus" } } };
    expect(runsFor(routed, "opus")).toEqual([
      { agent: "reviewer-code", model: "haiku", file: "round-1/review-code.md" },
      { agent: "reviewer-security", model: "opus", file: "round-1/review-security.md" },
    ]);
  });
});

describe("planWork", () => {
  it("sorts jobs by who can move them", () => {
    const jobs = [job(1, "gate", 1), job(2, "merging", 1), job(3, "review", 2), job(4, "needs-human"), job(5, "needs-info"), job(6, "merged"), job(7, "rejected")];
    expect(planWork({ jobs, newIssues: [], concurrency: 1 })).toEqual({
      gate: ["issue-1"], merge: ["issue-2"], agents: [{ id: "issue-3", stage: "review", round: 2, runs: [], leftUsd: 20 }], start: [],
    });
  });

  it("starts new issues only where a slot is free; a paused job holds none", () => {
    const start = (jobs: Job[], concurrency: number): readonly number[] => planWork({ jobs, newIssues: [9, 8, 10], concurrency }).start;
    expect(start([], 1)).toEqual([8]);
    expect(start([job(1, "needs-human")], 2)).toEqual([8, 9]);
    expect(start([job(1, "merging")], 1)).toEqual([]);
  });

  it("tells what each job may still spend, never less than nothing", () => {
    const left = (costUsd: number): number | undefined => planWork({ jobs: [{ ...job(1, "spec"), costUsd }], newIssues: [], concurrency: 1 }).agents[0]?.leftUsd;
    expect(left(12.5)).toBe(7.5);
    expect(left(25)).toBe(0);
  });
});

describe("stepsOf", () => {
  const steps = (jobs: Job[], newIssues: number[] = []): string[] => stepsOf(planWork({ jobs, newIssues, concurrency: 9 })).map(({ key, does }) => `${does.type}: ${key}`);

  it("finishes jobs before it starts others", () => {
    expect(steps([job(1, "spec"), job(2, "gate", 1), job(3, "merging", 1), job(4, "review", 2)], [9])).toEqual([
      "merge: issue-3 merging", "gate: issue-2 gate", "agents: issue-1 spec 0", "agents: issue-4 review 2", "start: new 9",
    ]);
  });

  it("gives a job another key as soon as it moves", () => {
    expect(steps([job(1, "build", 1)])).toEqual(steps([job(1, "build", 1)]));
    expect(steps([job(1, "build", 1)])).not.toEqual(steps([job(1, "build", 2)]));
    expect(steps([job(1, "build", 1)])).not.toEqual(steps([job(1, "review", 1)]));
  });
});
