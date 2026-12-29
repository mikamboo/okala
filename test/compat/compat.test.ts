/**
 * What an earlier okala wrote, read by this one. Each folder is named after the
 * version that wrote its files, which are never edited: if this test fails, the
 * new code must learn to read them (see "Compatibility" in docs/upgrade.md).
 */
import { mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { parseConfig } from "../../src/config/schema.js";
import { jobStore } from "../../src/io/job-store.js";

const here = fileURLToPath(new URL(".", import.meta.url));
const versions = readdirSync(here, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map(({ name }) => name);

describe.each(versions)("files of okala %s", (version) => {
  const dir = join(here, version);

  it("reads the config", async () => {
    expect(() => parseConfig("nonsense: 1")).toThrow();
    expect(parseConfig(await readFile(join(dir, "config.yml"), "utf8"))).toMatchObject({ baseBranch: "develop", merge: { mode: "manual" } });
  });

  it("reads a job at every stage, and writes it back without losing anything", async () => {
    const store = jobStore({ home: await mkdtemp(join(tmpdir(), "okala-compat-")), owner: "o", repo: "r" });
    const files = readdirSync(join(dir, "jobs"));
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const text = await readFile(join(dir, "jobs", file), "utf8");
      const { format, ...written } = JSON.parse(text) as { format: number; okala?: string; id: string };
      delete written.okala;
      expect(format).toBeGreaterThan(0);
      await mkdir(store.jobDir(written.id), { recursive: true });
      await writeFile(join(store.jobDir(written.id), "job.json"), text);
      await store.write(await store.read(written.id));
      expect(await store.read(written.id), file).toMatchObject(written);
    }
    expect((await store.list()).unreadable).toEqual([]);
  });
});
