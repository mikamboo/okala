/**
 * Deterministic merge guards (G3). Pure: the caller collects the diff with
 * git and passes it in; this module only decides.
 *
 * A violation never blocks silently: each one carries a message that ends up
 * in the `needs-human` comment.
 */
import picomatch from "picomatch";

export interface ChangedFile {
  readonly path: string;
  readonly added: number;
  readonly deleted: number;
  /** git reports `-` line counts for binary files. */
  readonly binary?: boolean;
}

/** A changed `package.json`, as text on the base and on the head (`null` if absent). */
export interface ManifestChange {
  readonly path: string;
  readonly base: string | null;
  readonly head: string | null;
}

export interface ChangeSet {
  readonly files: readonly ChangedFile[];
  readonly manifests: readonly ManifestChange[];
}

export interface GuardPolicy {
  readonly protectedPaths: readonly string[];
  readonly maxChangedLines: number;
  /** Files whose content okala itself put on the branch: not counted, never "protected". */
  readonly ownFiles?: readonly string[];
}

export type GuardCode =
  | "protected-path"
  | "diff-size"
  | "binary-file"
  | "new-dependency"
  | "major-bump"
  | "unpinned-dependency"
  | "lockfile-only"
  | "manifest-unreadable";

export interface GuardViolation {
  readonly code: GuardCode;
  readonly message: string;
}

const DEPENDENCY_SECTIONS = [
  "dependencies",
  "devDependencies",
  "optionalDependencies",
  "peerDependencies",
] as const;

const LOCKFILES = new Set(["pnpm-lock.yaml", "package-lock.json", "yarn.lock", "bun.lock", "bun.lockb"]);

function baseName(path: string): string {
  return path.slice(path.lastIndexOf("/") + 1);
}

/** Returns the dependencies declared in a manifest, or `undefined` if it is not a JSON object. */
function dependencies(text: string | null): Map<string, string> | undefined {
  const result = new Map<string, string>();
  if (text === null) return result;
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return undefined;
  const manifest = data as Record<string, unknown>;
  for (const section of DEPENDENCY_SECTIONS) {
    const entries = manifest[section];
    if (typeof entries !== "object" || entries === null || Array.isArray(entries)) continue;
    for (const [name, spec] of Object.entries(entries as Record<string, unknown>)) {
      if (typeof spec === "string") result.set(name, spec);
    }
  }
  return result;
}

/** `[major, minor]` of a plain semver range (`1.2.3`, `^1.2`, `~1`, `>=1.2.3`), else `undefined`. */
function majorMinor(spec: string): readonly [number, number] | undefined {
  const match = /^(?:\^|~|>=|<=|>|<|=)?\s*v?(\d+)(?:\.(\d+|x|\*))?(?:\.(?:\d+|x|\*))?(?:-[\w.]+)?$/.exec(spec.trim());
  if (match === null) return undefined;
  const minor = match[2] === undefined || match[2] === "x" || match[2] === "*" ? 0 : Number(match[2]);
  return [Number(match[1]), minor];
}

/** Breaking under semver: a higher major, or a higher minor while major is 0. */
function isBreaking(from: readonly [number, number], to: readonly [number, number]): boolean {
  if (to[0] !== from[0]) return to[0] > from[0];
  return to[0] === 0 && to[1] > from[1];
}

function manifestViolations(change: ManifestChange): GuardViolation[] {
  if (change.head === null) return [];
  const before = dependencies(change.base);
  const after = dependencies(change.head);
  if (before === undefined || after === undefined) {
    return [{ code: "manifest-unreadable", message: `${change.path} is not a valid JSON object` }];
  }
  const violations: GuardViolation[] = [];
  for (const [name, spec] of after) {
    const previous = before.get(name);
    if (previous === undefined) {
      violations.push({ code: "new-dependency", message: `${change.path} adds ${name}@${spec}` });
      continue;
    }
    if (previous === spec) continue;
    const from = majorMinor(previous);
    const to = majorMinor(spec);
    if (from === undefined || to === undefined) {
      violations.push({
        code: "unpinned-dependency",
        message: `${change.path} changes ${name} from ${previous} to ${spec}, which is not a semver version`,
      });
    } else if (isBreaking(from, to)) {
      violations.push({ code: "major-bump", message: `${change.path} bumps ${name} from ${previous} to ${spec}` });
    }
  }
  return violations;
}

export function evaluateGuards(changes: ChangeSet, policy: GuardPolicy): GuardViolation[] {
  const violations: GuardViolation[] = [];
  const isProtected = picomatch([...policy.protectedPaths], { dot: true });

  const own = new Set(policy.ownFiles);
  const written = changes.files.filter((changed) => !own.has(changed.path));

  for (const changed of written) {
    if (isProtected(changed.path)) {
      violations.push({ code: "protected-path", message: `${changed.path} is a protected path` });
    }
  }
  for (const changed of changes.files) {
    if (changed.binary === true) {
      violations.push({ code: "binary-file", message: `${changed.path} is a binary file` });
    }
  }

  const lines = written.reduce((sum, f) => sum + f.added + f.deleted, 0);
  if (lines > policy.maxChangedLines) {
    violations.push({
      code: "diff-size",
      message: `diff changes ${String(lines)} lines (limit ${String(policy.maxChangedLines)})`,
    });
  }

  for (const manifest of changes.manifests) violations.push(...manifestViolations(manifest));

  const manifestChanged = changes.files.some((f) => baseName(f.path) === "package.json");
  const lockfile = changes.files.find((f) => LOCKFILES.has(baseName(f.path)));
  if (lockfile !== undefined && !manifestChanged) {
    violations.push({
      code: "lockfile-only",
      message: `${lockfile.path} changes while no package.json does`,
    });
  }
  return violations;
}
