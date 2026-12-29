/** Copies okala and its production dependencies, without a package manager, whatever layout installed them. */
import { chmod, chown, cp, lstat, mkdir, readFile, readdir, realpath } from "node:fs/promises";
import { userInfo } from "node:os";
import { basename, dirname, join } from "node:path";
import { SetupError } from "./system.js";

interface Manifest {
  readonly dependencies?: Readonly<Record<string, string>>;
  readonly peerDependencies?: Readonly<Record<string, string>>;
  readonly optionalDependencies?: Readonly<Record<string, string>>;
  readonly peerDependenciesMeta?: Readonly<Record<string, { readonly optional?: boolean }>>;
}

async function manifestOf(dir: string): Promise<Manifest> {
  return JSON.parse(await readFile(join(dir, "package.json"), "utf8")) as Manifest;
}

/** Finds a dependency as Node does: `node_modules` of the folder, then of each parent. */
async function resolveFrom(dir: string, name: string): Promise<string | null> {
  for (let current = dir; ; current = dirname(current)) {
    if (basename(current) !== "node_modules") {
      try {
        return await realpath(join(current, "node_modules", name));
      } catch {
        // Keep walking up.
      }
    }
    if (dirname(current) === current) return null;
  }
}

async function copyDependencies(from: string, to: string, visible: ReadonlyMap<string, string>): Promise<void> {
  const manifest = await manifestOf(from);
  const optional = new Set([
    ...Object.keys(manifest.optionalDependencies ?? {}),
    ...Object.entries(manifest.peerDependenciesMeta ?? {}).filter(([, meta]) => meta.optional === true).map(([name]) => name),
  ]);
  const names = new Set([...Object.keys(manifest.dependencies ?? {}), ...Object.keys(manifest.peerDependencies ?? {}), ...optional]);
  const here = new Map(visible);
  const added: [string, string][] = [];
  for (const name of names) {
    const source = await resolveFrom(from, name);
    if (source === null) {
      if (optional.has(name)) continue;
      throw new SetupError(`${name}, needed by ${from}, is not installed; run pnpm install`);
    }
    if (here.get(name) === source) continue;
    here.set(name, source);
    added.push([name, source]);
  }
  for (const [name, source] of added) {
    const target = join(to, "node_modules", name);
    await mkdir(dirname(target), { recursive: true });
    await cp(source, target, { recursive: true, dereference: true, filter: (path) => path === source || basename(path) !== "node_modules" });
    await copyDependencies(source, target, here);
  }
}

/**
 * Everything belongs to the caller (root), who alone may write. Node's `cp`
 * keeps the owner of the source, the user who built okala. A folder opens to
 * others only once its content is safe.
 */
async function takeOver(path: string, uid: number, gid: number): Promise<void> {
  const info = await lstat(path);
  if (info.isSymbolicLink()) throw new SetupError(`unexpected link in the installed copy: ${path}`);
  if (info.isDirectory()) for (const name of await readdir(path)) await takeOver(join(path, name), uid, gid);
  await chown(path, uid, gid);
  await chmod(path, info.isDirectory() ? 0o755 : 0o644);
}

export async function copyPackage(source: string, target: string): Promise<void> {
  await mkdir(target, { recursive: true, mode: 0o700 });
  await cp(join(source, "package.json"), join(target, "package.json"));
  await cp(join(source, "dist"), join(target, "dist"), { recursive: true, dereference: true }).catch(() => {
    throw new SetupError(`${join(source, "dist")} is missing; run pnpm build first`);
  });
  for (const dir of ["agents", "web"]) await cp(join(source, dir), join(target, dir), { recursive: true, dereference: true });
  await copyDependencies(await realpath(source), target, new Map());
  const { uid, gid } = userInfo();
  await takeOver(target, uid, gid);
}
