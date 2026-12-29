import { describe, expect, it } from "vitest";
import { ExchangeError, commandCall, decodeFrame, encodeFrame } from "../../src/io/frame.js";

const limits = { timeoutMs: 5_000, maxBytes: 1_000 };
const node = (script: string): [string, ...string[]] => [process.execPath, "-e", script];

describe("frames", () => {
  it("round-trips a header and raw bytes, newlines included", () => {
    const payload = Buffer.from([0, 10, 255, 10]);
    expect(decodeFrame(encodeFrame({ a: "x\ny" }, payload))).toEqual({ head: { a: "x\ny" }, payload });
  });

  it("rejects a message without a JSON header", () => {
    expect(() => decodeFrame(Buffer.from("no newline"))).toThrow(ExchangeError);
    expect(() => decodeFrame(Buffer.from("not json\n"))).toThrow(/not JSON/);
  });
});

describe("commandCall", () => {
  it("sends the frame on stdin and reads the answer on stdout", async () => {
    const answer = await commandCall(node("process.stdin.pipe(process.stdout)"), limits)({ op: "x" }, Buffer.from("data"));
    expect(answer.head).toEqual({ op: "x" });
    expect(answer.payload.toString()).toBe("data");
  });

  it("never hands the spine's environment to the child", async () => {
    process.env.OKALA_GITHUB_TOKEN = "secret";
    try {
      const answer = await commandCall(node("console.log(JSON.stringify(Object.keys(process.env)))"), limits)({});
      expect(answer.head).toEqual(["PATH"]);
    } finally {
      delete process.env.OKALA_GITHUB_TOKEN;
    }
  });

  it("reports a failure with the child's message", async () => {
    await expect(commandCall(node("console.error('no such job'); process.exit(1)"), limits)({}, Buffer.alloc(500_000))).rejects.toThrow(/exit 1\): no such job/);
    await expect(commandCall(["/no/such/command"], limits)({})).rejects.toThrow(/cannot run/);
  });

  it("gives up on a silent or an endless child", async () => {
    await expect(commandCall(node("setInterval(() => {}, 1000)"), { ...limits, timeoutMs: 300 })({})).rejects.toThrow(/within 300 ms/);
    await expect(commandCall(node("setInterval(() => process.stdout.write('x'.repeat(500)), 1)"), limits)({})).rejects.toThrow(/more than 1000 bytes/);
  });
});
