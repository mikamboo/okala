import { describe, expect, it } from "vitest";
import { OKALA_MARKER } from "../../src/core/commands.js";
import { FakeGitHub } from "../../src/github/fake.js";
import { GitHubError, combineCi } from "../../src/github/port.js";

describe("combineCi", () => {
  it("lets failure win over pending over success, and ignores okala/checks", () => {
    expect(combineCi([])).toBe("none");
    expect(combineCi([{ name: "okala/checks", state: "failure" }])).toBe("none");
    expect(combineCi([{ name: "a", state: "success" }, { name: "b", state: "pending" }])).toBe("pending");
    expect(combineCi([{ name: "a", state: "failure" }, { name: "b", state: "pending" }])).toBe("failure");
    expect(combineCi([{ name: "a", state: "success" }])).toBe("success");
  });
});

describe("FakeGitHub", () => {
  it("queues open issues by label and tracks labels", async () => {
    const gh = new FakeGitHub();
    const a = gh.openIssue({ title: "A", labels: ["okala"] });
    gh.openIssue({ title: "B" });
    expect((await gh.listOpenIssues("okala")).map((i) => i.number)).toEqual([a.number]);
    await gh.addLabels(a.number, ["status/intake", "okala"]);
    await gh.removeLabel(a.number, "okala");
    await gh.removeLabel(a.number, "absent");
    expect((await gh.getIssue(a.number)).labels).toEqual(["status/intake"]);
  });

  it("marks okala comments and keeps people's comments as written", async () => {
    const gh = new FakeGitHub("okala-bot");
    const { number } = gh.openIssue({ title: "A" });
    gh.addComment(number, "mikamboo", "/approve");
    await gh.comment(number, "Waiting for /approve.");
    const comments = await gh.listComments(number);
    expect(comments.map((c) => [c.author, c.body])).toEqual([
      ["mikamboo", "/approve"],
      ["okala-bot", `${OKALA_MARKER}\nWaiting for /approve.`],
    ]);
    expect(await gh.whoami()).toBe("okala-bot");
  });

  it("refuses unknown issues and pull requests", async () => {
    const gh = new FakeGitHub();
    await expect(gh.getIssue(99)).rejects.toThrow(GitHubError);
    await expect(gh.getPullRequest(99)).rejects.toThrow(GitHubError);
  });

  it("runs a pull request from draft to squash merge at the expected sha", async () => {
    const gh = new FakeGitHub();
    const pr = await gh.createPullRequest({ head: "agent/issue-1", base: "main", title: "T", body: "B", draft: true });
    await expect(gh.createPullRequest({ head: "agent/issue-1", base: "main", title: "T", body: "B", draft: false })).rejects.toThrow(
      /already exists/,
    );
    expect((await gh.findOpenPullRequest("agent/issue-1"))?.number).toBe(pr.number);
    expect(await gh.findOpenPullRequest("agent/other")).toBeNull();

    expect((await gh.merge(pr.number, { method: "squash", sha: pr.headSha })).message).toMatch(/draft/);
    await gh.markReadyForReview(pr.number);

    const newSha = gh.pushTo(pr.number);
    expect((await gh.merge(pr.number, { method: "squash", sha: pr.headSha })).merged).toBe(false);

    const result = await gh.merge(pr.number, { method: "squash", sha: newSha });
    expect(result.merged).toBe(true);
    expect(await gh.getPullRequest(pr.number)).toMatchObject({ merged: true, mergedBy: "okala-bot", state: "closed" });
    expect((await gh.merge(pr.number, { method: "squash", sha: newSha })).merged).toBe(false);
    expect(gh.log).toEqual([`pr #${String(pr.number)} draft`, `ready #${String(pr.number)}`, `merge #${String(pr.number)} squash`]);
  });

  it("closes a pull request and refuses an unknown one", async () => {
    const github = new FakeGitHub("okala-bot");
    const pr = await github.createPullRequest({ head: "agent/issue-1", base: "main", title: "T", body: "B", draft: true });
    await github.closePullRequest(pr.number);
    expect((await github.getPullRequest(pr.number)).state).toBe("closed");
    expect(await github.findOpenPullRequest("agent/issue-1")).toBeNull();
    await expect(github.closePullRequest(99)).rejects.toThrow(/not found/);
  });

  it("exposes a manual merge by a person", async () => {
    const gh = new FakeGitHub();
    const pr = await gh.createPullRequest({ head: "h", base: "main", title: "T", body: "", draft: false });
    gh.mergeManually(pr.number, "mikamboo");
    expect((await gh.getPullRequest(pr.number)).mergedBy).toBe("mikamboo");
  });

  it("combines CI with okala/checks excluded", async () => {
    const gh = new FakeGitHub();
    await gh.setCommitStatus("s1", "failure", "checks failed");
    expect(await gh.ciState("s1")).toBe("none");
    gh.report("s1", "test", "pending");
    expect(await gh.ciState("s1")).toBe("pending");
    gh.report("s1", "test", "success");
    expect(await gh.ciState("s1")).toBe("success");
    await gh.setCommitStatus("s1", "pending", "running", "ci/other");
    expect(await gh.ciState("s1")).toBe("pending");
    await gh.setCommitStatus("s1", "success", "ok", "ci/other");
    expect(await gh.ciState("s1")).toBe("success");
    await gh.setCommitStatus("s1", "error", "broken", "ci/other");
    expect(await gh.ciState("s1")).toBe("failure");
  });

  it("stores labels for init", async () => {
    const gh = new FakeGitHub();
    await gh.ensureLabel({ name: "okala", color: "5319e7", description: "Queued" });
    await gh.ensureLabel({ name: "okala", color: "000000", description: "Queued" });
    expect(gh.labels.get("okala")?.color).toBe("000000");
  });
});
