/** What only the isolated layout guarantees (decision 023). */
import { execFile } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { acquireLock } from "../../src/io/job-store.js";
import { harness, type Harness } from "./harness.js";

const exec = promisify(execFile);
const ID = "issue-1";

async function git(cwd: string, ...args: string[]): Promise<string> {
  return (await exec("git", args, { cwd })).stdout.trim();
}

/** An isolated low-risk job at `build`. */
async function atBuild(): Promise<Harness> {
  const h = await harness("", "isolated");
  h.github.openIssue({ title: "Fix it", labels: ["okala"] });
  await h.spine.create(1);
  await h.agent(ID, "intake.md", "agent: intake\nverdict: ACCEPT\nrisk: low\nkind: chore\nsurfaces: [security]");
  await h.spine.route(ID);
  await h.agent(ID, "spec.md", "agent: spec-writer");
  expect((await h.spine.advance(ID)).line).toBe("ok issue-1 build");
  return h;
}

async function atGate(files: Record<string, string>): Promise<Harness> {
  const h = await atBuild();
  await h.build(ID, files);
  await h.agent(ID, "round-1/build.md", "agent: builder\nverdict: READY");
  expect((await h.spine.advance(ID)).line).toBe("ok issue-1 gate");
  return h;
}

async function toMerging(h: Harness): Promise<void> {
  expect((await h.spine.gate(ID)).line).toBe("ok issue-1 review");
  for (const name of ["code", "security"]) await h.agent(ID, `round-1/review-${name}.md`, `agent: reviewer-${name}\nverdict: PASS`);
  await h.spine.advance(ID);
  await h.agent(ID, "round-1/approve.md", "agent: approver\nverdict: APPROVE");
  expect((await h.spine.advance(ID)).line).toBe("ok issue-1 merging");
}

describe("isolated agents", () => {
  it("tells the orchestrator the agents' own paths, not the spine's", async () => {
    const h = await harness("", "isolated");
    h.github.openIssue({ title: "Fix it", labels: ["okala"] });
    expect((await h.spine.create(1)).line).toBe(`ok issue-1 intake worktree=${h.worktree(ID)}`);
    expect(h.worktree(ID)).not.toBe(h.spineWorktree(ID));
    expect((await h.spine.route(ID)).line).toContain(h.agentStore.jobDir(ID));
    expect(await h.agentStore.readFile(ID, "issue.md")).toBe(await h.store.readFile(ID, "issue.md"));
  });

  it("ignores commits made after the build was handed over", async () => {
    const h = await atGate({ "src/a.ts": "a\n" });
    const handed = await git(h.spineWorktree(ID), "rev-parse", "HEAD");
    await h.build(ID, { "src/late.ts": "late\n" });
    await toMerging(h);
    expect((await h.spine.merge(ID)).line).toBe("ok issue-1 merged");
    expect(await git(h.bare, "rev-parse", "agent/issue-1")).toBe(handed);
  });

  it("commits the spec it judged, not the agent's later copy, and gives the builder that commit", async () => {
    const h = await atBuild();
    await h.agent(ID, "spec.md", "agent: spec-writer", "- rewritten");
    await h.build(ID, { "src/a.ts": "a\n" });
    await h.agent(ID, "round-1/build.md", "agent: builder\nverdict: READY");
    await h.spine.advance(ID);
    expect(await git(h.spineWorktree(ID), "show", "HEAD:docs/specs/issue-1/spec.md")).toBe("## Summary\n- done");
    expect(await git(h.worktree(ID), "rev-parse", "HEAD")).toBe(await git(h.spineWorktree(ID), "rev-parse", "HEAD"));
  });

  it("never reads the git folder the agent controls", async () => {
    const h = await atBuild();
    const marker = join(h.agentStore.root, "ran");
    await h.build(ID, { "src/a.ts": "a\n" });
    // Even with a hostile config in the agent's clone, the spine's own commands stay clean.
    await git(h.worktree(ID), "config", "core.fsmonitor", `echo x >> ${marker}; false`);
    await h.agent(ID, "round-1/build.md", "agent: builder\nverdict: READY");
    await h.spine.advance(ID);
    const ranByAgentSide = await readFile(marker, "utf8").catch(() => "");
    await toMerging(h);
    expect(await readFile(marker, "utf8").catch(() => "")).toBe(ranByAgentSide);
    expect(await git(h.spineWorktree(ID), "config", "--get-all", "core.fsmonitor").catch(() => "none")).toBe("none");
  });

  it("keeps the intake it routed when the agent rewrites its copy", async () => {
    const h = await harness("", "isolated");
    h.github.openIssue({ title: "Fix it", labels: ["okala"] });
    await h.spine.create(1);
    await h.agent(ID, "intake.md", "agent: intake\nverdict: ACCEPT\nrisk: low\nkind: chore\nsurfaces: [security]");
    await h.spine.route(ID);
    await h.agent(ID, "intake.md", "agent: intake\nverdict: ACCEPT\nrisk: low\nkind: chore\nsurfaces: []");
    h.github.addComment(1, "mikamboo", "/risk medium");
    await h.spine.sync();
    expect(Object.keys((await h.store.read(ID)).routing?.reviewers ?? {})).toContain("security");
  });

  it("gives the builder the new base when it conflicts, so it can resolve it", async () => {
    const h = await atGate({ "src/index.ts": "export const answer = 1;\n" });
    await toMerging(h);
    await h.pushToMain({ "src/index.ts": "export const answer = 2;\n" });
    expect((await h.spine.merge(ID)).line).toMatch(/needs-human.*conflicts/);
    expect(await git(h.worktree(ID), "show", "origin/main:src/index.ts")).toBe("export const answer = 2;");
  });

  it("shows the builder the checks report", async () => {
    const h = await atGate({ FAIL: "" });
    expect((await h.spine.gate(ID)).line).toBe("ok issue-1 build");
    expect(await h.agentStore.readFile(ID, "round-1/checks.md")).toContain("FAIL marker present");
  });

  it("waits, without moving the job, while another gate runs", async () => {
    const h = await atGate({ "src/a.ts": "a\n" });
    const release = await acquireLock(h.checksLock);
    expect((await h.spine.gate(ID)).line).toBe("waiting issue-1: another job is running its checks");
    expect((await h.store.read(ID)).stage).toBe("gate");
    await release();
    expect((await h.spine.gate(ID)).line).toBe("ok issue-1 review");
  });

  it("asks the builder to commit when its worktree is dirty", async () => {
    const h = await atBuild();
    await mkdir(join(h.worktree(ID), "src"), { recursive: true });
    await writeFile(join(h.worktree(ID), "src/new.ts"), "x\n");
    await h.agent(ID, "round-1/build.md", "agent: builder\nverdict: READY");
    expect((await h.spine.advance(ID)).line).toMatch(/uncommitted changes/);
  });
});
