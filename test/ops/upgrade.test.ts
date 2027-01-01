import { execFile } from "node:child_process";
import { appendFile, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { refuseInImage, upgrade, type UpgradeHost, type UpgradeOptions } from "../../src/ops/upgrade.js";
import type { RunResult } from "../../src/ops/system.js";
import { FakeMachine } from "./fake-system.js";
import { plainLine } from "../../src/ops/terminal.js";

const exec = (file: string, args: readonly string[]): Promise<RunResult> => new Promise((resolve) => {
  const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_AUTHOR_NAME: "t", GIT_AUTHOR_EMAIL: "t@t", GIT_COMMITTER_NAME: "t", GIT_COMMITTER_EMAIL: "t@t" };
  execFile(file, [...args], { env }, (error, stdout, stderr) => { resolve({ code: error === null ? 0 : 1, stdout, stderr }); });
});
async function git(dir: string, ...args: string[]): Promise<string> {
  const { code, stdout, stderr } = await exec("git", ["-C", dir, ...args]);
  if (code !== 0) throw new Error(stderr);
  return stdout.trim();
}

let machine: FakeMachine;
let remote: string;
let clone: string;
/** Commands shown to the person, in order. */
let shown: string[];
let lines: string[];
let questions: string[];
let answer: boolean;
/** Exit codes that win over 0, by the start of the command line. */
let codes: Map<string, number>;

const lib = (): string => join(machine.root, "usr/local/lib/okala");

/** Copies what `versionOf` reads, as a build and an installation do. */
async function build(from: string, to: string): Promise<void> {
  await mkdir(join(to, "dist"), { recursive: true });
  await writeFile(join(to, "package.json"), await readFile(join(from, "package.json")));
  await writeFile(join(to, "dist/build.json"), JSON.stringify({ commit: await git(clone, "rev-parse", "HEAD"), date: "2026-12-27", dirty: false }));
}

const host: UpgradeHost = {
  run: exec,
  show: async (file, args) => {
    const line = [file, ...args].join(" ");
    shown.push(line.replaceAll(clone, "CLONE"));
    const code = [...codes].find(([start]) => line.startsWith(start))?.[1] ?? 0;
    if (code !== 0) return code;
    if (line === "corepack pnpm build") await build(clone, clone);
    if (line.endsWith("index.js install")) await build(clone, lib());
    return 0;
  },
  confirm: (question) => {
    questions.push(question);
    return Promise.resolve(answer);
  },
  out: (line, kind) => lines.push(plainLine(line, kind)),
};
const run = (options: Partial<UpgradeOptions> = {}): Promise<boolean> => upgrade(machine, host, { check: false, ...options });
const text = (): string => lines.join("\n");
const installed = async (): Promise<string> => (JSON.parse(await readFile(join(lib(), "package.json"), "utf8")) as { version: string }).version;

const sections: string[] = [];
async function release(version: string): Promise<void> {
  sections.unshift(`## [${version}] - 2026-12-27\n\n- news of ${version}\n`);
  await writeFile(join(remote, "package.json"), JSON.stringify({ name: "okala", version }));
  await writeFile(join(remote, "CHANGELOG.md"), `# Changelog\n\n## [Unreleased]\n\n${sections.join("\n")}`);
  await git(remote, "add", ".");
  await git(remote, "commit", "-qm", version);
  await git(remote, "tag", `v${version}`);
}

beforeEach(async () => {
  [shown, lines, questions, answer, codes] = [[], [], [], true, new Map<string, number>()];
  sections.length = 0;
  machine = await FakeMachine.create();
  const folder = await mkdtemp(join(tmpdir(), "okala-upgrade-"));
  [remote, clone] = [join(folder, "remote"), join(folder, "clone")];
  await mkdir(remote);
  await git(remote, "init", "-q", "-b", "main");
  await writeFile(join(remote, ".gitignore"), "dist/\n");
  await release("0.1.0");
  await exec("git", ["clone", "-q", remote, clone]);
  await git(clone, "switch", "-q", "--detach", "v0.1.0");
  await build(clone, clone);
  await build(clone, lib());
  await mkdir(join(machine.root, "etc/okala"), { recursive: true });
  await writeFile(join(machine.root, "etc/okala/source"), `${clone}\n`);
  await writeFile(join(machine.root, "etc/okala/repos.json"), JSON.stringify({ repos: [{ owner: "o", repo: "r" }] }), { mode: 0o644 });
});

