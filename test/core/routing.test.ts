import { describe, expect, it } from "vitest";
import { parseConfig } from "../../src/config/schema.js";
import { route } from "../../src/core/routing.js";

const config = parseConfig("owners: [me]");

describe("route", () => {
  it("routes a low-risk chore to one cheap reviewer, no human gate, no design", () => {
    expect(route({ risk: "low", kind: "chore", surfaces: [] }, config)).toEqual({
      risk: "low",
      g1: "auto",
      design: "skip",
      reviewers: { code: "haiku" },
    });
  });

  it("blocks G1 on a medium-risk feature but not on a medium-risk bug", () => {
    expect(route({ risk: "medium", kind: "feature", surfaces: [] }, config).g1).toBe("human");
    expect(route({ risk: "medium", kind: "bug", surfaces: [] }, config).g1).toBe("auto");
  });

  it("blocks G1 and G2 on high risk whatever the kind", () => {
    const decision = route({ risk: "high", kind: "chore", surfaces: [] }, config);
    expect(decision.g1).toBe("human");
    expect(decision.design).toBe("human");
    expect(decision.reviewers).toEqual({ code: "sonnet" });
  });

  it("adds surface reviewers on top of the code reviewer", () => {
    const decision = route({ risk: "medium", kind: "feature", surfaces: ["ui", "security"] }, config);
    expect(decision.reviewers).toEqual({ code: "sonnet", ux: "sonnet", security: "opus" });
  });

  it("ignores surfaces that have no configured reviewer", () => {
    const decision = route({ risk: "low", kind: "docs", surfaces: ["data"] }, config);
    expect(decision.reviewers).toEqual({ code: "haiku" });
  });

  it("never lets a surface reviewer replace the code reviewer", () => {
    const custom = parseConfig(`
owners: [me]
surface_reviewers: { ui: { code: opus } }
`);
    expect(route({ risk: "low", kind: "feature", surfaces: ["ui"] }, custom).reviewers).toEqual({
      code: "haiku",
    });
  });
});
