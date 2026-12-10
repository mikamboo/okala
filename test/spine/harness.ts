/** A full spine on a fixture git remote and an in-memory GitHub. */
import { execFile } from "node:child_process";
import { mkdtemp, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { parseConfig, type OkalaConfig } from "../../src/config/schema.js";
import { FakeGitHub } from "../../src/github/fake.js";
import { jobStore, type JobStore } from "../../src/io/job-store.js";
import { Spine } from "../../src/spine/spine.js";
import { fixtureRepo, type FixtureRepo } from "../io/fixture-repo.js";

const exec = promisify(execFile);

export const CHECKS = '#!/usr/bin/env bash\nset -eu\nif [ -f FAIL ]; then echo "FAIL marker present" >&2; exit 1; fi\necho checks ok\n';

export interface Harness {
  readonly repo: FixtureRepo;
  readonly bare: string;
  readonly github: FakeGitHub;
  readonly store: JobStore;
  readonly spine: Spine;
  readonly config: OkalaConfig;
  /** Writes an agent output file in the job folder. */
  agent(id: string, path: string, frontmatter: string, summary?: string): Promise<void>;
  /** Commits files in the job worktree, as the builder would. */
  build(id: string, files: Record<string, string>): Promise<void>;
  /** Pushes a commit straight to main on the remote, as another person would. */
  pushToMain(files: Record<string, string>): Promise<void>;
  worktree(id: string): string;
}

export async function harness(configYaml = ""): Promise<Harness> {
  const repo = await fixtureRepo();
  await repo.commit("base", {
    ".okala/checks.sh": CHECKS,
    "package.json": JSON.stringify({ name: "witness", dependencies: { zod: "4.0.0" } }, null, 2),
    "src/index.ts": "export const answer = 42;\n",
  });
  const bare = await repo.withRemote();
  const home = await mkdtemp(join(tmpdir(), "okala-spine-home-"));
  const worktreesDir = await mkdtemp(join(tmpdir(), "okala-spine-wt-"));
  const store = jobStore({ home, owner: "o", repo: "r" });
  const github = new FakeGitHub("okala-bot");
  github.headResolver = async (branch) => (await exec("git", ["rev-parse", branch], { cwd: bare })).stdout.trim();
  const config = parseConfig(`owners: [mikamboo]\n${configYaml}`);
  let tick = 0;
  const now = (): string => new Date(Date.UTC(2026, 11, 9, 8, 0, tick++)).toISOString();
  // The fixture remote is a local bare repo: the credential helper is never asked, but every fetch and push
  // still goes through the authenticated path, as in production.
  const spine = new Spine({ config, store, github, repoDir: repo.dir, worktreesDir, now, remoteAuth: { url: bare, token: "test-token" } });

  const commitIn = async (cwd: string, files: Record<string, string>, message: string): Promise<void> => {
    for (const [path, content] of Object.entries(files)) {
      await mkdir(dirname(join(cwd, path)), { recursive: true });
      await writeFile(join(cwd, path), content);
    }
    await exec("git", ["add", "-A"], { cwd });
    await exec("git", ["-c", "user.email=a@b.invalid", "-c", "user.name=builder", "commit", "-q", "-m", message], { cwd });
  };

  return {
    repo,
    bare,
    github,
    store,
    spine,
    config,
    worktree: (id) => join(worktreesDir, id),
    async agent(id, path, frontmatter, summary = "- done") {
      await store.writeFile(id, path, `---\n${frontmatter}\n---\n## Summary\n${summary}\n`);
    },
    async build(id, files) {
      await commitIn(join(worktreesDir, id), files, "builder work");
    },
    async pushToMain(files) {
      await repo.git("checkout", "-q", "main");
      await repo.git("pull", "-q", "origin", "main");
      await commitIn(repo.dir, files, "someone else");
      await repo.git("push", "-q", "origin", "main");
    },
  };
}
