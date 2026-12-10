import { Command } from "commander";
import { describe, expect, it } from "vitest";
import { EXIT_REFUSED, UsageError, registerJobCommands, spineFromEnvironment } from "../../src/cli/job.js";
import { harness } from "../spine/harness.js";

async function setup() {
  const h = await harness();
  const lines: string[] = [];
  let exitCode = 0;
  const configPaths: string[] = [];
  const program = new Command().exitOverride();
  registerJobCommands(
    program,
    { out: (line) => lines.push(line), setExitCode: (code) => (exitCode = code) },
    (path) => {
      configPaths.push(path);
      return Promise.resolve(h.spine);
    },
  );
  return { h, lines, program, exit: () => exitCode, configPath: () => configPaths[0], configPaths, parse: (a: string[]) => program.parseAsync(["node", "okala", "job", ...a]) };
}

describe("okala job", () => {
  it("prints one line per result and maps refusals to exit code 3", async () => {
    const r = await setup();
    r.h.github.openIssue({ title: "Fix it", labels: ["okala"] });
    await r.parse(["queue"]);
    await r.parse(["create", "#1"]);
    await r.parse(["route", "issue-1"]);
    expect(r.lines[0]).toBe("new #1 Fix it");
    expect(r.lines[1]).toMatch(/^ok issue-1 intake/);
    expect(r.lines[2]).toMatch(/^refused issue-1: waiting for intake/);
    expect(r.exit()).toBe(EXIT_REFUSED);
    expect(r.configPath()).toBe(".okala/config.yml");
  });

  it("wires every subcommand", async () => {
    const r = await setup();
    r.h.github.openIssue({ title: "Fix it", labels: ["okala"] });
    await r.parse(["-c", "custom.yml", "create", "1"]);
    await r.parse(["advance", "issue-1", "spec"]);
    await r.parse(["gate", "issue-1"]);
    await r.parse(["merge", "issue-1"]);
    await r.parse(["feedback", "issue-1"]);
    await r.parse(["sync"]);
    await r.parse(["summary"]);
    await r.parse(["reject", "issue-1", "--reason", "not now"]);
    expect(r.configPaths[0]).toBe("custom.yml");
    expect(r.lines).toEqual([
      expect.stringMatching(/^ok issue-1 intake/),
      expect.stringMatching(/^refused issue-1: issue-1 is at intake/),
      "refused issue-1: issue-1 is intake, not gate",
      "refused issue-1: issue-1 is intake, not merging",
      "ok issue-1 no feedback",
      "ok issue-1 intake",
      "issue-1 intake round=0 cost=$0.00",
      "ok issue-1 rejected",
    ]);
  });

  it("rejects bad arguments", async () => {
    const r = await setup();
    await expect(r.parse(["create", "abc"])).rejects.toThrow(UsageError);
    await expect(r.parse(["advance", "issue-1", "shipping"])).rejects.toThrow(/not a stage/);
  });

  it("needs the factory token", async () => {
    const saved = process.env.OKALA_GITHUB_TOKEN;
    delete process.env.OKALA_GITHUB_TOKEN;
    const h = await harness();
    const cwd = process.cwd();
    try {
      process.chdir(h.repo.dir);
      await h.repo.write({ ".okala/config.yml": "owners: [mikamboo]\n" });
      await expect(spineFromEnvironment(".okala/config.yml")).rejects.toThrow(/OKALA_GITHUB_TOKEN/);
      process.env.OKALA_GITHUB_TOKEN = "two words";
      await expect(spineFromEnvironment(".okala/config.yml")).rejects.toThrow(/OKALA_GITHUB_TOKEN/);
      process.env.OKALA_GITHUB_TOKEN = "t";
      await expect(spineFromEnvironment(".okala/config.yml")).rejects.toThrow(/not a github.com remote/);
      await h.repo.git("remote", "set-url", "origin", "https://github.com/o/r.git");
      await expect(spineFromEnvironment(".okala/config.yml")).resolves.toBeDefined();
    } finally {
      process.chdir(cwd);
      if (saved === undefined) delete process.env.OKALA_GITHUB_TOKEN;
      else process.env.OKALA_GITHUB_TOKEN = saved;
    }
  });
});
