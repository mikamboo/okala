import { describe, expect, it } from "vitest";
import { notesBetween } from "../../src/core/changelog.js";
import { compareVersions, parseVersion, releasesIn, skipsMinor, type Version } from "../../src/core/version.js";

const v = (text: string): Version => {
  const version = parseVersion(text);
  if (version === null) throw new Error(text);
  return version;
};

describe("releasesIn", () => {
  const [a, b, c] = ["a", "b", "c"].map((letter) => letter.repeat(40));

  it("lists the release tags, newest first, by number and not by letter", () => {
    const answer = `${a}\trefs/tags/v0.2.0\n${b}\trefs/tags/v0.10.0\n${c}\trefs/tags/v0.9.1\n`;
    expect(releasesIn(answer)).toEqual([{ version: v("0.10.0"), commit: b }, { version: v("0.9.1"), commit: c }, { version: v("0.2.0"), commit: a }]);
  });

  it("gives the commit of an annotated tag, not the tag itself", () => {
    expect(releasesIn(`${a}\trefs/tags/v1.0.0\n${b}\trefs/tags/v1.0.0^{}\n`)).toEqual([{ version: v("1.0.0"), commit: b }]);
  });

  it("ignores what is not a release", () => {
    expect(releasesIn(`${a}\trefs/tags/v1.0.0-rc1\n${a}\trefs/tags/vnext\n${a}\trefs/heads/v1.0.0\nwarning: x\n`)).toEqual([]);
  });
});

it("compareVersions orders by number", () => {
  expect(["0.10.0", "1.0.0", "0.9.9", "0.9.10"].map(v).sort(compareVersions)).toEqual(["0.9.9", "0.9.10", "0.10.0", "1.0.0"].map(v));
  expect(compareVersions(v("1.2.3"), v("1.2.3"))).toBe(0);
});

it.each([
  ["0.1.0", "0.1.5", false],
  ["0.1.0", "0.2.3", false],
  ["0.1.0", "0.3.0", true],
  ["0.9.0", "1.0.0", true],
  ["0.3.0", "0.1.0", false],
])("skipsMinor(%s, %s) is %s", (from, to, expected) => {
  expect(skipsMinor(v(from), v(to))).toBe(expected);
});

describe("notesBetween", () => {
  const changelog = ["# Changelog", "", "## [Unreleased]", "", "- later", "", "## [0.3.0] - d", "", "- three", "", "## [0.2.0] - d", "", "- two", "", "## [0.1.0] - d", "", "- one", ""].join("\n");

  it("gives every version crossed, newest first, and nothing else", () => {
    expect(notesBetween(changelog, v("0.1.0"), v("0.3.0"))).toBe("## 0.3.0\n\n- three\n\n## 0.2.0\n\n- two");
    expect(notesBetween(changelog, v("0.0.1"), v("0.1.0"))).toBe("## 0.1.0\n\n- one");
  });

  it("is empty when going back", () => {
    expect(notesBetween(changelog, v("0.3.0"), v("0.1.0"))).toBe("");
  });
});
