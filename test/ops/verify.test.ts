import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { git } from "../../src/io/git.js";
import { jobStore, type JobStore } from "../../src/io/job-store.js";
import { verify, type VerifyRequest } from "../../src/ops/verify.js";
import { fixtureRepo } from "../io/fixture-repo.js";

const repo = { owner: "o", repo: "r", baseBranch: "main" };
const READY = "---\nagent: builder\nverdict: READY\n---\n## Summary\n- done\n";
// Red while a file named FAIL exists; leaves a file behind when MESSY does.
const CHECKS = 'if [ -f FAIL ]; then echo "FAIL is here"; exit 1; fi\nif [ -f MESSY ]; then touch left-behind; fi\nif [ -f SLOW ]; then sleep 30; fi\n';

let home: string;
let store: JobStore;
let worktree: string;

const check = (more: Partial<VerifyRequest> = {}): Promise<string | null> =>
  verify({ home, repo, id: "issue-1", agent: "builder", file: "round-1/build.md", checks: ".okala/checks.sh", timeoutMs: 20_000, ...more });
const commit = async (files: Record<string, string>): Promise<void> => {
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(worktree, path, ".."), { recursive: true });
    await writeFile(join(worktree, path), content);
  }
  await git(worktree, ["add", "-A"]);
  await git(worktree, ["commit", "-q", "-m", "work"]);
};

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "okala-verify-"));
  store = jobStore({ home, owner: "o", repo: "r" });
  const fixture = await fixtureRepo();
  await fixture.commit("base", { ".okala/checks.sh": CHECKS });
  await fixture.withRemote();
  worktree = join(store.root, "worktrees/issue-1");
  await fixture.git("worktree", "add", "-q", "-b", "okala/issue-1", worktree, "origin/main");
});

describe("verify", () => {
  it("sends back an agent without a valid file", async () => {
    const spec = { agent: "spec-writer", file: "spec.md" };
    expect(await check(spec)).toContain(join(store.jobDir("issue-1"), "spec.md"));
    await store.writeFile("issue-1", "spec.md", "---\nagent: architect\n---\n## Summary\n- x\n");
    expect(await check(spec)).toMatch(/cannot read .*spec\.md: /);
    await store.writeFile("issue-1", "spec.md", "---\nagent: spec-writer\n---\n## Summary\n- x\n");
    expect(await check(spec)).toBeNull();
  });

  it("lets a builder end READY only on committed work that passes the checks", async () => {
    await store.writeFile("issue-1", "round-1/build.md", READY);
    expect(await check()).toMatch(/changes nothing compared with origin\/main/);
    await commit({ "docs/specs/issue-1/spec.md": "the spec alone is not work" });
    expect(await check()).toMatch(/changes nothing/);
    await writeFile(join(worktree, "a.txt"), "a");
    expect(await check()).toMatch(/uncommitted changes/);
    await commit({ FAIL: "" });
    expect(await check()).toMatch(/failed with exit code 1[\s\S]*FAIL is here/);
    await git(worktree, ["mv", "FAIL", "MESSY"]);
    await commit({});
    expect(await check()).toMatch(/leave new or changed files/);
  });

  it("runs the base branch's script, not the one the builder changed", async () => {
    await store.writeFile("issue-1", "round-1/build.md", READY);
    await commit({ FAIL: "", ".okala/checks.sh": "exit 0\n" });
    expect(await check()).toMatch(/exit code 1/);
    await git(worktree, ["mv", "FAIL", "fine.txt"]);
    await commit({});
    expect(await check()).toBeNull();
  });

  it("lets a blocked builder go, and one no script can judge", async () => {
    await store.writeFile("issue-1", "round-1/build.md", READY.replace("READY", "BLOCKED"));
    expect(await check()).toBeNull();
    await store.writeFile("issue-1", "round-1/build.md", READY);
    await commit({ FAIL: "" });
    expect(await check({ checks: "missing.sh" })).toBeNull();
  });

  it("ends checks that hang, at the time limit or with the session", async () => {
    await store.writeFile("issue-1", "round-1/build.md", READY);
    await commit({ SLOW: "" });
    expect(await check({ timeoutMs: 200 })).toMatch(/ran out of time/);
    const stop = new AbortController();
    const running = check({ signal: stop.signal });
    setTimeout(() => { stop.abort(); }, 200);
    expect(await running).toMatch(/ran out of time/);
    expect(await check({ signal: stop.signal })).toMatch(/ran out of time/);
  });
});
