/**
 * `okala init` prepares a project; `install`, `auth`, `labels`, `doctor`,
 * `schedule` and `passwordless` administer the machine, with sudo; `run`, `status`,
 * `chat` and `watch` enter the `okala-agent` account; `upgrade` stays in the
 * developer's own.
 */
import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { isIP } from "node:net";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { Option, type Command } from "commander";
import { z } from "zod";
import { commandCall, type Call } from "../io/frame.js";
import { readRegistry, registeredRepo } from "../io/installed.js";
import { AGENT_USER, REGISTRY_PATH, SPINE_USER, asUser, installRoot, programPath } from "../io/layout.js";
import type { AdminRequest } from "../ops/admin.js";
import { initProject } from "../ops/init.js";
import { doctor } from "../ops/doctor.js";
import { latestOnNpm } from "../ops/npm.js";
import { allowPasswordless, removePasswordless, sessionWords } from "../ops/passwordless.js";
import { render, summary, type Finding } from "../ops/report.js";
import { guide } from "../ops/guide.js";
import { schedule, unschedule } from "../ops/schedule.js";
import { NODE_CANDIDATES, installAsPerson, installOkala, trustedNode } from "../ops/install.js";
import { realSystem } from "../ops/system.js";
import { question } from "../ops/terminal.js";
import { refuseInImage, upgrade } from "../ops/upgrade.js";
import { UsageError, type JobIo } from "./job.js";
import { askLine, personHost } from "./person.js";
import { readSecret } from "./secret-input.js";
import { watch } from "./watch.js";

const STORE_TIMEOUT_MS = 5 * 60_000;
/** Doctor waits for the checks of every repository. */
const DOCTOR_TIMEOUT_MS = 4 * 60 * 60_000;
const createdSchema = z.object({ created: z.array(z.string()) });
const storedSchema = z.object({ detail: z.string() });

const admin = (user: string, timeoutMs: number): Call => commandCall(asUser(user, "okala-admin"), { timeoutMs, maxBytes: 1024 * 1024 });

/** Ports under 1024 belong to root. */
export function portNumber(text: string): number {
  const port = /^\d{4,5}$/.test(text) ? Number(text) : NaN;
  if (!(port >= 1024 && port <= 65535)) throw new UsageError(`${text}: a port is a number from 1024 to 65535`);
  return port;
}

/** An address, not a name: what a name leads to can change. */
export function listenAddress(text: string): string {
  if (isIP(text) === 0) throw new UsageError(`${text}: --host takes an IP address, such as 0.0.0.0 in a container`);
  return text;
}

const currentUid = (): number | undefined => process.getuid?.();

/** These commands touch system files and other users' accounts: root on Linux, nothing else. */
export function requireRoot(command: string, platform: NodeJS.Platform = process.platform, uid: number | undefined = currentUid()): void {
  if (platform !== "linux") throw new UsageError(`${command} supports Linux and WSL only; see docs/os-users.md for a manual setup`);
  if (uid !== 0) throw new UsageError(`${command} needs administrator rights: sudo okala ${command}`);
}

/** A build runs code of okala's dependencies, which must never be root. */
export function refuseRoot(command: string, platform: NodeJS.Platform = process.platform, uid: number | undefined = currentUid()): void {
  if (platform !== "linux") throw new UsageError(`${command} supports Linux and WSL only; see docs/upgrade.md for a manual setup`);
  if (uid === 0) throw new UsageError(`run okala ${command} as yourself, without sudo: it asks for your password when it needs it`);
}

/** Asks the version in `dir`, not installed yet, from the account that can read the projects. */
const newAdmin = (node: string, dir: string): Call =>
  commandCall(["/usr/bin/sudo", "-n", "-H", "-u", SPINE_USER, node, join(dir, "dist/cli/admin.js")], { timeoutMs: STORE_TIMEOUT_MS, maxBytes: 1024 * 1024 });

