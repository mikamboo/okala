import { mkdir, mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import type { ActivityEvent } from "../../src/core/activity.js";
import type { Board } from "../../src/core/board.js";
import type { AgentWork, RunSettings, Work } from "../../src/core/work.js";
import { claudeTokenPath } from "../../src/ops/admin.js";
import { activityPath, chat, runRepo, sessionsDir, status, type LaunchRequest, type LaunchResult, type RunDeps } from "../../src/ops/run.js";
import type { RunResult } from "../../src/ops/system.js";
import { plainLine } from "../../src/ops/terminal.js";

const repo = { owner: "o", repo: "r", baseBranch: "main" };
const idle: Work = { gate: [], merge: [], agents: [], start: [] };
const agentsAt = (stage: AgentWork["stage"], runs: AgentWork["runs"], more: Partial<AgentWork> = {}): Work => ({ ...idle, agents: [{ id: "issue-1", stage, round: 1, runs, leftUsd: 20, ...more }] });
const builder = { agent: "builder", model: "opus", file: "round-1/build.md" };
const building = agentsAt("build", [builder]);
const reviewing = agentsAt("review", [{ agent: "reviewer-code", model: "sonnet", file: "round-1/review-code.md" }, { agent: "reviewer-security", model: "opus", file: "round-1/review-security.md" }]);
const result = (more: object = {}): string => JSON.stringify({ type: "result", session_id: "s1", total_cost_usd: 0.5, is_error: false, subtype: "success", result: "done", ...more });

const board: Board = { jobs: [{ id: "issue-1", issue: 1, title: "One", stage: "build", round: 2, risk: "low", design: "skip", pr: null, costUsd: 0, waiting: null, pause: null, history: [] }], queued: [], unreadable: [], limits: { maxUsdPerJob: 5, maxUsdPerRun: 15, maxRounds: 3 } };
const journal = async (): Promise<ActivityEvent[]> => (await readFile(activityPath(home, repo), "utf8")).trim().split("\n").map((line) => JSON.parse(line) as ActivityEvent);

let home: string;
let works: Work[];
let settings: RunSettings;
let jobs: string[][];
let answers: Map<string, Partial<RunResult>>;
let launches: LaunchRequest[];
let outcome: LaunchResult;
let now: number;
let lines: string[];

const deps = (): RunDeps => ({
  home,
  repo,
  now: () => now,
  out: (line, kind) => lines.push(plainLine(line, kind)),
  job: (args) => {
    jobs.push([...args]);
    const command = args[0] ?? "";
    const canned = answers.get(command);
    if (canned !== undefined) return Promise.resolve({ code: 0, stdout: "", stderr: "", ...canned });
    const stdout =
      command === "work" ? JSON.stringify({ ...(works.length > 1 ? works.shift() : works[0]), board })
      : command === "settings" ? JSON.stringify(settings)
      : command === "cost" ? `ok ${args[1] ?? ""} cost=$${args[2] ?? ""}\n`
      : `ok ${args.join(" ")}\n`;
    return Promise.resolve({ code: 0, stdout, stderr: "" });
  },
  launch: (request) => {
    launches.push(request);
    return Promise.resolve(outcome);
  },
});
const run = (force = false): Promise<boolean> => runRepo(deps(), { force });
const calls = (): string[] => jobs.map((args) => args.join(" "));
const flag = (request: LaunchRequest | undefined, name: string): string => request?.args[request.args.indexOf(name) + 1] ?? "";
const MINUTE = 60_000;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "okala-run-"));
  await mkdir(join(home, ".local/bin"), { recursive: true });
  await writeFile(join(home, ".local/bin/claude"), "", { mode: 0o755 });
  works = [idle];
  settings = {
    orchestrator: "claude-code", model: "sonnet", maxUsdPerRun: 15, stepTimeoutMinutes: 30, scheduleEvery: "10m",
    baseBranch: "main", checks: ".okala/checks.sh", maxRounds: 3, maxChangedLines: 400, protectedPaths: [], surfaces: [],
  };
  jobs = [];
  answers = new Map();
  launches = [];
  outcome = { code: 0, stdout: result(), stderr: "", ended: "exit" };
  now = Date.parse("2026-12-26T10:00:00Z");
  lines = [];
});

