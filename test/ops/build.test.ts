import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { readBuild, runningVersion, versionOf } from "../../src/ops/build.js";

const commit = "a".repeat(40);
let dir: string;
const built = (text: string): Promise<void> => writeFile(join(dir, "dist/build.json"), text);

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "okala-build-"));
  await mkdir(join(dir, "dist"));
  await writeFile(join(dir, "package.json"), JSON.stringify({ version: "0.0.1" }));
});

describe("versionOf", () => {
  it("tells two builds of the same version apart", async () => {
    await built(JSON.stringify({ commit, date: "2026-12-27", dirty: false }));
    expect(versionOf(dir)).toBe("0.0.1 (aaaaaaa, 2026-12-27)");
    await built(JSON.stringify({ commit, date: "2026-12-27", dirty: true }));
    expect(versionOf(dir)).toBe("0.0.1 (aaaaaaa, 2026-12-27, with local changes)");
  });

  it("falls back to the version alone, whatever is in the file", async () => {
    expect(versionOf(dir)).toBe("0.0.1");
    for (const text of ["not json", "{}", JSON.stringify({ commit: "\u001b[2J", date: "2026-12-27", dirty: false })]) {
      await built(text);
      expect(readBuild(dir)).toBeNull();
      expect(versionOf(dir)).toBe("0.0.1");
    }
  });

  it("gives the number of the running okala alone", async () => {
    const manifest = JSON.parse(await readFile(new URL("../../package.json", import.meta.url), "utf8")) as { version: string };
    expect(runningVersion()).toBe(manifest.version);
  });

  it("is null without a package", () => {
    expect(versionOf(join(dir, "nowhere"))).toBeNull();
  });
});