describe("okala upgrade", () => {
  it("shows the notes, builds as the person, installs with sudo, then runs doctor", async () => {
    await release("0.1.1");
    await release("0.2.0");
    expect(await run()).toBe(true);
    expect(text()).toMatch(/## 0\.2\.0\n\n- news of 0\.2\.0\n\n## 0\.1\.1\n\n- news of 0\.1\.1/);
    expect(text()).not.toContain("news of 0.1.0");
    expect(text()).toContain(clone);
    expect(questions).toEqual(["Install okala 0.2.0? [y/N] "]);
    expect(shown).toEqual([
      "corepack pnpm install --frozen-lockfile",
      "corepack pnpm build",
      "sudo node CLONE/dist/cli/index.js install",
      "sudo node /usr/local/lib/okala/dist/cli/index.js doctor --no-checks",
    ]);
    expect(await installed()).toBe("0.2.0");
    expect(await git(clone, "describe", "--tags")).toBe("v0.2.0");
    expect(text()).toContain("sudo okala labels --repo o/r");
  });

  it("says so when there is nothing newer", async () => {
    expect(await run()).toBe(true);
    expect(text()).toMatch(/0\.1\.0 .*is installed, the latest version/);
    expect(shown).toEqual([]);
  });

  it("installs a release over another build with the same number", async () => {
    await writeFile(join(lib(), "dist/build.json"), JSON.stringify({ commit: "a".repeat(40), date: "2026-12-26", dirty: false }));
    await run();
    expect(questions).toEqual(["Install okala 0.1.0? [y/N] "]);
  });

  it("leaves an okala newer than every release alone", async () => {
    await writeFile(join(lib(), "package.json"), JSON.stringify({ version: "0.5.0" }));
    await run();
    expect(text()).toMatch(/0\.5\.0 .*newer than the latest release, 0\.1\.0/);
    expect(shown).toEqual([]);
  });

  it("says so when nothing is released yet", async () => {
    await git(remote, "tag", "-d", "v0.1.0");
    await run();
    expect(text()).toContain("no release yet");
    await expect(run({ to: "0.1.0" })).rejects.toThrow(/nothing is released yet/);
  });

  it("--check only tells, and changes nothing", async () => {
    await release("0.2.0");
    expect(await run({ check: true })).toBe(true);
    expect(text()).toMatch(/okala 0\.2\.0 is available, 0\.1\.0 .* is installed\. To get it:\n {2}okala upgrade$/);
    expect([shown, questions]).toEqual([[], []]);
    expect(await git(clone, "tag")).toBe("v0.1.0");
  });

  it("--to goes back to an older version, and warns about the jobs", async () => {
    await release("0.2.0");
    await run();
    lines = [];
    await run({ to: "v0.1.0" });
    expect(await installed()).toBe("0.1.0");
    expect(text()).toMatch(/goes back from 0\.2\.0 to 0\.1\.0.*skipped/);
    expect(text()).not.toContain("news of");
    lines = [];
    await run({ to: "0.1.0" });
    expect(text()).toContain("is installed already");
  });

  it("--to refuses what is not a release", async () => {
    await expect(run({ to: "main" })).rejects.toThrow(/main is not a version/);
    await expect(run({ to: "v0.9.0" })).rejects.toThrow(/no okala 0\.9\.0; the releases are 0\.1\.0/);
  });

  it("warns when it jumps over a minor version", async () => {
    await release("0.3.0");
    await run();
    expect(text()).toMatch(/more than one minor version after 0\.1\.0/);
  });

  it("installs nothing without a yes", async () => {
    await release("0.2.0");
    answer = false;
    expect(await run()).toBe(true);
    expect(text()).toContain("Nothing was installed");
    expect(shown).toEqual([]);
    expect(await git(clone, "describe", "--tags")).toBe("v0.1.0");
  });

  it("refuses a clone with changes, and keeps them", async () => {
    await release("0.2.0");
    await appendFile(join(clone, "CHANGELOG.md"), "mine\n");
    await expect(run()).rejects.toThrow(/holds changes of its own/);
    expect(await readFile(join(clone, "CHANGELOG.md"), "utf8")).toContain("mine");
  });

  it("refuses while okala works, before the build", async () => {
    await release("0.2.0");
    await mkdir(join(machine.root, "proc/41"), { recursive: true });
    await writeFile(join(machine.root, "proc/41/cmdline"), ["node", "/usr/local/lib/okala/dist/cli/session.js", "run", "--repo", "o/r"].join("\0"));
    await expect(run()).rejects.toThrow(/okala is working \(okala run for o\/r\)/);
    expect(shown).toEqual([]);
  });

  it.each([
    ["the build", "corepack pnpm build", /could not be built/],
    ["okala install", "sudo node", /was not installed/],
  ])("puts the clone back when %s fails", async (_name, command, message) => {
    await release("0.2.0");
    await git(clone, "switch", "-q", "main");
    codes.set(command, 1);
    await expect(run()).rejects.toThrow(message);
    expect(await git(clone, "symbolic-ref", "--short", "HEAD")).toBe("main");
    expect(await installed()).toBe("0.1.0");
    expect(shown.at(-1)).toBe("corepack pnpm build");
  });

  it("puts a clone without a branch back on its commit, and says when it cannot be built", async () => {
    await release("0.2.0");
    codes.set("corepack pnpm install", 1);
    await expect(run()).rejects.toThrow(/0\.1\.0 .* is still installed; build it again/);
    expect(await git(clone, "describe", "--tags")).toBe("v0.1.0");
  });

  it("does not undo a version that is in place when okala install ends badly", async () => {
    await release("0.2.0");
    const half: UpgradeHost = { ...host, show: async (file, args, cwd) => (await host.show(file, args, cwd), file === "sudo" ? 2 : 0) };
    await expect(upgrade(machine, half, { check: false })).rejects.toThrow(/0\.2\.0 is installed, but okala install did not reach its end/);
    expect(await git(clone, "describe", "--tags")).toBe("v0.2.0");
  });

  it("says when doctor finds a problem", async () => {
    await release("0.2.0");
    codes.set("sudo node /usr/local", 1);
    expect(await run()).toBe(false);
    expect(text()).toContain("doctor found a problem");
  });

  it("refuses a tag that moved, and a remote it cannot read", async () => {
    await release("0.2.0");
    await git(clone, "tag", "v0.2.0", "main");
    await expect(run()).rejects.toThrow(/nothing was/);
    await git(clone, "remote", "set-url", "origin", "/nowhere");
    await expect(run()).rejects.toThrow(/git ls-remote failed/);
    expect(await installed()).toBe("0.1.0");
  });

  it("needs an installation made from a clone", async () => {
    await writeFile(join(machine.root, "etc/okala/source"), `${machine.root}\n`);
    await expect(run()).rejects.toThrow(/not its git clone any more/);
    await writeFile(join(machine.root, "etc/okala/source"), "");
    await expect(run()).rejects.toThrow(/installed from a file.*npx \.\/okala-/s);
    await writeFile(join(lib(), "package.json"), "");
    await expect(run()).rejects.toThrow(/no okala installed by okala install/);
  });
});

describe("okala upgrade, for an okala that came from npm", () => {
  let published: string[];
  let npmCalls: { readonly line: string; readonly cwd: string | undefined }[];
  /** npm and tar, answered from `published`: a package is unpacked at once. */
  const npmHost: UpgradeHost = {
    ...host,
    run: async (file, args, cwd) => {
      npmCalls.push({ line: [file, ...args].join(" "), cwd });
      if (file === "tar") return { code: 0, stdout: "", stderr: "" };
      if (published.length === 0) return { code: 1, stdout: "", stderr: "npm error code E404\n" };
      if (args[0] === "view") return { code: 0, stdout: JSON.stringify(published.length === 1 ? published[0] : published), stderr: "" };
      const version = args[1]?.split("@")[1] ?? "";
      await mkdir(join(cwd ?? "", "package"));
      await writeFile(join(cwd ?? "", "package/package.json"), JSON.stringify({ version: codes.has("wrong") ? "6.6.6" : version }));
      await writeFile(join(cwd ?? "", "package/CHANGELOG.md"), `## [${version}] - 2026-12-28\n\n- news of ${version}\n`);
      return { code: 0, stdout: "", stderr: "" };
    },
    show: async (file, args) => {
      shown.push([file, ...args].join(" "));
      if (args.at(-1) !== "install") return 0;
      const code = codes.get("install") ?? 0;
      if (code === 0) await writeFile(join(lib(), "package.json"), await readFile(join(dirname(args[1] ?? ""), "../../package.json")));
      return code;
    },
  };
  const upgradeFromNpm = (options: Partial<UpgradeOptions> = {}): Promise<boolean> => upgrade(machine, npmHost, { check: false, ...options });
  const folder = (): string => npmCalls[0]?.cwd ?? "";

  beforeEach(async () => {
    [published, npmCalls] = [["0.1.0", "0.2.0", "0.3.0-beta.1"], []];
    await rm(join(machine.root, "etc/okala/source"));
    await writeFile(join(lib(), "package.json"), JSON.stringify({ version: "0.1.0", okala: { channel: "npm" } }));
    await rm(join(lib(), "dist/build.json"));
  });

  it("shows the notes, asks, then lets the new version install itself with sudo", async () => {
    expect(await upgradeFromNpm()).toBe(true);
    expect(text()).toContain("news of 0.2.0");
    expect(questions).toEqual(["Install okala 0.2.0? [y/N] "]);
    expect(shown).toEqual([
      `sudo /usr/bin/node ${folder()}/package/dist/cli/index.js install`,
      "sudo node /usr/local/lib/okala/dist/cli/index.js doctor --no-checks",
    ]);
    expect(npmCalls.map(({ line }) => line)).toContain("npm pack okala@0.2.0 --ignore-scripts");
    expect(await installed()).toBe("0.2.0");
  });

  it("runs npm in a folder of its own, where no project can redirect it, and removes it", async () => {
    await upgradeFromNpm();
    expect(new Set(npmCalls.map(({ cwd }) => cwd))).toEqual(new Set([folder()]));
    expect(folder()).toMatch(/okala-npm-/);
    await expect(stat(folder())).rejects.toThrow();
  });

  it("says so when there is nothing newer, and with a single version", async () => {
    published = ["0.1.0"];
    await upgradeFromNpm();
    expect(text()).toMatch(/0\.1\.0 is installed, the latest version/);
    expect(shown).toEqual([]);
  });

  it("changes nothing with --check, without a yes, or when npm does not answer", async () => {
    await upgradeFromNpm({ check: true });
    expect(text()).toContain("okala 0.2.0 is available");
    answer = false;
    await upgradeFromNpm();
    published = [];
    await expect(upgradeFromNpm()).rejects.toThrow(/npm view failed, nothing was installed: npm error code E404/);
    expect(shown).toEqual([]);
  });

  it("refuses a package that holds another version", async () => {
    codes.set("wrong", 1);
    await expect(upgradeFromNpm()).rejects.toThrow(/does not hold okala 0\.2\.0/);
    expect(shown).toEqual([]);
  });

  it("says what is still installed when the installation fails", async () => {
    codes.set("install", 2);
    await expect(upgradeFromNpm()).rejects.toThrow(/0\.2\.0 was not installed.*0\.1\.0 .*still installed/);
  });
});

describe("refuseInImage", () => {
  const holding = async (manifest: object): Promise<string> => {
    const dir = await mkdtemp(join(tmpdir(), "okala-image-"));
    await writeFile(join(dir, "package.json"), JSON.stringify({ version: "1.2.3", ...manifest }));
    return dir;
  };

  it("refuses an okala that came with its image, and says what to run on the host", async () => {
    const dir = await holding({ okala: { channel: "docker" } });
    expect(() => { refuseInImage(dir); }).toThrow(/comes with its image.*nothing was changed.*on the host.*compose\.yaml[\s\S]*\n {4}docker compose pull\n {4}docker compose up --detach --wait$/);
  });

  it("lets every other okala go on", async () => {
    for (const manifest of [{ okala: { channel: "npm" } }, {}, { okala: { channel: "brew" } }]) {
      const dir = await holding(manifest);
      expect(() => { refuseInImage(dir); }).not.toThrow();
    }
  });
});
