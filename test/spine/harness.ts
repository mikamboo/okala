/** A full spine on a fixture git remote and an in-memory GitHub. */
import { execFile } from "node:child_process";
import { mkdtemp, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { parseConfig, type OkalaConfig } from "../../src/config/schema.js";
import { FakeGitHub } from "../../src/github/fake.js";
import { isolatedAgentSide } from "../../src/io/agent-side.js";
import { isolatedRunner, serveChecks } from "../../src/io/checks-runner.js";
import { serveExchange } from "../../src/io/exchange.js";
import { decodeFrame, encodeFrame, type Call } from "../../src/io/frame.js";
import { jobStore, type JobStore } from "../../src/io/job-store.js";
import { Spine } from "../../src/spine/spine.js";
import { fixtureRepo, type FixtureRepo } from "../io/fixture-repo.js";

const exec = promisify(execFile);

export const CHECKS = '#!/usr/bin/env bash\nset -eu\nif [ -f FAIL ]; then echo "FAIL marker present" >&2; exit 1; fi\necho checks ok\n';

/**
 * `one-user`: agents share the spine's folders (the manual setup).
 * `isolated`: agents and checks sit behind the exchange, as when installed;
 * here in the same process, in their own folders.
 */
export type Mode = "one-user" | "isolated";
let defaultMode: Mode = "one-user";
export function setDefaultMode(mode: Mode): void {
  defaultMode = mode;
}
export function isolatedByDefault(): boolean {
  return defaultMode === "isolated";
}

/** A `Call` answered in this process, through the real wire format. */
export function inProcess(serve: (frame: ReturnType<typeof decodeFrame>) => Promise<{ head: unknown; payload?: Buffer }>): Call {
  return async (head, payload) => {
    const answer = await serve(decodeFrame(encodeFrame(head, payload)));
    return decodeFrame(encodeFrame(answer.head, answer.payload));
  };
}

export interface Harness {
  readonly repo: FixtureRepo;
  readonly bare: string;
  readonly github: FakeGitHub;
  /** The spine's own job folders. */
  readonly store: JobStore;
  /** Where the agents write; the same as `store` in one-user mode. */
  readonly agentStore: JobStore;
  readonly checksLock: string;
  readonly spine: Spine;
  readonly config: OkalaConfig;
  /** Writes an agent output file in the job folder. */
  agent(id: string, path: string, frontmatter: string, summary?: string): Promise<void>;
  /** Commits files in the job worktree, as the builder would. */
  build(id: string, files: Record<string, string>): Promise<void>;
  /** Pushes a commit straight to main on the remote, as another person would. */
  pushToMain(files: Record<string, string>): Promise<void>;
  /** The builder's worktree. */
  worktree(id: string): string;
  /** The spine's own worktree. */
  spineWorktree(id: string): string;
}

export async function harness(configYaml = "", mode: Mode = defaultMode): Promise<Harness> {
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
  const deps = { config, store, github, repoDir: repo.dir, worktreesDir, now, remoteAuth: { url: bare, token: "test-token" } };
  const checksLock = join(home, "checks.lock");
  const agentHome = mode === "isolated" ? await mkdtemp(join(tmpdir(), "okala-agent-home-")) : home;
  const agentStore = jobStore({ home: agentHome, owner: "o", repo: "r" });
  const agentWorktrees = mode === "isolated" ? join(agentStore.root, "worktrees") : worktreesDir;
  const spine = new Spine(
    mode === "one-user"
      ? deps
      : {
          ...deps,
          agents: isolatedAgentSide({ call: inProcess((frame) => serveExchange(agentHome, frame)), store, worktreesDir, owner: "o", repo: "r", baseBranch: "main", agentHome }),
          checks: isolatedRunner({ call: () => inProcess(async (frame) => ({ head: await serveChecks(frame) })), lockPath: checksLock }),
        },
  );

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
    agentStore,
    checksLock,
    spine,
    config,
    worktree: (id) => join(agentWorktrees, id),
    spineWorktree: (id) => join(worktreesDir, id),
    async agent(id, path, frontmatter, summary = "- done") {
      await agentStore.writeFile(id, path, `---\n${frontmatter}\n---\n## Summary\n${summary}\n`);
    },
    async build(id, files) {
      await commitIn(join(agentWorktrees, id), files, "builder work");
    },
    async pushToMain(files) {
      await repo.git("checkout", "-q", "main");
      await repo.git("pull", "-q", "origin", "main");
      await commitIn(repo.dir, files, "someone else");
      await repo.git("push", "-q", "origin", "main");
    },
  };
}
