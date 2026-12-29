import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Board } from "../../src/core/board.js";
import { clock, duration, jobUrl, shownJob } from "../../src/core/present.js";
import { cells, clip, drawScreen, type Screen } from "../../src/core/screen.js";
import { EMPTY_LOG, addEvent, watchState, type WatchInput, type WatchState } from "../../src/core/watch.js";

const T0 = Date.UTC(2026, 11, 27, 10);
const at = (seconds: number): string => new Date(T0 + seconds * 1000).toISOString();
const job = (issue: number, more: Partial<Board["jobs"][number]> = {}): Board["jobs"][number] => ({
  id: `issue-${String(issue)}`, issue, title: `Title ${String(issue)}`, stage: "build", round: 1, risk: "low", design: "skip", pr: null, costUsd: 0, waiting: null, pause: null, history: [], ...more,
});
const waiting = job(15, { stage: "needs-human", waiting: "g1", costUsd: 0.21 });
const state = (jobs: Board["jobs"], more: Partial<WatchInput> = {}, working = true): WatchState => {
  const step = { job: "issue-17", stage: "build", round: 2, agent: "builder", model: "opus" } as const;
  const log = !working ? EMPTY_LOG : [
    { at: at(0), type: "run-started", v: 1 } as const,
    { at: at(0), type: "step-started", ...step } as const,
    { at: at(3), type: "action", job: "issue-17", agent: "builder", tool: "Bash", target: "pnpm test" } as const,
  ].reduce(addEvent, EMPTY_LOG);
  const board: Board = { jobs, queued: [{ issue: 18, title: "Next" }], unreadable: [], limits: { maxUsdPerJob: 5, maxUsdPerRun: 15, maxRounds: 3 } };
  return watchState({ repo: "o/r", read: { at: at(0), board }, log, running: working, sessions: [], stalls: {}, notice: null, ...more });
};
const two = state([waiting, job(17, { round: 2, pr: 19, costUsd: 1 })]);
const draw = (what: WatchState, screen: Partial<Screen> = {}): string[] => drawScreen(what, { width: 118, height: 40, now: T0 + 65_000, color: false, links: false, chosen: null, footer: "keys", ...screen });

const zone = process.env.TZ;
beforeAll(() => { process.env.TZ = "UTC"; });
afterAll(() => { process.env.TZ = zone; });

it("measures and cuts text by the columns it takes", () => {
  expect([cells("abc"), cells("你好"), cells("🚀"), cells("e\u0301")]).toEqual([3, 4, 2, 1]);
  expect([clip("abcdef", 4), clip("你好吗", 4), clip("abc", 3), clip("abc", 0)]).toEqual(["abc…", "你…", "abc", ""]);
});

it("writes durations and local times", () => {
  expect([duration(-5), duration(247_000), duration(3_847_000)]).toEqual(["0:00", "4:07", "1:04:07"]);
  expect([clock(at(60), T0), clock("2026-12-26T23:59:00.000Z", T0)]).toEqual(["10:01", "2026-12-26 23:59"]);
});

