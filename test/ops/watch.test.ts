import { execFileSync } from "node:child_process";
import { appendFile, mkdir, mkdtemp, symlink, truncate, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ActivityEvent } from "../../src/core/activity.js";
import type { Board } from "../../src/core/board.js";
import type { WatchState } from "../../src/core/watch.js";
import { openJournal } from "../../src/io/activity.js";
import { acquireLock, jobStore } from "../../src/io/job-store.js";
import { activityPath, sessionsDir, stallsPath } from "../../src/ops/run.js";
import type { RunResult } from "../../src/ops/system.js";
import { openFile, watchRepo, type WatchDeps } from "../../src/ops/watch.js";

const repo = { owner: "o", repo: "r", baseBranch: "main" };
const board = (title: string): Board => ({
  jobs: [{ id: "issue-1", issue: 1, title, stage: "build", round: 1, risk: "low", design: "skip", pr: null, costUsd: 0, waiting: null, pause: null, history: [] }],
  queued: [], unreadable: [], limits: { maxUsdPerJob: 5, maxUsdPerRun: 15, maxRounds: 3 },
});
const step = { job: "issue-1", stage: "build", round: 1, agent: "builder" } as const;
const now = (): string => new Date().toISOString();

let home: string;
let answer: Partial<RunResult>;
let calls: string[];
let states: WatchState[];
let stop: AbortController;

const deps = (): WatchDeps => ({
  home, repo, now: () => Date.now(),
  job: (args) => {
    calls.push(args.join(" "));
    return Promise.resolve({ code: 0, stdout: JSON.stringify({ gate: [], board: board("From GitHub") }), stderr: "", ...answer });
  },
  emit: (state) => {
    states.push(state);
    return Promise.resolve();
  },
});
const once = (): Promise<void> => watchRepo(deps(), { once: true, signal: stop.signal });
const lock = (): Promise<() => Promise<void>> => acquireLock(jobStore({ home, owner: "o", repo: "r" }).runLock);
const journal = (...events: ActivityEvent[]) => {
  const open = openJournal(activityPath(home, repo), () => undefined);
  for (const event of events) open.write(event);
  return open;
};

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "okala-watch-"));
  answer = {};
  calls = [];
  states = [];
  stop = new AbortController();
});

