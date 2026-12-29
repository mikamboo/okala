/** Versions of okala: `X.Y.Z`, nothing else. A release is the tag `vX.Y.Z`. */
export interface Version {
  readonly major: number;
  readonly minor: number;
  readonly patch: number;
}

/** `null` for anything that is not exactly a release number. */
export function parseVersion(text: string): Version | null {
  const [, major, minor, patch] = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/.exec(text) ?? [];
  if (major === undefined || minor === undefined || patch === undefined) return null;
  return { major: Number(major), minor: Number(minor), patch: Number(patch) };
}

export const formatVersion = ({ major, minor, patch }: Version): string => `${String(major)}.${String(minor)}.${String(patch)}`;

/** The numbers that can follow `version`: a fix, a new minor, a new major. */
export function nextVersions({ major, minor, patch }: Version): readonly Version[] {
  return [{ major, minor, patch: patch + 1 }, { major, minor: minor + 1, patch: 0 }, { major: major + 1, minor: 0, patch: 0 }];
}

/** Negative when `a` is older than `b`, as `sort` expects. */
export const compareVersions = (a: Version, b: Version): number => a.major - b.major || a.minor - b.minor || a.patch - b.patch;

/** Whether going from `from` to `to` jumps over a minor version, whose jobs and config `to` need not read. */
export const skipsMinor = (from: Version, to: Version): boolean => to.major > from.major || (to.major === from.major && to.minor > from.minor + 1);

const newestFirst = (a: Release, b: Release): number => compareVersions(b.version, a.version);

export interface Release {
  readonly version: Version;
  /** `null` when the place it was published does not tell. */
  readonly commit: string | null;
}

/** The releases among version numbers, newest first; anything else, such as a beta, is left out. */
export const releasesFrom = (numbers: readonly string[]): readonly Release[] =>
  numbers.flatMap((number) => { const version = parseVersion(number); return version === null ? [] : [{ version, commit: null }]; }).sort(newestFirst);

/** The releases in the answer of `git ls-remote --tags`, newest first. */
export function releasesIn(answer: string): readonly Release[] {
  const found = new Map<string, Release>();
  for (const line of answer.split("\n")) {
    const [, commit, number = "", peeled] = /^([0-9a-f]{40})\trefs\/tags\/v([\d.]+)(\^\{\})?$/.exec(line) ?? [];
    const version = parseVersion(number);
    if (commit === undefined || version === null) continue;
    // An annotated tag comes twice: itself, then with ^{} the commit it names.
    if (peeled !== undefined || !found.has(number)) found.set(number, { version, commit });
  }
  return [...found.values()].sort(newestFirst);
}