describe("drawScreen", () => {
  it("shows the run, every job, and the one at work in full", () => {
    const text = draw(two).join("\n");
    expect(text).toMatch(/okala watch {2}o\/r +● running 1:05 {3}this run \$0\.00 of \$15\.00/);
    expect(text).toMatch(/! issue-15 +Title 15 +waits for you: spec +\$0\.21/);
    expect(text).toMatch(/● issue-17 +Title 17 +build, 1:05 +PR #19 +\$1\.00/);
    expect(text).toMatch(/○ issue-18 +Next +queued/);
    expect(text).toContain("Title 17  low risk, round 2 of 3  issue #17  PR #19");
    expect(text).toMatch(/● build +builder +opus +━+ +1:05 +round 2/);
    expect(text).toContain("builder is working, its cost comes at the end");
    expect(text).toContain("  Bash pnpm test");
    expect(text).toContain("██████░░░░░░░░░░░░░░░░░░░░░░░░  $1.00 of $5.00");
    expect(text).toMatch(/keys {3}jobs read at 10:00$/);
  });

  it("shows what to answer, and where", () => {
    const text = draw(two, { chosen: "issue-15" }).join("\n");
    expect(text).toContain("Your turn: read the spec");
    expect(text).toMatch(/\/approve +go on/);
    expect(text).toContain("https://github.com/o/r/issues/15");
  });

  it("fits every size, and keeps the keys in sight", () => {
    const many = state([waiting, job(17, { round: 2 }), ...Array.from({ length: 30 }, (_, i) => job(100 + i))]);
    for (const chosen of [null, "issue-15", "issue-129", "issue-18"]) {
      for (const [width, height] of [[80, 24], [118, 30], [200, 60], [40, 12], [100, 8]] as const) {
        const lines = draw(many, { width, height, chosen });
        expect(lines.length, `${String(width)}x${String(height)}`).toBeLessThanOrEqual(height);
        expect(Math.max(...lines.map(cells))).toBeLessThanOrEqual(width);
        expect(lines.at(-1)).toContain("keys");
      }
      expect(draw(many, { chosen, height: 24 }).join("\n")).toContain(`╭─ ${chosen ?? "issue-17"} ─`);
    }
    expect(draw(many, { height: 24 }).join("\n")).toMatch(/Jobs \d+-\d+ of 33/);
  });

  it("drops the model and the timeline in a narrow window", () => {
    expect(draw(two, { width: 99 }).join("\n")).not.toMatch(/opus|━/);
    expect(draw(two, { width: 100 }).join("\n")).toMatch(/opus +━/);
    expect(draw(two, { width: 100, chosen: "issue-15" }).join("\n")).toMatch(/! spec .* waits for you +│/);
  });

  it("keeps the step at work when the window is too short for all", () => {
    const history = Array.from({ length: 12 }, (_, i) => ({ to: i % 2 === 0 ? "gate" as const : "build" as const, at: at(i - 100) }));
    const text = draw(state([job(17, { round: 2, history })]), { height: 24 }).join("\n");
    expect(text).toMatch(/… \d+ more steps/);
    expect(text).toMatch(/● build/);
  });

  it("says how the last run ended", () => {
    const over = { startedAt: at(0), lastAt: at(9), read: null, steps: [], ended: { at: at(9), healthy: true, spentUsd: 2 } };
    const line = (more: Partial<WatchInput>): string => draw(state([], more, false))[0] ?? "";
    expect(line({})).toContain("no run yet");
    expect(line({ log: over })).toMatch(/no run in progress {3}✓ last run 10:00 {3}\$2\.00/);
    expect(line({ log: { ...over, ended: { ...over.ended, healthy: false } } })).toContain("✗ last run failed 10:00");
    expect(line({ log: { ...over, ended: null } })).toContain("✗ run stopped 10:00");
  });

  it("says when a job goes on", () => {
    const idle = (more: Partial<WatchInput> = {}): string => draw(state([job(3)], more, false), { height: null }).join("\n");
    expect(idle()).toContain("build at the next run");
    expect(idle({ stalls: { "issue-3 build 1": T0 + 600_000 } })).toContain("next try 10:10");
    expect(idle({ stalls: { "issue-3 build 1": T0 } })).not.toContain("next try");
    const failed = { job: "issue-3", stage: "build", round: 1, agent: "builder", model: "opus", startedAt: at(-60), endedAt: at(-50), ok: false, reason: "You've hit your session limit", costUsd: 0 } as const;
    expect(idle({ sessions: [failed], stalls: { "issue-3 build 1": T0 + 600_000 } })).toMatch(/builder failed: You've hit your session limit +│\n│ next try 10:10/);
    expect(idle({ sessions: [failed] })).toContain("builder failed: You've hit your session limit");
    expect(idle({ notice: "GitHub is away" })).toContain("GitHub is away");
    expect(draw(state([job(3)]), { height: null }).join("\n")).toContain("next: build");
  });

  it("explains an empty repository", () => {
    const empty = state([], {}, false);
    expect(draw({ ...empty, jobs: [] }).join("\n")).toContain("No job yet");
    expect(shownJob({ ...empty, jobs: [] }, null)).toBeUndefined();
  });

  it("links to the repository and a number only, and styles nothing in plain text", () => {
    const hostile = state([job(17, { round: 2, title: "]8;;http://evil\\ <b>" })]);
    const linked = draw(hostile, { color: true, links: true }).join("\n");
    // eslint-disable-next-line no-control-regex -- the start of a link is a control character
    expect([...linked.matchAll(/\u001b\]8;;([^\u001b]+)/g)].map((match) => match[1])).toEqual(["https://github.com/o/r/issues/17"]);
    expect(linked).toContain("\u001b[7m");
    expect(draw(hostile).join("\n")).not.toContain("\u001b");
  });
});

it("sends a person to what waits for them", () => {
  const url = (more: Partial<Board["jobs"][number]>): string | undefined => state([job(15, more)], {}, false).jobs.filter(({ id }) => id === "issue-15").map((one) => jobUrl("o/r", one))[0];
  expect(url({})).toBe("https://github.com/o/r/issues/15");
  expect(url({ pr: 16 })).toBe("https://github.com/o/r/pull/16");
  expect(url({ pr: 16, stage: "needs-human", waiting: "g3" })).toBe("https://github.com/o/r/pull/16");
  expect(url({ pr: 16, stage: "needs-human", pause: { at: "build", cause: "budget" } })).toBe("https://github.com/o/r/issues/15");
});
