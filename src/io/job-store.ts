/**
 * Local job store: `~/.okala/<owner>/<repo>/jobs/<id>/`.
 *
 * Every write is atomic (temporary file in the same folder, then `rename`),
 * so a crash or a concurrent reader never sees half a file. Locks are
 * exclusive files holding the owner's pid and start time; a lock whose owner is
 * dead is taken over, even if its pid was given to another process since; a lock whose owner cannot be read is never stolen.
 */
import { randomBytes } from "node:crypto";
import { access, mkdir, open, readFile, readdir, rename, rm, unlink } from "node:fs/promises";
import { dirname, isAbsolute, join, normalize, sep } from "node:path";
import { z } from "zod";
import type { Job } from "../core/state.js";
import { KINDS, PAUSE_CAUSES, STAGES } from "../core/types.js";

export class StoreError extends Error {
  override readonly name = "StoreError";
}

/** No such job: a wrong id, not a damaged store. */
export class UnknownJob extends StoreError {
  constructor(id: string) {
    super(`no job ${id}`);
  }
}

export class LockHeld extends Error {
  override readonly name = "LockHeld";
}

const JOB_ID = /^[a-z0-9][a-z0-9-]*$/;

/**
 * Format of `job.json`. It grows with any change of the fields below: an okala
 * that rewrote a job without a field it does not know would lose it. A new
 * okala reads its own format and the one of the previous minor version.
 */
export const JOB_FORMAT = 1;

/** Read first, whatever the rest looks like. A job without them is older than formats: format 1. */
const headerSchema = z.object({
  format: z.number().int().min(1).default(1),
  /** The okala that wrote the job last. */
  okala: z.string().regex(/^[\w.+-]+$/).optional().catch(undefined),
});

const transitionSchema = z.strictObject({
  from: z.enum(STAGES),
  to: z.enum(STAGES),
  at: z.string(),
  reason: z.string().optional(),
});

