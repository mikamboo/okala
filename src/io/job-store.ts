/**
 * Local job store: `~/.okala/<owner>/<repo>/jobs/<id>/`.
 *
 * Every write is atomic (temporary file in the same folder, then `rename`),
 * so a crash or a concurrent reader never sees half a file. Locks are
 * exclusive files holding the owner's pid; a lock whose pid is dead is taken
 * over, a lock whose owner cannot be read is never stolen.
 */
import { randomBytes } from "node:crypto";
import { mkdir, open, readFile, readdir, rename, rm, unlink } from "node:fs/promises";
import { dirname, isAbsolute, join, normalize, sep } from "node:path";
import { z } from "zod";
import type { Job } from "../core/state.js";
import { KINDS, PAUSE_CAUSES, STAGES } from "../core/types.js";

export class StoreError extends Error {
  override readonly name = "StoreError";
}

export class LockHeld extends Error {
  override readonly name = "LockHeld";
}

const JOB_ID = /^[a-z0-9][a-z0-9-]*$/;

const transitionSchema = z.object({
  from: z.enum(STAGES),
  to: z.enum(STAGES),
  at: z.string(),
  reason: z.string().optional(),
});

const jobSchema = z.object({
  id: z.string().regex(JOB_ID),
  issue: z.number().int().positive(),
  kind: z.enum(KINDS),
  stage: z.enum(STAGES),
  round: z.number().int().min(0),
  routing: z
    .object({
      risk: z.enum(["low", "medium", "high"]),
      g1: z.enum(["auto", "human"]),
      design: z.enum(["skip", "auto", "human"]),
      reviewers: z.record(z.string(), z.string()),
    })
    .optional(),
  approvals: z.object({ g1: z.literal(true).optional(), g2: z.literal(true).optional() }),
  pendingGate: z.enum(["g1", "g2", "g3"]).nullable(),
  pause: z.object({ at: z.enum(STAGES), cause: z.enum(PAUSE_CAUSES), file: z.string().optional() }).optional(),
  gatedSha: z.string().regex(/^[0-9a-f]{40}$/).optional(),
  costUsd: z.number().min(0),
  createdAt: z.string(),
  updatedAt: z.string(),
  history: z.array(transitionSchema),
});

function isErrno(error: unknown, code: string): boolean {
  return error instanceof Error && (error as NodeJS.ErrnoException).code === code;
}

/** Writes `data` to `path` atomically, creating parent folders. */
export async function writeAtomic(path: string, data: string): Promise<void> {
  const dir = dirname(path);
  await mkdir(dir, { recursive: true });
  const tmp = join(dir, `.${randomBytes(6).toString("hex")}.tmp`);
  try {
    const handle = await open(tmp, "wx", 0o600);
    try {
      await handle.writeFile(data, "utf8");
      await handle.sync();
    } finally {
      await handle.close();
    }
    await rename(tmp, path);
  } catch (error) {
    await rm(tmp, { force: true });
    throw error;
  }
}

export interface LockOptions {
  readonly pid?: number;
  /** Whether a process is alive; injectable for tests. */
  readonly isAlive?: (pid: number) => boolean;
}

function processIsAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    // EPERM: the process exists but belongs to someone else.
    return !isErrno(error, "ESRCH");
  }
}

async function createLockFile(path: string, pid: number): Promise<boolean> {
  try {
    const handle = await open(path, "wx", 0o600);
    try {
      await handle.writeFile(`${String(pid)}\n`, "utf8");
    } finally {
      await handle.close();
    }
    return true;
  } catch (error) {
    if (isErrno(error, "EEXIST")) return false;
    throw error;
  }
}

/**
 * Takes an exclusive lock at `path` without waiting.
 * Resolves to the release function; rejects with `LockHeld` if a live
 * process (or an unidentifiable owner) holds it.
 */
export async function acquireLock(path: string, options: LockOptions = {}): Promise<() => Promise<void>> {
  const pid = options.pid ?? process.pid;
  const isAlive = options.isAlive ?? processIsAlive;
  await mkdir(dirname(path), { recursive: true });

  if (!(await createLockFile(path, pid))) {
    const owner = (await readFile(path, "utf8").catch(() => "")).trim();
    const ownerPid = /^\d+$/.test(owner) ? Number(owner) : undefined;
    if (ownerPid === undefined || isAlive(ownerPid)) {
      const who = ownerPid === undefined ? "an unknown owner" : `pid ${String(ownerPid)}`;
      throw new LockHeld(`${path} is held by ${who}`);
    }
    await unlink(path).catch((error: unknown) => {
      if (!isErrno(error, "ENOENT")) throw error;
    });
    if (!(await createLockFile(path, pid))) {
      throw new LockHeld(`${path} was taken by another process`);
    }
  }

  return async () => {
    await rm(path, { force: true });
  };
}

