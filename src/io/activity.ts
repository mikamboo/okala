/**
 * Writes and follows `activity.jsonl`, the journal of the last `okala run`.
 *
 * Whoever reads it is a convenience and the run is not: a journal that cannot
 * be written is reported once, and the run goes on without it. Writes are
 * synchronous: they are small, and events stay in order.
 */
import { randomBytes } from "node:crypto";
import { appendFileSync, closeSync, mkdirSync, openSync, renameSync, rmSync } from "node:fs";
import { open, stat } from "node:fs/promises";
import { dirname, join } from "node:path";
import type { ActivityEvent } from "../core/activity.js";

const MAX_BYTES = 10 * 1024 * 1024;

export interface Journal {
  write(event: ActivityEvent): void;
  close(): void;
}

/** Replaces the journal at `path` with an empty one, by a rename: a reader keeps the old file until it opens the new one. */
function replace(path: string): number {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = join(dirname(path), `.${randomBytes(6).toString("hex")}.tmp`);
  const file = openSync(tmp, "wx", 0o600);
  try {
    renameSync(tmp, path);
    return file;
  } catch (error) {
    closeSync(file);
    rmSync(tmp, { force: true });
    throw error;
  }
}

export function openJournal(path: string, onProblem: (problem: string) => void, maxBytes = MAX_BYTES): Journal {
  let file: number | undefined;
  let size = 0;
  const attempt = (action: () => void): void => {
    try {
      action();
    } catch (error) {
      file = undefined;
      onProblem(error instanceof Error ? error.message : String(error));
    }
  };
  attempt(() => { file = replace(path); });
  return {
    write(event) {
      const open = file;
      // Actions are the only events without a natural limit.
      if (open === undefined || (event.type === "action" && size >= maxBytes)) return;
      const line = `${JSON.stringify(event)}\n`;
      attempt(() => { appendFileSync(open, line); });
      size += Buffer.byteLength(line);
    },
    close() {
      const open = file;
      file = undefined;
      if (open !== undefined) attempt(() => { closeSync(open); });
    },
  };
}

/** What the journal gained since the last look. `replaced`: another run started, these lines are its first. */
export interface NewLines {
  readonly replaced: boolean;
  readonly lines: readonly string[];
}

/** Follows the journal at `path`; a file that is missing or cannot be read has no lines yet. */
export function followJournal(path: string): () => Promise<NewLines> {
  let seen = "";
  let offset = 0;
  let rest = Buffer.alloc(0);
  return async () => {
    const nothing: NewLines = { replaced: false, lines: [] };
    const now = await stat(path).catch(() => null);
    // Most looks end here: nothing was written since the last one.
    if (now === null || (seen === fileId(now) && now.size === offset)) return nothing;
    const file = await open(path, "r").catch(() => null);
    if (file === null) return nothing;
    try {
      const info = await file.stat();
      const replaced = seen !== fileId(info) || info.size < offset;
      if (replaced) {
        seen = fileId(info);
        offset = 0;
        rest = Buffer.alloc(0);
      }
      const added = Buffer.alloc(info.size - offset);
      const { bytesRead } = await file.read(added, 0, added.length, offset);
      offset += bytesRead;
      const text = Buffer.concat([rest, added.subarray(0, bytesRead)]);
      // The last line can still be growing, even in the middle of a character.
      const end = text.lastIndexOf("\n") + 1;
      rest = text.subarray(end);
      return { replaced, lines: text.subarray(0, end).toString("utf8").split("\n").filter((line) => line !== "") };
    } finally {
      await file.close();
    }
  };
}

/** A new file can get the number of a deleted one, but not its birth. */
const fileId = ({ ino, birthtimeMs }: { readonly ino: number; readonly birthtimeMs: number }): string => `${String(ino)}:${String(birthtimeMs)}`;
