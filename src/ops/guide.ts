/**
 * `okala install` in front of a person: the whole machine in five steps
 * (decision 044). It runs in their account and has no rights of its own: each
 * step is a command they could type. It keeps no state and never sees a token;
 * `okala doctor --machine` says what is already done, so running it again resumes.
 */
import { z } from "zod";
import type { RegisteredRepo } from "../io/installed.js";
import { AGENT_USER, installRoot } from "../io/layout.js";
import { REPO_NAME } from "./install.js";
import { findingSchema, type Finding } from "./report.js";
import type { UpgradeHost } from "./upgrade.js";

export interface GuideHost extends UpgradeHost {
  /** A line typed by the person; null when the input closes or on Ctrl-C. */
  ask(question: string): Promise<string | null>;
}

export interface GuideOptions {
  readonly repo?: string;
  /** Trusted Node.js, for the installed copy. */
  readonly node: string;
  /** Repositories registered on this machine; empty before the first installation. */
  readonly registered: () => Promise<readonly RegisteredRepo[]>;
  /** Step 1: the installation itself, for this repository. */
  readonly install: (repo: string | undefined) => Promise<number>;
}

/** Exit code of a command the person left with Ctrl-C. */
export const CANCELLED = 130;
const TOKEN_ATTEMPTS = 3;
const INSTALLER = "curl -fsSL https://claude.ai/install.sh | bash";
/** Where `okala-agent` finds Claude Code, in the order okala looks for it. */
const CLAUDE_PATH = 'export PATH="$HOME/.local/bin:/usr/local/bin:/usr/bin:$PATH"';
const answer = z.object({ findings: z.array(findingSchema) });

/** Ends the guide, with what the person can do. */
class Stop extends Error {}

/** Resolves to whether the machine is ready. */
export async function guide(host: GuideHost, options: GuideOptions): Promise<boolean> {
  let repo = options.repo;
  // A registry that cannot be read is for step 1 to repair.
  const known = await options.registered().catch(() => null);
  if (repo === undefined && known?.length === 0) {
    const typed = await askRepo(host);
    if (typed === null) return false;
    repo = typed;
  }
  host.out("1/5 Machine", "step");
  if ((await options.install(repo)) !== 0) return false;
  try {
    await prepare(host, options, repo);
    return true;
  } catch (error) {
    if (!(error instanceof Stop)) throw error;
    host.out(error.message, "fail");
    host.out("Then run `okala install` again to go on from here.", "info");
    return false;
  }
}

async function askRepo(host: GuideHost): Promise<string | null> {
  for (;;) {
    const typed = (await host.ask("GitHub repository (owner/repo): "))?.trim() ?? null;
    if (typed === null || REPO_NAME.test(typed)) return typed;
    host.out("That is not the name of a repository. Write it as in its address on GitHub, such as your-name/your-project.", "warn");
  }
}

async function prepare(host: GuideHost, options: GuideOptions, repo: string | undefined): Promise<void> {
  // The installed copy, which only root can change, and not the package npx downloaded.
  const program = [options.node, `${installRoot}/dist/cli/index.js`];
  const okala = (...args: string[]): Promise<number> => host.show("sudo", [...program, ...args], "/");
  const asAgent = (script: string): Promise<number> => host.show("sudo", ["-H", "-u", AGENT_USER, "/bin/bash", "-c", script], "/");
  const state = async (): Promise<Map<string, Finding>> => {
    const { stdout, stderr } = await host.run("sudo", [...program, "doctor", "--machine", "--json"], "/");
    const found = parseAnswer(stdout);
    if (found === null) throw new Stop(`okala cannot read the state of this machine: ${stderr.trim() || "unexpected answer"}\nRun sudo okala doctor to see why.`);
    return new Map(found.flatMap((finding) => (finding.id === undefined ? [] : [[finding.id, finding] as const])));
  };

  host.out("2/5 GitHub", "step");
  const names = (await options.registered()).map((r) => `${r.owner}/${r.repo}`).filter((name) => repo === undefined || name.toLowerCase() === repo.toLowerCase());
  for (const name of names) {
    await storeToken(host, okala, state, name);
    if ((await okala("labels", "--repo", name)) !== 0) {
      throw new Stop(`okala cannot create the labels of ${name}. Check that:\n  - the token has Issues: Read and write (GitHub applies a change at once);\n  - the base branch exists; if it is not main: okala install --repo ${name} --base-branch <branch>`);
    }
  }

  host.out("3/5 Claude Code", "step");
  await prepareClaude(host, asAgent, state);

  host.out("4/5 Claude token", "step");
  // Only an interactive login is a warning: it ends after a while, and would stop the timer.
  if ((await state()).get("claude-login")?.status === "ok") host.out("The Claude token is already stored.", "ok");
  else {
    host.out("Claude Code now signs you in:\n1. Open the address it prints, and sign in.\n2. Paste the code you get back here.\n3. Copy the token it prints, on one line: okala asks for it next.", "info");
    if ((await asAgent(`${CLAUDE_PATH}; exec claude setup-token`)) !== 0) throw new Stop("Claude Code gave no token.");
    if ((await okala("auth", "claude")) !== 0) throw new Stop("The Claude token was not stored. If you still have it: sudo okala auth claude");
  }

  host.out("5/5 Check", "step");
  if ((await okala("doctor", "--machine")) !== 0) throw new Stop("Fix each problem above: the → under it says how.");
  host.out("");
  host.out("The machine is ready", "done");
  host.out("\nNext, prepare your project. In its folder:", "text");
  host.out("okala init", "command");
  host.out("Read the files it wrote and push them to the base branch. Then check everything:", "text");
  host.out("sudo okala doctor", "command");
}

