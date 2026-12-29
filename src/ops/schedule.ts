/** `okala schedule`: one systemd timer per repository, which starts `okala run` as `okala-agent`. */
import { access, readFile, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import type { RegisteredRepo } from "../io/installed.js";
import { AGENT_USER, SPINE_USER, asUser, programPath } from "../io/layout.js";
import { parseSettings } from "./run.js";
import { SetupError, installFile, type System } from "./system.js";

const UNITS = "/etc/systemd/system";
const MARKER = "# Installed by okala schedule; run it again instead of editing this file.\n";
const INTERVAL = /^[1-9]\d{0,3}[mh]$/;

const unitName = (repo: RegisteredRepo): string => `okala-${repo.owner}__${repo.repo}`;

/** No `NoNewPrivileges`: the session reaches the spine through sudo. */
const serviceUnit = (name: string): string => `${MARKER}[Unit]
Description=okala run for ${name}
Wants=network-online.target
After=network-online.target

[Service]
Type=oneshot
User=${AGENT_USER}
ExecStart=${programPath("okala-session")} run --repo ${name}
`;

/** The interval starts when a run ends, so runs never pile up. */
const timerUnit = (name: string, every: string): string => `${MARKER}[Unit]
Description=okala run for ${name}, ${every} after the previous one

[Timer]
OnActiveSec=1m
OnUnitInactiveSec=${every}

[Install]
WantedBy=timers.target
`;

async function systemctl(system: System, ...args: string[]): Promise<void> {
  const { code, stderr } = await system.run("systemctl", args);
  if (code !== 0) throw new SetupError(`systemctl ${args.join(" ")} failed: ${stderr.trim()}`);
}

/** Installs or updates the timer; returns its interval, from the config unless `every` is given. */
export async function schedule(system: System, repo: RegisteredRepo, every?: string): Promise<string> {
  const name = `${repo.owner}/${repo.repo}`;
  if (!(await access(join(system.root, "run/systemd/system")).then(() => true, () => false))) {
    throw new SetupError("systemd is not running here. On WSL, add these lines to /etc/wsl.conf, then run `wsl --shutdown` from Windows:\n[boot]\nsystemd=true");
  }
  const interval = every ?? (await configuredInterval(system, name));
  if (!INTERVAL.test(interval)) throw new SetupError(`${JSON.stringify(interval)} is not an interval such as 10m or 1h`);

  const unit = unitName(repo);
  await installFile(join(system.root, UNITS, `${unit}.service`), serviceUnit(name), 0o644);
  await installFile(join(system.root, UNITS, `${unit}.timer`), timerUnit(name, interval), 0o644);
  await systemctl(system, "daemon-reload");
  await systemctl(system, "enable", `${unit}.timer`);
  await systemctl(system, "restart", `${unit}.timer`);
  return interval;
}

async function configuredInterval(system: System, name: string): Promise<string> {
  const [file, ...args] = asUser(SPINE_USER, "okala-job");
  const answer = await system.run(file, [...args, "--repo", name, "settings"]);
  if (answer.code !== 0) throw new SetupError(answer.stderr.trim() || "the spine did not answer");
  return parseSettings(answer.stdout).scheduleEvery;
}

export interface PausedTimers {
  /** Starts them as they were. */
  restart(): Promise<void>;
  /** Writes them again for the okala installed now, at the same interval, and starts them. */
  renew(): Promise<void>;
}

/** Stops every active timer okala installed, so that no run starts for a while. A run in progress goes on. */
export async function pauseTimers(system: System): Promise<PausedTimers> {
  const dir = join(system.root, UNITS);
  const paused: { readonly unit: string; readonly repo: RegisteredRepo; readonly every: string }[] = [];
  for (const file of (await readdir(dir).catch(() => [])).sort()) {
    const [, unit, owner, repo] = /^(okala-(.+?)__(.+))\.timer$/.exec(file) ?? [];
    if (unit === undefined || owner === undefined || repo === undefined) continue;
    const text = await readFile(join(dir, file), "utf8");
    const every = /^OnUnitInactiveSec=(.+)$/m.exec(text)?.[1];
    if (!text.startsWith(MARKER) || every === undefined) continue;
    if ((await system.run("systemctl", ["is-active", "--quiet", `${unit}.timer`])).code !== 0) continue;
    await systemctl(system, "stop", `${unit}.timer`);
    paused.push({ unit, repo: { owner, repo, baseBranch: "main" }, every });
  }
  return {
    async restart() {
      for (const { unit } of paused) await systemctl(system, "restart", `${unit}.timer`);
    },
    async renew() {
      for (const { repo, every } of paused) await schedule(system, repo, every);
    },
  };
}

/** Removes the timer of `repo`, or every timer okala installed. A run in progress goes on to its end. */
export async function unschedule(system: System, repo?: RegisteredRepo): Promise<string[]> {
  const dir = join(system.root, UNITS);
  const removed: string[] = [];
  for (const file of (await readdir(dir).catch(() => [])).sort()) {
    const unit = /^(okala-.+)\.timer$/.exec(file)?.[1];
    if (unit === undefined || (repo !== undefined && unit !== unitName(repo))) continue;
    if (!(await readFile(join(dir, file), "utf8")).startsWith(MARKER)) continue;
    await systemctl(system, "disable", "--now", `${unit}.timer`);
    for (const kind of ["timer", "service"]) await rm(join(dir, `${unit}.${kind}`), { force: true });
    removed.push(unit);
  }
  if (removed.length === 0) return removed;
  await systemctl(system, "daemon-reload");
  // Forgets a failed last run; it answers with an error when there is none.
  for (const unit of removed) await system.run("systemctl", ["reset-failed", `${unit}.service`]);
  return removed;
}
