import { execFile } from "node:child_process";
import { rm } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";
import { OKALA_MARKER } from "../../src/core/commands.js";
import { harness, isolatedByDefault, type Harness } from "./harness.js";

const exec = promisify(execFile);
const ID = "issue-1";

async function startJob(h: Harness, labels: string[] = ["okala"], author = "mikamboo"): Promise<void> {
  h.github.openIssue({ title: "Add a slugify helper", body: "Please add slugify().", author, labels });
  expect((await h.spine.create(1)).line).toMatch(/^ok issue-1 intake/);
}

async function acceptAs(h: Harness, risk: string, kind: string, surfaces = "[]"): Promise<void> {
  await h.agent(ID, "intake.md", `agent: intake\nverdict: ACCEPT\nrisk: ${risk}\nkind: ${kind}\nsurfaces: ${surfaces}`);
  expect((await h.spine.route(ID)).line).toBe("ok issue-1 spec");
}

/** From build to approve, with a clean change and a passing code review. */
async function buildAndReview(h: Harness, files: Record<string, string> = { "src/slug.ts": "export const slug = 1;\n" }): Promise<void> {
  const round = (await h.store.read(ID)).round;
  await h.build(ID, files);
  await h.agent(ID, `round-${String(round)}/build.md`, "agent: builder\nverdict: READY");
  expect((await h.spine.advance(ID)).line).toBe("ok issue-1 gate");
  expect((await h.spine.gate(ID)).line).toBe("ok issue-1 review");
  await h.agent(ID, `round-${String(round)}/review-code.md`, "agent: reviewer-code\nverdict: PASS");
  expect((await h.spine.advance(ID)).line).toBe("ok issue-1 approve");
}

function labels(h: Harness, issue = 1): readonly string[] {
  return h.github.issues.get(issue)?.labels ?? [];
}

function lastComment(h: Harness, issue = 1): string {
  return h.github.comments.get(issue)?.at(-1)?.body ?? "";
}

