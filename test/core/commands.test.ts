import { describe, expect, it } from "vitest";
import { OKALA_MARKER, parseCommands } from "../../src/core/commands.js";

const owners = ["mikamboo"];
const from = (author: string, body: string) => parseCommands({ author, body }, owners);

describe("parseCommands", () => {
  it("parses simple commands at the start of a line", () => {
    expect(from("mikamboo", "/approve").commands).toEqual([{ type: "approve" }]);
    expect(from("mikamboo", "/retry").commands).toEqual([{ type: "retry" }]);
    expect(from("mikamboo", "/hold").commands).toEqual([{ type: "hold" }]);
    expect(from("mikamboo", "/hold cancel").commands).toEqual([{ type: "hold-cancel" }]);
  });

  it("matches owners case-insensitively", () => {
    expect(from("MikAmboo", "/approve").commands).toEqual([{ type: "approve" }]);
  });

  it("keeps the feedback of /revise, including the following lines", () => {
    const result = from("mikamboo", "/revise use integers for money\nand add a test for zero\n\n/hold");
    expect(result.commands).toEqual([
      { type: "revise", feedback: "use integers for money\nand add a test for zero" },
      { type: "hold" },
    ]);
  });

  it("requires feedback for /revise and a reason for /reject", () => {
    expect(from("mikamboo", "/revise").errors).toEqual(["/revise needs feedback text"]);
    expect(from("mikamboo", "/reject").errors).toEqual(["/reject needs a reason"]);
    expect(from("mikamboo", "/reject duplicate of #4").commands).toEqual([{ type: "reject", reason: "duplicate of #4" }]);
  });

  it("parses /risk and /kind with validation", () => {
    expect(from("mikamboo", "/risk high\n/kind bug").commands).toEqual([
      { type: "risk", risk: "high" },
      { type: "kind", kind: "bug" },
    ]);
    expect(from("mikamboo", "/risk extreme").errors).toEqual(["/risk expects low, medium or high"]);
    expect(from("mikamboo", "/kind epic").errors).toEqual(["/kind expects feature, bug, chore or docs"]);
  });

  it("reports unknown commands instead of guessing", () => {
    expect(from("mikamboo", "/lgtm").errors).toEqual(["unknown command /lgtm"]);
  });

  it("ignores commands from anyone who is not an owner", () => {
    expect(from("stranger", "/approve")).toEqual({ commands: [], errors: [], ignored: "author stranger is not an owner" });
  });

  it("ignores okala's own comments", () => {
    expect(from("mikamboo", `${OKALA_MARKER}\nNext step: /approve to continue`).ignored).toBe("okala comment");
  });

  it("ignores commands inside code blocks, inline code and quotes", () => {
    const body = [
      "Here is how to approve:",
      "```",
      "/approve",
      "```",
      "~~~",
      "/hold",
      "~~~",
      "> /reject quoted from someone else",
      "Type `/approve` when ready.",
      "Mid-sentence /approve does not count.",
    ].join("\n");
    expect(from("mikamboo", body)).toEqual({ commands: [], errors: [] });
  });

  it("handles CRLF and leading spaces", () => {
    expect(from("mikamboo", "  /approve\r\n/retry\r\n").commands).toEqual([{ type: "approve" }, { type: "retry" }]);
  });

  it("does not let a /revise swallow a later command", () => {
    expect(from("mikamboo", "/revise rename x\n/approve").commands).toEqual([
      { type: "revise", feedback: "rename x" },
      { type: "approve" },
    ]);
  });
});
