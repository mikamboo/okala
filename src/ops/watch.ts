/**
 * `okala watch`, in the `okala-agent` account: follows what `okala run` leaves
 * behind and tells the state each time it changes. It only reads, takes no
 * lock, and asks the spine for the jobs once, when it opens.
 */
import { constants } from "node:fs";
import { open, readdir } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { z } from "zod";
import { boardSchema } from "../core/board.js";
import { EMPTY_LOG, WATCH_VERSION, addEvent, fileRequestSchema, offers, parseEvent, pastSessionSchema, watchState, type ActivityLog, type FileAnswer, type PastSession, type WatchInput, type WatchState } from "../core/watch.js";
import { followJournal } from "../io/activity.js";
import type { RegisteredRepo } from "../io/installed.js";
import { isLocked, jobStore } from "../io/job-store.js";
import { MIXED_VERSIONS } from "../io/layout.js";
import { activityPath, readJson, sessionsDir, stallsPath, stallsSchema } from "./run.js";
import { SetupError, type RunResult } from "./system.js";

export interface WatchDeps {
  /** Home of `okala-agent`. */
  readonly home: string;
  readonly repo: RegisteredRepo;
  readonly now: () => number;
  /** Calls the spine (`okala-job`). */
  readonly job: (args: readonly string[]) => Promise<RunResult>;
  /** Hands over a state; the next one waits until it is taken. */
  readonly emit: (state: WatchState) => Promise<void>;
}

/** Two looks per second: an action shows at once, and an idle view costs nothing. */
const LOOK_EVERY_MS = 500;

const workSchema = z.object({ board: boardSchema });

async function readBoard(deps: WatchDeps): Promise<WatchInput["read"]> {
  const at = new Date(deps.now()).toISOString();
  const { code, stdout, stderr } = await deps.job(["work"]);
  if (code !== 0) throw new SetupError(stderr.trim() || `okala-job work failed (exit ${String(code)})`);
  let data: unknown;
  try {
    data = JSON.parse(stdout);
  } catch {
    data = undefined;
  }
  const work = workSchema.safeParse(data).data;
  if (work === undefined) throw new SetupError(MIXED_VERSIONS);
  return { at, board: work.board };
}

async function readSessions(deps: WatchDeps): Promise<PastSession[]> {
  const dir = sessionsDir(deps.home, deps.repo);
  const names = (await readdir(dir).catch(() => [])).filter((name) => name.endsWith(".json"));
  return (await Promise.all(names.map((name) => readJson(join(dir, name), pastSessionSchema)))).filter((session) => session !== undefined);
}

/** Tells the state now, then each change until `signal` stops it; `once` stops after the first. */
export async function watchRepo(deps: WatchDeps, options: { readonly once: boolean; readonly signal: AbortSignal }): Promise<void> {
  const { owner, repo } = deps.repo;
  const { runLock } = jobStore({ home: deps.home, owner, repo });
  const follow = followJournal(activityPath(deps.home, deps.repo));
  const seen: { log: ActivityLog; read?: WatchInput["read"] } = { log: EMPTY_LOG };
  let sessions: PastSession[] | undefined;
  let notice: string | null = null;
  let told = "";

  const look = async (): Promise<boolean> => {
    // The lock first: a run that ends in between has written its last line by then.
    let running = await isLocked(runLock);
    const { replaced, lines } = await follow();
    if (replaced) seen.log = EMPTY_LOG;
    // Agents that ended in earlier runs are only in the session files.
    if (replaced || sessions === undefined) sessions = await readSessions(deps);
    for (const line of lines) {
      const event = parseEvent(line);
      if (event !== undefined) seen.log = addEvent(seen.log, event);
    }
    // Kept from one run to the next, until the next one has read the jobs.
    if (seen.log.read !== null && (seen.read === undefined || seen.log.read.at > seen.read.at)) seen.read = seen.log.read;
    // A run that started in between took the lock before its first line.
    if (!running && seen.log.startedAt !== null && seen.log.ended === null) running = await isLocked(runLock);
    return running;
  };
  const tell = async (running: boolean): Promise<void> => {
    if (seen.read === undefined) return;
    const stalls = Object.fromEntries(Object.entries((await readJson(stallsPath(deps), stallsSchema)) ?? {}).map(([key, { until }]) => [key, until]));
    const state = watchState({ repo: `${owner}/${repo}`, read: seen.read, log: seen.log, running, sessions: sessions ?? [], stalls, notice });
    const text = JSON.stringify(state);
    if (text === told) return;
    told = text;
    await deps.emit(state);
  };

  let running = await look();
  // A run in progress has just read GitHub, and tells what it finds.
  if (!running || seen.read === undefined) {
    if (!options.once) await tell(running);
    try {
      const opened = await readBoard(deps);
      running = await look();
      if (seen.read === undefined || opened.at > seen.read.at) seen.read = opened;
    } catch (error) {
      if (seen.read === undefined || !(error instanceof SetupError)) throw error;
      notice = `the jobs could not be read again: ${error.message}`;
    }
  }
  await tell(running);
  if (options.once) return;
  while (!options.signal.aborted) {
    await tell(await look());
    await sleep(LOOK_EVERY_MS, undefined, { signal: options.signal }).catch(() => undefined);
  }
}

/** The spine refuses larger ones too. */
const MAX_FILE_BYTES = 1024 * 1024;

/**
 * Answers one line of the view: the text of a file the state offers. An agent
 * could have put anything at that path, so only a regular file is read, and
 * never through a link. `undefined` for a line that asks for nothing okala offers.
 */
export async function openFile(deps: Pick<WatchDeps, "home" | "repo">, state: WatchState, line: string): Promise<FileAnswer | undefined> {
  let data: unknown;
  try {
    data = JSON.parse(line);
  } catch {
    return undefined;
  }
  const request = fileRequestSchema.safeParse(data).data;
  if (request === undefined || !offers(state, request)) return undefined;
  const { job, path } = request;
  const { owner, repo } = deps.repo;
  const answer = (text: string | null): FileAnswer => ({ v: WATCH_VERSION, file: { job, path, text } });
  try {
    // Without O_NONBLOCK, opening a pipe would wait for ever.
    const handle = await open(join(jobStore({ home: deps.home, owner, repo }).jobDir(job), path), constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
    try {
      const info = await handle.stat();
      return answer(info.isFile() && info.size <= MAX_FILE_BYTES ? await handle.readFile("utf8") : null);
    } finally {
      await handle.close();
    }
  } catch {
    return answer(null);
  }
}