describe("spine scenarios", () => {
  it("takes a low-risk chore from issue to auto-merge", async () => {
    const h = await harness();
    await startJob(h, ["okala", "kind/chore"]);
    expect(await h.spine.queue()).toEqual(["issue-1 intake round=0"]);
    expect(await h.store.readFile(ID, "issue.md")).toContain("Please add slugify().");

    await acceptAs(h, "low", "chore");
    expect(labels(h)).toEqual(expect.arrayContaining(["status/spec", "kind/chore", "risk/low"]));

    await h.agent(ID, "spec.md", "agent: spec-writer");
    expect((await h.spine.advance(ID)).line).toBe("ok issue-1 build");
    await buildAndReview(h);
    await h.agent(ID, "round-1/approve.md", "agent: approver\nverdict: APPROVE");
    expect((await h.spine.advance(ID)).line).toBe("ok issue-1 merging");
    expect((await h.spine.merge(ID)).line).toBe("ok issue-1 merged");

    const pr = h.github.pulls.get(2);
    expect(pr).toMatchObject({ merged: true, mergedBy: "okala-bot", draft: false, head: "agent/issue-1" });
    expect(h.github.log.filter((l) => /^(pr|ready|merge) /.test(l))).toEqual(["pr #2 draft", "ready #2", "merge #2 squash"]);
    expect(h.github.mergeMessages.get(2)).toBe("Closes #1\n\nOkala-Job: issue-1\nOkala-Risk: low\nOkala-Builder: opus, 1 round\nOkala-Reviewer: code (haiku) PASS\nOkala-Approver: opus APPROVE");
    expect(labels(h).filter((l) => l.startsWith("status/"))).toEqual([]);
    expect((await h.store.read(ID)).stage).toBe("merged");
    expect(await h.store.readFile(ID, "round-1/checks.md")).toContain("verdict: PASS");
    expect(await h.spine.summary()).toEqual(["issue-1 merged round=1 pr=#2 cost=$0.00"]);
  });

  it("commits the spec with the code, again in each round, outside the size limit", async () => {
    const h = await harness("merge: { max_changed_lines: 5 }\nprotected_paths: [docs/**]");
    const path = "docs/specs/issue-1/spec.md";
    const spec = `- slugify\n\n## Acceptance criteria\n${Array.from({ length: 20 }, (_, i) => `- criterion ${String(i)}`).join("\n")}`;
    await startJob(h);
    await acceptAs(h, "low", "chore");
    await h.agent(ID, "spec.md", "agent: spec-writer", spec);
    expect((await h.spine.advance(ID)).line).toBe("ok issue-1 build");
    await h.build(ID, { FAIL: "" });
    await h.agent(ID, "round-1/build.md", "agent: builder\nverdict: READY");
    expect((await h.spine.advance(ID)).line).toBe("ok issue-1 gate");
    const show = async (): Promise<string> => (await exec("git", ["show", `agent/issue-1:${path}`], { cwd: h.bare })).stdout;
    expect(await show()).toBe(`## Summary\n${spec}\n`);
    expect(h.github.issues.get(2)?.body).toContain(`\`${path}\``);
    expect((await h.spine.gate(ID)).line).toBe("ok issue-1 build");

    // The builder works on top of okala's commit; its own version of the spec does not last.
    await rm(join(h.worktree(ID), "FAIL"));
    await buildAndReview(h, { "src/slug.ts": "x\n", [path]: "an easier spec\n" });
    expect(await show()).toBe(`## Summary\n${spec}\n`);
    await h.agent(ID, "round-2/approve.md", "agent: approver\nverdict: APPROVE");
    expect((await h.spine.advance(ID)).line).toBe("ok issue-1 merging");
    expect((await h.spine.merge(ID)).line).toBe("ok issue-1 merged");
  });

  it("pauses a job whose spec has no place in the repository", async () => {
    const h = await harness();
    await startJob(h);
    await acceptAs(h, "low", "chore");
    await h.agent(ID, "spec.md", "agent: spec-writer");
    await h.spine.advance(ID);
    await h.build(ID, { docs: "a file, not a folder\n" });
    await h.agent(ID, "round-1/build.md", "agent: builder\nverdict: READY");
    expect((await h.spine.advance(ID)).line).toMatch(/needs-human: okala cannot commit the spec under docs\/specs\/issue-1/);
    expect(h.github.pulls.size).toBe(0);
  });

  it("stops a high-risk feature at G1 and G2 until an owner approves", async () => {
    const h = await harness();
    await startJob(h);
    await acceptAs(h, "high", "feature");

    await h.agent(ID, "spec.md", "agent: spec-writer", "- slugify(text): string");
    expect((await h.spine.advance(ID)).line).toBe("ok issue-1 needs-human (g1): G1: approve the spec");
    expect(labels(h)).toContain("needs-human");
    expect(lastComment(h)).toContain("/approve");
    expect(lastComment(h)).toContain("<summary>Full spec</summary>\n\n## Summary\n- slugify(text): string");

    // A third party cannot approve; an owner can.
    h.github.addComment(1, "mallory", "/approve");
    expect(await h.spine.sync()).toEqual(["ok issue-1 needs-human"]);
    h.github.addComment(1, "mikamboo", "/approve");
    expect(await h.spine.sync()).toEqual(["ok issue-1 design (G1 approved)"]);
    expect(labels(h)).not.toContain("needs-human");

    await h.agent(ID, "design.md", "agent: architect");
    expect((await h.spine.advance(ID)).line).toMatch(/needs-human \(g2\)/);
    expect(lastComment(h)).toContain("<summary>Full design</summary>");
    h.github.addComment(1, "MikAmboo", "/approve");
    expect(await h.spine.sync()).toEqual(["ok issue-1 build (G2 approved)"]);
    expect((await h.store.read(ID)).round).toBe(1);
  });

  it("sends /revise feedback back to the spec writer at G1", async () => {
    const h = await harness();
    await startJob(h);
    await acceptAs(h, "high", "feature");
    await h.agent(ID, "spec.md", "agent: spec-writer");
    await h.spine.advance(ID);
    h.github.addComment(1, "mikamboo", "/revise Handle accents.\nKeep it pure.");
    expect(await h.spine.sync()).toEqual(["ok issue-1 spec (revise → spec)"]);
    expect(await h.store.readFile(ID, "feedback.md")).toContain("Handle accents.\nKeep it pure.");
    expect((await h.spine.feedback(ID)).line).toMatch(/feedback at .*feedback\.md$/);

    // The spec it judged is history: it cannot reach G1 a second time.
    expect(await h.agentStore.readFile(ID, "spec.md")).toBeNull();
    const reason = (await h.store.read(ID)).history.at(-1)?.reason ?? "";
    const archived = /archived to (history\/spec\.\S+\.md)/.exec(reason)?.[1] ?? "none";
    expect(await h.agentStore.readFile(ID, archived)).toContain("agent: spec-writer");
    expect((await h.spine.work()).agents[0]?.runs).toEqual([{ agent: "spec-writer", model: "opus", file: "spec.md" }]);
    expect((await h.spine.advance(ID)).line).toMatch(/^refused issue-1: waiting for spec-writer/);
  });

  it("gives the reviewers the diff the gate passed, and only the missing ones run", async () => {
    const h = await harness();
    await startJob(h);
    await acceptAs(h, "low", "chore", "[security]");
    await h.agent(ID, "spec.md", "agent: spec-writer");
    await h.spine.advance(ID);
    await h.build(ID, { "src/slug.ts": "export const slug = 1;\n" });
    await h.agent(ID, "round-1/build.md", "agent: builder\nverdict: READY");
    await h.spine.advance(ID);
    await h.spine.gate(ID);
    const diff = await h.agentStore.readFile(ID, "round-1/diff.patch");
    expect(diff).toContain("+++ b/src/slug.ts");
    expect(diff).toContain("+export const slug = 1;");

    await h.agent(ID, "round-1/review-code.md", "agent: reviewer-code\nverdict: PASS");
    expect((await h.spine.work()).agents).toEqual([
      { id: ID, stage: "review", round: 1, leftUsd: h.config.budget.maxUsdPerJob, runs: [{ agent: "reviewer-security", model: "opus", file: "round-1/review-security.md" }] },
    ]);
  });

  it("fails the gate on a protected path, then escalates at max_rounds", async () => {
    const h = await harness("max_rounds: 2\n");
    await startJob(h);
    await acceptAs(h, "low", "chore");
    await h.agent(ID, "spec.md", "agent: spec-writer");
    await h.spine.advance(ID);

    await h.build(ID, { ".okala/checks.sh": "exit 0\n" });
    await h.agent(ID, "round-1/build.md", "agent: builder\nverdict: READY");
    await h.spine.advance(ID);
    expect((await h.spine.gate(ID)).line).toBe("ok issue-1 build");
    expect(lastComment(h)).toContain(".okala/checks.sh is a protected path");
    expect(h.github.ci.get(await headOf(h))?.find((s) => s.name === "okala/checks")?.state).toBe("failure");

    await h.build(ID, { "FAIL": "x" });
    await h.agent(ID, "round-2/build.md", "agent: builder\nverdict: READY");
    await h.spine.advance(ID);
    expect((await h.spine.gate(ID)).line).toMatch(/^ok issue-1 needs-human: .*max_rounds \(2\) reached/);
  });

  it("escalates at G3 when a guard fires (new dependency)", async () => {
    const h = await harness();
    await startJob(h);
    await acceptAs(h, "low", "chore");
    await h.agent(ID, "spec.md", "agent: spec-writer");
    await h.spine.advance(ID);
    await buildAndReview(h, {
      "package.json": JSON.stringify({ name: "witness", dependencies: { zod: "4.0.0", leftpad: "1.0.0" } }, null, 2),
    });
    await h.agent(ID, "round-1/approve.md", "agent: approver\nverdict: APPROVE");
    expect((await h.spine.advance(ID)).line).toMatch(/needs-human \(g3\): package\.json adds leftpad@1\.0\.0/);
    expect(h.github.pulls.get(2)?.merged).toBe(false);
  });

  it("honours /hold, and merge.mode manual", async () => {
    const h = await harness();
    await startJob(h);
    await acceptAs(h, "low", "chore");
    await h.agent(ID, "spec.md", "agent: spec-writer");
    await h.spine.advance(ID);
    await buildAndReview(h);
    h.github.addComment(2, "mikamboo", "/hold");
    expect(await h.spine.sync()).toEqual(["ok issue-1 approve (hold)"]);
    expect(labels(h, 2)).toContain("do-not-merge/hold");
    await h.agent(ID, "round-1/approve.md", "agent: approver\nverdict: APPROVE");
    expect((await h.spine.advance(ID)).line).toBe("ok issue-1 needs-human: the PR is on hold (do-not-merge/hold)");

    const manual = await harness("merge:\n  mode: manual\n");
    await startJob(manual);
    await acceptAs(manual, "low", "chore");
    await manual.agent(ID, "spec.md", "agent: spec-writer");
    await manual.spine.advance(ID);
    await buildAndReview(manual);
    await manual.agent(ID, "round-1/approve.md", "agent: approver\nverdict: APPROVE");
    expect((await manual.spine.advance(ID)).line).toMatch(/needs-human \(g3\): merge\.mode is manual/);
  });

  it("closes the job when a person merges the PR", async () => {
    const h = await harness();
    await startJob(h);
    await acceptAs(h, "low", "chore");
    await h.agent(ID, "spec.md", "agent: spec-writer");
    await h.spine.advance(ID);
    await buildAndReview(h);
    h.github.mergeManually(2, "mikamboo");
    expect(await h.spine.sync()).toEqual(["ok issue-1 merged"]);
    expect(lastComment(h)).toContain("Merged by @mikamboo");
  });

  it("asks for information and resumes intake when the author replies", async () => {
    const h = await harness();
    await startJob(h, ["okala"], "alice");
    await h.agent(ID, "intake.md", "agent: intake\nverdict: NEEDS-INFO", "- Which locale?");
    expect((await h.spine.route(ID)).line).toBe("ok issue-1 needs-info");
    expect(labels(h)).toContain("needs-info");
    expect(lastComment(h)).toContain("Which locale?");

    h.github.addComment(1, "alice", "French.");
    expect(await h.spine.sync()).toEqual(["ok issue-1 intake (author replied)"]);
    expect(labels(h)).not.toContain("needs-info");
    expect(await h.store.readFile(ID, "intake.md")).toBeNull();
    expect(await h.store.readFile(ID, "issue.md")).toContain("French.");
  });

  it("re-syncs with a moved base before merging, then waits for CI", async () => {
    const h = await harness();
    await startJob(h);
    await acceptAs(h, "low", "chore");
    await h.agent(ID, "spec.md", "agent: spec-writer");
    await h.spine.advance(ID);
    await buildAndReview(h);
    await h.agent(ID, "round-1/approve.md", "agent: approver\nverdict: APPROVE");
    await h.spine.advance(ID);

    await h.pushToMain({ "docs.md": "moved\n" });
    expect((await h.spine.merge(ID)).line).toMatch(/^waiting issue-1: pushed the synced branch/);
    const sha = await headOf(h);
    h.github.report(sha, "test", "pending");
    expect((await h.spine.merge(ID)).line).toMatch(/^waiting issue-1: waiting for CI/);
    h.github.report(sha, "test", "success");
    expect((await h.spine.merge(ID)).line).toBe("ok issue-1 merged");
  });

  it("escalates on failed CI and on a conflicting base", async () => {
    const h = await harness();
    await startJob(h);
    await acceptAs(h, "low", "chore");
    await h.agent(ID, "spec.md", "agent: spec-writer");
    await h.spine.advance(ID);
    await buildAndReview(h);
    await h.agent(ID, "round-1/approve.md", "agent: approver\nverdict: APPROVE");
    await h.spine.advance(ID);
    h.github.report(await headOf(h), "test", "failure");
    expect((await h.spine.merge(ID)).line).toMatch(/needs-human: CI failed/);

    const c = await harness();
    await startJob(c);
    await acceptAs(c, "low", "chore");
    await c.agent(ID, "spec.md", "agent: spec-writer");
    await c.spine.advance(ID);
    await buildAndReview(c, { "src/index.ts": "export const answer = 43;\n" });
    await c.agent(ID, "round-1/approve.md", "agent: approver\nverdict: APPROVE");
    await c.spine.advance(ID);
    await c.pushToMain({ "src/index.ts": "export const answer = 44;\n" });
    expect((await c.spine.merge(ID)).line).toMatch(/needs-human: main moved and conflicts/);
  });

  it("refuses moves without evidence and escalates on an invalid agent file", async () => {
    const h = await harness();
    await startJob(h);
    expect((await h.spine.route(ID)).line).toMatch(/^refused issue-1: waiting for intake: intake\.md is missing/);
    expect((await h.spine.advance(ID)).line).toMatch(/refused issue-1: .*use `okala job route issue-1`/);
    expect((await h.spine.create(1)).line).toMatch(/^refused issue-1: job issue-1 already exists/);
    await h.agent(ID, "intake.md", "agent: intake\nverdict: MAYBE");
    expect((await h.spine.route(ID)).line).toMatch(/^ok issue-1 needs-human: invalid agent output/);
  });

  it("rolls a failed create back, so the same create works once the cause is fixed", async () => {
    const h = await harness();
    h.github.openIssue({ title: "Add a slugify helper", author: "mikamboo", labels: ["okala"] });
    const addLabels = h.github.addLabels.bind(h.github);
    h.github.addLabels = () => Promise.reject(new Error("Resource not accessible by personal access token"));
    await expect(h.spine.create(1)).rejects.toThrow(/not accessible/);
    expect((await h.store.list()).jobs).toEqual([]);
    expect(await h.repo.git("branch", "--list", "agent/issue-1")).toBe("");
    expect(await h.repo.git("worktree", "list")).not.toContain("issue-1");

    h.github.addLabels = addLabels;
    expect((await h.spine.create(1)).line).toMatch(/^ok issue-1 intake/);
  });

  it("refuses to start on a closed or unlabeled issue", async () => {
    const h = await harness();
    h.github.openIssue({ title: "no label" });
    expect((await h.spine.create(1)).line).toMatch(/not labeled okala/);
    const closed = h.github.openIssue({ title: "closed", labels: ["okala"] });
    h.github.issues.set(closed.number, { ...closed, state: "closed" });
    expect((await h.spine.create(closed.number)).line).toMatch(/is closed/);
  });

  it("rejects on /reject and when the issue is closed", async () => {
    const h = await harness();
    await startJob(h);
    await acceptAs(h, "low", "chore");
    h.github.addComment(1, "mikamboo", "/reject Out of scope.");
    expect(await h.spine.sync()).toEqual(["ok issue-1 rejected (rejected)"]);
    expect(lastComment(h)).toContain("Out of scope.");
    expect(await h.spine.queue()).toEqual([]);

    const c = await harness();
    await startJob(c);
    const issue = c.github.issues.get(1);
    if (issue !== undefined) c.github.issues.set(1, { ...issue, state: "closed" });
    expect(await c.spine.sync()).toEqual(["ok issue-1 rejected"]);
  });

  it("closes the job's open pull request when it rejects the job", async () => {
    const h = await harness();
    await startJob(h);
    await acceptAs(h, "low", "chore");
    await h.agent(ID, "spec.md", "agent: spec-writer");
    expect((await h.spine.advance(ID)).line).toBe("ok issue-1 build");
    await buildAndReview(h);
    expect(h.github.pulls.get(2)?.state).toBe("open");

    expect((await h.spine.reject(ID, "M2 done")).line).toBe("ok issue-1 rejected");
    expect(h.github.pulls.get(2)?.state).toBe("closed");
    expect(h.github.log).toContain("close #2");
    expect(h.github.issues.get(1)?.state).toBe("open");
  });

  it("re-routes on /risk before build and refuses after", async () => {
    const h = await harness();
    await startJob(h);
    await acceptAs(h, "high", "feature");
    h.github.addComment(1, "mikamboo", "/risk low");
    expect(await h.spine.sync()).toEqual(["ok issue-1 spec (rerouted: risk low, kind feature)"]);
    expect(labels(h)).toEqual(expect.arrayContaining(["risk/low"]));
    expect(labels(h)).not.toContain("risk/high");
    await h.agent(ID, "spec.md", "agent: spec-writer");
    expect((await h.spine.advance(ID)).line).toBe("ok issue-1 build");
    h.github.addComment(1, "mikamboo", "/kind bug");
    await h.spine.sync();
    expect(lastComment(h)).toMatch(/\/kind: risk and kind can change only before build/);
  });

  it("lists new issues in the queue, and answers /retry and stray /approve", async () => {
    const h = await harness();
    h.github.openIssue({ title: "Second", labels: ["okala"] });
    expect(await h.spine.queue()).toEqual(["new #1 Second"]);

    await h.spine.create(1);
    await h.agent(ID, "intake.md", "agent: intake\nverdict: ACCEPT\nrisk: low\nkind: chore");
    await h.spine.route(ID);
    h.github.addComment(1, "mikamboo", "/approve");
    await h.spine.sync();
    expect(lastComment(h)).toContain("nothing is waiting");

    await h.agent(ID, "spec.md", "agent: spec-writer");
    await h.spine.advance(ID);
    await h.agent(ID, "round-1/build.md", "agent: builder\nverdict: BLOCKED", "- Missing API key");
    expect((await h.spine.advance(ID)).line).toMatch(/needs-human: builder blocked: Missing API key/);
    h.github.addComment(1, "mikamboo", "/retry");
    expect(await h.spine.sync()).toEqual(["ok issue-1 build (retry → build)"]);
    expect((await h.store.read(ID)).round).toBe(2);
    expect(h.github.comments.get(1)?.filter((c) => c.author === "okala-bot").every((c) => c.body.startsWith(OKALA_MARKER))).toBe(true);
  });
});


