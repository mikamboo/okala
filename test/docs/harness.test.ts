/**
 * The harness page lists what depends on Claude Code, so that the harness stays
 * replaceable (decision 059). A file of src/ that starts to depend on it must
 * join that list. The test cannot see a new dependency inside a listed file.
 */
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const root = new URL("../../", import.meta.url);
const read = (path: string): string => readFileSync(new URL(path, root), "utf8");

const CLAUDE = /claude|\b(haiku|sonnet|opus)\b|total_cost_usd|stream-json|setup-token/i;
const COMMENT = /^\s*(\/\/|\/\*|\*)/;

const dependent = readdirSync(new URL("src/", root), { recursive: true, encoding: "utf8" })
  .map((name) => `src/${name.replaceAll("\\", "/")}`)
  .filter((path) => path.endsWith(".ts"))
  .filter((path) => read(path).split("\n").some((line) => !COMMENT.test(line) && CLAUDE.test(line)))
  .sort();

/** The files named in the section about Claude Code. */
function listed(page: string): string[] {
  const section = /^## .*\{#claude-code\}$([\s\S]*?)(?=^## )/m.exec(read(page))?.[1] ?? "";
  return [...new Set([...section.matchAll(/`(src\/[^`]+\.ts)`/g)].map(([, path = ""]) => path))].sort();
}

describe("the harness page", () => {
  it("lists every file of src/ that depends on Claude Code", () => {
    const files = listed("docs/harness.md");
    expect(dependent).toContain("src/ops/agent-session.ts");
    expect(dependent.filter((path) => !files.includes(path))).toEqual([]);
  });

  it("lists only files that exist", () => {
    expect(listed("docs/harness.md").filter((path) => !existsSync(new URL(path, root)))).toEqual([]);
  });

  it("lists the same files in French", () => {
    expect(listed("docs/fr/harness.md")).toEqual(listed("docs/harness.md"));
  });
});
