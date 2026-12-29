import { describe, expect, it } from "vitest";
import { realSystem } from "../../src/ops/system.js";

describe("realSystem", () => {
  it("returns exit codes, and gives the child no inherited environment", async () => {
    process.env.OKALA_TEST_SECRET = "leak";
    const result = await realSystem.run("sh", ["-c", 'echo "$OKALA_TEST_SECRET$EXTRA"; echo err >&2; exit 3'], { EXTRA: "x" });
    delete process.env.OKALA_TEST_SECRET;
    expect(result).toEqual({ code: 3, stdout: "x\n", stderr: "err\n" });
    expect((await realSystem.run("/no/such/command", [])).code).toBe(127);
  });
});