describe("decision 041: /hold cancel lets the job go on", () => {
  /** A job whose approver said APPROVE on round 1, with its PR (#2) on hold. */
  async function approvedOnHold(h: Harness, files?: Record<string, string>): Promise<void> {
    await startJob(h);
    await acceptAs(h, "low", "chore");
    await h.agent(ID, "spec.md", "agent: spec-writer");
    await h.spine.advance(ID);
    await buildAndReview(h, files);
    await h.agent(ID, "round-1/approve.md", "agent: approver\nverdict: APPROVE");
    await h.github.addLabels(2, ["do-not-merge/hold"]);
  }

  it("resumes at approve, without a new agent, then merges", async () => {
    const h = await harness();
    await approvedOnHold(h);
    await h.spine.advance(ID);
    expect(lastComment(h)).toContain("Reply **/hold cancel** to resume at approve (round 1), or **/revise <feedback>**");
    expect(lastComment(h)).toContain("You can also merge the PR yourself.");

    h.github.addComment(2, "mikamboo", "/hold cancel");
    expect(await h.spine.sync()).toEqual(["ok issue-1 approve (hold cancelled → approve, round 1)"]);
    expect(labels(h, 2)).not.toContain("do-not-merge/hold");
    expect(labels(h)).not.toContain("needs-human");
    expect((await h.spine.work()).agents).toMatchObject([{ id: ID, stage: "approve", runs: [] }]);
    expect((await h.spine.advance(ID)).line).toBe("ok issue-1 merging");
    expect((await h.spine.merge(ID)).line).toBe("ok issue-1 merged");
  });

  it("resumes at merging when the hold came after the approval", async () => {
    const h = await harness();
    await approvedOnHold(h);
    await h.github.removeLabel(2, "do-not-merge/hold");
    await h.spine.advance(ID);
    h.github.addComment(1, "mikamboo", "/hold");
    await h.spine.sync();
    expect((await h.spine.merge(ID)).line).toBe("ok issue-1 needs-human: the PR is on hold (do-not-merge/hold)");
    expect(lastComment(h)).toContain("Reply **/hold cancel** to resume at merging (round 1)");
    h.github.addComment(1, "mikamboo", "/hold cancel");
    expect(await h.spine.sync()).toEqual(["ok issue-1 merging (hold cancelled → merging, round 1)"]);
    expect((await h.spine.merge(ID)).line).toBe("ok issue-1 merged");
  });

  it("resumes with /retry when the label was removed by hand", async () => {
    const h = await harness();
    await approvedOnHold(h);
    await h.spine.advance(ID);
    await h.github.removeLabel(2, "do-not-merge/hold");
    h.github.addComment(1, "mikamboo", "/retry");
    expect(await h.spine.sync()).toEqual(["ok issue-1 approve (retry → approve, round 1)"]);
  });

  it("never lifts what else blocks the merge", async () => {
    const h = await harness();
    await approvedOnHold(h, { "package.json": JSON.stringify({ name: "witness", dependencies: { zod: "4.0.0", leftpad: "1.0.0" } }, null, 2) });
    expect((await h.spine.advance(ID)).line).toMatch(/needs-human \(g3\): package\.json adds leftpad@1\.0\.0; on hold/);
    h.github.addComment(1, "mikamboo", "/hold cancel");
    expect(await h.spine.sync()).toEqual(["ok issue-1 needs-human (hold cancelled)"]);
    expect((await h.store.read(ID)).pendingGate).toBe("g3");
  });

  it("only removes the label of a job that is not paused by the hold", async () => {
    const h = await harness();
    await approvedOnHold(h);
    h.github.addComment(1, "mikamboo", "/hold cancel");
    expect(await h.spine.sync()).toEqual(["ok issue-1 approve (hold cancelled)"]);
    expect(labels(h, 2)).not.toContain("do-not-merge/hold");
  });

  it("does not resume on a commit the gate did not pass", async () => {
    const h = await harness();
    await approvedOnHold(h);
    await h.spine.advance(ID);
    await h.store.write({ ...(await h.store.read(ID)), gatedSha: "f".repeat(40) });
    h.github.addComment(1, "mikamboo", "/hold cancel");
    expect((await h.spine.sync())[0]).toMatch(/^ok issue-1 needs-human /);
    expect(lastComment(h)).toContain("The hold is removed, but HEAD moved since the gate passed");
    expect(lastComment(h)).toContain("**/retry** to start round 2");
  });
});

