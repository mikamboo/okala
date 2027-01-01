/** Which build of okala a folder holds: `dist/build.json`, written by `scripts/build-info.mjs`. */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";

/** Strict on purpose: the text is printed, and the folder may belong to someone else. */
const buildSchema = z.object({
  commit: z.string().regex(/^[0-9a-f]{40}$/),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  dirty: z.boolean(),
});
const manifestSchema = z.object({ version: z.string().regex(/^[\w.+-]+$/) });

const channelSchema = z.object({ okala: z.object({ channel: z.enum(["npm", "docker"]) }) });

export type Build = z.infer<typeof buildSchema>;
export type Channel = z.infer<typeof channelSchema>["okala"]["channel"];

function readJsonFile<T>(path: string, schema: z.ZodType<T>): T | null {
  try {
    return schema.safeParse(JSON.parse(readFileSync(path, "utf8"))).data ?? null;
  } catch {
    return null;
  }
}

/** `null` when the build does not say where it comes from. */
export const readBuild = (dir: string): Build | null => readJsonFile(join(dir, "dist/build.json"), buildSchema);

export const shortCommit = (commit: string): string => commit.slice(0, 7);

/** The version of the package in `dir`, with its commit when it is known; `null` when there is no package. */
export function versionOf(dir: string): string | null {
  const manifest = readJsonFile(join(dir, "package.json"), manifestSchema);
  if (manifest === null) return null;
  const build = readBuild(dir);
  return build === null ? manifest.version : `${manifest.version} (${shortCommit(build.commit)}, ${build.date}${build.dirty ? ", with local changes" : ""})`;
}

/** Where the okala in `dir` takes its upgrades; `null` for a clone or a file. */
export const channelOf = (dir: string): Channel | null => readJsonFile(join(dir, "package.json"), channelSchema)?.okala.channel ?? null;

/** The number of the okala in `dir`, without its commit: what a job records, and what a person installs. */
export const numberOf = (dir: string): string | undefined => readJsonFile(join(dir, "package.json"), manifestSchema)?.version;

export const runningVersion = (): string | undefined => numberOf(fileURLToPath(new URL("../..", import.meta.url)));
