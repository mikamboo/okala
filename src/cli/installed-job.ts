/**
 * `okala-job`: the installed spine, the only command `okala-agent` may run as
 * `okala`. Everything the caller controls (environment, current folder) is
 * dropped before anything else happens.
 */
import { userInfo } from "node:os";
import { join } from "node:path";
import { Command } from "commander";
import { OctokitGitHub } from "../github/octokit.js";
import { githubHttpsUrl } from "../github/remote.js";
import { isolatedAgentSide } from "../io/agent-side.js";
import { commandCall } from "../io/frame.js";
import { readToken, registeredRepo, trustedConfig } from "../io/installed.js";
import { jobStore } from "../io/job-store.js";
import { Spine } from "../spine/spine.js";
import { reportError } from "./errors.js";
import { AGENT_USER, asUser, homeOf } from "../io/layout.js";
import { installedRunner } from "./installed-runner.js";
import { registerInstalledJobCommands } from "./job.js";
import { runningVersion } from "../ops/build.js";
import { enterTrustedProcess } from "./trusted-process.js";

const EXCHANGE_TIMEOUT_MS = 120_000;
const EXCHANGE_MAX_BYTES = 256 * 1024 * 1024;

async function installedSpine(name: string | undefined): Promise<Spine> {
  const { homedir: home } = userInfo();
  const target = await registeredRepo(name);
  const { owner, repo, baseBranch } = target;
  const token = await readToken(home, target);
  const store = jobStore({ home, owner, repo, version: runningVersion() });
  const repoDir = join(store.root, "repo");
  const worktreesDir = join(store.root, "worktrees");
  const remoteAuth = { url: githubHttpsUrl({ owner, repo }), token };
  const config = await trustedConfig(repoDir, baseBranch, remoteAuth);
  return new Spine({
    config,
    store,
    github: new OctokitGitHub({ owner, repo, token }),
    remoteAuth,
    repoDir,
    worktreesDir,
    now: () => new Date().toISOString(),
    agents: isolatedAgentSide({
      call: commandCall(asUser(AGENT_USER, "okala-exchange"), { timeoutMs: EXCHANGE_TIMEOUT_MS, maxBytes: EXCHANGE_MAX_BYTES }),
      store,
      worktreesDir,
      owner,
      repo,
      baseBranch,
      agentHome: homeOf(AGENT_USER),
    }),
    checks: installedRunner(home),
  });
}

enterTrustedProcess();
const program = new Command().name("okala");
registerInstalledJobCommands(
  program,
  {
    out: (line) => process.stdout.write(`${line}\n`),
    setExitCode: (code) => {
      process.exitCode = code;
    },
  },
  installedSpine,
);
program.parseAsync(["node", "okala", "job", ...process.argv.slice(2)]).catch(reportError);