function parseAnswer(text: string): readonly Finding[] | null {
  try {
    return answer.parse(JSON.parse(text)).findings;
  } catch {
    return null;
  }
}

type State = () => Promise<Map<string, Finding>>;

async function storeToken(host: GuideHost, okala: (...args: string[]) => Promise<number>, state: State, name: string): Promise<void> {
  for (let attempt = 0; ; attempt++) {
    const found = await state();
    const silent = found.get(`github-unavailable:${name}`);
    // The stored token may be a good one: a new one would not help.
    if (silent !== undefined) throw new Stop(`The GitHub token of ${name} cannot be checked: ${silent.detail}\nTry again once GitHub answers.`);
    if (found.get(`github-token:${name}`)?.status !== "fail") {
      if (attempt === 0) host.out(`The token of **${name}** is already stored.`, "ok");
      return;
    }
    if (attempt === TOKEN_ATTEMPTS) throw new Stop(`There is no working GitHub token for ${name}. If the message above says that the branch is missing: okala install --repo ${name} --base-branch <branch>`);
    if (attempt === 0) host.out(tokenHelp(name), "info");
    if ((await okala("auth", "github", "--repo", name)) === CANCELLED) throw new Stop("No GitHub token was stored.");
  }
}

const tokenHelp = (name: string): string => `okala needs a GitHub token for **${name}**.
1. Create a fine-grained token: https://github.com/settings/personal-access-tokens/new
2. Repository access: Only select repositories, ${name}
3. Permissions, Read and write: Contents, Issues, Pull requests, Commit statuses
4. Permissions, Read-only: Actions
5. Paste the token here.`;

async function prepareClaude(host: GuideHost, asAgent: (script: string) => Promise<number>, state: State): Promise<void> {
  const found = await state();
  const missing = found.has("claude-missing");
  if (!missing && found.get("claude-code")?.status !== "fail") {
    host.out("Claude Code is already installed.", "ok");
    return;
  }
  const script = missing ? `set -o pipefail; ${INSTALLER}` : `${CLAUDE_PATH}; exec claude update`;
  const byHand = missing ? `sudo -iu ${AGENT_USER} bash -c '${INSTALLER}'` : (found.get("claude-code")?.fix ?? "okala doctor");
  host.out(`okala needs ${missing ? "Claude Code" : "a newer Claude Code"} in the account ${AGENT_USER}. This command does it, without administrator rights:`, "info");
  host.out(byHand, "command");
  if (!(await host.confirm("Run it now? [y/N] "))) throw new Stop(`Claude Code was not changed. Run it by hand:\n  ${byHand}`);
  const code = await asAgent(script);
  const after = await state();
  // An installer can end well and leave nothing behind.
  if (code !== 0 || after.has("claude-missing") || after.get("claude-code")?.status === "fail") throw new Stop(`Claude Code is still not ready. See what it printed above, or run it by hand:\n  ${byHand}`);
}
