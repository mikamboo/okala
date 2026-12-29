import { describe, expect, it } from "vitest";
import type { ActivityEvent } from "../../src/core/activity.js";
import type { Board } from "../../src/core/board.js";
import { PAUSE_CAUSES } from "../../src/core/types.js";
import { EMPTY_LOG, addEvent, busySpans, offers, parseEvent, watchState, watchStateSchema, type PastSession, type WatchInput } from "../../src/core/watch.js";

type BoardJob = Board["jobs"][number];
const T0 = Date.UTC(2026, 11, 27, 10);
const at = (seconds: number): string => new Date(T0 + seconds * 1000).toISOString();
const job = (more: Partial<BoardJob> = {}): BoardJob => ({
  id: "issue-1", issue: 1, title: "One", stage: "build", round: 1, risk: "low", design: "skip", pr: null, costUsd: 0, waiting: null, pause: null, history: [], ...more,
});
const boardOf = (jobs: readonly BoardJob[], queued: Board["queued"] = []): Board => ({ jobs: [...jobs], queued, unreadable: [], limits: { maxUsdPerJob: 5, maxUsdPerRun: 15, maxRounds: 3 } });
const step = { job: "issue-1", stage: "build", round: 1, agent: "builder" } as const;
const started = (seconds: number, more: object = {}): ActivityEvent => ({ at: at(seconds), type: "step-started", ...step, model: "opus", ...more });
const ended = (seconds: number, more: object = {}): ActivityEvent => ({ at: at(seconds), type: "step-ended", ...step, ok: true, reason: "", costUsd: 0.5, ...more });
const action = (seconds: number, target: string, agent = "builder"): ActivityEvent => ({ at: at(seconds), type: "action", job: "issue-1", agent, tool: "Edit", target });
const begin: ActivityEvent = { at: at(0), type: "run-started", v: 1 };
const session = (more: Partial<PastSession> = {}): PastSession => ({ job: "issue-1", stage: "spec", round: 0, agent: "spec-writer", model: "opus", startedAt: at(-100), endedAt: at(-60), ok: true, reason: "", costUsd: 0.1, ...more });

const view = (jobs: readonly BoardJob[], events: readonly ActivityEvent[] = [], more: Partial<WatchInput> = {}, queued: Board["queued"] = []) =>
  watchState({ repo: "o/r", read: { at: at(0), board: boardOf(jobs, queued) }, log: events.reduce(addEvent, EMPTY_LOG), running: true, sessions: [], stalls: {}, notice: null, ...more });
const rows = (state: ReturnType<typeof view>, index = 0) => state.jobs[index]?.steps.map((one) => `${one.name} ${one.state}`);

describe("parseEvent", () => {
  it("reads what okala run writes, and ignores a damaged or unknown line", () => {
    expect(parseEvent(JSON.stringify(started(1)))).toEqual(started(1));
    for (const line of ["", '{"type":"step-st', "null", '{"type":"later","at":"2026-12-27T10:00:00.000Z"}', JSON.stringify({ ...started(1), at: "yesterday" })]) expect(parseEvent(line)).toBeUndefined();
  });

  it("does not trust the journal to be clean: an agent could write there", () => {
    expect(parseEvent(JSON.stringify(action(1, "a\u001b]8;;http://evil\u0007b")))).toMatchObject({ target: "a]8;;http://evilb" });
    expect(parseEvent(JSON.stringify({ at: at(1), type: "jobs", board: boardOf([job({ title: "x\u001b[2J" })]) }))).toMatchObject({ board: { jobs: [{ title: "x[2J" }] } });
  });

  it("refuses the journal of another version", () => {
    expect(parseEvent(JSON.stringify({ ...begin, v: 2 }))).toBeUndefined();
  });
});

