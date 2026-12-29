import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it } from "vitest";

const script = fileURLToPath(new URL("../../scripts/release-pending.sh", import.meta.url));
let clone: string;
const git = (...args: string[]): void => { execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@t.invalid", ...args], { cwd: clone, stdio: "ignore" }); };
const pending = () => {
  const { status, stdout, stderr } = spawnSync(script, { cwd: clone, encoding: "utf8" });
  return { status, version: stdout.trim(), stderr };
};
const files = (version: string, changelog: string): void => {
  writeFileSync(join(clone, "package.json"), JSON.stringify({ version }));
  writeFileSync(join(clone, "CHANGELOG.md"), changelog);
};
const cut = "## [Unreleased]\n\n## [0.1.0] - 2026-12-30\n\n- One.\n";

beforeEach(() => {
  const origin = mkdtempSync(join(tmpdir(), "okala-origin-"));
  execFileSync("git", ["init", "-q", "--bare", origin]);
  clone = mkdtempSync(join(tmpdir(), "okala-clone-"));
  git("init", "-q");
  git("remote", "add", "origin", origin);
  git("commit", "-q", "--allow-empty", "-m", "first");
});

describe("release-pending.sh", () => {
  it("names a version that was cut and not published", () => {
    files("0.1.0", cut);
    expect(pending()).toMatchObject({ status: 0, version: "0.1.0" });
  });

  it("publishes nothing between two releases, nor twice", () => {
    files("0.0.1", "## [Unreleased]\n\n- One.\n");
    expect(pending()).toMatchObject({ status: 0, version: "" });
    files("0.1.0", cut);
    git("tag", "v0.1.0");
    git("push", "-q", "origin", "v0.1.0");
    expect(pending()).toMatchObject({ status: 0, version: "" });
  });

  it("does not put later changes under the tag of an earlier version", () => {
    files("0.1.0", cut.replace("[Unreleased]\n", "[Unreleased]\n\n### Added\n- Later.\n"));
    const { status, version, stderr } = pending();
    expect({ status, version }).toEqual({ status: 0, version: "" });
    expect(stderr).toContain("::warning::v0.1.0 is not published");
  });

  it("fails when it cannot read the tags, rather than publish again", () => {
    files("0.1.0", cut);
    git("remote", "set-url", "origin", join(clone, "nowhere"));
    expect(pending()).toMatchObject({ status: 1, version: "" });
  });
});
