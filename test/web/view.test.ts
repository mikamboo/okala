import { describe, expect, it } from "vitest";
import { WATCH_VERSION, type JobView, type StepView, type WatchState } from "../../src/core/watch.js";
import { pageView, type Gate, type Station } from "../../src/web/view.js";

const NOW = Date.parse("2026-12-27T10:05:00.000Z");
const ago = (seconds: number): string => new Date(NOW - seconds * 1000).toISOString();

const step = (name: StepView["name"], over: Partial<StepView> = {}): StepView => ({ name, state: "done", agent: null, model: null, round: null, startedAt: ago(60), endedAt: ago(30), costUsd: null, reason: "", file: null, actions: [], ...over });
const job = (issue: number, over: Partial<JobView> = {}): JobView => ({
  id: `issue-${String(issue)}`, issue, title: `Title ${String(issue)}`, state: "idle", stage: "spec", gate: null, round: 0, maxRounds: 3, risk: "low", pr: null,
  costUsd: 0, maxUsd: 5, steps: [], ask: null, nextTry: null, ...over,
});
const state = (jobs: JobView[], over: Partial<WatchState> = {}): WatchState => ({
  v: WATCH_VERSION, repo: "o/r", readAt: ago(300), notice: null, run: { state: "running", startedAt: ago(300), endedAt: null, spentUsd: 0.5, maxUsd: 15 }, jobs, ...over,
});
const show = (jobs: JobView[], chosen: string | null = null, over: Partial<WatchState> = {}) => pageView(state(jobs, over), chosen, NOW);

const station = (list: readonly Station[], id: string) => { const { look, sub } = list.find((one) => one.id === id) ?? { look: "", sub: "" }; return [look, sub]; };
const gate = (list: readonly Gate[], id: string) => { const { look, open, sub } = list.find((one) => one.id === id) ?? { look: "", open: false, sub: "" }; return [look, open, sub]; };

const building = job(17, { state: "live", stage: "build", round: 2, pr: 19, costUsd: 0.4, steps: [
  step("intake", { agent: "intake", costUsd: 0.07 }), step("spec", { agent: "spec-writer", costUsd: 0.12, file: "spec.md" }),
  step("build", { agent: "builder", round: 1, costUsd: 0.21, file: "round-1/build.md" }), step("checks", { state: "bad", reason: "tests failed" }),
  step("build", { agent: "builder", round: 2, state: "live", startedAt: ago(65), endedAt: null, actions: ["one", "two", "three", "four", "five"].map((text) => ({ at: ago(10), text })) }),
] });
const waiting = job(15, { state: "you", gate: "g1", steps: [step("spec", { agent: "spec-writer", state: "you" })],
  ask: { title: "read the spec", why: "The risk is medium.", answers: [{ say: "/approve", effect: "starts the build" }], on: "issue" } });

