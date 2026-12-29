import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, readdir, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { cameFromNpm } from "../../src/ops/build.js";
import { packOkala } from "../../src/ops/package.js";
import { fakePackage } from "./fake-system.js";

const temp = (): Promise<string> => mkdtemp(join(tmpdir(), "okala-pack-"));
const readManifest = async (path: string): Promise<Record<string, unknown>> => JSON.parse(await readFile(path, "utf8")) as Record<string, unknown>;

async function packed(npm: boolean): Promise<string> {
  const source = await fakePackage({ manifest: { private: true, license: "MIT", bin: { okala: "./dist/cli/index.js" }, scripts: { prepare: "exit 1", postinstall: "exit 1" } } });
  for (const name of ["LICENSE", "README.md", "CHANGELOG.md"]) await writeFile(join(source, name), name);
  const out = await temp();
  const archive = await packOkala(source, out, { npm });
  expect(archive).toBe(join(out, "okala-1.2.3.tgz"));
  expect(await readdir(out)).toEqual(["okala-1.2.3.tgz"]);
  execFileSync("tar", ["-xzf", archive, "-C", out]);
  return join(out, "package");
}

describe("packOkala", () => {
  let dir: string;
  beforeAll(async () => { dir = await packed(false); });

  it("carries every production dependency, each at its own version", async () => {
    expect(await readManifest(join(dir, "node_modules/b/package.json"))).toMatchObject({ version: "1.0.0" });
    expect(await readManifest(join(dir, "node_modules/a/node_modules/b/package.json"))).toMatchObject({ version: "2.0.0" });
    expect((await readdir(join(dir, "node_modules"))).sort()).toEqual(["a", "b"]);
    expect((await readManifest(join(dir, "package.json"))).bundleDependencies).toEqual(["b", "a"]);
  });

  it("runs nothing when it is installed, and holds what a person reads", async () => {
    const manifest = await readManifest(join(dir, "package.json"));
    expect(Object.keys(manifest)).not.toEqual(expect.arrayContaining(["scripts"]));
    expect(manifest).not.toHaveProperty("devDependencies");
    expect(manifest).not.toHaveProperty("private");
    expect(manifest).toMatchObject({ name: "okala", version: "1.2.3", license: "MIT", bin: { okala: "./dist/cli/index.js" } });
    expect(await readdir(dir)).toEqual(expect.arrayContaining(["LICENSE", "README.md", "CHANGELOG.md", "agents", "dist", "web"]));
  });

  it("takes its upgrades from npm only when it was made for npm", async () => {
    expect(cameFromNpm(dir)).toBe(false);
    expect(cameFromNpm(await packed(true))).toBe(true);
  });
});
