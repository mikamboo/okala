import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { cutRelease, notesOf } from "../../src/core/changelog.js";

const changelog = `# Changelog

Intro.

## [Unreleased]

### Added
- New thing.

## [0.1.0] - 2026-12-01

### Fixed
- Old thing.
`;

it("gives the notes of one version", () => {
  expect(notesOf(changelog, "0.1.0")).toBe("### Fixed\n- Old thing.");
  expect(notesOf(changelog, "Unreleased")).toBe("### Added\n- New thing.");
  expect(notesOf(changelog, "0.2.0")).toBeNull();
});

it("turns Unreleased into the section of the version", () => {
  const cut = cutRelease(changelog, { version: "0.2.0", date: "2026-12-30" });
  expect(cut).toContain("Intro.\n\n## [Unreleased]\n\n## [0.2.0] - 2026-12-30\n\n### Added\n- New thing.\n\n## [0.1.0] - 2026-12-01\n");
  expect(notesOf(cut, "Unreleased")).toBe("");
  expect(notesOf(cut, "0.2.0")).toBe("### Added\n- New thing.");
  expect(notesOf(cut, "0.1.0")).toBe(notesOf(changelog, "0.1.0"));
});

it("refuses a version already released, an empty release and a file it does not know", () => {
  expect(() => cutRelease(changelog, { version: "0.1.0", date: "2026-12-30" })).toThrow("already has a section for 0.1.0");
  expect(() => cutRelease(cutRelease(changelog, { version: "0.2.0", date: "2026-12-30" }), { version: "0.3.0", date: "2026-12-31" })).toThrow("nothing to release");
  expect(() => cutRelease("## [Unreleased]\n\n### Added\n", { version: "0.3.0", date: "2026-12-31" })).toThrow("nothing to release");
  expect(() => cutRelease("# Changelog\n", { version: "0.3.0", date: "2026-12-31" })).toThrow("no ## [Unreleased] section");
});

it("reads okala's own changelog", () => {
  expect(notesOf(readFileSync(new URL("../../CHANGELOG.md", import.meta.url), "utf8"), "Unreleased")).not.toBeNull();
});
