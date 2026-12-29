import { describe, expect, it } from "vitest";
import { fullText, jobDocs, mergeMessage } from "../../src/core/publish.js";
import { newJob } from "../../src/core/state.js";

const ZWSP = "\u200b";

describe("jobDocs", () => {
  const spec = "---\nagent: spec-writer\n---\n## Summary\r\n- slugify\r\n\n";

  it("gives each planning text its place in the repository, without its frontmatter", () => {
    expect(jobDocs("issue-7", { spec, design: "---\nagent: architect\n---\n## Summary\n- one file" })).toEqual([
      { path: "docs/specs/issue-7/spec.md", content: "## Summary\n- slugify\n" },
      { path: "docs/specs/issue-7/design.md", content: "## Summary\n- one file\n" },
    ]);
  });

  it("leaves out what was not written", () => {
    expect(jobDocs("issue-7", { spec, design: null }).map((doc) => doc.path)).toEqual(["docs/specs/issue-7/spec.md"]);
  });
});

describe("fullText", () => {
  it("folds the whole text under its title", () => {
    expect(fullText("Full spec", "## Need\n\nOne helper.\n")).toBe("<details>\n<summary>Full spec</summary>\n\n## Need\n\nOne helper.\n\n</details>");
  });

  it("shows what markdown would hide, and cannot close the fold", () => {
    const text = fullText("Spec", "a <!-- hidden --> b\n</details>\n[//]: # (hidden too)\n  [x]: http://e.invalid 'and this'");
    expect(text).toContain(`a <${ZWSP}!-- hidden --> b`);
    expect(text).toContain(`<${ZWSP}/details>`);
    expect(text.match(/<\/details>/g)).toHaveLength(1);
    expect(text).toContain(`[//]${ZWSP}: # (hidden too)`);
    expect(text).toContain(`  [x]${ZWSP}: http://e.invalid`);
  });

  it("notifies nobody, and leaves comparisons alone", () => {
    expect(fullText("Spec", "ask @alice when a < b")).toContain(`ask @${ZWSP}alice when a < b`);
  });

  it("says when the text is too long for a GitHub comment", () => {
    const text = fullText("Spec", "x".repeat(70_000));
    expect(text.length).toBeLessThan(60_000);
    expect(text).toMatch(/cut here: 70000 characters/);
    expect(text.endsWith("</details>")).toBe(true);
  });
});

describe("mergeMessage", () => {
  it("names who built, reviewed and approved, as git trailers", () => {
    const job = {
      ...newJob({ id: "issue-12", issue: 12, kind: "feature" as const, now: "2026-12-26T00:00:00Z" }),
      round: 2,
      routing: { risk: "high" as const, g1: "human" as const, design: "human" as const, reviewers: { code: "sonnet", security: "opus" } },
      approvals: { g1: true as const, g2: true as const },
    };
    expect(mergeMessage(job, "opus")).toBe([
      "Closes #12",
      "",
      "Okala-Job: issue-12",
      "Okala-Risk: high",
      "Okala-Builder: opus, 2 rounds",
      "Okala-Reviewer: code (sonnet) PASS",
      "Okala-Reviewer: security (opus) PASS",
      "Okala-Approver: opus APPROVE",
      "Okala-Owner-Approved: spec, design",
    ].join("\n"));
  });

  it("leaves out what did not happen", () => {
    const text = mergeMessage({ ...newJob({ id: "issue-1", issue: 1, kind: "chore", now: "2026-12-26T00:00:00Z" }), round: 1 }, "opus");
    expect(text).toContain("Okala-Builder: opus, 1 round\n");
    expect(text).not.toMatch(/Reviewer|Owner-Approved|Risk/);
  });
});