const jobSchema = z.strictObject({
  id: z.string().regex(JOB_ID),
  issue: z.number().int().positive(),
  kind: z.enum(KINDS),
  stage: z.enum(STAGES),
  round: z.number().int().min(0),
  routing: z
    .strictObject({
      risk: z.enum(["low", "medium", "high"]),
      g1: z.enum(["auto", "human"]),
      design: z.enum(["skip", "auto", "human"]),
      reviewers: z.record(z.string(), z.string()),
    })
    .optional(),
  approvals: z.strictObject({ g1: z.literal(true).optional(), g2: z.literal(true).optional() }),
  pendingGate: z.enum(["g1", "g2", "g3"]).nullable(),
  pause: z.strictObject({ at: z.enum(STAGES), cause: z.enum(PAUSE_CAUSES), file: z.string().optional() }).optional(),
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

/**
 * Boot and start time of a process, which no other process with the same pid
 * shares; `null` where the system does not tell (macOS).
 */
async function birthOf(pid: number): Promise<string | null> {
  try {
    const boot = (await readFile("/proc/sys/kernel/random/boot_id", "utf8")).trim();
    const stat = await readFile(`/proc/${String(pid)}/stat`, "utf8");
    // Field 22; the name, field 2, may contain spaces and parentheses.
    const start = stat.slice(stat.lastIndexOf(")") + 2).split(" ")[19];
    return start === undefined ? null : `${boot}:${start}`;
  } catch {
    return null;
  }
}

async function createLockFile(path: string, pid: number): Promise<boolean> {
  try {
    const handle = await open(path, "wx", 0o600);
    try {
      await handle.writeFile(`${String(pid)}\n${(await birthOf(pid)) ?? ""}\n`, "utf8");
    } finally {
      await handle.close();
    }
    return true;
  } catch (error) {
    if (isErrno(error, "EEXIST")) return false;
    throw error;
  }
}

/** Who holds the lock at `path`; `null` when nobody does any more. */
async function holderOf(path: string, isAlive: (pid: number) => boolean): Promise<string | null> {
  const [owner = "", birth = ""] = (await readFile(path, "utf8").catch(() => "")).split("\n");
  if (!/^\d+$/.test(owner)) return "an unknown owner";
  const pid = Number(owner);
  if (!isAlive(pid)) return null;
  const current = birth === "" ? null : await birthOf(pid);
  return current !== null && current !== birth ? null : `pid ${owner}`;
}

/** Whether a live process holds the lock at `path`, without taking it. */
export async function isLocked(path: string): Promise<boolean> {
  try {
    await access(path);
  } catch {
    return false;
  }
  return (await holderOf(path, processIsAlive)) !== null;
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
    const holder = await holderOf(path, isAlive);
    if (holder !== null) throw new LockHeld(`${path} is held by ${holder}`);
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

export interface JobList {
  readonly jobs: readonly Job[];
  /** Why each job that cannot be read was left out. */
  readonly unreadable: readonly { readonly id: string; readonly reason: string }[];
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
  /** Every job; one that cannot be read does not hide the others. */
  list(): Promise<JobList>;
  /** Writes a file inside the job folder, atomically. */
  writeFile(id: string, relativePath: string, content: string): Promise<void>;
  /** Reads a file inside the job folder; `null` if it does not exist. */
  readFile(id: string, relativePath: string): Promise<string | null>;
  /** Renames a file inside the job folder; no-op if it does not exist. */
  moveFile(id: string, from: string, to: string): Promise<void>;
  /** Runs `fn` while holding the job's lock; fails fast if it is held. */
  withLock<T>(id: string, fn: () => Promise<T>): Promise<T>;
  /** Where the lock of one `okala run` is. */
  readonly runLock: string;
  /** Locks the whole repository for one `okala run` (`okala.pid`). */
  acquireRunLock(): Promise<() => Promise<void>>;
}

/** `version` is the running okala's, written in each job for the one that reads it next. */
export function jobStore(options: { home: string; owner: string; repo: string; version?: string | undefined }): JobStore {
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
  const serialize = (job: Job): string => `${JSON.stringify({ format: JOB_FORMAT, okala: options.version, ...job }, null, 2)}\n`;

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
      if (isErrno(error, "ENOENT")) throw new UnknownJob(id);
      throw error;
    }
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      throw new StoreError(`corrupt job ${id}: invalid JSON`);
    }
    const header = headerSchema.safeParse(data);
    if (!header.success) throw new StoreError(`corrupt job ${id}: job.json does not match the job schema`);
    const { format, okala } = header.data;
    if (format > JOB_FORMAT) {
      throw new StoreError(`job ${id} was written by a newer okala (format ${String(format)}, this one reads ${String(JOB_FORMAT)}); install ${okala === undefined ? "the newer version" : `okala ${okala} or later`} to go on`);
    }
    const fields = Object.entries(data as Record<string, unknown>).filter(([name]) => !(name in headerSchema.shape));
    const parsed = jobSchema.safeParse(Object.fromEntries(fields));
    if (!parsed.success || parsed.data.id !== id) {
      throw new StoreError(`corrupt job ${id}: job.json does not match the job schema`);
    }
    return parsed.data as Job;
  };

  return {
    root,
    runLock: join(root, "okala.pid"),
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
      if (!(await exists(job.id))) throw new UnknownJob(job.id);
      await writeAtomic(jobFile(job.id), serialize(job));
    },

    async list() {
      let ids: string[];
      try {
        ids = await readdir(jobsRoot);
      } catch (error) {
        if (isErrno(error, "ENOENT")) return { jobs: [], unreadable: [] };
        throw error;
      }
      const jobs: Job[] = [];
      const unreadable: { id: string; reason: string }[] = [];
      for (const id of ids.filter((name) => JOB_ID.test(name)).sort()) {
        try {
          jobs.push(await read(id));
        } catch (error) {
          // A disk or permission error is not about one job.
          if (!(error instanceof StoreError)) throw error;
          unreadable.push({ id, reason: error.message });
        }
      }
      return { jobs, unreadable };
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
      // The lock lives in the job folder: taking it for a wrong id would leave a folder without a job.
      if (!(await exists(id))) throw new UnknownJob(id);
      const release = await acquireLock(join(jobDir(id), "job.lock"));
      try {
        return await fn();
      } finally {
        await release();
      }
    },

    acquireRunLock() {
      return acquireLock(this.runLock);
    },
  };
}
