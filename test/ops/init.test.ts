import { execFile } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, readdir, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { parseConfig } from "../../src/config/schema.js";
import { initProject, type InitOptions } from "../../src/ops/init.js";
import { fixtureRepo, type FixtureRepo } from "../io/fixture-repo.js";
import { plainLine } from "../../src/ops/terminal.js";

let repo: FixtureRepo;
let lines: string[];
const read = (path: string): Promise<string> => readFile(join(repo.dir, path), "utf8");
const init = async (options: Partial<InitOptions> = {}): Promise<string> => {
  lines = [];
  await initProject({ dir: repo.dir, out: (line, kind) => lines.push(plainLine(line, kind)), ...options });
  return lines.join("\n");
};
const runChecks = (): Promise<{ code: number; output: string }> =>
  new Promise((resolve) => {
    execFile("bash", [join(repo.dir, ".okala/checks.sh")], { cwd: repo.dir }, (error, stdout, stderr) => {
      resolve({ code: error === null ? 0 : 1, output: `${stdout}${stderr}` });
    });
  });

beforeEach(async () => {
  repo = await fixtureRepo();
  await repo.git("remote", "add", "origin", "git@github.com:acme/shop.git");
});

describe("initProject", () => {
  it("creates a valid config, an executable checks script and a CLAUDE.md section", async () => {
    const output = await init();
    expect(parseConfig(await read(".okala/config.yml"))).toMatchObject({ owners: ["acme"], baseBranch: "main" });
    expect((await stat(join(repo.dir, ".okala/checks.sh"))).mode & 0o111).toBe(0o111);
    expect(await read("CLAUDE.md")).toMatch(/<!-- okala:start -->[\s\S]*agent\/[\s\S]*<!-- okala:end -->\n$/);
    expect(output).toMatch(/owners: acme/);
    expect(output).toContain("sudo okala install --repo acme/shop");
  });

  it("takes the owners and the base branch it is given, or the remote's default branch", async () => {
    await init({ owners: ["alice", "007"], baseBranch: "develop" });
    expect(parseConfig(await read(".okala/config.yml"))).toMatchObject({ owners: ["alice", "007"], baseBranch: "develop" });
    repo = await fixtureRepo();
    await repo.git("remote", "add", "origin", "https://github.com/acme/shop");
    await repo.git("symbolic-ref", "refs/remotes/origin/HEAD", "refs/remotes/origin/trunk");
    await init();
    expect(parseConfig(await read(".okala/config.yml")).baseBranch).toBe("trunk");
  });

  it("changes nothing the second time", async () => {
    await init();
    const before = await Promise.all([".okala/config.yml", ".okala/checks.sh", "CLAUDE.md"].map(read));
    const output = await init();
    expect(await Promise.all([".okala/config.yml", ".okala/checks.sh", "CLAUDE.md"].map(read))).toEqual(before);
    expect(output).not.toMatch(/created|updated/);
  });

  it("never touches a config or a checks script that exists, wherever the config puts it", async () => {
    await repo.write({ ".okala/config.yml": "owners: [bob]\nchecks: ci/verify.sh\n", "ci/verify.sh": "mine\n" });
    const output = await init({ owners: ["eve"] });
    expect(await read(".okala/config.yml")).toContain("bob");
    expect(await read("ci/verify.sh")).toBe("mine\n");
    await expect(read(".okala/checks.sh")).rejects.toThrow();
    expect(output).toMatch(/\.okala\/config\.yml: kept/);
  });

  it("stops on an invalid config before writing anything", async () => {
    await repo.write({ ".okala/config.yml": "ownerz: [bob]\n" });
    await expect(init()).rejects.toThrow(/invalid okala config/);
    await expect(read("CLAUDE.md")).rejects.toThrow();
  });

  it("appends its section to an existing CLAUDE.md and shows the diff", async () => {
    await repo.write({ "CLAUDE.md": "# Mine\n\nKeep me." });
    const output = await init();
    expect(await read("CLAUDE.md")).toMatch(/^# Mine\n\nKeep me\.\n\n<!-- okala:start -->/);
    expect(output).toMatch(/^\+<!-- okala:start -->/m);
  });

  it("shows the diff of a section someone edited, and replaces it only with --update", async () => {
    await init();
    const original = await read("CLAUDE.md");
    const edited = `before\n${original.replace("## okala", "## my own words")}after\n`;
    await repo.write({ "CLAUDE.md": edited });
    const output = await init();
    expect(await read("CLAUDE.md")).toBe(edited);
    expect(output).toMatch(/^-## my own words/m);
    expect(output).toMatch(/^\+## okala/m);
    expect(output).toContain("--update");
    await init({ update: true });
    expect(await read("CLAUDE.md")).toBe(`before\n${original}after\n`);
  });

  it("replaces CLAUDE.md in one step, so an interruption cannot truncate it", async () => {
    await repo.write({ "CLAUDE.md": "# Mine\n" });
    await chmod(join(repo.dir, "CLAUDE.md"), 0o640);
    const before = await stat(join(repo.dir, "CLAUDE.md"));
    await init();
    const after = await stat(join(repo.dir, "CLAUDE.md"));
    expect(after.ino).not.toBe(before.ino);
    expect(after.mode).toBe(before.mode);
    expect((await readdir(repo.dir)).sort()).toEqual([".git", ".okala", "CLAUDE.md"]);
  });

  it("keeps Windows line endings", async () => {
    await repo.write({ "CLAUDE.md": "# Mine\r\n" });
    await init();
    expect((await read("CLAUDE.md")).replaceAll("\r\n", "")).not.toContain("\n");
    expect(await init()).toMatch(/CLAUDE\.md: unchanged/);
  });

  it("refuses broken markers, and files that leave the repository through a link", async () => {
    await repo.write({ "CLAUDE.md": "<!-- okala:start -->\nno end\n" });
    await expect(init()).rejects.toThrow(/okala:end/);
    const outside = await mkdtemp(join(tmpdir(), "okala-outside-"));
    repo = await fixtureRepo();
    await repo.git("remote", "add", "origin", "https://github.com/acme/shop");
    await symlink(outside, join(repo.dir, ".okala"));
    await expect(init()).rejects.toThrow(/outside the repository/);
    repo = await fixtureRepo();
    await repo.git("remote", "add", "origin", "https://github.com/acme/shop");
    await symlink(join(outside, "gone"), join(repo.dir, "CLAUDE.md"));
    await expect(init()).rejects.toThrow(/broken link/);
    await expect(read(".okala/config.yml")).rejects.toThrow();
  });

  it("follows a CLAUDE.md that links to AGENTS.md", async () => {
    await repo.write({ "AGENTS.md": "# Agents\n" });
    await symlink("AGENTS.md", join(repo.dir, "CLAUDE.md"));
    await init();
    expect(await read("AGENTS.md")).toContain("okala:start");
  });

  it("works from a subfolder, and explains a folder it cannot use", async () => {
    await mkdir(join(repo.dir, "src"));
    await init({ dir: join(repo.dir, "src") });
    expect(await read(".okala/config.yml")).toContain("acme");
    await expect(init({ dir: await mkdtemp(join(tmpdir(), "okala-none-")) })).rejects.toThrow(/not in a git repository/);
    await expect(init({ dir: (await fixtureRepo()).dir })).rejects.toThrow(/no github\.com remote/);
    await expect(init({ owners: ["not a login"] })).rejects.toThrow(/not a GitHub login/);
  });

  it("refuses root in someone else's repository", async () => {
    const { uid } = await stat(repo.dir);
    await expect(init({ uid: 0, ownerUid: uid + 1 })).rejects.toThrow(/without sudo/);
  });
});

describe("the checks script", () => {
  const script = async (files: Record<string, string>): Promise<string> => {
    await repo.write(files);
    await init();
    return read(".okala/checks.sh");
  };

  it("fails until it is written, when nothing is recognised", async () => {
    await script({});
    expect(await runChecks()).toMatchObject({ code: 1, output: expect.stringMatching(/no checks/) as string });
  });

  it("runs the scripts of a project without dependencies", async () => {
    await script({ "package.json": JSON.stringify({ scripts: { test: "echo tested", lint: "echo linted", dev: "exit 9" } }) });
    const { code, output } = await runChecks();
    expect(code).toBe(0);
    expect(output).toMatch(/linted[\s\S]*tested/);
  });

  it("installs from the lockfile with the project's package manager", async () => {
    const manifest = JSON.stringify({ scripts: { test: "vitest run", typecheck: "tsc" }, devDependencies: { vitest: "5" } });
    const pnpm = await script({ "package.json": manifest, "pnpm-lock.yaml": "" });
    expect(pnpm).toMatch(/pnpm install --frozen-lockfile\npnpm run typecheck\npnpm run test\n/);
    repo = await fixtureRepo();
    await repo.git("remote", "add", "origin", "https://github.com/acme/shop");
    expect(await script({ "package.json": manifest, "package-lock.json": "{}" })).toMatch(/npm ci\n/);
  });

  it("does not guess without a lockfile, a real script or valid JSON", async () => {
    for (const manifest of [
      JSON.stringify({ scripts: { test: "vitest" }, dependencies: { a: "1" } }),
      JSON.stringify({ scripts: { test: 'echo "Error: no test specified" && exit 1' } }),
      "{ broken",
    ]) {
      repo = await fixtureRepo();
      await repo.git("remote", "add", "origin", "https://github.com/acme/shop");
      expect(await script({ "package.json": manifest })).toContain("exit 1");
    }
  });

  it("recognises a uv project, alone or beside Node.js", async () => {
    const text = await script({ "pyproject.toml": '[dependency-groups]\ndev = ["pytest", "ruff"]\n', "uv.lock": "", "package.json": JSON.stringify({ scripts: { test: "echo" } }) });
    expect(text).toMatch(/npm run test\n[\s\S]*uv sync --locked\nuv run ruff check\nuv run pytest\n/);
    await writeFile(join(repo.dir, "x"), "");
  });
});
