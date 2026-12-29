import { describe, expect, it } from "vitest";
import { parseInline, parseMarkdown, type Block } from "../../src/web/markdown.js";

const text = (value: string) => ({ kind: "text", text: value }) as const;
const code = (value: string) => ({ kind: "code", text: value }) as const;
const paragraph = (value: string): Block => ({ kind: "paragraph", content: [text(value)] });

describe("parseInline", () => {
  it("reads code, bold, italics and escapes", () => {
    expect(parseInline("`a*b*` and **bold `c`**, *it* or _it_ \\*no\\*")).toEqual([
      code("a*b*"), text(" and "), { kind: "strong", content: [text("bold "), code("c")] }, text(", "),
      { kind: "em", content: [text("it")] }, text(" or "), { kind: "em", content: [text("it")] }, text(" *no*"),
    ]);
    expect(parseInline("`` a ` b ``")).toEqual([code("a ` b")]);
  });

  it("leaves alone what is not a mark", () => {
    for (const plain of ["snake_case_name", "2 * 3 * 4", "a ` b", "**open", "****", "src/**/*.ts", "<!-- hidden --> <b>x</b>"]) expect(parseInline(plain)).toEqual([text(plain)]);
  });

  it("shows where a link goes, and never makes one", () => {
    expect(parseInline("see [the PR](https://evil.example/x) now")).toEqual([text("see the PR (https://evil.example/x) now")]);
    expect(parseInline("![shot](a.png)")).toEqual([text("shot (a.png)")]);
  });
});

describe("parseMarkdown", () => {
  it("reads the front matter, the headings and the paragraphs of an agent's file", () => {
    expect(parseMarkdown("---\nagent: spec-writer\nverdict: PASS\n---\n## Need\nOne\nline.\n\nTwo.\n\n***\n")).toEqual([
      { kind: "facts", facts: [["agent", "spec-writer"], ["verdict", "PASS"]] },
      { kind: "heading", level: 2, content: [text("Need")] },
      paragraph("One line."), paragraph("Two."), { kind: "rule" },
    ]);
    expect(parseMarkdown("---\nnot closed")).toEqual([{ kind: "rule" }, paragraph("not closed")]);
    expect(parseMarkdown("")).toEqual([]);
  });

  it("keeps code as it is, even when its fence is never closed", () => {
    expect(parseMarkdown("```ts\n# a\n\n  - b\n```\nend")).toEqual([{ kind: "code", text: "# a\n\n  - b" }, paragraph("end")]);
    expect(parseMarkdown("~~~\n```\nx")).toEqual([{ kind: "code", text: "```\nx" }]);
  });

  it("reads lists, with their numbers, their boxes and what they hold", () => {
    expect(parseMarkdown("- a\n  more\n  - b\n- [x] c\n\nend")).toEqual([
      { kind: "list", start: null, items: [{ done: null, blocks: [paragraph("a more"), { kind: "list", start: null, items: [{ done: null, blocks: [paragraph("b")] }] }] }, { done: true, blocks: [paragraph("c")] }] },
      paragraph("end"),
    ]);
    expect(parseMarkdown("3. a\n\n   ```\n   x\n   ```\n4. [ ] b")).toEqual([
      { kind: "list", start: 3, items: [{ done: null, blocks: [paragraph("a"), { kind: "code", text: "x" }] }, { done: false, blocks: [paragraph("b")] }] },
    ]);
    expect(parseMarkdown("- a\n1. b").map(({ kind }) => kind)).toEqual(["list", "list"]);
  });

  it("reads quotes and tables", () => {
    expect(parseMarkdown("> a\n> b")).toEqual([{ kind: "quote", blocks: [paragraph("a b")] }]);
    expect(parseMarkdown("| Name | Use |\n|---|:-:|\n| `a\\|b` | x |\n| short |\nend")).toEqual([
      { kind: "table", head: [[text("Name")], [text("Use")]], rows: [[[code("a|b")], [text("x")]], [[text("short")], []]] },
      paragraph("end"),
    ]);
    expect(parseMarkdown("a | b\nc")).toEqual([paragraph("a | b c")]);
  });

  it("stays quick and flat on a text made to choke it", () => {
    const start = Date.now();
    for (const hostile of ["> ".repeat(50_000), "- ".repeat(50_000), "*a **b ".repeat(20_000), "`a``b```".repeat(20_000), "[".repeat(100_000), "|".repeat(100_000), "- a\n".repeat(30_000)]) {
      expect(parseMarkdown(hostile).length).toBeGreaterThan(0);
    }
    expect(Date.now() - start).toBeLessThan(5_000);
  });
});
