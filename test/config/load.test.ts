import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { loadConfig } from "../../src/config/load.js";
import { ConfigError } from "../../src/config/schema.js";

describe("loadConfig", () => {
  it("reads and validates a file", async () => {
    const dir = await mkdtemp(join(tmpdir(), "okala-"));
    const path = join(dir, "config.yml");
    await writeFile(path, "owners: [me]\nconcurrency: 2\n");
    const config = await loadConfig(path);
    expect(config.concurrency).toBe(2);
  });

  it("explains a missing file", async () => {
    await expect(loadConfig("/nonexistent/okala.yml")).rejects.toThrow(ConfigError);
    await expect(loadConfig("/nonexistent/okala.yml")).rejects.toThrow(/okala init/);
  });

  it("rethrows other I/O errors", async () => {
    const dir = await mkdtemp(join(tmpdir(), "okala-"));
    await expect(loadConfig(dir)).rejects.toThrow(/EISDIR/);
  });
});
