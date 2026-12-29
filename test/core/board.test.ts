import { describe, expect, it } from "vitest";
import { boardOf, KEPT_ENDED } from "../../src/core/board.js";
import { newJob, type Job } from "../../src/core/state.js";

const limits = { maxUsdPerJob: 5, maxUsdPerRun: 15, maxRounds: 3 };
const job = (issue: number, more: Partial<Job> = {}): Job => ({ ...newJob({ id: `issue-${String(issue)}`, issue, kind: "chore", now: "2026-12-08T10:00:00.000Z" }), ...more });
const board = (jobs: readonly Job[], queued: readonly { number: number; title: string }[] = []) =>
  boardOf({ jobs: jobs.map((one) => ({ job: one, title: "A \u001b[2Jtitle", pr: 7 })), queued, unreadable: ["bad \u001b[2Jjob"], limits });

describe("boardOf", () => {
  it("shows a job and what it waits for", () => {
    const paused = job(1, {
      stage: "needs-human", round: 1, pendingGate: "g1", costUsd: 0.5,
      routing: { risk: "high", g1: "human", design: "human", reviewers: { code: "opus" } },
      history: [{ from: "spec", to: "needs-human", at: "2026-12-08T11:00:00.000Z", reason: "not shown" }],
    });
    expect(board([paused], [{ number: 4, title: "Next\u0007" }])).toEqual({
      unreadable: ["bad [2Jjob"],
      jobs: [{ id: "issue-1", issue: 1, title: "A [2Jtitle", stage: "needs-human", round: 1, risk: "high", design: "human", pr: 7, costUsd: 0.5, waiting: "g1", pause: null, history: [{ to: "needs-human", at: "2026-12-08T11:00:00.000Z" }] }],
      queued: [{ issue: 4, title: "Next" }],
      limits,
    });
  });

  it("says why okala paused a job, and claims no gate once it moved on", () => {
    const [stuck, moving] = board([job(1, { stage: "needs-human", pause: { at: "build", cause: "budget" } }), job(2, { stage: "build", pendingGate: "g1" })]).jobs;
    expect(stuck).toMatchObject({ waiting: null, pause: { at: "build", cause: "budget" }, risk: null, design: null });
    expect(moving).toMatchObject({ waiting: null, pause: null });
  });

  it("keeps every open job, but only the ended ones that moved last", () => {
    const ended = Array.from({ length: KEPT_ENDED + 5 }, (_, i) => job(i + 1, { stage: i % 2 === 0 ? "merged" : "rejected", updatedAt: new Date(Date.UTC(2026, 0, i + 1)).toISOString() }));
    const open = Array.from({ length: 20 }, (_, i) => job(100 + i));
    const { jobs } = board([...ended, ...open]);
    expect(jobs).toHaveLength(KEPT_ENDED + 20);
    expect(jobs[0]?.id).toBe("issue-6");
  });
});
