import { describe, expect, it } from "vitest";
import { runBounded } from "../../src/io/child.js";

const bash = (script: string, more: Partial<Parameters<typeof runBounded>[0]> = {}) =>
  runBounded({ file: "bash", args: ["-c", script], env: { PATH: process.env.PATH ?? "" }, cwd: "/", timeoutMs: 10_000, graceMs: 200, ...more });

describe("runBounded", () => {
  it("returns the output and the exit code", async () => {
    expect(await bash("echo out; echo err >&2; exit 4")).toEqual({ code: 4, stdout: "out\n", stderr: "err\n", ended: "exit" });
    expect(await bash("", { file: "/no/such/file" })).toMatchObject({ code: null, ended: "exit", stderr: expect.stringMatching(/ENOENT/) as string });
  });

  it("asks a late child to stop, then kills one that will not", async () => {
    expect(await bash("trap 'echo bye; exit 0' TERM; sleep 5 & wait", { timeoutMs: 200 })).toMatchObject({ stdout: "bye\n", ended: "timeout" });
    expect(await bash("trap '' TERM; while :; do sleep 0.05; done", { timeoutMs: 200 })).toMatchObject({ code: null, ended: "timeout" });
  });

  it("stops the child when its caller is stopped", async () => {
    const stop = new AbortController();
    const running = bash("exec sleep 5", { signal: stop.signal });
    setTimeout(() => { stop.abort(); }, 100);
    expect(await running).toMatchObject({ ended: "stopped" });
    expect(await bash("exec sleep 5", { signal: AbortSignal.abort() })).toMatchObject({ ended: "stopped" });
  });

  it("shows each line as it arrives, and returns only the lines its caller keeps", async () => {
    const seen: string[] = [];
    const start = Date.now();
    let firstAfter = Infinity;
    const onLine = (line: string): boolean => {
      if (seen.push(line) === 1) firstAfter = Date.now() - start;
      return line.startsWith("keep");
    };
    expect(await bash("printf 'one\\nke'; sleep 0.5; printf 'ep é\\n\\nkeep last'", { onLine })).toMatchObject({ stdout: "keep é\nkeep last\n" });
    expect(seen).toEqual(["one", "keep é", "", "keep last"]);
    expect(firstAfter).toBeLessThan(450);
  });
});