describe("runRepo", () => {
  it("syncs, then costs nothing when no job can move", async () => {
    expect(await run()).toBe(true);
    expect(calls()).toEqual(["sync", "work"]);
    expect(lines.at(-1)).toMatch(/Nothing more to do/);
  });

  it("runs merges and gates itself, without Claude", async () => {
    works = [{ ...idle, gate: ["issue-1"], merge: ["issue-2"] }, { ...idle, gate: ["issue-1"] }, idle];
    expect(await run()).toBe(true);
    expect(calls()).toEqual(["sync", "work", "merge issue-2", "work", "gate issue-1", "work"]);
    expect(launches).toEqual([]);
  });

  it("takes a job from the issue to the merge in one pass", async () => {
    works = [
      { ...idle, start: [1] },
      agentsAt("intake", [{ agent: "intake", model: "opus", file: "intake.md" }], { round: 0 }),
      building,
      { ...idle, gate: ["issue-1"] },
      reviewing,
      { ...idle, merge: ["issue-1"] },
      idle,
    ];
    expect(await run()).toBe(true);
    expect(calls().filter((call) => call !== "work")).toEqual([
      "sync", "settings", "create 1", "cost issue-1 0.5", "route issue-1", "cost issue-1 0.5", "advance issue-1", "gate issue-1", "cost issue-1 1", "advance issue-1", "merge issue-1",
    ]);
    expect(launches).toHaveLength(4);
  });

  it("runs the gate again when the job comes back to it in a later round", async () => {
    const gate = { ...idle, gate: ["issue-1"] };
    works = [gate, reviewing, agentsAt("build", [builder], { round: 2 }), gate, idle];
    await run();
    expect(calls().filter((call) => call === "gate issue-1")).toHaveLength(2);
  });

  it("starts each agent in the job's worktree, with the login and nothing else of the caller", async () => {
    works = [building, idle];
    const jobDir = join(home, ".okala/o/r/jobs/issue-1");
    await mkdir(join(jobDir, "round-1"), { recursive: true });
    await writeFile(join(jobDir, "round-1/checks.md"), "");
    await mkdir(dirname(claudeTokenPath(home)), { recursive: true });
    await writeFile(claudeTokenPath(home), "sk-ant-oat01-x\n");
    expect(await run()).toBe(true);
    const [request] = launches;
    expect(request?.file).toBe(join(home, ".local/bin/claude"));
    expect(request?.cwd).toBe(join(home, ".okala/o/r/worktrees/issue-1"));
    expect(flag(request, "-p")).toMatch(/^Agent: builder[\s\S]*- round-1\/checks\.md/);
    expect(Object.keys(request?.env ?? {}).filter((name) => /^(HOME|CLAUDE_CODE_OAUTH_TOKEN|GIT_AUTHOR_NAME)$/.test(name))).toHaveLength(3);
    expect(request?.timeoutMs).toBe(60 * MINUTE);
    expect(JSON.stringify(lines)).not.toContain("sk-ant");
  });

  it("runs the reviewers together, on one shared budget", async () => {
    works = [agentsAt("review", reviewing.agents[0]?.runs ?? [], { leftUsd: 3 }), idle];
    let together = 0;
    let most = 0;
    const base = deps();
    await runRepo({ ...base, launch: async (request, onLine) => {
      most = Math.max(most, ++together);
      await new Promise((resolve) => setTimeout(resolve, 5));
      together--;
      return base.launch(request, onLine);
    } }, { force: false });
    expect(most).toBe(2);
    expect(launches.map((request) => `${flag(request, "--model")} ${flag(request, "--max-budget-usd")}`).sort()).toEqual(["opus 1.50", "sonnet 1.50"]);
  });

  it("only lets the spine judge files that are already there", async () => {
    works = [agentsAt("review", []), idle];
    await run();
    expect(launches).toEqual([]);
    expect(calls()).toContain("advance issue-1");
  });

  it("keeps a journal of every session", async () => {
    works = [building, idle];
    await run();
    const [name] = await readdir(sessionsDir(home, repo));
    expect(JSON.parse(await readFile(join(sessionsDir(home, repo), name ?? ""), "utf8"))).toMatchObject({ job: "issue-1", stage: "build", round: 1, agent: "builder", model: "opus", ok: true, costUsd: 0.5 });
    expect(lines.join("\n")).toMatch(/issue-1: builder is done \(.*, \$0\.50\)/);
  });

  it("tells what it does as it happens", async () => {
    works = [building, { ...idle, gate: ["issue-1"] }, idle];
    const base = deps();
    let during: ActivityEvent[] = [];
    await runRepo({ ...base, launch: async (request, onLine) => {
      const use = { type: "tool_use", name: "Edit", input: { file_path: join(request.cwd, "src/a.ts"), new_string: "content" } };
      expect(onLine(JSON.stringify({ type: "assistant", message: { content: [use] } }))).toBe(false);
      expect(onLine(result())).toBe(true);
      during = await journal();
      now += MINUTE;
      return base.launch(request, onLine);
    } }, { force: false });
    const at = "2026-12-26T10:00:00.000Z";
    const later = "2026-12-26T10:01:00.000Z";
    const step = { job: "issue-1", stage: "build", round: 1, agent: "builder" };
    expect(during).toEqual([
      { type: "run-started", at, v: 1 },
      { type: "jobs", at, board },
      { type: "step-started", at, ...step, model: "opus" },
      { type: "action", at, job: "issue-1", agent: "builder", tool: "Edit", target: "src/a.ts" },
    ]);
    // The board did not change: it is not repeated.
    expect((await journal()).slice(4)).toEqual([
      { type: "step-ended", at: later, ...step, ok: true, reason: "", costUsd: 0.5 },
      { type: "step-started", at: later, job: "issue-1", stage: "gate", round: 2, agent: null, model: null },
      { type: "step-ended", at: later, job: "issue-1", stage: "gate", round: 2, agent: null, ok: true, reason: "", costUsd: null },
      { type: "run-ended", at: later, healthy: true, spentUsd: 0.5 },
    ]);
  });

  it("tells what went wrong, and ends its journal even then", async () => {
    works = [building, { ...idle, gate: ["issue-1"] }, { ...idle, merge: ["issue-1"] }, idle];
    outcome = { code: 1, stdout: result({ is_error: true, result: "You've hit\u001b[2J your limit", total_cost_usd: 0 }), stderr: "", ended: "exit" };
    answers.set("gate", { stdout: "waiting issue-1: another job runs its checks\n" });
    answers.set("merge", { code: 1, stderr: "okala: disk full" });
    expect(await run()).toBe(false);
    const ends = (await journal()).filter((event) => event.type === "step-ended");
    expect(ends.map(({ ok, reason }) => [ok, reason])).toEqual([[false, "You've hit[2J your limit"], [false, "waiting issue-1: another job runs its checks"], [false, "okala: disk full"]]);
    answers = new Map([["work", { stdout: "nonsense" }]]);
    await expect(run()).rejects.toThrow();
    expect((await journal()).map(({ type }) => type)).toEqual(["run-started", "run-ended"]);
    expect((await journal()).at(-1)).toMatchObject({ healthy: false });
  });

  it("does its work even when it cannot tell", async () => {
    works = [building, idle];
    await mkdir(activityPath(home, repo), { recursive: true });
    expect(await run()).toBe(true);
    expect(calls()).toContain("advance issue-1");
    expect(lines.filter((line) => line.includes("activity"))).toHaveLength(1);
  });

  it("stops at the budget of the run, but not the gates", async () => {
    settings = { ...settings, maxUsdPerRun: 0.55 };
    works = [building, { ...reviewing, gate: ["issue-2"] }, reviewing];
    expect(await run()).toBe(true);
    expect(launches).toHaveLength(1);
    expect(calls()).toContain("gate issue-2");
    expect(lines.join("\n")).toMatch(/issue-1 review 1: the budget of this run is used \(\$0\.50 of \$0\.55\)/);
    works = [agentsAt("build", [builder], { leftUsd: 0.05 })];
    settings = { ...settings, maxUsdPerRun: 15 };
    await run();
    expect(launches).toHaveLength(1);
    expect(lines.join("\n")).toMatch(/raise budget\.max_usd_per_job on main/);
  });

  it("leaves a job the spine paused for its budget", async () => {
    works = [building, idle];
    answers.set("cost", { stdout: "ok issue-1 needs-human\n" });
    expect(await run()).toBe(true);
    expect(calls()).not.toContain("advance issue-1");
    expect(lines).toContain("! issue-1 needs you: read the last comment of okala on GitHub");
  });

  it("waits longer and longer when an agent moves nothing, unless forced", async () => {
    works = [building];
    outcome = { code: 1, stdout: result({ is_error: true, result: "You've hit your session limit", total_cost_usd: 0 }), stderr: "", ended: "exit" };
    expect(await run()).toBe(false);
    expect(lines.join("\n")).toContain("session limit");
    expect(launches).toHaveLength(1);
    now += 9 * MINUTE;
    expect(await run()).toBe(true);
    expect(launches).toHaveLength(1);
    expect(lines.join("\n")).toMatch(/no progress in the last try\. Next try in 1 min, or now with okala run --force/);
    now += 2 * MINUTE;
    await run();
    now += 15 * MINUTE;
    await run();
    expect(launches).toHaveLength(2);
    expect(lines.join("\n")).toContain("last 2 tries");
    for (let i = 0; i < 12; i++) await run(true);
    expect(launches).toHaveLength(14);
    now += 6 * 60 * MINUTE + 1;
    await run();
    expect(launches).toHaveLength(15);
  });

  it("does not make one job wait for another, or after a move", async () => {
    works = [building];
    await run();
    works = [{ ...idle, agents: [...building.agents, ...agentsAt("spec", [{ agent: "spec-writer", model: "opus", file: "spec.md" }], { id: "issue-2" }).agents] }, building];
    works.unshift(works[0] ?? idle);
    await run();
    expect(launches).toHaveLength(2);
    expect(flag(launches[1], "-p")).toContain("Job: issue-2");
    works = [building, idle];
    await run(true);
    works = [building, idle];
    await run();
    expect(launches).toHaveLength(4);
  });

  it("runs one pass at a time per repository", async () => {
    works = [building, idle];
    let second: Promise<boolean> | undefined;
    const first = deps();
    await runRepo({ ...first, launch: async (request, onLine) => {
      second = run();
      await second;
      return first.launch(request, onLine);
    } }, { force: false });
    expect(await second).toBe(true);
    expect(launches).toHaveLength(1);
    expect(lines.join("\n")).toMatch(/already running/);
  });

  it("reports what stops every session from starting", async () => {
    works = [building];
    settings = { ...settings, orchestrator: "hermes" };
    await expect(run()).rejects.toThrow(/hermes.*not available/);
    settings = { ...settings, orchestrator: "claude-code" };
    home = await mkdtemp(join(tmpdir(), "okala-run-"));
    await expect(run()).rejects.toThrow(/Claude Code is not installed/);
    expect(launches).toEqual([]);
  });

  it("does not let one job in trouble hold the others", async () => {
    works = [{ ...building, gate: ["issue-2"] }, { ...building, gate: ["issue-2"] }, idle];
    answers.set("gate", { code: 1, stderr: "okala: unexpected error: disk full" });
    expect(await run()).toBe(false);
    expect(lines.join("\n")).toContain("issue-2 gate: okala: unexpected error: disk full");
    expect(launches).toHaveLength(1);
  });

  it("ends the pass when someone stops it, books what was spent, and does not call it a failure to move", async () => {
    works = [building];
    outcome = { code: 143, stdout: result({ total_cost_usd: 0.2 }), stderr: "", ended: "stopped" };
    expect(await run()).toBe(false);
    expect(calls()).toContain("cost issue-1 0.2");
    expect(calls()).not.toContain("advance issue-1");
    await run();
    expect(launches).toHaveLength(2);
  });

  it("stops on a spine error, but not on a refused gate", async () => {
    works = [{ ...idle, gate: ["issue-1"] }];
    answers.set("gate", { code: 3, stdout: "refused issue-1: not at gate\n" });
    expect(await run()).toBe(true);
    expect(calls()).toEqual(["sync", "work", "gate issue-1", "work"]);
    expect(lines.join("\n")).toContain("issue-1 did not move: not at gate");
    answers.set("sync", { code: 2, stderr: "okala: no GitHub token\n" });
    await expect(run()).rejects.toThrow("okala: no GitHub token");
    answers = new Map([["work", { stdout: "nonsense" }]]);
    await expect(run()).rejects.toThrow(/unexpected answer.*sudo node dist\/cli\/index\.js install/);
  });

  it("counts a session that says nothing as all it could spend, for the run", async () => {
    settings = { ...settings, maxUsdPerRun: 5 };
    works = [building, reviewing];
    outcome = { code: null, stdout: "", stderr: "", ended: "timeout" };
    expect(await run()).toBe(false);
    expect(launches).toHaveLength(1);
    expect(lines.join("\n")).toMatch(/builder failed \(.*, cost unknown\): stopped at the time limit/);
    expect(lines.join("\n")).toMatch(/budget of this run is used \(\$5\.00 of \$5\)/);
    works = [building];
    outcome = { code: 1, stdout: "", stderr: "boom", ended: "exit" };
    expect(await run(true)).toBe(false);
    expect(lines.join("\n")).toMatch(/boom/);
  });

  it("keeps the last 200 sessions", async () => {
    works = [building, idle];
    await mkdir(sessionsDir(home, repo), { recursive: true });
    for (let i = 0; i < 210; i++) await writeFile(join(sessionsDir(home, repo), `2020-01-01T00-00-00-${String(i).padStart(3, "0")}Z.json`), "{}");
    await run();
    expect(await readdir(sessionsDir(home, repo))).toHaveLength(200);
  });
});