describe("the run", () => {
  it("is running, finished, failed, stopped, or never started", () => {
    const end = (healthy: boolean): ActivityEvent => ({ at: at(9), type: "run-ended", healthy, spentUsd: 2 });
    expect(view([], [begin, started(1), ended(5)]).run).toEqual({ state: "running", startedAt: at(0), endedAt: null, spentUsd: 0.5, maxUsd: 15 });
    expect(view([], [begin, end(true)], { running: false }).run).toEqual({ state: "finished", startedAt: at(0), endedAt: at(9), spentUsd: 2, maxUsd: 15 });
    expect(view([], [begin, end(false)], { running: false }).run.state).toBe("failed");
    expect(view([], [begin, started(1)], { running: false }).run).toMatchObject({ state: "stopped", endedAt: at(1) });
    expect(view([], [], { running: false }).run).toMatchObject({ state: "none", startedAt: null });
  });

  it("forgets the previous run when a new one starts", () => {
    expect(view([job()], [begin, started(1), { ...begin, at: at(50) }]).run.startedAt).toBe(at(50));
    expect(rows(view([job()], [begin, started(1), { ...begin, at: at(50) }]))).toEqual(["build idle", "checks idle", "review idle", "approve idle", "merge idle"]);
  });
});

describe("a job", () => {
  it("shows the agent at work, its last actions, and what comes next", () => {
    const actions = Array.from({ length: 9 }, (_, i) => action(10 + i, `f${String(i)}`));
    const [one] = view([job({ design: "human" })], [begin, started(5), ...actions], { sessions: [session()] }).jobs;
    expect(one).toMatchObject({ state: "live", stage: "build", maxUsd: 5, maxRounds: 3 });
    expect(one?.steps.map(({ name, state }) => [name, state])).toEqual([["spec", "done"], ["build", "live"], ["checks", "idle"], ["review", "idle"], ["approve", "idle"], ["merge", "idle"]]);
    expect(one?.steps[1]?.actions.map(({ text }) => text)).toEqual(["Edit f3", "Edit f4", "Edit f5", "Edit f6", "Edit f7", "Edit f8"]);
  });

  it("keeps reviewers who work together apart", () => {
    const code = { stage: "review", agent: "reviewer-code" }, security = { stage: "review", agent: "reviewer-security" };
    const [one] = view([job({ stage: "review" })], [begin, started(1, code), started(1, security), action(2, "a", "reviewer-code"), action(3, "b", "reviewer-security"), ended(4, code)]).jobs;
    expect(one?.steps.slice(0, 2).map(({ agent, state, actions }) => [agent, state, actions.map(({ text }) => text)])).toEqual([["reviewer-code", "done", ["Edit a"]], ["reviewer-security", "live", ["Edit b"]]]);
  });

  it("counts at once what an agent spent, before the spine books it", () => {
    expect(view([job({ costUsd: 1 })], [begin, started(1), ended(5)]).jobs[0]?.costUsd).toBe(1.5);
    const booked: ActivityEvent = { at: at(6), type: "jobs", board: boardOf([job({ costUsd: 1.5, stage: "gate" })]) };
    expect(view([job({ costUsd: 1 })], [begin, started(1), ended(5), booked]).jobs[0]?.costUsd).toBe(1.5);
  });

  it("stays at work between an agent's end and the spine's move", () => {
    const state = view([job()], [begin, started(1), ended(5)]);
    expect(state.jobs[0]?.state).toBe("live");
    expect(rows(state)?.slice(0, 2)).toEqual(["build done", "checks idle"]);
  });

  it("tells failed checks from its history, and the round that follows", () => {
    const history: BoardJob["history"] = [{ to: "build", at: at(1) }, { to: "gate", at: at(10) }, { to: "build", at: at(20) }, { to: "gate", at: at(40) }, { to: "review", at: at(55) }];
    const [one] = view([job({ stage: "review", round: 2, history })], [begin, started(1), ended(9), started(21, { round: 2 }), ended(39, { round: 2 })]).jobs;
    expect(one?.steps.map(({ name, state, round }) => `${name} ${state} ${String(round)}`).slice(0, 5)).toEqual(["build done 1", "checks bad 1", "build done 2", "checks done 2", "review idle null"]);
    expect(one?.steps[1]).toMatchObject({ startedAt: at(10), endedAt: at(20), agent: null });
  });

  it("shows the spine at work, then why a merge waits", () => {
    const merging = { stage: "merging", agent: null, model: null, costUsd: null };
    const waiting = job({ stage: "merging", history: [{ to: "merging", at: at(1) }] });
    expect(rows(view([waiting], [begin, started(2, merging)]))).toEqual(["merge live"]);
    const [one] = view([waiting], [begin, started(2, merging), ended(4, { ...merging, ok: false, reason: "waiting for CI" }), { at: at(5), type: "jobs", board: boardOf([waiting]) }]).jobs;
    expect(one?.state).toBe("idle");
    expect(one?.steps.map(({ name, state, reason }) => [name, state, reason])).toEqual([["merge", "idle", "waiting for CI"]]);
  });

  it("says when a failed step is tried again, and why it failed", () => {
    const [one] = view([job()], [begin, started(1), ended(5, { ok: false, reason: "You've hit your session limit" }), { at: at(6), type: "jobs", board: boardOf([job()]) }], { stalls: { "issue-1 build 1": T0 + 600_000 } }).jobs;
    expect(one).toMatchObject({ state: "idle", nextTry: at(600) });
    expect(one?.steps.slice(0, 2)).toMatchObject([{ state: "bad", reason: "You've hit your session limit" }, { name: "build", state: "idle" }]);
  });

  it("does not leave an agent at work when the run was killed", () => {
    const [one] = view([job()], [begin, started(1), action(8, "a")], { running: false }).jobs;
    expect(one?.state).toBe("idle");
    expect(one?.steps[0]).toMatchObject({ state: "bad", endedAt: at(8), reason: "stopped with the run" });
  });

  it("takes from the session files what the journal does not tell, and nothing twice", () => {
    const events = [begin, started(1), ended(5), started(10), action(20, "a")];
    const sessions = [session(), session({ stage: "build", agent: "builder", startedAt: at(1), endedAt: at(5) }), session({ job: "issue-2" }), session({ stage: "build", agent: "builder", startedAt: at(30), endedAt: at(31) })];
    expect(view([job()], events, { sessions }).jobs[0]?.steps.filter((one) => one.agent !== null).map(({ startedAt }) => startedAt)).toEqual([at(-100), at(1), at(10), at(30)]);
  });
});

