import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isolatedAgentSide } from "../../src/io/agent-side.js";
import { isolatedRunner, serveChecks } from "../../src/io/checks-runner.js";
import { serveExchange } from "../../src/io/exchange.js";
import { createBundle, headSha, importBundle } from "../../src/io/git.js";
import { jobStore } from "../../src/io/job-store.js";
import { fixtureRepo } from "./fixture-repo.js";

const home = (): Promise<string> => mkdtemp(join(tmpdir(), "okala-exchange-"));
const none = Buffer.alloc(0);
const SHA = "a".repeat(40);
const repo = { owner: "o", repo: "r" };

describe("serveExchange", () => {
  it.each([
    [{ op: "rm", ...repo, id: "issue-1" }],
    [{ op: "read", ...repo, id: "../x", path: "a.md" }],
    [{ op: "read", owner: "..", repo: "r", id: "issue-1", path: "a.md" }],
    [{ op: "close", ...repo, id: "issue-1", branch: "main" }],
    [{ op: "deliver", ...repo, id: "issue-1", head: "--force", baseRef: "refs/remotes/origin/main", base: SHA }],
  ])("refuses %j", async (head) => {
    await expect(serveExchange(await home(), { head, payload: none })).rejects.toThrow(/invalid request/);
  });

  it("keeps files inside the job folder", async () => {
    const request = { op: "write", ...repo, id: "issue-1", path: "../../escape" };
    await expect(serveExchange(await home(), { head: request, payload: none })).rejects.toThrow(/escapes the job folder/);
  });

  it("refuses to open a job at a commit it did not receive", async () => {
    const dir = await home();
    await serveExchange(dir, { head: { op: "tip", ...repo, baseRef: "refs/remotes/origin/main" }, payload: none });
    const open = { op: "open", ...repo, id: "issue-1", branch: "agent/issue-1", head: SHA, baseRef: "refs/remotes/origin/main", base: SHA };
    await expect(serveExchange(dir, { head: open, payload: none })).rejects.toThrow(/was not sent/);
  });
});

describe("isolatedAgentSide with a lying agent", () => {
  async function side(answer: { head: unknown; payload?: Buffer }) {
    const fixture = await fixtureRepo();
    await fixture.commit("base", { "a.txt": "a\n" });
    await fixture.withRemote();
    const dir = await home();
    const worktreesDir = join(fixture.dir, "..");
    const id = fixture.dir.split("/").at(-1) ?? "";
    const store = jobStore({ home: dir, ...repo });
    const agents = isolatedAgentSide({ call: () => Promise.resolve({ head: answer.head, payload: answer.payload ?? none }), store, worktreesDir, ...repo, baseBranch: "main", agentHome: "/home/x" });
    return { agents, id, fixture, before: await headSha(fixture.dir) };
  }

  it("rejects a head it never sent, and leaves the worktree alone", async () => {
    const s = await side({ head: { head: SHA, clean: true } });
    await expect(s.agents.collect(s.id)).rejects.toThrow(/did not send it/);
    expect(await headSha(s.fixture.dir)).toBe(s.before);
  });

  it("rejects malformed answers, broken bundles and oversized files", async () => {
    const odd = await side({ head: { head: "HEAD~1", clean: true } });
    await expect(odd.agents.collect(odd.id)).rejects.toThrow(/unexpected answer to collect/);
    const broken = await side({ head: { head: SHA, clean: true }, payload: Buffer.from("not a bundle") });
    await expect(broken.agents.collect(broken.id)).rejects.toThrow();
    const wrong = await side({ head: { nope: 1 } });
    await expect(wrong.agents.readFile("issue-1", "a.md")).rejects.toThrow(/unexpected answer to read/);
    const big = await side({ head: { found: true }, payload: Buffer.alloc(1024 * 1024 + 1) });
    await expect(big.agents.readFile("issue-1", "a.md")).rejects.toThrow(/larger than/);
  });
});

describe("bundles", () => {
  it("sends only what the other side lacks, and nothing when it has it all", async () => {
    const a = await fixtureRepo();
    await a.commit("one", { "a.txt": "1\n" });
    const first = await headSha(a.dir);
    const b = await fixtureRepo();
    await importBundle(b.dir, (await createBundle(a.dir, ["HEAD"])) ?? none);
    await a.commit("two", { "a.txt": "2\n" });
    const next = await createBundle(a.dir, ["HEAD"], [first, SHA]);
    await importBundle(b.dir, next ?? none);
    expect((await b.git("log", "--format=%s", "refs/okala/incoming/HEAD")).trim()).toBe("two\none");
    expect(await createBundle(a.dir, ["HEAD"], [await headSha(a.dir)])).toBeNull();
  });
});

describe("serveChecks", () => {
  async function run(script: string, timeoutMs = 10_000) {
    const fixture = await fixtureRepo();
    await fixture.commit("base", { "a.txt": "a\n" });
    await fixture.withRemote();
    await fixture.write({ "uncommitted.txt": "x" });
    const runner = isolatedRunner({ call: () => async (head, payload) => ({ head: await serveChecks({ head, payload: payload ?? none }), payload: none }), lockPath: join(await home(), "lock") });
    return runner.run({ worktree: fixture.dir, baseRef: "origin/main", script, timeoutMs });
  }

  it("runs on a clean copy of the commit, with an empty home", async () => {
    const outcome = await run('ls; ls -A "$HOME" | wc -l; [ "$HOME" != "$OLDHOME" ]; git log --format=%s origin/main');
    expect(outcome).toEqual({ exitCode: 0, timedOut: false, log: "a.txt\n0\nbase\n" });
  });

  it("stops at the timeout even when a process left the group", async () => {
    const started = Date.now();
    const outcome = await run("setsid sleep 4 & sleep 4", 300);
    expect(outcome.timedOut).toBe(true);
    expect(Date.now() - started).toBeLessThan(3_500);
  });

  it("refuses a malformed request", async () => {
    await expect(serveChecks({ head: { script: "true" }, payload: none })).rejects.toThrow(/invalid request/);
  });
});
