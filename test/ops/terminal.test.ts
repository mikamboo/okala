import { describe, expect, it } from "vitest";
import { draw, lookOf, plainLine, printer } from "../../src/ops/terminal.js";

const COLOR = { color: true };
const NO_COLOR = { color: false };

describe("what a person sees in a terminal", () => {
  it("gives each kind of message its icon", () => {
    const icons = (["step", "ok", "warn", "fail", "work", "wait", "info", "done", "ask"] as const).map((kind) => draw("hello", kind, NO_COLOR).trim().split(" ")[0]);
    expect(icons).toEqual(["◆", "✔", "▲", "✖", "▶", "◌", "•", "★", "?"]);
    expect(draw("sudo okala doctor", "command", NO_COLOR)).toBe("    $ sudo okala doctor");
  });

  it("colours the icon, and shows commands and names", () => {
    expect(draw("**issue-1** is ready, run `okala run`", "ok", COLOR)).toBe("\u001b[32m✔\u001b[39m \u001b[1missue-1\u001b[22m is ready, run \u001b[36mokala run\u001b[39m");
    expect(draw("see https://example.com/a.", "text", COLOR)).toBe("see \u001b[4mhttps://example.com/a\u001b[24m.");
  });

  it("stays readable without colour", () => {
    expect(draw("**issue-1**: run `okala run`", "ok", NO_COLOR)).toBe("✔ issue-1: run `okala run`");
  });

  it("aligns the next lines under the text, and leaves a line before a step", () => {
    expect(draw("one\ntwo\n    → three", "fail", NO_COLOR)).toBe("✖ one\n  two\n    → three");
    expect(draw("1/5 Machine", "step", NO_COLOR)).toBe("\n◆ 1/5 Machine");
  });

  it("shows notes and differences as such", () => {
    expect(draw("## 0.2.0\n\n- **New.** Text", "notes", COLOR)).toBe("\u001b[1m0.2.0\u001b[22m\n\n  • \u001b[1mNew.\u001b[22m Text");
    expect(draw("+new\n-old\n same", "diff", COLOR)).toBe("\u001b[32m+new\u001b[39m\n\u001b[31m-old\u001b[39m\n same");
  });

  it("lets no text drive the terminal", () => {
    expect(draw("a\u001b[2Jb\u0007", "ok", NO_COLOR)).toBe("✔ a[2Jb");
  });
});

describe("what a file, a pipe or the journal gets", () => {
  it("is plain text, with a sign for what matters", () => {
    expect(plainLine("**issue-1**: run `okala run`", "ok")).toBe("✓ issue-1: run okala run");
    expect(plainLine("careful", "warn")).toBe("! careful");
    expect(plainLine("broken", "fail")).toBe("✗ broken");
    expect(plainLine("1/5 Machine", "step")).toBe("\n1/5 Machine");
    expect(plainLine("sudo okala doctor", "command")).toBe("  sudo okala doctor");
  });
});

describe("the printer", () => {
  const print = (isTTY: boolean, env: NodeJS.ProcessEnv, ...message: Parameters<ReturnType<typeof printer>>): string => {
    let written = "";
    printer({ isTTY, write: (text) => (written += text) }, env)(...message);
    return written;
  };

  it("draws for a person only", () => {
    expect(print(true, {}, "yes", "ok")).toBe("\u001b[32m✔\u001b[39m yes\n");
    expect(print(false, {}, "yes", "ok")).toBe("✓ yes\n");
  });

  it("never touches a line without a kind: a program may read it", () => {
    const line = '{"a":"**b** `c`"}';
    expect(print(true, {}, line)).toBe(`${line}\n`);
    expect(print(false, {}, line)).toBe(`${line}\n`);
  });

  it("follows NO_COLOR and a terminal that can draw nothing", () => {
    expect(lookOf({ isTTY: true }, { NO_COLOR: "1" })).toEqual({ color: false });
    expect(lookOf({ isTTY: true }, { NO_COLOR: "" })).toEqual({ color: true });
    expect(lookOf({ isTTY: true }, { TERM: "dumb" })).toBeNull();
    expect(lookOf({}, {})).toBeNull();
  });
});