describe("the files to open", () => {
  it("offers what each agent wrote, once it is done, from its last step only", () => {
    const events = [begin, started(1), ended(5), started(10), ended(15), started(20, { round: 2 }), ended(25, { round: 2 }), started(30, { stage: "review", agent: "reviewer-code", round: 2 })];
    const past = [session(), session({ stage: "review", agent: "../../evil", startedAt: at(-50) })];
    const state = view([job({ stage: "review", round: 2 })], events, { sessions: past });
    expect(state.jobs[0]?.steps.filter(({ agent }) => agent !== null).map(({ file }) => file)).toEqual(["spec.md", null, null, "round-1/build.md", "round-2/build.md", null]);
    expect(watchStateSchema.safeParse(state).success).toBe(true);
    expect(offers(state, { job: "issue-1", path: "spec.md" })).toBe(true);
    expect(offers(state, { job: "issue-2", path: "spec.md" })).toBe(false);
    expect(offers(state, { job: "issue-1", path: "design.md" })).toBe(false);
  });
});

describe("what waits for a person", () => {
  const paused = (more: Partial<BoardJob>) => view([job({ stage: "needs-human", ...more })], [], { sessions: [session()], running: false }).jobs[0];

  it("asks to read the spec or the design on the issue, and the PR at the end", () => {
    expect(paused({ waiting: "g1" })).toMatchObject({ state: "you", stage: "spec", steps: [{ name: "spec", state: "you" }, {}, {}, {}, {}, {}], ask: { title: "read the spec", on: "issue" } });
    expect(paused({ waiting: "g2", design: "human" })).toMatchObject({ stage: "design", ask: { title: "read the design", on: "issue" } });
    expect(paused({ waiting: "g3", pr: 7 })).toMatchObject({ stage: "approve", ask: { title: "review the pull request", on: "pr" } });
    expect(paused({ waiting: "g3", pr: 7, pause: { at: "merging", cause: "merge-hold" } })).toMatchObject({ stage: "merge", ask: { on: "pr" } });
  });

  it("explains every pause, with the commands that end it", () => {
    for (const cause of PAUSE_CAUSES) {
      const ask = paused({ pause: { at: "build", cause } })?.ask;
      expect(ask?.why, cause).toMatch(/\.$/);
      expect(ask?.answers.length, cause).toBeGreaterThan(0);
    }
    expect(paused({ pause: { at: "spec", cause: "invalid-output", file: "spec.md" } })?.ask?.why).toContain("spec.md");
  });

  it("shows an unanswered question of intake, and a pause without a cause", () => {
    expect(view([job({ stage: "needs-info" })]).jobs[0]).toMatchObject({ state: "you", stage: "intake", ask: { on: "issue" } });
    expect(paused({ history: [{ to: "build", at: at(1) }, { to: "needs-human", at: at(2) }] })).toMatchObject({ state: "you", stage: "build", ask: { on: "issue" } });
  });
});

