import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { Command } from "commander";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ignoreClosedPipe, reportError } from "../../src/cli/errors.js";
import { refuseRoot, registerOpsCommands, requireRoot } from "../../src/cli/ops.js";
import { UsageError } from "../../src/cli/job.js";
import { askLine, askYes, personHost } from "../../src/cli/person.js";
import { Cancelled, readSecret } from "../../src/cli/secret-input.js";
import { refuseInImage } from "../../src/ops/upgrade.js";

vi.mock("../../src/ops/upgrade.js", async (original) => ({ ...(await original()), refuseInImage: vi.fn() }));

class FakeInput extends EventEmitter {
  raw = false;
  constructor(readonly isTTY: boolean) {
    super();
  }
  setRawMode(raw: boolean): this {
    this.raw = raw;
    return this;
  }
  setEncoding(): this {
    return this;
  }
  pause(): this {
    return this;
  }
  resume(): this {
    return this;
  }
}

describe("readSecret", () => {
  it("never echoes what is typed, and gives the terminal back", async () => {
    const input = new FakeInput(true);
    let screen = "";
    const secret = readSecret("Token: ", input as never, (text) => (screen += text));
    expect(input.raw).toBe(true);
    input.emit("data", "abX");
    input.emit("data", "\u007fc\r");
    expect(await secret).toBe("abc");
    expect(screen).toBe("Token: \n");
    expect(input.raw).toBe(false);
  });

  it("stops on Ctrl-C", async () => {
    const input = new FakeInput(true);
    const secret = readSecret("", input as never, () => undefined);
    input.emit("data", "abc\u0003");
    await expect(secret).rejects.toThrow(/nothing was stored/);
    await expect(secret).rejects.toBeInstanceOf(Cancelled);
    expect(input.raw).toBe(false);
  });

  it("refuses a token pasted over two lines, instead of keeping its first part", async () => {
    const input = new FakeInput(true);
    const secret = readSecret("", input as never, () => undefined);
    input.emit("data", "sk-ant-oat01-first\r\nsecond\r\n");
    await expect(secret).rejects.toThrow(/one line/);
    expect(input.raw).toBe(false);
    const whole = readSecret("", input as never, () => undefined);
    input.emit("data", "abc\r\n");
    expect(await whole).toBe("abc");
  });

  it("reads a pipe to its end", async () => {
    const input = new FakeInput(false);
    const secret = readSecret("", input as never, () => undefined);
    input.emit("data", "ab");
    input.emit("data", "c\n");
    input.emit("end");
    expect(await secret).toBe("abc");
  });
});

it("a closed pipe does not stop a command half way; other errors do", () => {
  const stream = new EventEmitter();
  ignoreClosedPipe(stream);
  expect(() => stream.emit("error", Object.assign(new Error("closed"), { code: "EPIPE" }))).not.toThrow();
  expect(() => stream.emit("error", Object.assign(new Error("disk full"), { code: "ENOSPC" }))).toThrow("disk full");
});

describe("exit codes", () => {
  afterEach(() => {
    process.exitCode = undefined;
    vi.restoreAllMocks();
  });
  const codeOf = (error: Error): typeof process.exitCode => {
    vi.spyOn(process.stderr, "write").mockReturnValue(true);
    reportError(error);
    return process.exitCode;
  };
  it("is 130 when the person leaves with Ctrl-C, 2 for a mistake", () => {
    expect(codeOf(new Cancelled("stopped"))).toBe(130);
    expect(codeOf(new UsageError("wrong"))).toBe(2);
  });
});

it.each([[" a/b \n", "a/b"], ["", null]])("askLine: %j is %j", async (typed, expected) => {
  const input = new PassThrough();
  input.end(typed);
  expect(await askLine("? ", input, new PassThrough())).toBe(expected);
});

it("a command left with Ctrl-C ends with 130, as a shell says it", async () => {
  const host = personHost(() => undefined);
  expect(await host.show("/bin/sh", ["-c", "kill -INT $$"], "/")).toBe(130);
  expect(await host.show("/bin/sh", ["-c", "exit 3"], "/")).toBe(3);
});

it("requireRoot accepts root on Linux only", () => {
  expect(() => { requireRoot("doctor", "darwin", 0); }).toThrow(/Linux and WSL only/);
  expect(() => { requireRoot("doctor", "linux", 1000); }).toThrow("sudo okala doctor");
  expect(() => { requireRoot("doctor", "linux", 0); }).not.toThrow();
});

it("refuseRoot accepts anyone but root, on Linux only", () => {
  expect(() => { refuseRoot("upgrade", "linux", 0); }).toThrow(/without sudo/);
  expect(() => { refuseRoot("upgrade", "darwin", 501); }).toThrow(/Linux and WSL only/);
  expect(() => { refuseRoot("upgrade", "linux", 1000); }).not.toThrow();
});

it.each([["y\n", true], ["YES\n", true], ["\n", false], ["no\n", false], ["", false]])("askYes: %j is %s", async (typed, expected) => {
  const input = new PassThrough();
  input.end(typed);
  expect(await askYes("? ", input, new PassThrough())).toBe(expected);
});

it("setup-users, the old name of install, still works but is not offered", () => {
  const program = new Command();
  registerOpsCommands(program, { out: () => undefined, setExitCode: () => undefined }, "0.0.0");
  const optionsOf = (name: string): string[] | undefined => program.commands.find((command) => command.name() === name)?.options.filter((option) => !option.hidden).map((option) => option.flags);
  expect(optionsOf("install")).toEqual(["--repo <owner/repo>", "--base-branch <branch>"]);
  expect(optionsOf("setup-users")).toEqual(optionsOf("install"));
  expect(program.helpInformation()).toMatch(/^ {2}install /m);
  expect(program.helpInformation()).not.toContain("setup-users");
});

it("doctor --json goes with --machine", async () => {
  const program = new Command().exitOverride();
  registerOpsCommands(program, { out: () => undefined, setExitCode: () => undefined }, "0.0.0");
  await expect(program.parseAsync(["node", "okala", "doctor", "--json"])).rejects.toThrow("--json goes with --machine");
});

it("upgrade in the image is refused before anything about sudo, whatever the option", async () => {
  vi.spyOn(process, "getuid").mockReturnValue(0);
  vi.mocked(refuseInImage).mockImplementation(() => { throw new Error("comes with its image"); });
  const io = { out: () => undefined, setExitCode: () => undefined };
  for (const args of [[], ["--check"], ["--to", "v0.1.0"]]) {
    const program = new Command();
    registerOpsCommands(program, io, "1.2.3");
    await expect(program.parseAsync(["upgrade", ...args], { from: "user" })).rejects.toThrow(/comes with its image/);
  }
  expect(refuseInImage).toHaveBeenCalledWith("/usr/local/lib/okala");
  vi.restoreAllMocks();
});
