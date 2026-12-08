import { describe, expect, it } from "vitest";
import { ContractError, parseAgentOutput } from "../../src/core/contract.js";

const review = `---
agent: reviewer-code
verdict: CHANGES
---
## Summary
- Missing test for negative amounts
- Rounding done twice

## Detail
The \`lineTotal\` change rounds before multiplying.
`;

describe("parseAgentOutput", () => {
  it("parses a reviewer file", () => {
    const out = parseAgentOutput("reviewer-code", review);
    expect(out.meta).toEqual({ agent: "reviewer-code", verdict: "CHANGES" });
    expect(out.summary).toEqual(["Missing test for negative amounts", "Rounding done twice"]);
    expect(out.body).toContain("## Detail");
  });

  it("parses intake with risk and surfaces, and defaults surfaces to none", () => {
    const withSurfaces = parseAgentOutput(
      "intake",
      "---\nagent: intake\nverdict: ACCEPT\nrisk: medium\nkind: feature\nsurfaces: [ui]\n---\n## Summary\n- ok\n",
    );
    expect(withSurfaces.meta).toEqual({ agent: "intake", verdict: "ACCEPT", risk: "medium", kind: "feature", surfaces: ["ui"] });
    const plain = parseAgentOutput("intake", "---\nagent: intake\nverdict: REJECT\n---\n## Summary\n- out of scope\n");
    expect(plain.meta).toEqual({ agent: "intake", verdict: "REJECT", surfaces: [] });
  });

  it("requires risk and kind when intake accepts", () => {
    expect(() =>
      parseAgentOutput("intake", "---\nagent: intake\nverdict: ACCEPT\n---\n## Summary\n- ok\n"),
    ).toThrow(/risk/);
  });

  it("accepts any reviewer name following the reviewer-<name> convention", () => {
    const out = parseAgentOutput("reviewer-ux", "---\nagent: reviewer-ux\nverdict: PASS\n---\n## Summary\n- fine\n");
    expect(out.meta.verdict).toBe("PASS");
  });

  it("parses builder and approver verdicts", () => {
    expect(parseAgentOutput("builder", "---\nagent: builder\nverdict: READY\n---\n## Summary\n- done\n").meta.verdict).toBe("READY");
    expect(
      parseAgentOutput("approver", "---\nagent: approver\nverdict: ESCALATE\nquestion: Is a new dependency OK?\n---\n## Summary\n- adds zod\n").meta,
    ).toEqual({ agent: "approver", verdict: "ESCALATE", question: "Is a new dependency OK?" });
  });

  it("requires a question when the approver escalates", () => {
    expect(() =>
      parseAgentOutput("approver", "---\nagent: approver\nverdict: ESCALATE\n---\n## Summary\n- hmm\n"),
    ).toThrow(/question/);
  });

  it("accepts spec-writer and architect files without a verdict", () => {
    expect(parseAgentOutput("spec-writer", "---\nagent: spec-writer\n---\n## Summary\n- 3 criteria\n").meta).toEqual({ agent: "spec-writer" });
    expect(parseAgentOutput("architect", "---\nagent: architect\n---\n## Summary\n- one ADR\n").meta).toEqual({ agent: "architect" });
  });

  it.each([
    ["no frontmatter", "## Summary\n- x\n", /frontmatter/],
    ["unterminated frontmatter", "---\nagent: builder\n## Summary\n- x\n", /frontmatter/],
    ["wrong agent", "---\nagent: approver\nverdict: READY\n---\n## Summary\n- x\n", /agent/],
    ["unknown verdict", "---\nagent: builder\nverdict: MAYBE\n---\n## Summary\n- x\n", /verdict/],
    ["missing summary", "---\nagent: builder\nverdict: READY\n---\n## Detail\nx\n", /Summary/],
    ["empty summary", "---\nagent: builder\nverdict: READY\n---\n## Summary\n\n## Detail\n", /Summary/],
    ["too long summary", `---\nagent: builder\nverdict: READY\n---\n## Summary\n${"- x\n".repeat(9)}`, /Summary/],
    ["invalid yaml", "---\nagent: [\n---\n## Summary\n- x\n", /YAML/],
    ["frontmatter not a mapping", "---\n- a\n---\n## Summary\n- x\n", /mapping/],
  ])("rejects %s", (_label, text, error) => {
    expect(() => parseAgentOutput("builder", text)).toThrow(ContractError);
    expect(() => parseAgentOutput("builder", text)).toThrow(error);
  });

  it("rejects an unknown agent name", () => {
    expect(() => parseAgentOutput("hacker", "---\nagent: hacker\n---\n## Summary\n- x\n")).toThrow(/unknown agent/);
  });

  it("tolerates CRLF line endings", () => {
    const out = parseAgentOutput("builder", "---\r\nagent: builder\r\nverdict: BLOCKED\r\n---\r\n## Summary\r\n- needs a key\r\n");
    expect(out.meta.verdict).toBe("BLOCKED");
    expect(out.summary).toEqual(["needs a key"]);
  });
});