it("lists what waits for a person first, then work, the queue, and the ended jobs, last one first", () => {
  const done = (issue: number, when: number) => job({ id: `issue-${String(issue)}`, issue, stage: "merged", history: [{ to: "merged", at: at(when) }] });
  const state = view([done(1, 1), done(2, 2), job({ id: "issue-3", issue: 3, stage: "rejected" }), job({ id: "issue-4", issue: 4 }), job({ id: "issue-5", issue: 5, stage: "needs-human", waiting: "g1" })], [begin, started(1, { job: "issue-4" })], {}, [{ issue: 9, title: "Next" }]);
  expect(state.jobs.map(({ id, state: is }) => `${id} ${is}`)).toEqual(["issue-5 you", "issue-4 live", "issue-9 queued", "issue-2 merged", "issue-1 merged", "issue-3 rejected"]);
  expect(state.jobs[2]).toMatchObject({ title: "Next", steps: [], costUsd: 0 });
  expect(state.jobs[3]?.steps).toEqual([]);
});

it("prefers the newest reading of the jobs, and says when it was made", () => {
  const newer: ActivityEvent = { at: at(7), type: "jobs", board: boardOf([job({ title: "Newer" })]) };
  expect(view([job()], [begin, newer])).toMatchObject({ readAt: at(7), jobs: [{ title: "Newer" }] });
  expect(view([job()], [begin, newer], { read: { at: at(9), board: boardOf([]) } })).toMatchObject({ readAt: at(9), jobs: [] });
});

it("survives the trip between two accounts", () => {
  const state = view([job()], [begin, started(1), action(2, "a")]);
  expect(watchStateSchema.parse(JSON.parse(JSON.stringify(state)))).toEqual(state);
});

it("draws time without the hours when nobody worked", () => {
  const part = (from: number, to: number | null) => ({ startedAt: at(from), endedAt: to === null ? null : at(to) });
  expect(busySpans([part(0, 10), part(5, 20), part(1000, 1010), part(1010, null), { startedAt: null, endedAt: null }], T0 + 1_015_000)).toEqual({
    spans: [{ from: 0, took: 10_000 }, { from: 5000, took: 15_000 }, { from: 20_000, took: 10_000 }, { from: 30_000, took: 5000 }, null],
    total: 35_000,
  });
});

it("says which jobs okala left out, after what is wrong with the reading itself", () => {
  const read = (...unreadable: string[]) => ({ read: { at: at(0), board: { ...boardOf([job()]), unreadable } } });
  expect(view([job()]).notice).toBeNull();
  expect(view([], [], read("corrupt job issue-2: invalid JSON")).notice).toBe("skipped: corrupt job issue-2: invalid JSON");
  expect(view([], [], read("one", "two", "three")).notice).toBe("skipped: one (and 2 more, see okala status)");
  expect(view([], [], { ...read("one"), notice: "no network" }).notice).toBe("no network");
});
