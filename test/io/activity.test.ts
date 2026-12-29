import { appendFile, mkdir, mkdtemp, readFile, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import type { ActivityEvent } from "../../src/core/activity.js";
import { followJournal, openJournal } from "../../src/io/activity.js";

const action = (target: string): ActivityEvent => ({ type: "action", at: "t", job: "issue-1", agent: "builder", tool: "Bash", target });
const started: ActivityEvent = { type: "run-started", at: "t", v: 1 };
let path: string;
let problems: string[];
const open = (maxBytes?: number) => openJournal(path, (problem) => problems.push(problem), maxBytes);
const events = async (): Promise<unknown[]> => (await readFile(path, "utf8")).trim().split("\n").map((line) => JSON.parse(line) as unknown);

beforeEach(async () => {
  path = join(await mkdtemp(join(tmpdir(), "okala-activity-")), "o/r/activity.jsonl");
  problems = [];
});

describe("openJournal", () => {
  it("writes one event per line, readable at once and by its owner only", async () => {
    const journal = open();
    journal.write(started);
    expect(await events()).toEqual([started]);
    journal.write(action("a\nb"));
    expect(await events()).toEqual([started, action("a\nb")]);
    expect((await stat(path)).mode & 0o777).toBe(0o600);
    journal.close();
    expect(problems).toEqual([]);
  });

  it("starts again with every run, without touching the file a reader has open", async () => {
    const first = open();
    first.write(started);
    const { ino } = await stat(path);
    first.close();
    const second = open();
    expect((await stat(path)).ino).not.toBe(ino);
    second.write(action("new"));
    expect(await events()).toEqual([action("new")]);
    second.close();
  });

  it("leaves actions out once it is full, and nothing else", async () => {
    const journal = open(300);
    for (let i = 0; i < 20; i++) journal.write(action("x"));
    const end: ActivityEvent = { type: "run-ended", at: "t", healthy: true, spentUsd: 0 };
    journal.write(end);
    journal.close();
    const all = await events();
    expect(all.length).toBeLessThan(6);
    expect(all.at(-1)).toEqual(end);
  });

  it("reports a problem once and never fails", async () => {
    await mkdir(join(path, ".."), { recursive: true });
    await writeFile(join(path, "../../blocked"), "");
    path = join(path, "../../blocked/activity.jsonl");
    const journal = open();
    journal.write(started);
    journal.close();
    expect(problems).toHaveLength(1);
    path = join(await mkdtemp(join(tmpdir(), "okala-activity-")), "activity.jsonl");
    const closed = open();
    closed.close();
    closed.close();
    closed.write(started);
    closed.write(started);
    expect(problems).toHaveLength(1);
  });
});

describe("followJournal", () => {
  it("gives whole lines as they come, and starts again with the next run", async () => {
    const path = join(await mkdtemp(join(tmpdir(), "okala-follow-")), "activity.jsonl");
    const follow = followJournal(path);
    expect(await follow()).toEqual({ replaced: false, lines: [] });
    const bytes = Buffer.from("one\ntwo é\n");
    await writeFile(path, bytes.subarray(0, 9));
    expect(await follow()).toEqual({ replaced: true, lines: ["one"] });
    expect(await follow()).toEqual({ replaced: false, lines: [] });
    await appendFile(path, bytes.subarray(9));
    expect(await follow()).toEqual({ replaced: false, lines: ["two é"] });
    openJournal(path, () => undefined).write({ at: "now", type: "run-ended", healthy: true, spentUsd: 0 });
    expect(await follow()).toMatchObject({ replaced: true, lines: [expect.stringContaining("run-ended")] });
  });
});