export interface JobStore {
  /** `~/.okala/<owner>/<repo>` */
  readonly root: string;
  jobDir(id: string): string;
  create(job: Job): Promise<void>;
  /** Deletes a job folder and everything in it; no-op if it is already gone. */
  remove(id: string): Promise<void>;
  read(id: string): Promise<Job>;
  write(job: Job): Promise<void>;
  list(): Promise<Job[]>;
  /** Writes a file inside the job folder, atomically. */
  writeFile(id: string, relativePath: string, content: string): Promise<void>;
  /** Reads a file inside the job folder; `null` if it does not exist. */
  readFile(id: string, relativePath: string): Promise<string | null>;
  /** Renames a file inside the job folder; no-op if it does not exist. */
  moveFile(id: string, from: string, to: string): Promise<void>;
  /** Runs `fn` while holding the job's lock; fails fast if it is held. */
  withLock<T>(id: string, fn: () => Promise<T>): Promise<T>;
  /** Locks the whole repository for one `okala run` (`okala.pid`). */
  acquireRunLock(): Promise<() => Promise<void>>;
}

export function jobStore(options: { home: string; owner: string; repo: string }): JobStore {
  const root = join(options.home, ".okala", options.owner, options.repo);
  const jobsRoot = join(root, "jobs");

  const jobDir = (id: string): string => {
    if (!JOB_ID.test(id)) throw new StoreError(`invalid job id ${JSON.stringify(id)}`);
    return join(jobsRoot, id);
  };
  const jobFile = (id: string): string => join(jobDir(id), "job.json");
  const inJob = (id: string, relativePath: string): string => {
    const normalized = normalize(relativePath);
    if (isAbsolute(normalized) || normalized === ".." || normalized.startsWith(`..${sep}`)) {
      throw new StoreError(`path ${relativePath} escapes the job folder`);
    }
    return join(jobDir(id), normalized);
  };
  const serialize = (job: Job): string => `${JSON.stringify(job, null, 2)}\n`;

  const exists = async (id: string): Promise<boolean> => {
    try {
      await readFile(jobFile(id));
      return true;
    } catch (error) {
      if (isErrno(error, "ENOENT")) return false;
      throw error;
    }
  };

  const read = async (id: string): Promise<Job> => {
    let text: string;
    try {
      text = await readFile(jobFile(id), "utf8");
    } catch (error) {
      if (isErrno(error, "ENOENT")) throw new StoreError(`no job ${id}`);
      throw error;
    }
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      throw new StoreError(`corrupt job ${id}: invalid JSON`);
    }
    const parsed = jobSchema.safeParse(data);
    if (!parsed.success || parsed.data.id !== id) {
      throw new StoreError(`corrupt job ${id}: job.json does not match the job schema`);
    }
    return parsed.data as Job;
  };

  return {
    root,
    jobDir,
    read,

    async create(job) {
      const dir = jobDir(job.id);
      await mkdir(jobsRoot, { recursive: true });
      try {
        await mkdir(dir);
      } catch (error) {
        if (isErrno(error, "EEXIST")) throw new StoreError(`job ${job.id} already exists`);
        throw error;
      }
      await writeAtomic(jobFile(job.id), serialize(job));
    },

    async remove(id) {
      await rm(jobDir(id), { recursive: true, force: true });
    },

    async write(job) {
      if (!(await exists(job.id))) throw new StoreError(`no job ${job.id}`);
      await writeAtomic(jobFile(job.id), serialize(job));
    },

    async list() {
      let ids: string[];
      try {
        ids = await readdir(jobsRoot);
      } catch (error) {
        if (isErrno(error, "ENOENT")) return [];
        throw error;
      }
      const jobs = await Promise.all(ids.filter((id) => JOB_ID.test(id)).sort().map(read));
      return jobs;
    },

    async writeFile(id, relativePath, content) {
      await writeAtomic(inJob(id, relativePath), content);
    },

    async readFile(id, relativePath) {
      try {
        return await readFile(inJob(id, relativePath), "utf8");
      } catch (error) {
        if (isErrno(error, "ENOENT")) return null;
        throw error;
      }
    },

    async moveFile(id, from, to) {
      const target = inJob(id, to);
      await mkdir(dirname(target), { recursive: true });
      await rename(inJob(id, from), target).catch((error: unknown) => {
        if (!isErrno(error, "ENOENT")) throw error;
      });
    },

    async withLock(id, fn) {
      const release = await acquireLock(join(jobDir(id), "job.lock"));
      try {
        return await fn();
      } finally {
        await release();
      }
    },

    acquireRunLock() {
      return acquireLock(join(root, "okala.pid"));
    },
  };
}
