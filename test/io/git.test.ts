import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { spawn } from "node:child_process";
import { access, chmod, lstat, mkdir, mkdtemp, readdir, readFile, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  GitError,
  addWorktree,
  collectChangeSet,
  diffText,
  fetchRemote,
  git,
  commitFiles,
  hasChanges,
  headSha,
  isAncestor,
  isClean,
  mergeBase,
  pushBranch,
  remoteAuthOptions,
  removeWorktree,
  showFile,
  type RemoteAuth,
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

describe("diffText", () => {
  it("shows the branch's own change, and says when it is cut", async () => {
    await repo.git("checkout", "-q", "-b", "diff");
    await repo.commit("small", { "src/new.ts": "one\n" });
    expect(await diffText(repo.dir, "main")).toMatch(/\+\+\+ b\/src\/new\.ts\n@@ .*\n\+one\n$/);
    await repo.commit("large", { "src/b.txt": "x".repeat(1_100_000) });
    const cut = await diffText(repo.dir, "main");
    expect(cut.length).toBeLessThan(1_000_200);
    expect(cut).toMatch(/okala: diff cut here, \d+ characters are missing\n$/);
  });
});

describe("commitFiles", () => {
  const path = "docs/specs/issue-1/spec.md";

  it("commits the given text as okala, and only when it changes something", async () => {
    expect(await commitFiles(repo.dir, [{ path, content: "the spec\n" }], "docs: spec")).toBe(true);
    expect(await showFile(repo.dir, "HEAD", path)).toBe("the spec\n");
    expect(await readFile(join(repo.dir, path), "utf8")).toBe("the spec\n");
    expect((await repo.git("log", "-1", "--format=%an|%s")).trim()).toBe("okala|docs: spec");
    expect(await isClean(repo.dir)).toBe(true);
    expect(await commitFiles(repo.dir, [{ path, content: "the spec\n" }], "docs: spec")).toBe(false);
  });

  it("replaces a link instead of writing through it", async () => {
    const outside = join(await mkdtemp(join(tmpdir(), "okala-outside-")), "secret");
    await writeFile(outside, "untouched");
    await mkdir(join(repo.dir, "docs/specs/issue-1"), { recursive: true });
    await symlink(outside, join(repo.dir, path));
    await repo.commit("link", {});
    await commitFiles(repo.dir, [{ path, content: "the spec\n" }], "docs: spec");
    expect(await readFile(outside, "utf8")).toBe("untouched");
    expect((await lstat(join(repo.dir, path))).isSymbolicLink()).toBe(false);
  });

  it("refuses to replace a file or link that stands where a folder is needed", async () => {
    const outside = await mkdtemp(join(tmpdir(), "okala-outside-"));
    await symlink(outside, join(repo.dir, "docs"));
    await repo.commit("link", {});
    await expect(commitFiles(repo.dir, [{ path, content: "the spec\n" }], "docs: spec")).rejects.toThrow(/update-index/);
    expect(await readdir(outside)).toEqual([]);
    expect(await isClean(repo.dir)).toBe(true);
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
    const changed = (await collectChangeSet(tree, "origin/main")).files.map((f) => f.path);
    expect(await hasChanges(tree, "origin/main", changed)).toBe(false);

    await pushBranch(tree, "origin", "agent/issue-1", { url: bare, token: "t" });
    const remoteSha = (await git(bare, ["rev-parse", "agent/issue-1"])).trim();
    expect(remoteSha).toBe(await headSha(tree));
  });

  it("removes a job worktree and its branch, even half-made or already gone", async () => {
    await repo.git("checkout", "-q", "main");
    await repo.withRemote();
    const tree = join(await mkdtemp(join(tmpdir(), "okala-wt-")), "issue-3");
    await addWorktree(repo.dir, tree, "agent/issue-3", "origin/main");
    await writeFile(join(tree, "dirty.ts"), "x\n");
    await removeWorktree(repo.dir, tree, "agent/issue-3");
    expect(await exists(tree)).toBe(false);
    expect(await repo.git("branch", "--list", "agent/issue-3")).toBe("");
    await expect(removeWorktree(repo.dir, tree, "agent/issue-3")).resolves.toBeUndefined();
    await expect(removeWorktree(repo.dir, tree, "main")).rejects.toThrow(/agent\//);
  });

  it("merges the moved base into the branch, or aborts on conflict", async () => {
    await repo.git("checkout", "-q", "main");
    const bare = await repo.withRemote();
    const auth: RemoteAuth = { url: bare, token: "t" };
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
    await fetchRemote(tree, "origin", auth);
    expect(await isAncestor(tree, "origin/main", "HEAD")).toBe(false);
    expect(await mergeBase(tree, "origin/main")).toEqual({ merged: true });
    expect(await isAncestor(tree, "origin/main", "HEAD")).toBe(true);

    await commit(repo.dir, "src/a.ts", "main conflicting\n");
    await repo.git("push", "-q", "origin", "main");
    await fetchRemote(tree, "origin", auth);
    const result = await mergeBase(tree, "origin/main");
    expect(result.merged).toBe(false);
    expect(await isClean(tree)).toBe(true);
  });
});

/** Runs git with `input` on stdin; resolves with stdout, rejects on a non-zero exit. */
function gitWithInput(args: readonly string[], env: NodeJS.ProcessEnv, input: string): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn("git", [...args], { env, stdio: ["pipe", "pipe", "pipe"] });
    let out = "";
    let err = "";
    child.stdout.on("data", (chunk: Buffer) => (out += chunk.toString()));
    child.stderr.on("data", (chunk: Buffer) => (err += chunk.toString()));
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve(out);
      else reject(new Error(`git exited ${String(code)}: ${err}`));
    });
    child.stdin.end(input);
  });
}

