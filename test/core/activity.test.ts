import { describe, expect, it } from "vitest";
import { plain, plainText } from "../../src/core/activity.js";

describe("plainText", () => {
  it("keeps the lines of a file, without what could fool its reader", () => {
    expect(plainText("a\r\n\tb\u001b[2J\n\u202ec\u200b\n")).toBe("a\n\tb[2J\nc\n");
  });
});

describe("plain", () => {
  it("leaves nothing a terminal or a reader could be fooled by", () => {
    expect(plain("\u001b]8;;http://evil\u0007click\u001b]8;;\u0007 \u001b[2J\u009b2Jme")).toBe("]8;;http://evilclick]8;; [2J2Jme");
    expect(plain("pay\u202egnp.exe a\u200bb \ufeffc\u2066d")).toBe("paygnp.exe ab cd");
    expect(plain("  two\n\tlines\r\n here ")).toBe("two lines here");
  });

  it("keeps other alphabets and emoji, and cuts long text between characters", () => {
    expect(plain("Été 日本 👍")).toBe("Été 日本 👍");
    expect(plain("👍".repeat(5), 3)).toBe("👍👍…");
    expect(plain("abc", 3)).toBe("abc");
  });
});
