import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { versionMenu, versionNotice } from "../../docs/.vitepress/version.js";
import { cutRelease } from "../../src/core/changelog.js";

const read = (path: string): string => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");

const EMPTY = "# Changelog\n\n## [Unreleased]\n\n## [1.2.3] - 2026-01-01\n\n### Added\n- Old.\n";
const AHEAD = EMPTY.replace("## [Unreleased]\n", "## [Unreleased]\n\n### Added\n- New.\n");

describe("version menu of the docs site", () => {
  it.each([
    ["en", "Latest: 1.2.3", "What's new in 1.2.3", "All releases"],
    ["fr", "Version 1.2.3", "Nouveautés de la 1.2.3", "Toutes les versions"],
  ] as const)("names the version in %s, and links to its notes, all releases and the changelog", (lang, text, notes, all) => {
    expect(versionMenu("1.2.3", lang)).toEqual({
      text,
      items: [
        { text: notes, link: "https://github.com/mikamboo/okala/releases/tag/v1.2.3" },
        { text: all, link: "https://github.com/mikamboo/okala/releases" },
        { text: "Changelog", link: "https://github.com/mikamboo/okala/blob/main/CHANGELOG.md" },
      ],
    });
  });
});

describe("notice that the docs may be ahead of the version", () => {
  it.each(["en", "fr"] as const)("shows in %s when Unreleased has entries", (lang) => {
    const notice = versionNotice(AHEAD, "1.2.3", lang);
    expect(notice?.text).toContain("1.2.3");
    expect(notice?.link).toBe("https://github.com/mikamboo/okala/blob/main/CHANGELOG.md#unreleased");
  });

  it("differs between the languages", () => {
    expect(versionNotice(AHEAD, "1.2.3", "fr")?.text).not.toBe(versionNotice(AHEAD, "1.2.3", "en")?.text);
  });

  it("is absent when Unreleased is empty, holds only headings, or is missing", () => {
    expect(versionNotice(EMPTY, "1.2.3", "en")).toBeUndefined();
    expect(versionNotice(EMPTY.replace("## [Unreleased]\n", "## [Unreleased]\n\n### Added\n"), "1.2.3", "en")).toBeUndefined();
    expect(versionNotice("# Changelog\n", "1.2.3", "en")).toBeUndefined();
  });

  it("goes away by itself when a release is prepared", () => {
    const released = cutRelease(AHEAD, { version: "1.3.0", date: "2026-02-01" });
    expect(versionNotice(released, "1.3.0", "en")).toBeUndefined();
  });
});

describe("config of the docs site", () => {
  it("shows the version of package.json in both languages", async () => {
    const { version } = JSON.parse(read("package.json")) as { version: string };
    const { default: site } = await import("../../docs/.vitepress/config.mjs");
    for (const [locale, lang] of [["root", "en"], ["fr", "fr"]] as const) {
      const theme = site.locales?.[locale]?.themeConfig;
      expect(theme?.nav).toContainEqual(versionMenu(version, lang));
      expect(theme?.versionNotice).toEqual(versionNotice(read("CHANGELOG.md"), version, lang));
    }
  });
});