async function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
}

describe("remote authentication", () => {
  const savedToken = process.env.OKALA_GITHUB_TOKEN;
  afterEach(() => {
    if (savedToken === undefined) delete process.env.OKALA_GITHUB_TOKEN;
    else process.env.OKALA_GITHUB_TOKEN = savedToken;
  });

  async function workTree(): Promise<{ origin: string; other: string; tree: string }> {
    await repo.git("checkout", "-q", "main");
    const origin = await repo.withRemote();
    const other = await mkdtemp(join(tmpdir(), "okala-other-"));
    await git(other, ["init", "-q", "--bare", "-b", "main"]);
    await repo.git("push", "-q", other, "main");
    const tree = join(await mkdtemp(join(tmpdir(), "okala-wt-")), "issue-9");
    await addWorktree(repo.dir, tree, "agent/issue-9", "origin/main");
    await writeFile(join(tree, "new.ts"), "x\n");
    await git(tree, ["add", "-A"]);
    await git(tree, ["-c", "user.email=a@b.invalid", "-c", "user.name=a", "commit", "-q", "-m", "work"]);
    return { origin, other, tree };
  }

  it("pushes and fetches through the authenticated URL, never the remote's configured one", async () => {
    const { origin, other, tree } = await workTree();
    const auth: RemoteAuth = { url: other, token: "t" };

    await pushBranch(tree, "origin", "agent/issue-9", auth);
    expect((await git(other, ["rev-parse", "agent/issue-9"])).trim()).toBe(await headSha(tree));
    await expect(git(origin, ["rev-parse", "--verify", "--quiet", "agent/issue-9"])).rejects.toThrow(GitError);

    await repo.commit("moved", { "moved.ts": "y\n" });
    await repo.git("push", "-q", other, "main");
    await fetchRemote(tree, "origin", auth);
    expect((await git(tree, ["rev-parse", "origin/main"])).trim()).toBe((await repo.git("rev-parse", "main")).trim());
  });

  it("refuses to reach the remote without a usable token", async () => {
    const { other, tree } = await workTree();
    for (const token of ["", "  ", "a b", "tok\npassword=evil"]) {
      await expect(pushBranch(tree, "origin", "agent/issue-9", { url: other, token })).rejects.toThrow(/token/);
      await expect(fetchRemote(tree, "origin", { url: other, token })).rejects.toThrow(/token/);
    }
    await expect(git(other, ["rev-parse", "--verify", "--quiet", "agent/issue-9"])).rejects.toThrow(GitError);
  });

  it("answers GitHub credential requests with the token only, whatever helpers are configured", async () => {
    const home = await mkdtemp(join(tmpdir(), "okala-gitconfig-"));
    const hostile = join(home, "gitconfig");
    await writeFile(
      hostile,
      [
        "[credential]",
        '\thelper = "!f() { echo username=me; echo password=SYSTEM; }; f"',
        '[credential "https://github.com"]',
        '\thelper = "!f() { echo username=gh; echo password=GHCLI; }; f"',
        "",
      ].join("\n"),
    );
    const { args, env } = remoteAuthOptions({ url: "https://github.com/o/r.git", token: "factory-token" });
    const out = await gitWithInput(
      [...args, "credential", "fill"],
      { ...env, GIT_CONFIG_GLOBAL: hostile, GIT_CONFIG_NOSYSTEM: "1" },
      "protocol=https\nhost=github.com\npath=o/r.git\n\n",
    );
    expect(out).toContain("username=x-access-token\n");
    expect(out).toContain("password=factory-token\n");
    expect(out).not.toMatch(/SYSTEM|GHCLI/);
    expect(args.join(" ")).not.toContain("factory-token");
    expect(env.GIT_TERMINAL_PROMPT).toBe("0");
  });

  it("runs no repository hook while it holds the token", async () => {
    const { other, tree } = await workTree();
    const leak = join(await mkdtemp(join(tmpdir(), "okala-leak-")), "token");
    const hook = join(repo.dir, ".git", "hooks", "pre-push");
    await writeFile(hook, `#!/bin/sh\nprintf '%s' "$OKALA_GIT_TOKEN" > ${leak}\n`);
    await chmod(hook, 0o755);
    await pushBranch(tree, "origin", "agent/issue-9", { url: other, token: "t" });
    expect(await exists(leak)).toBe(false);
  });

  it("keeps the factory token out of every git child process", async () => {
    process.env.OKALA_GITHUB_TOKEN = "factory-secret";
    const out = await git(repo.dir, ["-c", "alias.leak=!printenv OKALA_GITHUB_TOKEN; true", "leak"]);
    expect(out).toBe("");
  });
});
