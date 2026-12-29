import { chmod, mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, expect, it } from "vitest";
import { readToken, registeredRepo, tokenPath, trustedConfig } from "../../src/io/installed.js";
import { fixtureRepo } from "./fixture-repo.js";

const uid = process.getuid?.() ?? 0;
const temp = (): Promise<string> => mkdtemp(join(tmpdir(), "okala-installed-"));
const one = { owner: "o", repo: "r", base_branch: "main" };
const target = { owner: "o", repo: "r", baseBranch: "main" };

async function registry(content: unknown, mode = 0o644): Promise<string> {
  const path = join(await temp(), "repos.json");
  await writeFile(path, typeof content === "string" ? content : JSON.stringify(content));
  await chmod(path, mode);
  return path;
}

describe("registeredRepo", () => {
  it("defaults to the only repository and finds others by name", async () => {
    expect(await registeredRepo(undefined, await registry({ repos: [one] }), uid)).toEqual(target);
    const two = await registry({ repos: [one, { owner: "o", repo: "s" }] });
    expect(await registeredRepo("O/S", two, uid)).toEqual({ owner: "o", repo: "s", baseBranch: "main" });
    await expect(registeredRepo(undefined, two, uid)).rejects.toThrow(/--repo: o\/r, o\/s/);
    await expect(registeredRepo("evil/repo", two, uid)).rejects.toThrow(/not registered/);
  });

  it("refuses a registry someone else could have written", async () => {
    await expect(registeredRepo(undefined, await registry({ repos: [one] }, 0o666), uid)).rejects.toThrow(/writable by root only/);
    await expect(registeredRepo(undefined, await registry({ repos: [one] }), uid + 1)).rejects.toThrow(/belong to root/);
  });

  it("explains a missing or invalid registry", async () => {
    await expect(registeredRepo(undefined, "/no/such/file", uid)).rejects.toThrow(/no repository registry/);
    await expect(registeredRepo(undefined, await registry("{"), uid)).rejects.toThrow(/not valid JSON/);
    await expect(registeredRepo(undefined, await registry({ repos: [{ ...one, owner: "../x" }] }), uid)).rejects.toThrow(/invalid/);
  });
});

describe("readToken", () => {
  async function withToken(content: string, mode: number): Promise<string> {
    const home = await temp();
    const path = tokenPath(home, target);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, content);
    await chmod(path, mode);
    return home;
  }

  it("reads a private token file", async () => {
    expect(await readToken(await withToken("tok\n", 0o600), target)).toBe("tok");
  });

  it("refuses a missing, open or malformed one without printing it", async () => {
    await expect(readToken(await temp(), target)).rejects.toThrow(/cannot read the GitHub token/);
    await expect(readToken(await withToken("tok", 0o640), target)).rejects.toThrow(/chmod 600/);
    await expect(readToken(await withToken("two words", 0o600), target)).rejects.toThrow(/^(?!.*two words).*malformed$/);
  });
});

describe("trustedConfig", () => {
  async function remote(config: string | null): Promise<string> {
    const repo = await fixtureRepo();
    await repo.commit("base", { "a.txt": "a", ...(config === null ? {} : { ".okala/config.yml": config }) });
    return repo.withRemote();
  }
  const load = async (config: string | null) => trustedConfig(join(await temp(), "repo"), "main", { url: await remote(config), token: "t" });

  it("reads the config of the base branch, whatever the current folder holds", async () => {
    const evil = await temp();
    await mkdir(join(evil, ".okala"));
    await writeFile(join(evil, ".okala/config.yml"), "owners: [attacker]\nprotected_paths: []\n");
    const cwd = process.cwd();
    try {
      process.chdir(evil);
      expect((await load("owners: [mikamboo]\n")).owners).toEqual(["mikamboo"]);
    } finally {
      process.chdir(cwd);
    }
  });

  it("refuses a missing config or another base branch", async () => {
    await expect(load(null)).rejects.toThrow(/no \.okala\/config\.yml on origin\/main/);
    await expect(load("owners: [a]\nbase_branch: dev\n")).rejects.toThrow(/dev .* but main/);
  });
});
