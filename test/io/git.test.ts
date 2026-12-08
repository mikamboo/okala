import { beforeEach, describe, expect, it } from "vitest";
import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  GitError,
  addWorktree,
  collectChangeSet,
  fetchRemote,
  git,
  hasChanges,
  headSha,
  isAncestor,
  isClean,
  mergeBase,
  pushBranch,
  showFile,
} from "../../src/io/git.js";
import { fixtureRepo, type FixtureRepo } from "./fixture-repo.js";

let repo: FixtureRepo;

beforeEach(async () => {
  repo = await fixtureRepo();
  await repo.commit("base", {
    "package.json": JSON.stringify({ dependencies: { zod: "4.0.0" } }),
    "src/a.ts": "export const a = 1;\n",
    "old.ts": "x\n",
  });
  await repo.git("checkout", "-q", "-b", "agent/issue-1");
});

describe("showFile", () => {
  it("reads a file at a ref, or null if absent", async () => {
    expect(await showFile(repo.dir, "main", "src/a.ts")).toBe("export const a = 1;\n");
    expect(await showFile(repo.dir, "main", "missing.ts")).toBeNull();
  });

  it("fails clearly on an unknown ref", async () => {
    await expect(showFile(repo.dir, "nope", "src/a.ts")).rejects.toThrow(GitError);
  });
});

describe("collectChangeSet", () => {
  it("lists changed files with line counts, renames as delete + add", async () => {
    await repo.commit("change", {
      "src/a.ts": "export const a = 2;\nexport const b = 3;\n",
      ".okala/checks.sh": "exit 0\n",
      "logo.png": "\u0000\u0001binary",
    });
    await repo.git("mv", "old.ts", "new name.ts");
    await repo.git("commit", "-q", "-m", "rename");

    const changes = await collectChangeSet(repo.dir, "main");
    const byPath = Object.fromEntries(changes.files.map((f) => [f.path, f]));
    expect(byPath["src/a.ts"]).toEqual({ path: "src/a.ts", added: 2, deleted: 1 });
    expect(byPath[".okala/checks.sh"]).toEqual({ path: ".okala/checks.sh", added: 1, deleted: 0 });
    expect(byPath["logo.png"]).toEqual({ path: "logo.png", added: 0, deleted: 0, binary: true });
    expect(byPath["old.ts"]?.deleted).toBe(1);
    expect(byPath["new name.ts"]?.added).toBe(1);
    expect(changes.manifests).toEqual([]);
  });

  it("includes base and head text of every changed package.json", async () => {
    const head = JSON.stringify({ dependencies: { zod: "4.0.0", leftpad: "1.0.0" } });
    await repo.commit("dep", { "package.json": head, "pkg/package.json": "{}" });
    const changes = await collectChangeSet(repo.dir, "main");
    expect(changes.manifests).toEqual([
      { path: "package.json", base: JSON.stringify({ dependencies: { zod: "4.0.0" } }), head },
      { path: "pkg/package.json", base: null, head: "{}" },
    ]);
  });

  it("compares against the merge base, not the tip of base", async () => {
    await repo.commit("branch work", { "src/b.ts": "b\n" });
    await repo.git("checkout", "-q", "main");
    await repo.commit("main moved on", { "src/c.ts": "c\n" });
    await repo.git("checkout", "-q", "agent/issue-1");
    const changes = await collectChangeSet(repo.dir, "main");
    expect(changes.files.map((f) => f.path)).toEqual(["src/b.ts"]);
  });
});

describe("worktree helpers", () => {
  it("creates a job worktree on a fresh branch, pushes it and tracks cleanliness", async () => {
    await repo.git("checkout", "-q", "main");
    const bare = await repo.withRemote();
    const tree = join(await mkdtemp(join(tmpdir(), "okala-wt-")), "issue-1");
    await addWorktree(repo.dir, tree, "agent/issue-1", "origin/main");
    expect(await isClean(tree)).toBe(true);
    expect(await hasChanges(tree, "origin/main")).toBe(false);

    await writeFile(join(tree, "new.ts"), "x\n");
    expect(await isClean(tree)).toBe(false);
    await git(tree, ["add", "-A"]);
    await git(tree, ["-c", "user.email=a@b.invalid", "-c", "user.name=a", "commit", "-q", "-m", "work"]);
    expect(await isClean(tree)).toBe(true);
    expect(await hasChanges(tree, "origin/main")).toBe(true);

    await pushBranch(tree, "origin", "agent/issue-1");
    const remoteSha = (await git(bare, ["rev-parse", "agent/issue-1"])).trim();
    expect(remoteSha).toBe(await headSha(tree));
  });

  it("merges the moved base into the branch, or aborts on conflict", async () => {
    await repo.git("checkout", "-q", "main");
    await repo.withRemote();
    const tree = join(await mkdtemp(join(tmpdir(), "okala-wt-")), "issue-2");
    await addWorktree(repo.dir, tree, "agent/issue-2", "origin/main");
    const commit = async (cwd: string, file: string, content: string) => {
      await writeFile(join(cwd, file), content);
      await git(cwd, ["add", "-A"]);
      await git(cwd, ["-c", "user.email=a@b.invalid", "-c", "user.name=a", "commit", "-q", "-m", file]);
    };
    await commit(tree, "src/a.ts", "branch\n");
    expect(await isAncestor(tree, "origin/main", "HEAD")).toBe(true);

    await commit(repo.dir, "other.ts", "main moved\n");
    await repo.git("push", "-q", "origin", "main");
    await fetchRemote(tree, "origin");
    expect(await isAncestor(tree, "origin/main", "HEAD")).toBe(false);
    expect(await mergeBase(tree, "origin/main")).toEqual({ merged: true });
    expect(await isAncestor(tree, "origin/main", "HEAD")).toBe(true);

    await commit(repo.dir, "src/a.ts", "main conflicting\n");
    await repo.git("push", "-q", "origin", "main");
    await fetchRemote(tree, "origin");
    const result = await mergeBase(tree, "origin/main");
    expect(result.merged).toBe(false);
    expect(await isClean(tree)).toBe(true);
  });
});
