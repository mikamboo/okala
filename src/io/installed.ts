/**
 * What the installed spine trusts (decision 023). An agent starts it through
 * sudo and chooses the arguments and the current folder, so neither may decide
 * anything: the repository comes from a root-owned registry, the config from
 * the base branch as GitHub serves it, the token from the spine's own home.
 */
import { mkdir, open, readFile, stat } from "node:fs/promises";
import { join } from "node:path";
import { z } from "zod";
import { DEFAULT_CONFIG_PATH } from "../config/load.js";
import { ConfigError, parseConfig, type OkalaConfig } from "../config/schema.js";
import { REGISTRY_PATH } from "./layout.js";
import { fetchRemote, git, isWellFormedToken, showFile, type RemoteAuth } from "./git.js";

export class InstallError extends Error {
  override readonly name = "InstallError";
}

/** The project is not prepared yet: there is no config on its base branch. */
export class ConfigMissing extends ConfigError {}

const slug = z.string().regex(/^[\w-][\w.-]*$/);
const registrySchema = z
  .object({
    repos: z.array(z.object({ owner: slug, repo: slug, base_branch: z.string().regex(/^[\w][\w./-]*$/).default("main") }).strict()).min(1),
  })
  .strict();

export interface RegisteredRepo {
  readonly owner: string;
  readonly repo: string;
  readonly baseBranch: string;
}

/** Parses the text of a registry; `path` is for messages. */
export function parseRegistry(text: string, path: string): RegisteredRepo[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new InstallError(`${path} is not valid JSON`);
  }
  const parsed = registrySchema.safeParse(data);
  if (!parsed.success) throw new InstallError(`invalid ${path}: ${z.prettifyError(parsed.error)}`);
  return parsed.data.repos.map((r) => ({ owner: r.owner, repo: r.repo, baseBranch: r.base_branch }));
}

/** Every registered repository, if only root could have written the list. */
export async function readRegistry(path: string = REGISTRY_PATH, trustedUid = 0): Promise<RegisteredRepo[]> {
  const info = await stat(path).catch(() => {
    throw new InstallError(`no repository registry at ${path}`);
  });
  if (info.uid !== trustedUid || (info.mode & 0o022) !== 0) {
    throw new InstallError(`${path} must belong to root and be writable by root only`);
  }
  return parseRegistry(await readFile(path, "utf8"), path);
}

/** Finds `name` (`owner/repo`) in the registry, or its only entry. */
export async function registeredRepo(name: string | undefined, path: string = REGISTRY_PATH, trustedUid = 0): Promise<RegisteredRepo> {
  const repos = await readRegistry(path, trustedUid);
  const names = repos.map((r) => `${r.owner}/${r.repo}`).join(", ");
  if (name === undefined) {
    const [only, ...others] = repos;
    if (only === undefined || others.length > 0) throw new InstallError(`choose a repository with --repo: ${names}`);
    return only;
  }
  const found = repos.find((r) => `${r.owner}/${r.repo}`.toLowerCase() === name.toLowerCase());
  if (found === undefined) throw new InstallError(`${name} is not registered in ${path} (${names})`);
  return found;
}

export function tokenPath(home: string, repo: RegisteredRepo): string {
  return join(home, ".config", "okala", "tokens", `${repo.owner}__${repo.repo}`);
}

/** Reads the repository's GitHub token; refuses a file other users can open. */
export async function readToken(home: string, repo: RegisteredRepo): Promise<string> {
  const path = tokenPath(home, repo);
  const handle = await open(path, "r").catch((error: unknown) => {
    throw new InstallError(`cannot read the GitHub token at ${path}: ${error instanceof Error ? error.message : String(error)}`);
  });
  try {
    if (((await handle.stat()).mode & 0o077) !== 0) throw new InstallError(`${path} is open to other users; run chmod 600 on it`);
    const token = (await handle.readFile("utf8")).trim();
    if (!isWellFormedToken(token)) throw new InstallError(`the GitHub token at ${path} is empty or malformed`);
    return token;
  } finally {
    await handle.close();
  }
}

/** Refreshes the spine's own clone and reads the config from the base branch. */
export async function trustedConfig(repoDir: string, baseBranch: string, auth: RemoteAuth): Promise<OkalaConfig> {
  await mkdir(repoDir, { recursive: true });
  await git(repoDir, ["init", "--quiet"]);
  await fetchRemote(repoDir, "origin", auth);
  const ref = `origin/${baseBranch}`;
  const text = await showFile(repoDir, ref, DEFAULT_CONFIG_PATH);
  if (text === null) throw new ConfigMissing(`no ${DEFAULT_CONFIG_PATH} on ${ref}`);
  const config = parseConfig(text);
  if (config.baseBranch !== baseBranch) {
    throw new ConfigError(`base_branch is ${config.baseBranch} in ${DEFAULT_CONFIG_PATH} but ${baseBranch} in the registry`);
  }
  return config;
}