describe("status", () => {
  it("shows the jobs, the last session and what waits, and changes nothing", async () => {
    answers.set("summary", { stdout: "issue-1 build round=1 pr=#2 cost=$0.25\n" });
    await status(deps());
    expect(lines).toEqual(["o/r", "issue-1 build, round 1, PR #2, $0.25"]);
    works = [building];
    await run();
    lines = [];
    jobs = [];
    await status(deps());
    expect(lines[2]).toMatch(/^Last session: builder on issue-1, .*, \$0\.50, done$/);
    expect(lines.slice(3)).toEqual(["issue-1 build 1: no progress. Next try in 10 min, or now with okala run --force."]);
    expect(calls()).toEqual(["summary"]);
    answers.set("summary", { stdout: "" });
    lines = [];
    now += 11 * MINUTE;
    await status(deps());
    expect(lines).toHaveLength(3);
    expect(lines[1]).toMatch(/^No job yet\./);
  });
});

describe("chat", () => {
  it("opens an interactive session that asks before it acts", async () => {
    const request = await chat(deps());
    expect(request.args).not.toContain("-p");
    expect(request.args).toEqual(expect.arrayContaining(["--model", "sonnet", "--permission-mode", "default"]));
    expect(request.cwd).toBe(join(home, ".okala/o/r"));
  });
});
