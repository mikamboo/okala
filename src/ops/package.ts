/**
 * The package people install: okala already built, with its production
 * dependencies inside. Installing it fetches nothing else and runs no script.
 */
import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { z } from "zod";
import type { Channel } from "./build.js";
import { copyPackage } from "./package-copy.js";
import { SetupError, realSystem } from "./system.js";

const manifestSchema = z.looseObject({ version: z.string(), dependencies: z.record(z.string(), z.string()) });
/** The keys of `package.json` that mean something outside the repository. */
const PUBLIC_KEYS = ["name", "version", "description", "license", "repository", "homepage", "type", "bin", "engines", "dependencies"];

export interface PackOptions {
  /** Where the okala it installs takes its upgrades: npm, or a new Docker image. None for a file. */
  readonly channel?: Channel;
}

/** Packs the okala built in `source` as `okala-<version>.tgz` in the folder `out`; resolves to its path. */
export async function packOkala(source: string, out: string, { channel }: PackOptions): Promise<string> {
  const staging = await mkdtemp(join(tmpdir(), "okala-pack-"));
  try {
    await copyPackage(source, staging);
    for (const name of ["LICENSE", "README.md", "CHANGELOG.md"]) await copyFile(join(source, name), join(staging, name));
    const manifest = manifestSchema.parse(JSON.parse(await readFile(join(source, "package.json"), "utf8")));
    const packed = {
      ...Object.fromEntries(PUBLIC_KEYS.flatMap((key) => (manifest[key] === undefined ? [] : [[key, manifest[key]]]))),
      bundleDependencies: Object.keys(manifest.dependencies),
      ...(channel === undefined ? {} : { okala: { channel } }),
    };
    await writeFile(join(staging, "package.json"), `${JSON.stringify(packed, null, 2)}\n`);
    const { code, stderr } = await realSystem.run("npm", ["pack", staging, "--ignore-scripts", "--pack-destination", resolve(out)], { PATH: process.env.PATH ?? "", HOME: process.env.HOME ?? "" });
    if (code !== 0) throw new SetupError(`npm pack failed: ${stderr.trim()}`);
    return join(resolve(out), `okala-${manifest.version}.tgz`);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
}