describe("watchRepo", () => {
  it("tells the jobs before any run, with one reading", async () => {
    await once();
    expect(calls).toEqual(["work"]);
    expect(states).toMatchObject([{ repo: "o/r", run: { state: "none" }, jobs: [{ title: "From GitHub", state: "idle" }] }]);
  });

  it("follows a run without asking GitHub: the run just did", async () => {
    const release = await lock();
    const open = journal({ at: now(), type: "run-started", v: 1 }, { at: now(), type: "jobs", board: board("From the run") });
    const watching = watchRepo(deps(), { once: false, signal: stop.signal });
    await vi.waitFor(() => { expect(states).toHaveLength(1); });
    open.write({ at: now(), type: "step-started", ...step, model: "opus" });
    await appendFile(activityPath(home, repo), "damaged\n");
    open.write({ at: now(), type: "action", job: "issue-1", agent: "builder", tool: "Edit", target: "a.ts" });
    await vi.waitFor(() => { expect(states.at(-1)?.jobs[0]?.steps[0]).toMatchObject({ state: "live", actions: [{ text: "Edit a.ts" }] }); }, 2000);
    open.write({ at: now(), type: "run-ended", healthy: true, spentUsd: 0 });
    await release();
    await vi.waitFor(() => { expect(states.at(-1)?.run.state).toBe("finished"); }, 2000);
    const told = states.length;
    await new Promise((resolve) => setTimeout(resolve, 700));
    expect(states).toHaveLength(told);
    stop.abort();
    await watching;
    expect(calls).toEqual([]);
  });

  it("sees a run that was killed, and the next one", async () => {
    const start = { at: now(), type: "run-started", v: 1 } as const;
    journal(start, { at: now(), type: "jobs", board: board("Old") }, { at: now(), type: "step-started", ...step, model: "opus" });
    const watching = watchRepo(deps(), { once: false, signal: stop.signal });
    await vi.waitFor(() => { expect(states.at(-1)?.jobs[0]?.title).toBe("From GitHub"); });
    expect(states[0]).toMatchObject({ run: { state: "stopped" }, jobs: [{ title: "Old", steps: [{ state: "bad" }, {}, {}, {}, {}, {}] }] });
    await mkdir(sessionsDir(home, repo), { recursive: true });
    await writeFile(join(sessionsDir(home, repo), "a.json"), JSON.stringify({ ...step, model: "opus", startedAt: "2026-01-01T00:00:00.000Z", endedAt: "2026-01-01T00:01:00.000Z", ok: true, reason: "", costUsd: 1, stdout: "x" }));
    await writeFile(join(sessionsDir(home, repo), "b.json"), "{");
    const release = await lock();
    journal({ ...start, at: now() });
    await vi.waitFor(() => { expect(states.at(-1)).toMatchObject({ run: { state: "running" }, jobs: [{ title: "From GitHub", steps: [{ costUsd: 1 }, {}, {}, {}, {}, {}] }] }); }, 2000);
    stop.abort();
    await watching;
    await release();
    expect(calls).toEqual(["work"]);
  });

  it("tells when a stalled step is tried again", async () => {
    await mkdir(dirname(stallsPath({ home, repo })), { recursive: true });
    await writeFile(stallsPath({ home, repo }), JSON.stringify({ "issue-1 build 1": { count: 1, until: 1e12 } }));
    await once();
    expect(states[0]?.jobs[0]?.nextTry).toBe(new Date(1e12).toISOString());
  });

  it("goes on with what it knows when the jobs cannot be read, and says so", async () => {
    answer = { code: 1, stderr: "no network\n" };
    await expect(once()).rejects.toThrow("no network");
    journal({ at: now(), type: "run-started", v: 1 }, { at: now(), type: "jobs", board: board("Known") });
    await once();
    expect(states).toMatchObject([{ notice: "the jobs could not be read again: no network", jobs: [{ title: "Known" }] }]);
  });

  it("asks to upgrade an older spine", async () => {
    for (const stdout of ['{"gate":[]}', "not json"]) {
      answer = { stdout };
      await expect(once()).rejects.toThrow("sudo node dist/cli/index.js install");
    }
  });
});

describe("openFile", () => {
  it("reads what an agent wrote, and only what the state offers", async () => {
    const write = async (path: string): Promise<string> => {
      const target = join(home, ".okala/o/r/jobs/issue-1", path);
      await mkdir(dirname(target), { recursive: true });
      return target;
    };
    const ended = (stage: "spec" | "design" | "intake" | "build", agent: string, round: number): ActivityEvent[] => [
      { at: now(), type: "step-started", job: "issue-1", stage, agent, round, model: "opus" }, { at: now(), type: "step-ended", job: "issue-1", stage, agent, round, ok: true, reason: "", costUsd: 0 },
    ];
    await writeFile(await write("spec.md"), "# Spec");
    await writeFile(join(home, "secret"), "secret");
    await symlink(join(home, "secret"), await write("design.md"));
    execFileSync("mkfifo", [await write("intake.md")]);
    await writeFile(await write("round-1/build.md"), "");
    await truncate(await write("round-1/build.md"), 1024 * 1024 + 1);
    await writeFile(await write("job.json"), "{}");
    journal({ at: now(), type: "run-started", v: 1 }, ...ended("spec", "spec-writer", 0), ...ended("design", "architect", 0), ...ended("intake", "intake", 0), ...ended("build", "builder", 1)).close();
    await once();
    const [state] = states;
    if (state === undefined) throw new Error("no state");
    const ask = async (request: unknown) => (await openFile(deps(), state, typeof request === "string" ? request : JSON.stringify(request)))?.file;
    expect(await ask({ job: "issue-1", path: "spec.md" })).toEqual({ job: "issue-1", path: "spec.md", text: "# Spec" });
    for (const path of ["design.md", "intake.md", "round-1/build.md"]) expect(await ask({ job: "issue-1", path }), path).toEqual({ job: "issue-1", path, text: null });
    for (const other of [{ job: "issue-1", path: "job.json" }, { job: "issue-1", path: "../../secret" }, { job: "issue-2", path: "spec.md" }, {}, "not json"]) expect(await ask(other)).toBeUndefined();
  });
});
