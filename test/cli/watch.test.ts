import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { UsageError } from "../../src/cli/job.js";
import { listenAddress, portNumber } from "../../src/cli/ops.js";
import { watch } from "../../src/cli/watch.js";
import { WATCH_VERSION, type WatchState } from "../../src/core/watch.js";
import { FILES } from "../../src/ops/watch-server.js";

const state: WatchState = {
  v: WATCH_VERSION, repo: "agent/chosen", readAt: "2026-12-27T10:00:00.000Z", notice: null,
  run: { state: "none", startedAt: null, endedAt: null, spentUsd: 0, maxUsd: 15 },
  jobs: [{ id: "issue-1", issue: 1, title: "One\u001b[2J", state: "you", stage: "spec", gate: "g1", round: 0, maxRounds: 3, risk: "low", pr: null, costUsd: 0, maxUsd: 5, steps: [], ask: { title: "read the spec", why: "Because.", answers: [], on: "issue" }, nextTry: null }],
};
/** A reader that runs `script`, with okala's options after it. */
const reader = (script: string) => ({ repo: "o/r", file: process.execPath, args: ["-e", script, "--"] });

let out: string;
let err: string;
beforeEach(() => {
  out = "";
  err = "";
  vi.spyOn(process.stdout, "write").mockImplementation((text) => { out += String(text); return true; });
  vi.spyOn(process.stderr, "write").mockImplementation((text) => { err += String(text); return true; });
});
afterEach(() => { vi.restoreAllMocks(); });

describe("okala watch, when the output is not a terminal", () => {
  it("prints the state once, with links to the registered repository only", async () => {
    expect(await watch(reader(`if (!process.argv.includes("--once")) process.exit(9); console.log(${JSON.stringify(JSON.stringify(state))})`))).toBe(0);
    expect(out).toContain("https://github.com/o/r/issues/1");
    expect(out).toContain("One[2J");
    expect(out).not.toContain("agent/chosen");
    expect(out).not.toContain("\u001b");
  });

  it("passes on what the reader says when it fails", async () => {
    expect(await watch(reader('console.error("okala: no token"); process.exitCode = 2'))).toBe(2);
    expect(err).toBe("okala: no token\n");
  });

  it("asks to upgrade when the installed okala is another version", async () => {
    await expect(watch(reader('console.log(JSON.stringify({ v: 1 }))'))).rejects.toThrow("sudo node dist/cli/index.js install");
    await expect(watch(reader("console.error(\"error: unknown command 'watch'\"); process.exitCode = 1"))).rejects.toThrow("sudo node dist/cli/index.js install");
    await expect(watch({ repo: "o/r", file: "/nowhere", args: [] })).rejects.toThrow("ENOENT");
  });
});

describe("okala watch --web", () => {
  let root: URL;
  beforeEach(async () => {
    root = pathToFileURL(`${await mkdtemp(join(tmpdir(), "okala-web-"))}/`);
    for (const [path] of Object.values(FILES)) {
      await mkdir(dirname(new URL(path, root).pathname), { recursive: true });
      await writeFile(new URL(path, root), "");
    }
  });
  afterEach(() => rm(root, { recursive: true }));

  it("prints a link once the jobs are known, and serves the registered repository", async () => {
    const line = JSON.stringify(JSON.stringify(state));
    const done = watch({ ...reader(`if (process.argv.includes("--once")) process.exit(9); console.log(${line}); console.log(${line}); process.stdin.resume().on("end", () => process.exit(0))`), web: { port: 0, root } });
    await vi.waitFor(() => { expect(out).toContain("Ctrl+C"); }, 10_000);
    const [url = ""] = out.split("\n");
    expect(out.split(url)).toHaveLength(2);
    const states = (await fetch(`${url}events`)).body?.pipeThrough(new TextDecoderStream()).getReader();
    expect((await states?.read())?.value).toContain('"repo":"o/r"');
    process.emit("SIGINT");
    expect(await done).toBe(0);
    await expect(fetch(url)).rejects.toThrow();
  });

  it("asks the reader for a file, and cleans what it says", async () => {
    const step = { name: "spec", state: "done", agent: "spec-writer", model: null, round: 0, startedAt: null, endedAt: null, costUsd: null, reason: "", file: "spec.md", actions: [] };
    const line = JSON.stringify(JSON.stringify({ ...state, jobs: [{ ...state.jobs[0], steps: [step] }] }));
    const done = watch({ ...reader(`console.log(${line}); process.stdin.on("data", (text) => { for (const asked of String(text).trim().split("\\n")) console.log(JSON.stringify({ v: ${String(WATCH_VERSION)}, file: { ...JSON.parse(asked), text: "# One\\u001b[2J\\n\\ttwo" } })); }).on("end", () => process.exit(0))`), web: { port: 0, root } });
    await vi.waitFor(() => { expect(out).toContain("Ctrl+C"); }, 10_000);
    const url = `${out.split("\n")[0] ?? ""}file?job=issue-1&path=spec.md`;
    expect(await Promise.all([fetch(url), fetch(url)].map((response) => response.then((one) => one.text())))).toEqual(["# One[2J\n\ttwo", "# One[2J\n\ttwo"]);
    process.emit("SIGINT");
    expect(await done).toBe(0);
  });

  it("closes the page when the reader fails", async () => {
    expect(await watch({ ...reader("process.exitCode = 2"), web: { port: 0, root } })).toBe(2);
    expect(out).toBe("");
  });

  it("takes a port a user may open", () => {
    expect(portNumber("4321")).toBe(4321);
    for (const text of ["0", "80", "65536", "1e4", "-4321", "", "43210000"]) expect(() => portNumber(text), text).toThrow(UsageError);
  });

  it("takes an IP address to listen on, never a name", () => {
    for (const text of ["0.0.0.0", "127.0.0.1", "172.17.0.2", "::"]) expect(listenAddress(text)).toBe(text);
    for (const text of ["", "localhost", "example.com", "0.0.0.0:80", "*"]) expect(() => listenAddress(text), text).toThrow(UsageError);
  });
});
