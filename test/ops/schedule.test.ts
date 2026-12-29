import { mkdir, readFile, readdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { schedule, unschedule } from "../../src/ops/schedule.js";
import { FakeMachine } from "./fake-system.js";

const repo = { owner: "o", repo: "my.repo", baseBranch: "main" };
let machine: FakeMachine;
const units = (): string => join(machine.root, "etc/systemd/system");
const systemctl = (): string[] => machine.calls.filter((call) => call.startsWith("systemctl"));

beforeEach(async () => {
  machine = await FakeMachine.create();
  await mkdir(units(), { recursive: true });
  await mkdir(join(machine.root, "run/systemd/system"), { recursive: true });
  machine.answers.set("/usr/bin/sudo -n -H -u okala /usr/local/lib/okala/bin/okala-job --repo o/my.repo settings", {
    stdout: JSON.stringify({
      orchestrator: "claude-code", model: "sonnet", maxUsdPerRun: 15, stepTimeoutMinutes: 30, scheduleEvery: "1h",
      baseBranch: "main", checks: ".okala/checks.sh", maxRounds: 3, maxChangedLines: 400, protectedPaths: [], surfaces: [],
    }),
  });
});

describe("schedule", () => {
  it("runs okala as okala-agent, at the interval of the config", async () => {
    expect(await schedule(machine, repo)).toBe("1h");
    const service = await readFile(join(units(), "okala-o__my.repo.service"), "utf8");
    expect(service).toContain("User=okala-agent");
    expect(service).toContain("ExecStart=/usr/local/lib/okala/bin/okala-session run --repo o/my.repo");
    expect(await readFile(join(units(), "okala-o__my.repo.timer"), "utf8")).toContain("OnUnitInactiveSec=1h");
    expect(systemctl()).toEqual(["systemctl daemon-reload", "systemctl enable okala-o__my.repo.timer", "systemctl restart okala-o__my.repo.timer"]);
  });

  it("takes another interval, and changes only that", async () => {
    await schedule(machine, repo, "10m");
    await schedule(machine, repo, "30m");
    expect(await readFile(join(units(), "okala-o__my.repo.timer"), "utf8")).toContain("OnUnitInactiveSec=30m");
    expect(await readdir(units())).toHaveLength(2);
    for (const wrong of ["0m", "10", "5s", "1m\nExecStart=/bin/sh"]) await expect(schedule(machine, repo, wrong)).rejects.toThrow(/such as 10m or 1h/);
  });

  it("explains a machine without systemd, a spine or a working systemctl", async () => {
    machine.answers.set("systemctl enable", { code: 1, stderr: "Access denied" });
    await expect(schedule(machine, repo, "10m")).rejects.toThrow(/systemctl enable.*Access denied/);
    machine.answers.set("/usr/bin/sudo", { code: 2, stderr: "okala: no GitHub token" });
    machine.answers.delete("/usr/bin/sudo -n -H -u okala /usr/local/lib/okala/bin/okala-job --repo o/my.repo settings");
    await expect(schedule(machine, repo)).rejects.toThrow(/no GitHub token/);
    const bare = await FakeMachine.create();
    await expect(schedule(bare, repo, "10m")).rejects.toThrow(/systemd=true/);
  });
});

describe("unschedule", () => {
  it("leaves nothing of okala behind, and nothing else changed", async () => {
    await writeFile(join(units(), "okala-mine.timer"), "written by hand");
    await schedule(machine, repo, "10m");
    await schedule(machine, { ...repo, repo: "other" }, "10m");
    expect(await unschedule(machine, repo)).toEqual(["okala-o__my.repo"]);
    expect(await unschedule(machine)).toEqual(["okala-o__other"]);
    expect(await readdir(units())).toEqual(["okala-mine.timer"]);
    expect(systemctl().slice(-3)).toEqual(["systemctl disable --now okala-o__other.timer", "systemctl daemon-reload", "systemctl reset-failed okala-o__other.service"]);
    expect(await unschedule(machine)).toEqual([]);
  });
});
