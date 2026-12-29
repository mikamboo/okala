import { describe, expect, it } from "vitest";
import { evaluateGuards, type ChangeSet, type GuardPolicy } from "../../src/core/guards.js";

const policy: GuardPolicy = {
  protectedPaths: [".okala/**", ".claude/**", "CLAUDE.md", ".github/workflows/**"],
  maxChangedLines: 100,
};

const file = (path: string, added = 1, deleted = 0) => ({ path, added, deleted });
const pkg = (deps: Record<string, string>, dev: Record<string, string> = {}) =>
  JSON.stringify({ name: "x", dependencies: deps, devDependencies: dev });

function codes(changes: ChangeSet, p: GuardPolicy = policy): string[] {
  return evaluateGuards(changes, p).map((v) => v.code);
}

describe("evaluateGuards", () => {
  it("passes a small change outside protected paths", () => {
    expect(evaluateGuards({ files: [file("src/a.ts", 10, 2)], manifests: [] }, policy)).toEqual([]);
  });

  it("flags protected paths, dotfiles included", () => {
    const result = evaluateGuards(
      {
        files: [file(".okala/checks.sh"), file(".github/workflows/ci.yml"), file("CLAUDE.md"), file("docs/CLAUDE.md")],
        manifests: [],
      },
      policy,
    );
    expect(result.map((v) => v.code)).toEqual(["protected-path", "protected-path", "protected-path"]);
    expect(result[0]?.message).toContain(".okala/checks.sh");
  });

  it("flags a diff larger than max_changed_lines", () => {
    const result = evaluateGuards({ files: [file("a.ts", 60, 0), file("b.ts", 20, 21)], manifests: [] }, policy);
    expect(result).toEqual([{ code: "diff-size", message: "diff changes 101 lines (limit 100)" }]);
    expect(codes({ files: [file("a.ts", 50, 50)], manifests: [] })).toEqual([]);
  });

  it("neither counts nor protects okala's own files", () => {
    const own = ["docs/specs/issue-1/spec.md"];
    const files = [file("docs/specs/issue-1/spec.md", 500), file("src/a.ts", 100)];
    expect(codes({ files, manifests: [] }, { ...policy, protectedPaths: ["docs/**"], ownFiles: own })).toEqual([]);
    const extra = [...files, file("docs/specs/issue-1/design.md", 1)];
    expect(codes({ files: extra, manifests: [] }, { ...policy, protectedPaths: ["docs/**"], ownFiles: own })).toEqual(["protected-path", "diff-size"]);
  });

  it("flags a binary file, whose size git cannot count", () => {
    expect(codes({ files: [{ path: "logo.png", added: 0, deleted: 0, binary: true }], manifests: [] })).toEqual([
      "binary-file",
    ]);
  });

  it("flags a new dependency in any dependency section", () => {
    const changes: ChangeSet = {
      files: [file("package.json"), file("pnpm-lock.yaml")],
      manifests: [{ path: "package.json", base: pkg({ zod: "4.0.0" }), head: pkg({ zod: "4.0.0" }, { leftpad: "1.0.0" }) }],
    };
    const result = evaluateGuards(changes, policy);
    expect(result).toEqual([{ code: "new-dependency", message: "package.json adds leftpad@1.0.0" }]);
  });

  it("treats a new package.json as adding all its dependencies", () => {
    expect(
      codes({ files: [file("pkg/package.json")], manifests: [{ path: "pkg/package.json", base: null, head: pkg({ a: "1.0.0" }) }] }),
    ).toEqual(["new-dependency"]);
  });

  it("flags a major bump, and a minor bump below 1.0", () => {
    const changes: ChangeSet = {
      files: [file("package.json")],
      manifests: [
        {
          path: "package.json",
          base: pkg({ a: "^1.2.3", b: "0.3.0", c: "~2.0.0", d: "1.0.0" }),
          head: pkg({ a: "^2.0.0", b: "0.4.0", c: "~2.9.1", d: "1.5.0" }),
        },
      ],
    };
    expect(evaluateGuards(changes, policy)).toEqual([
      { code: "major-bump", message: "package.json bumps a from ^1.2.3 to ^2.0.0" },
      { code: "major-bump", message: "package.json bumps b from 0.3.0 to 0.4.0" },
    ]);
  });

  it("allows removals, downgrades and patch bumps", () => {
    expect(
      codes({
        files: [file("package.json")],
        manifests: [{ path: "package.json", base: pkg({ a: "2.0.0", b: "1.0.0" }), head: pkg({ a: "1.9.0" }) }],
      }),
    ).toEqual([]);
  });

  it("flags a non-semver spec that changed", () => {
    expect(
      codes({
        files: [file("package.json")],
        manifests: [{ path: "package.json", base: pkg({ a: "1.0.0" }), head: pkg({ a: "github:evil/a" }) }],
      }),
    ).toEqual(["unpinned-dependency"]);
  });

  it("flags a lockfile change with no manifest change", () => {
    expect(codes({ files: [file("pnpm-lock.yaml", 40, 40)], manifests: [] })).toEqual(["lockfile-only"]);
    expect(codes({ files: [file("sub/package-lock.json")], manifests: [] })).toEqual(["lockfile-only"]);
  });

  it("flags an unreadable manifest rather than guessing", () => {
    expect(
      codes({ files: [file("package.json")], manifests: [{ path: "package.json", base: "{", head: pkg({}) }] }),
    ).toEqual(["manifest-unreadable"]);
    expect(
      codes({ files: [file("package.json")], manifests: [{ path: "package.json", base: pkg({}), head: "[]" }] }),
    ).toEqual(["manifest-unreadable"]);
  });

  it("ignores a deleted manifest and non-object dependency sections", () => {
    expect(
      codes({
        files: [file("package.json")],
        manifests: [
          { path: "package.json", base: pkg({ a: "1.0.0" }), head: null },
          { path: "b/package.json", base: JSON.stringify({ dependencies: "x" }), head: JSON.stringify({ dependencies: [1] }) },
        ],
      }),
    ).toEqual([]);
  });
});
