/**
 * Stands in for the installed `okala-job` in session.sh: the real spine and the
 * real commands, on a local git remote and a GitHub kept in a file.
 */
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { Command } from "commander";
import { registerInstalledJobCommands } from "./dist/cli/job.js";
import { parseConfig } from "./dist/config/schema.js";
import { FakeGitHub } from "./dist/github/fake.js";
import { isolatedAgentSide } from "./dist/io/agent-side.js";
import { isolatedRunner } from "./dist/io/checks-runner.js";
import { commandCall } from "./dist/io/frame.js";
import { jobStore } from "./dist/io/job-store.js";
import { AGENT_USER, CHECKS_USER, asUser, homeOf } from "./dist/io/layout.js";
import { Spine } from "./dist/spine/spine.js";

const home = homedir();
const [owner, repo] = ["o", "job"];
const store = jobStore({ home, owner, repo });
const repoDir = join(store.root, "repo");
const worktreesDir = join(store.root, "worktrees");
const bare = join(home, "job-remote");
const stateFile = join(home, "github.json");
const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args], { cwd, encoding: "utf8" }).trim();

if (!existsSync(bare)) {
  const seed = join(home, "job-seed");
  mkdirSync(join(seed, ".okala"), { recursive: true });
  mkdirSync(repoDir, { recursive: true });
  git(home, "init", "-q", "--bare", "-b", "main", bare);
  git(seed, "init", "-q", "-b", "main");
  writeFileSync(join(seed, ".okala/checks.sh"), "#!/usr/bin/env bash\nset -e\nbash test.sh\n");
  writeFileSync(join(seed, "test.sh"), "echo fine\n");
  git(seed, "add", "-A");
  git(seed, "commit", "-q", "-m", "base");
  git(seed, "push", "-q", bare, "main");
  git(repoDir, "init", "-q");
}

const github = new FakeGitHub("okala-bot");
if (existsSync(stateFile)) {
  const revive = (_key, value) => (value?.$map !== undefined ? new Map(value.$map) : value?.$set !== undefined ? new Set(value.$set) : value);
  Object.assign(github, JSON.parse(readFileSync(stateFile, "utf8"), revive));
}
const save = () => {
  const plain = (_key, value) => (value instanceof Map ? { $map: [...value] } : value instanceof Set ? { $set: [...value] } : value);
  writeFileSync(stateFile, JSON.stringify({ ...github }, plain));
};
github.headResolver = (branch) => Promise.resolve(git(bare, "rev-parse", branch));

if (process.argv[2] === "issue") {
  github.openIssue({ title: process.argv[3], labels: ["okala"] });
  save();
} else {
  const program = new Command().name("okala");
  const io = { out: (line) => console.log(line), setExitCode: (code) => { process.exitCode = code; } };
  registerInstalledJobCommands(program, io, () => Promise.resolve(new Spine({
    config: parseConfig("owners: [mikamboo]\nschedule_every: 20m\n"),
    store,
    github,
    repoDir,
    worktreesDir,
    remoteAuth: { url: bare, token: "FAKE_FACTORY_TOKEN" },
    now: () => new Date().toISOString(),
    agents: isolatedAgentSide({ call: commandCall(asUser(AGENT_USER, "okala-exchange"), { timeoutMs: 30_000, maxBytes: 1 << 26 }), store, worktreesDir, owner, repo, baseBranch: "main", agentHome: homeOf(AGENT_USER) }),
    checks: isolatedRunner({ call: (ms) => commandCall(asUser(CHECKS_USER, "okala-checks"), { timeoutMs: ms + 30_000, maxBytes: 1 << 20 }), lockPath: join(home, ".okala/checks.lock") }),
  })));
  await program.parseAsync(["node", "okala", "job", ...process.argv.slice(2)]);
  save();
}