describe("decision 021: /retry resumes where the job stopped", () => {
  async function toReview(h: Harness): Promise<void> {
    await startJob(h);
    await acceptAs(h, "low", "chore");
    await h.agent(ID, "spec.md", "agent: spec-writer");
    await h.spine.advance(ID);
    await h.build(ID, { "src/slug.ts": "export const slug = 1;\n" });
    await h.agent(ID, "round-1/build.md", "agent: builder\nverdict: READY");
    await h.spine.advance(ID);
    expect((await h.spine.gate(ID)).line).toBe("ok issue-1 review");
  }

  it("resumes review in the same round after an invalid reviewer file (the M2 case)", async () => {
    const h = await harness();
    await toReview(h);
    await h.agent(ID, "round-1/review-code.md", "agent: reviewer-code");
    expect((await h.spine.advance(ID)).line).toMatch(/^ok issue-1 needs-human: invalid agent output in round-1\/review-code\.md/);
    expect(lastComment(h)).toContain("round-1/review-code.md");
    expect(lastComment(h)).toContain("**/retry** to resume at review (round 1)");

    await h.agent(ID, "round-1/review-code.md", "agent: reviewer-code\nverdict: PASS");
    h.github.addComment(1, "mikamboo", "/retry");
    expect(await h.spine.sync()).toEqual(["ok issue-1 review (retry → review, round 1)"]);
    expect(labels(h)).toContain("status/review");
    expect(labels(h)).not.toContain("needs-human");
    expect(await h.store.readFile(ID, "feedback.md")).toBeNull();

    expect((await h.spine.advance(ID)).line).toBe("ok issue-1 approve");
    await h.agent(ID, "round-1/approve.md", "agent: approver\nverdict: APPROVE");
    expect((await h.spine.advance(ID)).line).toBe("ok issue-1 merging");
    expect((await h.spine.merge(ID)).line).toBe("ok issue-1 merged");
    const job = await h.store.read(ID);
    expect(job.round).toBe(1);
    expect(job.history.some((t) => t.reason?.includes("resumed at review by /retry from @mikamboo (invalid-output: round-1/review-code.md)"))).toBe(true);
  });

  it("archives a file that is still invalid, so the agent runs again", async () => {
    const h = await harness();
    await toReview(h);
    await h.agent(ID, "round-1/review-code.md", "agent: reviewer-code");
    await h.spine.advance(ID);
    h.github.addComment(1, "mikamboo", "/retry");
    expect(await h.spine.sync()).toEqual(["ok issue-1 review (retry → review, round 1)"]);
    expect(await h.store.readFile(ID, "round-1/review-code.md")).toBeNull();
    const archived = (await h.store.read(ID)).history.at(-1)?.reason ?? "";
    expect(archived).toMatch(/archived the invalid file to history\/round-1\/review-code\.[^ ]+\.invalid\.md/);
    expect((await h.spine.advance(ID)).line).toMatch(/refused issue-1: waiting for reviewers: code/);
  });

  it("sends an invalid spec back to spec, never past G1 and G2", async () => {
    const h = await harness();
    await startJob(h);
    await acceptAs(h, "high", "feature");
    await h.agent(ID, "spec.md", "agent: spec-writer\nverdict: PASS");
    expect((await h.spine.advance(ID)).line).toMatch(/needs-human: invalid agent output in spec\.md/);
    h.github.addComment(1, "mikamboo", "/retry");
    expect(await h.spine.sync()).toEqual(["ok issue-1 spec (retry → spec, round 0)"]);
    await h.agent(ID, "spec.md", "agent: spec-writer");
    expect((await h.spine.advance(ID)).line).toBe("ok issue-1 needs-human (g1): G1: approve the spec");
  });

  it("resumes intake after an invalid intake file", async () => {
    const h = await harness();
    await startJob(h);
    await h.agent(ID, "intake.md", "agent: intake\nverdict: MAYBE");
    await h.spine.route(ID);
    h.github.addComment(1, "mikamboo", "/retry");
    expect(await h.spine.sync()).toEqual(["ok issue-1 intake (retry → intake, round 0)"]);
    await acceptAs(h, "low", "chore");
  });

  it("resumes build in the same round after an empty build", async () => {
    const h = await harness();
    await startJob(h);
    await acceptAs(h, "low", "chore");
    await h.agent(ID, "spec.md", "agent: spec-writer");
    await h.spine.advance(ID);
    await h.agent(ID, "round-1/build.md", "agent: builder\nverdict: READY");
    expect((await h.spine.advance(ID)).line).toMatch(/needs-human: the builder reported READY but the branch changes nothing/);
    await h.build(ID, { "src/slug.ts": "export const slug = 1;\n" });
    h.github.addComment(1, "mikamboo", "/retry");
    expect(await h.spine.sync()).toEqual(["ok issue-1 build (retry → build, round 1)"]);
    expect(await h.store.readFile(ID, "round-1/build.md")).not.toBeNull();
    expect((await h.spine.advance(ID)).line).toBe("ok issue-1 gate");
    expect((await h.store.read(ID)).round).toBe(1);
  });

  it("resumes merging after failed CI goes green", async () => {
    const h = await harness();
    await toReview(h);
    await h.agent(ID, "round-1/review-code.md", "agent: reviewer-code\nverdict: PASS");
    await h.spine.advance(ID);
    await h.agent(ID, "round-1/approve.md", "agent: approver\nverdict: APPROVE");
    await h.spine.advance(ID);
    const sha = await headOf(h);
    h.github.report(sha, "test", "failure");
    expect((await h.spine.merge(ID)).line).toMatch(/needs-human: CI failed/);
    expect(lastComment(h)).toContain("**/retry** to resume at merging (round 1)");
    h.github.report(sha, "test", "success");
    h.github.addComment(1, "mikamboo", "/retry");
    expect(await h.spine.sync()).toEqual(["ok issue-1 merging (retry → merging, round 1)"]);
    expect((await h.spine.merge(ID)).line).toBe("ok issue-1 merged");
  });

  // Behind the exchange the spine never sees the late commit: see isolation.test.ts.
  it.skipIf(isolatedByDefault())("never merges a commit the gate did not pass; /retry then rebuilds", async () => {
    const h = await harness();
    await toReview(h);
    await h.build(ID, { "src/late.ts": "export const late = 1;\n" });
    await h.agent(ID, "round-1/review-code.md", "agent: reviewer-code\nverdict: PASS");
    await h.spine.advance(ID);
    await h.agent(ID, "round-1/approve.md", "agent: approver\nverdict: APPROVE");
    expect((await h.spine.advance(ID)).line).toMatch(/needs-human: HEAD [0-9a-f]{7} is not the commit the gate passed/);
    expect(lastComment(h)).toContain("**/retry** to start round 2");
    h.github.addComment(1, "mikamboo", "/retry");
    expect(await h.spine.sync()).toEqual(["ok issue-1 build (retry → build)"]);
    expect((await h.store.read(ID)).round).toBe(2);
  });
});

async function headOf(h: Harness): Promise<string> {
  const { execFile } = await import("node:child_process");
  const { promisify } = await import("node:util");
  const { stdout } = await promisify(execFile)("git", ["rev-parse", "HEAD"], { cwd: h.worktree(ID) });
  return stdout.trim();
}
