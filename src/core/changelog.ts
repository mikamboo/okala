/** Reads and cuts `CHANGELOG.md`: one `## [version]` section per release, after `## [Unreleased]`. */
import { compareVersions, parseVersion, type Version } from "./version.js";

export class ChangelogError extends Error {
  override readonly name = "ChangelogError";
}

const UNRELEASED = "Unreleased";

interface Section {
  readonly name: string;
  /** Lines of the heading and of the text under it, up to the next section. */
  readonly from: number;
  readonly to: number;
}

function sectionsOf(lines: readonly string[]): readonly Section[] {
  const starts = lines.flatMap((line, from) => {
    const name = /^## \[([^\]]+)\]/.exec(line)?.[1];
    return name === undefined ? [] : [{ name, from }];
  });
  return starts.map(({ name, from }, index) => ({ name, from, to: starts[index + 1]?.from ?? lines.length }));
}

/** The text under the heading of `version`; `null` when it has no section. */
export function notesOf(changelog: string, version: string): string | null {
  const lines = changelog.split("\n");
  const section = sectionsOf(lines).find(({ name }) => name === version);
  return section === undefined ? null : lines.slice(section.from + 1, section.to).join("\n").trim();
}

/** The notes of every version after `from`, up to `to`, each under its number; empty when going back. */
export function notesBetween(changelog: string, from: Version, to: Version): string {
  const lines = changelog.split("\n");
  return sectionsOf(lines).flatMap((section) => {
    const version = parseVersion(section.name);
    if (version === null || compareVersions(version, from) <= 0 || compareVersions(version, to) > 0) return [];
    return [`## ${section.name}\n\n${lines.slice(section.from + 1, section.to).join("\n").trim()}`];
  }).join("\n\n");
}

/** Turns **Unreleased** into the section of `version`, and leaves an empty one above it. */
export function cutRelease(changelog: string, { version, date }: { readonly version: string; readonly date: string }): string {
  const lines = changelog.split("\n");
  const sections = sectionsOf(lines);
  if (sections.some(({ name }) => name === version)) throw new ChangelogError(`CHANGELOG.md already has a section for ${version}`);
  const open = sections.find(({ name }) => name === UNRELEASED);
  if (open === undefined) throw new ChangelogError("CHANGELOG.md has no ## [Unreleased] section");
  if (!lines.slice(open.from + 1, open.to).some((line) => /^\s*[-*] /.test(line))) throw new ChangelogError("nothing to release: ## [Unreleased] is empty");
  return [...lines.slice(0, open.from), `## [${UNRELEASED}]`, "", `## [${version}] - ${date}`, ...lines.slice(open.from + 1)].join("\n");
}
