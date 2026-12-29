import { describe, expect, it } from "vitest";
import { harness } from "./harness.js";

describe("what okala run asks the spine", () => {
  it("lists the work, and the settings of a run", async () => {
    const h = await harness();
    h.github.openIssue({ title: "One", labels: ["okala"] });
    h.github.openIssue({ title: "Two", labels: ["okala"] });
    expect(await h.spine.work()).toMatchObject({ gate: [], merge: [], agents: [], start: [1] });
    await h.spine.create(1);
    expect(await h.spine.work()).toMatchObject({ gate: [], merge: [], agents: [{ id: "issue-1", stage: "intake", round: 0, runs: [{ agent: "intake", model: "opus", file: "intake.md" }], leftUsd: h.config.budget.maxUsdPerJob }], start: [] });
    // Written but not judged yet (a stopped run): nothing to launch, the spine only has to move the job.
    await h.agent("issue-1", "intake.md", "agent: intake\nverdict: REJECT");
    expect((await h.spine.work()).agents).toEqual([{ id: "issue-1", stage: "intake", round: 0, runs: [], leftUsd: h.config.budget.maxUsdPerJob }]);
    expect(h.spine.settings()).toEqual({
      orchestrator: "claude-code", model: "sonnet", maxUsdPerRun: 15, stepTimeoutMinutes: 30, scheduleEvery: "10m",
      baseBranch: "main", checks: ".okala/checks.sh", maxRounds: h.config.maxRounds, maxChangedLines: h.config.merge.maxChangedLines, protectedPaths: h.config.protectedPaths, surfaces: ["ui", "security"],
    });
  });

  it("gives the jobs to show, with their titles, and the issues that wait", async () => {
    const h = await harness();
    h.github.openIssue({ title: "One", labels: ["okala"] });
    h.github.openIssue({ title: "Two", labels: ["okala"] });
    await h.spine.create(1);
    const { board } = await h.spine.work();
    expect(board).toMatchObject({
      jobs: [{ id: "issue-1", issue: 1, title: "One", stage: "intake", pr: null, costUsd: 0 }],
      queued: [{ issue: 2, title: "Two" }],
      limits: { maxUsdPerJob: h.config.budget.maxUsdPerJob, maxUsdPerRun: 15, maxRounds: h.config.maxRounds },
    });
    // The title survives what the spine writes later, and a job of an older okala has none.
    await h.spine.sync();
    expect((await h.spine.work()).board.jobs[0]?.title).toBe("One");
    await h.store.writeFile("issue-1", "github.json", '{"pr":3,"lastCommentId":0}');
    expect((await h.spine.work()).board.jobs[0]).toMatchObject({ title: null, pr: 3 });
  });

  it("goes on with the other jobs when one cannot be read, and never starts its issue again", async () => {
    const h = await harness("concurrency: 3");
    for (const title of ["One", "Two", "Three"]) h.github.openIssue({ title, labels: ["okala"] });
    await h.spine.create(1);
    await h.spine.create(2);
    await h.store.writeFile("issue-1", "job.json", "{not json");
    const skipped = "skipped: corrupt job issue-1: invalid JSON";
    expect(await h.spine.work()).toMatchObject({ agents: [{ id: "issue-2" }], start: [3], board: { jobs: [{ id: "issue-2" }], queued: [{ issue: 3 }], unreadable: ["corrupt job issue-1: invalid JSON"] } });
    expect(await h.spine.queue()).toEqual(["new #3 Three", "issue-2 intake round=0", skipped]);
    expect(await h.spine.summary()).toEqual(["issue-2 intake round=0 cost=$0.00", skipped]);
    expect(await h.spine.sync()).toEqual([expect.stringMatching(/ issue-2/), skipped]);
    expect(await h.spine.create(1)).toEqual({ kind: "refused", line: "refused issue-1: job issue-1 already exists" });
    expect(await h.store.readFile("issue-1", "job.json")).toBe("{not json");
  });

  it("refuses an unknown job, and stays readable", async () => {
    const h = await harness();
    expect(await h.spine.gate("issue-9")).toEqual({ kind: "refused", line: "refused issue-9: no job issue-9" });
    expect(await h.spine.summary()).toEqual([]);
  });

  it("adds the cost a session reports, and nothing else", async () => {
    const h = await harness();
    h.github.openIssue({ title: "One", labels: ["okala"] });
    await h.spine.create(1);
    expect(await h.spine.addCost("issue-1", 0.25)).toEqual({ kind: "ok", line: "ok issue-1 cost=$0.25" });
    await h.spine.addCost("issue-1", 0.5);
    expect((await h.store.read("issue-1")).costUsd).toBeCloseTo(0.75);
    for (const usd of [-1, Number.NaN, Infinity]) expect((await h.spine.addCost("issue-1", usd)).kind).toBe("refused");
    expect((await h.spine.addCost("issue-9", 1)).kind).toBe("refused");
    expect(await h.spine.summary()).toHaveLength(1);
    expect((await h.store.read("issue-1")).costUsd).toBeCloseTo(0.75);
  });

  it("pauses a job whose budget is used, and still books what comes late", async () => {
    const h = await harness("budget: { max_usd_per_job: 5 }\n");
    const { number } = h.github.openIssue({ title: "One", labels: ["okala"] });
    await h.spine.create(1);
    expect((await h.spine.addCost("issue-1", 4.8)).line).toBe("ok issue-1 cost=$4.80");
    expect((await h.spine.addCost("issue-1", 0.15)).line).not.toMatch(/^ok issue-1 cost=/);
    const job = await h.store.read("issue-1");
    expect(job).toMatchObject({ stage: "needs-human", pause: { at: "intake", cause: "budget" } });
    expect(job.costUsd).toBeCloseTo(4.95);
    expect((await h.github.listComments(number)).at(-1)?.body).toMatch(/used its budget \(\$4\.95 of \$5\); raise budget\.max_usd_per_job on main before \/retry/);
    expect((await h.spine.addCost("issue-1", 1)).line).toBe("ok issue-1 cost=$5.95");
  });

  it("resumes a job paused by its budget where it was", async () => {
    const h = await harness("budget: { max_usd_per_job: 5 }\n");
    const { number } = h.github.openIssue({ title: "One", labels: ["okala"] });
    await h.spine.create(1);
    await h.spine.addCost("issue-1", 4.95);
    h.github.addComment(number, "mikamboo", "/retry");
    await h.spine.sync();
    expect((await h.store.read("issue-1")).stage).toBe("intake");
  });
});
