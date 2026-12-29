import { describe, expect, it } from "vitest";
import { fail, ok, render, summary, warn } from "../../src/ops/report.js";
import { spoken, spokenJob, wait } from "../../src/ops/spoken.js";
import { plainLine } from "../../src/ops/terminal.js";

describe("what the spine answers, said to a person", () => {
  it.each([
    ["ok issue-1 build", "issue-1 is now at build", "ok"],
    ["ok issue-1 merged", "issue-1 is merged", "done"],
    ["ok issue-1 rejected", "issue-1 is rejected", "ok"],
    ["ok issue-1 needs-info", "issue-1 waits for an answer on its issue", "warn"],
    ["ok issue-1 intake worktree=/var/lib/okala/x", "issue-1 is a new job, now at intake", "ok"],
    ["waiting issue-1: checks are running", "issue-1 waits: checks are running", "wait"],
    ["refused issue-1: no design: write one", "issue-1 did not move: no design: write one", "warn"],
    ["something else", "something else", "text"],
  ])("%s", (line, text, kind) => {
    const [said, as] = spoken(line);
    expect([plainLine(said, "text"), as]).toEqual([text, kind]);
  });

  it.each([
    ["issue-1 build round=1 pr=#2 cost=$0.25", "issue-1 build, round 1, PR #2, $0.25", "work"],
    ["issue-1 merged round=2 cost=$1.00", "issue-1 merged, round 2, $1.00", "done"],
    ["issue-1 rejected cost=$1.00", "issue-1 rejected, $1.00", "info"],
    ["issue-1: unreadable", "issue-1: unreadable", "warn"],
  ])("a job: %s", (line, text, kind) => {
    const [said, as] = spokenJob(line);
    expect([plainLine(said, "text"), as]).toEqual([text, kind]);
  });

  it("says a delay in hours and minutes", () => {
    expect([1, 8 * 60_000, 60 * 60_000, 80 * 60_000].map(wait)).toEqual(["1 min", "8 min", "1 h", "1 h 20 min"]);
  });
});

describe("the end of okala doctor", () => {
  const [good, odd, broken] = [ok("a", "fine"), warn("b", "odd", "do x"), fail("c", "broken", "do y")];
  it("counts what to fix", () => {
    expect(summary([good, good])).toEqual({ text: "Everything is in order: 2 checks passed.", kind: "done" });
    expect(summary([good, odd])).toEqual({ text: "okala can work, with 1 warning; 1 check passed.", kind: "warn" });
    expect(summary([good, odd, broken, broken])).toEqual({ text: "2 problems to fix, 1 warning; 1 check passed. The → under each one says how.", kind: "fail" });
  });

  it("keeps the sign and the fix of a finding in plain text", () => {
    expect(plainLine(render(broken), broken.status)).toBe("✗ c: broken\n    → do y");
  });
});
