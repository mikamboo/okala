import { describe, expect, it } from "vitest";
import { sessionCost, withCost } from "../../src/core/cost.js";
import { newJob } from "../../src/core/state.js";

describe("sessionCost", () => {
  it("reads the total Claude Code reports, whatever else is there", () => {
    expect(sessionCost(JSON.stringify({ session_id: "s", total_cost_usd: 0.4603, modelUsage: {}, type: "result" }))).toBe(0.4603);
    expect(sessionCost('{"type":"result","total_cost_usd":0}\n')).toBe(0);
  });

  it("says unknown instead of crashing or guessing", () => {
    for (const text of ["", "not json", "null", "[]", "{}", '{"type":"result"}', '{"type":"result","total_cost_usd":"1"}', '{"type":"result","total_cost_usd":-1}', '{"type":"assistant","total_cost_usd":1}']) expect(sessionCost(text)).toBeNull();
  });
});

describe("withCost", () => {
  it("adds to a job's cost and stamps the update", () => {
    const job = newJob({ id: "issue-1", issue: 1, kind: "chore", now: "2026-12-08T10:00:00.000Z" });
    const next = withCost(job, 0.25, "2026-12-08T11:00:00.000Z");
    expect(next.costUsd).toBe(0.25);
    expect(next.updatedAt).toBe("2026-12-08T11:00:00.000Z");
    expect(() => withCost(job, -1, "x")).toThrow(/negative/);
  });
});
