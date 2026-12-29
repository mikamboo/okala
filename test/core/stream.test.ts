import { describe, expect, it } from "vitest";
import { lastResult, readLine } from "../../src/core/stream.js";

const roots = ["/w/issue-1", "/jobs/issue-1"];
const assistant = (...content: object[]): string => JSON.stringify({ type: "assistant", message: { role: "assistant", content } });
const use = (name: string, input: unknown): object => ({ type: "tool_use", id: "t", name, input });
const actions = (...content: object[]) => readLine(assistant(...content), roots).actions;

describe("readLine", () => {
  it("lists the tools an agent uses, with what they are used on", () => {
    expect(actions({ type: "text", text: "I will read" }, use("Read", { file_path: "/w/issue-1/src/a.ts" }), use("Bash", { command: "pnpm test\necho done", description: "x" }))).toEqual([
      { tool: "Read", target: "src/a.ts" },
      { tool: "Bash", target: "pnpm test echo done" },
    ]);
    expect(actions(use("Write", { file_path: "/jobs/issue-1/spec.md", content: "secret text" }))).toEqual([{ tool: "Write", target: "spec.md" }]);
    expect(actions(use("Grep", { pattern: "TODO", path: "/w/issue-1" }), use("Glob", { pattern: "**/*.ts" }))).toEqual([{ tool: "Grep", target: "TODO" }, { tool: "Glob", target: "**/*.ts" }]);
    expect(actions(use("Read", { file_path: "/w/issue-10/a.ts" }))).toEqual([{ tool: "Read", target: "/w/issue-10/a.ts" }]);
  });

  it("copies nothing of an input it does not know", () => {
    expect(actions(use("Other", { text: "hello" }), use("Read", { file_path: 3 }), use("Bash", null))).toEqual([{ tool: "Other", target: "" }, { tool: "Read", target: "" }, { tool: "Bash", target: "" }]);
  });

  it("keeps the result and what Claude Code did not write as a message, and nothing else", () => {
    const kept = (line: string): boolean => readLine(line, roots).keep;
    expect(kept('{"total_cost_usd":0,"type":"result"}')).toBe(true);
    expect(kept("Error: unknown option")).toBe(true);
    expect(kept("null")).toBe(true);
    expect(kept(assistant(use("Read", {})))).toBe(false);
    expect(kept('{"type":"system","subtype":"init"}')).toBe(false);
    expect(kept('{"type":"user","message":{"content":[{"type":"tool_result","content":"a file"}]}}')).toBe(false);
    expect(readLine('{"type":"assistant","message":"new format"}', roots)).toEqual({ actions: [], keep: false });
  });
});

describe("lastResult", () => {
  it("finds the last result, which holds the running total", () => {
    const results = ['{"type":"result","total_cost_usd":1}', "a warning", '{"type":"result","total_cost_usd":2}', ""];
    expect(lastResult(results.join("\n"))).toEqual({ type: "result", total_cost_usd: 2 });
  });

  it("says when there is none", () => {
    for (const text of ["", "not json", "null", "[]", '{"total_cost_usd":1}']) expect(lastResult(text)).toBeUndefined();
  });
});