async function store(user: string, request: AdminRequest, token: string): Promise<string> {
  const answer = await admin(user, STORE_TIMEOUT_MS)(request, Buffer.from(token, "utf8"));
  return storedSchema.parse(answer.head).detail;
}

/** How to run `okala-session` as the agent. sudo asks for the developer's password, unless `okala passwordless` is on. */
function agentCall(args: readonly string[]): { readonly file: string; readonly args: readonly string[] } {
  const session = programPath("okala-session");
  if (!existsSync(session)) throw new UsageError(`okala ${args[0] ?? ""} needs the okala users: sudo okala install (Linux and WSL only)`);
  return { file: "/usr/bin/sudo", args: ["-H", "-u", AGENT_USER, session, ...args] };
}

/** Runs `okala-session` as the agent, in this terminal. */
function inAgentAccount(words: readonly string[]): Promise<number> {
  const { file, args } = agentCall(words);
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { cwd: "/", stdio: "inherit" });
    // Ctrl-C reaches the session too: let it end, and report how.
    const wait = (): void => undefined;
    process.on("SIGINT", wait);
    child.on("error", reject);
    child.on("close", (code) => {
      process.off("SIGINT", wait);
      resolve(code ?? 1);
    });
  });
}

export function registerOpsCommands(program: Command, io: JobIo, version: string): void {
  program
    .command("init")
    .description("prepare the project in the current directory: config, checks script, CLAUDE.md section")
    .option("--owner <login...>", "GitHub logins that can command okala (default: the repository's owner)")
    .option("--base-branch <branch>", "branch okala merges into (default: the remote's default branch)")
    .option("--update", "replace the okala section of CLAUDE.md when it differs")
    .action(async (options: { owner?: string[]; baseBranch?: string; update?: boolean }) => {
      await initProject({
        dir: process.cwd(),
        ...(options.owner === undefined ? {} : { owners: options.owner }),
        ...(options.baseBranch === undefined ? {} : { baseBranch: options.baseBranch }),
        update: options.update ?? false,
        out: io.out,
      });
    });

  // `setup-users` was its name before v0.1.0: `okala upgrade` of such an okala still asks the new version for it.
  for (const [name, hidden] of [["install", false], ["setup-users", true]] as const) {
    program
      .command(name, { hidden })
      .description("install okala on this machine: its users, its programs and the sudo rules; again to repair or to add a repository (asks for your password)")
      .option("--repo <owner/repo>", "repository to work on; required the first time, repeat the command to add another")
      .option("--base-branch <branch>", "its base branch (default: main)")
      .addOption(new Option("--guided").hideHelp())
      .action(async (options: { repo?: string; baseBranch?: string; guided?: boolean }) => {
        const source = fileURLToPath(new URL("../..", import.meta.url));
        const { out } = io;
        if (process.platform === "linux" && currentUid() !== 0) {
          const host = personHost(out);
          const install = (repo: string | undefined, ...more: string[]): Promise<number> => {
            const args = [...(repo === undefined ? [] : ["--repo", repo]), ...(options.baseBranch === undefined ? [] : ["--base-branch", options.baseBranch]), ...more];
            return installAsPerson(realSystem, (file, rest, cwd) => host.show(file, rest, cwd), { source, args, out });
          };
          // A script has nobody to answer: it gets the installation alone.
          if (!process.stdin.isTTY || !process.stdout.isTTY) {
            const code = await install(options.repo);
            if (code !== 0) io.setExitCode(code);
            return;
          }
          // Ctrl-C ends the step in progress; the guide then says how to go on.
          process.on("SIGINT", () => undefined);
          const ready = await guide({ ...host, ask: (text) => askLine(question(text)) }, {
            ...(options.repo === undefined ? {} : { repo: options.repo }),
            node: await trustedNode(realSystem, NODE_CANDIDATES),
            registered: async () => (existsSync(REGISTRY_PATH) ? readRegistry() : []),
            install: (repo) => install(repo, "--guided"),
          });
          if (!ready) io.setExitCode(1);
          return;
        }
        requireRoot("install");
        process.umask(0o022);
        // Interrupted halfway, it would leave the timers stopped. It takes seconds.
        process.on("SIGINT", () => undefined);
        await installOkala(realSystem, { ...options, newAdmin, source, out });
      });
  }

  program
    .command("upgrade")
    .description("install the latest release: shows its notes, builds it, then installs it (run without sudo)")
    .option("--check", "only say whether there is a newer version")
    .option("--to <version>", "install this release instead, such as v0.1.0, also to go back")
    .action(async (options: { check?: boolean; to?: string }) => {
      // First: in the container the person is root, and "without sudo" would mislead them.
      refuseInImage(installRoot);
      refuseRoot("upgrade");
      // Ctrl-C ends the step in progress; okala then puts the clone back.
      process.on("SIGINT", () => undefined);
      const healthy = await upgrade(realSystem, personHost(io.out), { check: options.check ?? false, ...(options.to === undefined ? {} : { to: options.to }) });
      if (!healthy) io.setExitCode(1);
    });

  const auth = program.command("auth").description("store a credential for the okala users (run with sudo)");
  auth
    .command("github")
    .description("check a fine-grained GitHub token, then store it for okala")
    .option("--repo <owner/repo>", "registered repository; optional when there is only one")
    .action(async (options: { repo?: string }) => {
      requireRoot("auth github");
      const repo = await registeredRepo(options.repo);
      const token = await readSecret(question(`GitHub token for ${repo.owner}/${repo.repo} (hidden): `, process.stderr));
      io.out(`The GitHub token is stored for **${SPINE_USER}**: ${await store(SPINE_USER, { op: "store-github", repo }, token)}`, "ok");
    });
  auth
    .command("claude")
    .description("store the token `claude setup-token` printed, for okala-agent")
    .action(async () => {
      requireRoot("auth claude");
      const token = await readSecret(question("Token from `claude setup-token` (hidden): ", process.stderr));
      io.out(`The Claude token is stored for **${AGENT_USER}**: ${await store(AGENT_USER, { op: "store-claude" }, token)}`, "ok");
    });

  program
    .command("labels")
    .description("create the GitHub labels okala uses, leaving existing ones as they are (run with sudo)")
    .option("--repo <owner/repo>", "registered repository; optional when there is only one")
    .action(async (options: { repo?: string }) => {
      requireRoot("labels");
      const repo = await registeredRepo(options.repo);
      const request: AdminRequest = { op: "labels", repo };
      const { created } = createdSchema.parse((await admin(SPINE_USER, STORE_TIMEOUT_MS)(request)).head);
      const name = `**${repo.owner}/${repo.repo}**`;
      io.out(created.length === 0 ? `Every label is already on ${name}.` : `Labels created on ${name}: ${created.join(", ")}`, "ok");
    });

  program
    .command("doctor")
    .description("check the installation, and how to fix what is wrong (run with sudo)")
    .option("--no-checks", "do not run the projects' checks on their base branch")
    .option("--machine", "check this machine only, not the projects: no config, labels or checks")
    .option("--json", "with --machine: one line of JSON, for a program")
    .action(async (options: { checks: boolean; machine?: boolean; json?: boolean }) => {
      if (options.json === true && options.machine !== true) throw new UsageError("--json goes with --machine");
      requireRoot("doctor");
      const findings: Finding[] = [];
      const healthy = await doctor(realSystem, { admin: (user) => admin(user, DOCTOR_TIMEOUT_MS), version, checks: options.checks, machine: options.machine ?? false, published: latestOnNpm }, (finding) => {
        findings.push(finding);
        if (options.json !== true) io.out(render(finding), finding.status);
      });
      if (options.json === true) io.out(JSON.stringify({ findings }));
      else {
        const { text, kind } = summary(findings);
        io.out("");
        io.out(text, kind);
      }
      if (!healthy) io.setExitCode(1);
    });

  const inRepo = (command: Command): Command => command.option("--repo <owner/repo>", "registered repository; optional when there is only one");
  const enter = async (name: string, options: { repo?: string; force?: boolean }): Promise<void> => {
    agentCall([name]); // Says so first when okala is not installed.
    // By its registered name, the one the passwordless rules know. Only `status` shows every repository.
    const repo = name === "status" && options.repo === undefined ? undefined : await registeredRepo(options.repo);
    const code = await inAgentAccount(sessionWords(name, repo, options.force === true ? ["--force"] : []));
    if (code !== 0) io.setExitCode(code);
  };
  inRepo(program.command("run").description("move every job as far as possible, with one Claude session per agent a job waits for"))
    .option("--force", "try again now what moved nothing last time")
    .action((options: { repo?: string; force?: boolean }) => enter("run", options));
  inRepo(program.command("status").description("jobs, costs and the last session; changes nothing")).action((options: { repo?: string }) => enter("status", options));
  inRepo(program.command("chat").description("ask Claude what okala is doing; it asks before it acts")).action((options: { repo?: string }) => enter("chat", options));

  inRepo(program.command("watch").description("watch okala run live: jobs, agents at work, costs, and what waits for you; changes nothing"))
    .option("--web", "show it on a page of this machine, and print its link")
    .option("--port <n>", "port of the page (default: a free one)", portNumber)
    .option("--host <address>", "address the page listens on, for a container (default: 127.0.0.1)", listenAddress)
    .action(async (options: { repo?: string; web?: boolean; port?: number; host?: string }) => {
      if (options.port !== undefined && options.web !== true) throw new UsageError("--port goes with --web");
      if (options.host !== undefined && (options.web !== true || options.port === undefined)) throw new UsageError("--host goes with --web and --port: the link names the port, so it must be the one the container publishes");
      const registered = await registeredRepo(options.repo);
      const name = `${registered.owner}/${registered.repo}`;
      const code = await watch({ repo: name, ...agentCall(sessionWords("watch", registered)), ...(options.web === true ? { web: { port: options.port ?? 0, ...(options.host === undefined ? {} : { host: options.host }) } } : {}) });
      if (code !== 0) io.setExitCode(code);
    });

  inRepo(program.command("schedule").description("start okala run on a systemd timer (run with sudo)"))
    .option("--every <interval>", "time between two runs, such as 10m or 1h (default: schedule_every in the config)")
    .option("--off", "remove the timer; without --repo, every timer okala installed")
    .action(async (options: { repo?: string; every?: string; off?: boolean }) => {
      requireRoot("schedule");
      if (options.off === true) {
        if (options.every !== undefined) throw new UsageError("--off and --every exclude each other");
        const removed = await unschedule(realSystem, options.repo === undefined ? undefined : await registeredRepo(options.repo));
        io.out(removed.length === 0 ? "There was no timer to remove." : `Timer removed: ${removed.join(", ")}`, "ok");
        return;
      }
      const repo = await registeredRepo(options.repo);
      const every = await schedule(realSystem, repo, options.every);
      io.out(`\`okala run\` starts for **${repo.owner}/${repo.repo}** in a minute, then ${every} after each run.`, "ok");
      io.out("To stop it: `sudo okala schedule --off`", "info");
    });

  program
    .command("passwordless")
    .description("let your account start okala run, watch and status without a password (run with sudo)")
    .option("--off", "ask for the password again")
    .action(async (options: { off?: boolean }) => {
      requireRoot("passwordless");
      if (options.off === true) {
        io.out((await removePasswordless(realSystem)) ? "`okala run`, `watch` and `status` ask for your password again." : "Nothing to turn off: it was not on.", "ok");
        return;
      }
      const user = process.env.SUDO_USER;
      agentCall(["passwordless"]);
      const change = await allowPasswordless(realSystem, user, await readRegistry());
      io.out(`${change === "unchanged" ? "It was already on" : "It is on"}: \`okala run\`, \`watch\` and \`status\` start without a password for **${user ?? ""}**.`, "ok");
      io.out("Any program running in your account can now start them too. To go back: `sudo okala passwordless --off`", "warn");
    });
}