describe("the page of okala watch", () => {
  it("lights up the agent at work, and tells what it does, latest first", () => {
    const view = show([waiting, building]);
    expect(view.title).toBe("(1) okala watch, o/r");
    expect(view.run).toEqual({ text: "Running for 5:00", look: "live" });
    expect(view.which).toBe("this run");
    expect(view.job?.title).toBe("issue-17 Title 17");
    expect(view.job?.meta).toBe("low risk, round 2 of 3");
    expect(view.stations.filter(({ look }) => look === "live").map(({ name, sub }) => [name, sub])).toEqual([["builder", "1:05"]]);
    // What it cost is in the details of the job.
    expect(station(view.stations, "spec")).toEqual(["past", ""]);
    expect(station(view.stations, "design")).toEqual(["ahead", "skipped"]);
    expect(station(view.stations, "review")).toEqual(["ahead", ""]);
    expect(gate(view.gates, "g1")).toEqual(["you", false, "#15 waits"]);
    expect(gate(view.gates, "checks")).toEqual(["bad", false, "failed"]);
    expect(view.job?.workers).toEqual([{ icon: expect.any(String) as string, who: "builder", took: "1:05", actions: ["five", "four", "three", "two"] }]);
    expect(view.job?.steps.map(({ who, text, cost }) => [who, text, cost])).toEqual([
      ["intake", "accepted, low risk", "$0.07"], ["spec-writer", "wrote the spec", "$0.12"], ["builder", "committed the code", "$0.21"],
      ["checks", "tests failed", ""], ["builder", "working now", ""],
    ]);
    expect(view.job?.steps.map(({ file }) => file)).toEqual([null, { text: "spec.md", href: "file?job=issue-17&path=spec.md" }, { text: "build.md", href: "file?job=issue-17&path=round-1%2Fbuild.md" }, null, null]);
    expect(view.stations.filter(({ agent }) => !agent).map(({ id }) => id)).toEqual(["merge"]);
    expect(view.job?.share).toBeCloseTo(0.08);
    expect(view.job?.pr).toEqual({ text: "PR #19", href: "https://github.com/o/r/pull/19" });
  });

  it("shows the closed gate, the answers and the way to GitHub when a job waits", () => {
    const view = show([waiting, building], "issue-15");
    expect(gate(view.gates, "g1")).toEqual(["you", false, "your turn"]);
    expect(view.job?.ask).toEqual({ title: "Your turn: read the spec", why: "The risk is medium.", answers: [{ say: "/approve", effect: "starts the build" }],
      link: { text: "Open issue #15 on GitHub", href: "https://github.com/o/r/issues/15" } });
    expect(view.trail).toEqual({ to: view.gates[0]?.x, look: "you" });
    // The other job goes on: its agent stays lit.
    expect(station(view.stations, "build")).toEqual(["live", "1:05"]);

    const merge = job(20, { state: "you", stage: "merge", gate: "g3", pr: 21, ask: { title: "merge", why: "", answers: [], on: "pr" } });
    expect(show([merge]).job?.ask?.link).toEqual({ text: "Open PR #21 on GitHub", href: "https://github.com/o/r/pull/21" });
    expect(gate(show([merge]).gates, "checks")).toEqual(["past", true, "passed"]);
    expect(gate(show([job(1, { gate: "g3", state: "you" }), merge], "none").gates, "g3")[2]).toBe("your turn");
    expect(gate(show([building, merge, job(22, { state: "you", gate: "g3" })]).gates, "g3")[2]).toBe("2 jobs wait");
  });

  it("marks a pause outside a gate where it happened", () => {
    expect(station(show([job(1, { state: "you", stage: "build", steps: [step("build", { state: "you" })] })]).stations, "build")).toEqual(["you", "your turn"]);
    expect(gate(show([job(1, { state: "you", stage: "checks", steps: [step("checks", { state: "you" })] })]).gates, "checks")).toEqual(["you", false, "your turn"]);
    expect(station(show([job(1, { stage: "spec", steps: [step("spec", { state: "bad", reason: "no file" })] })]).stations, "spec")).toEqual(["bad", "failed"]);
  });

  it("tells two reviewers apart, and that a script costs nothing", () => {
    const live = { state: "live", endedAt: null, startedAt: ago(9) } as const;
    const two = show([job(1, { state: "live", stage: "review", steps: [step("review", { ...live, agent: "reviewer-code" }), step("review", { ...live, agent: "reviewer-security" })] })]);
    expect(station(two.stations, "review")).toEqual(["live", "0:09, 2 agents"]);
    expect(new Set(two.job?.workers.map(({ icon }) => icon)).size).toBe(2);
    const checks = show([job(1, { state: "live", stage: "checks", steps: [step("checks", live)] })]);
    expect(gate(checks.gates, "checks")).toEqual(["live", false, "running"]);
    expect(checks.job?.workers[0]?.actions).toEqual(["A script: no agent, no cost."]);
  });

  it("opens every gate a merged job went through", () => {
    const steps = (["intake", "spec", "design", "build", "checks", "review", "approve", "merge"] as const).map((name) => step(name, { round: 2 }));
    const view = show([job(13, { state: "merged", stage: null, risk: null, steps })]);
    expect(view.gates.map(({ open }) => open)).toEqual([true, true, true, true]);
    expect(view.job?.steps.map(({ text }) => text)).toEqual(["read the issue", "wrote the spec", "wrote the design", "fixed the code, round 2", "all checks pass", "gave its review", "gave its verdict", "merged"]);
    expect(view.trail.to).toBe(view.stations.at(-1)?.x);
  });

  it("gives each state of a job its own icon and word in the list", () => {
    const failed = job(18, { stage: "build", nextTry: new Date(NOW + 600_000).toISOString(), steps: [step("build", { agent: "builder", state: "bad", reason: "time limit" }), step("checks", { state: "idle" })] });
    // Red checks send the job back to its builder: the round goes on.
    const again = job(20, { stage: "build", steps: [step("build"), step("checks", { state: "bad" }), step("build", { state: "idle" })] });
    const rows = show([waiting, building, failed, again, job(21, { state: "queued", stage: null }), job(11, { state: "merged", stage: "merged" as never }), job(12, { state: "rejected", stage: null })]).jobs;
    expect(rows.map(({ status, label }) => [status, label])).toEqual([
      ["you", "Your turn"], ["live", "In progress"], ["failed", "Failed"], ["idle", "Waiting"], ["queued", "Queued"], ["merged", "Merged"], ["rejected", "Rejected"],
    ]);
    expect(rows.map(({ text }) => text)).toEqual(["spec", "build, 1:05", expect.stringMatching(/^next try /) as string, "next: build", "", "", ""]);
    expect(new Set(rows.map(({ icon }) => icon)).size).toBe(rows.length);
  });

  it("puts jobs side by side on the line, and counts those with no room", () => {
    const names = (jobs: JobView[], chosen: string) => show(jobs, chosen).capsules.map(({ name }) => name);
    expect(names([job(1), job(2)], "issue-2")).toEqual(["#2", "#1"]);
    expect(names([job(1), job(2), job(3)], "issue-3")).toEqual(["#3", "+2"]);
    const below = show([...[1, 2, 3, 4, 5].map((n) => job(n, { state: "queued", stage: null })), job(6, { state: "merged", stage: null })]);
    expect(below.capsules.map(({ name }) => name)).toEqual(["#1", "#2", "#3", "#4", "#6"]);
    expect(new Set(show([job(1), job(2)]).capsules.map(({ x }) => x)).size).toBe(2);
  });

  it("says when a job goes on", () => {
    const queued = show([job(1, { state: "queued", stage: null, title: null, risk: null })]);
    expect([queued.job?.title, queued.job?.meta]).toEqual(["issue-1", "not started"]);
    expect(queued.job?.note).toContain("other jobs come first");
    const idle = job(1, { nextTry: new Date(NOW + 60_000).toISOString(), steps: [step("spec", { state: "idle", reason: "session limit" })] });
    expect(show([idle]).job?.note).toMatch(/^session limit · next try /);
    expect(show([job(1)], null, { run: { state: "finished", startedAt: ago(9), endedAt: ago(1), spentUsd: 0, maxUsd: 15 } }).job?.note).toBe("It goes on at the next run.");
  });

  it("tells how the last run ended, and stands without any job", () => {
    const run = (over: Partial<WatchState["run"]>) => show([], null, { run: { state: "finished", startedAt: ago(9), endedAt: ago(1), spentUsd: 0, maxUsd: 15, ...over } }).run;
    expect(run({ state: "none", startedAt: null }).text).toBe("No run yet");
    expect(run({}).text).toMatch(/^No run in progress, last one at /);
    expect(run({ state: "failed" })).toMatchObject({ look: "bad", text: expect.stringContaining("failed") as string });
    expect(run({ state: "stopped", endedAt: null })).toMatchObject({ look: "bad", text: expect.stringMatching(/^The run stopped at/) as string });
    const empty = show([], null, { notice: "GitHub did not answer" });
    expect(show([], null, { run: { state: "finished", startedAt: ago(9), endedAt: ago(1), spentUsd: 0, maxUsd: 15 } }).which).toBe("the last run");
    expect(empty).toMatchObject({ job: null, notice: "GitHub did not answer", trail: { to: 0, look: "ahead" }, capsules: [] });
    expect(show([job(1, { maxUsd: 0 })]).job?.share).toBe(1);
  });
});
