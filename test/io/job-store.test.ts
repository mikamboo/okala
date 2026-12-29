import { mkdtemp, readFile, readdir, writeFile, mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { newJob } from "../../src/core/state.js";
import {
  LockHeld,
  StoreError,
  JOB_FORMAT,
  acquireLock,
  isLocked,
  jobStore,
  writeAtomic,
  type JobStore,
} from "../../src/io/job-store.js";

const NOW = "2026-12-08T10:00:00.000Z";

let home: string;
let store: JobStore;

beforeEach(async () => {
  home = await mkdtemp(join(tmpdir(), "okala-store-"));
  store = jobStore({ home, owner: "mikamboo", repo: "okala-sandbox" });
});

describe("writeAtomic", () => {
  it("writes the full content and leaves no temporary file", async () => {
    const path = join(home, "a", "b.json");
    await writeAtomic(path, '{"ok":true}\n');
    expect(await readFile(path, "utf8")).toBe('{"ok":true}\n');
    expect(await readdir(join(home, "a"))).toEqual(["b.json"]);
  });

  it("never exposes a partial file to concurrent writers", async () => {
    const path = join(home, "c.json");
    const payloads = Array.from({ length: 25 }, (_, i) => JSON.stringify({ i, pad: "x".repeat(5000) }));
    await Promise.all(payloads.map((p) => writeAtomic(path, p)));
    const final = JSON.parse(await readFile(path, "utf8")) as { i: number };
    expect(payloads).toContain(JSON.stringify(final));
    expect(await readdir(home)).toEqual(["c.json"]);
  });
});

const jsonOf = async (id: string): Promise<unknown> => JSON.parse(await readFile(join(store.jobDir(id), "job.json"), "utf8"));

describe("jobStore", () => {
  it("lays jobs out under ~/.okala/<owner>/<repo>/jobs/<id>", () => {
    expect(store.root).toBe(join(home, ".okala", "mikamboo", "okala-sandbox"));
    expect(store.jobDir("issue-12")).toBe(join(store.root, "jobs", "issue-12"));
  });

  it("creates, reads, updates and lists jobs", async () => {
    const job = newJob({ id: "issue-12", issue: 12, kind: "chore", now: NOW });
    await store.create(job);
    expect(await store.read("issue-12")).toEqual(job);

    const moved = { ...job, stage: "build" as const, round: 1 };
    await store.write(moved);
    expect(await store.read("issue-12")).toEqual(moved);

    await store.create(newJob({ id: "issue-3", issue: 3, kind: "bug", now: NOW }));
    expect((await store.list()).jobs.map((j) => j.id)).toEqual(["issue-12", "issue-3"]);
  });

  it("keeps a job's pause and gated commit across a write and a read", async () => {
    const job = {
      ...newJob({ id: "issue-1", issue: 1, kind: "chore", now: NOW }),
      stage: "needs-human" as const,
      pause: { at: "review" as const, cause: "invalid-output" as const, file: "round-1/review-code.md" },
      gatedSha: "1111111111111111111111111111111111111111",
    };
    await store.create(job);
    expect(await store.read("issue-1")).toEqual(job);
  });

  it("rejects an unknown pause cause", async () => {
    await store.create(newJob({ id: "issue-2", issue: 2, kind: "chore", now: NOW }));
    const path = join(store.jobDir("issue-2"), "job.json");
    const data = JSON.parse(await readFile(path, "utf8")) as Record<string, unknown>;
    await writeFile(path, JSON.stringify({ ...data, pause: { at: "review", cause: "typo" } }));
    await expect(store.read("issue-2")).rejects.toThrow(StoreError);
  });

  it("lists nothing before the first job", async () => {
    expect(await store.list()).toEqual({ jobs: [], unreadable: [] });
  });

  it("refuses to create a job twice", async () => {
    const job = newJob({ id: "issue-1", issue: 1, kind: "docs", now: NOW });
    await store.create(job);
    await expect(store.create(job)).rejects.toThrow(StoreError);
  });

  it("removes a job folder, and ignores a job that is already gone", async () => {
    await store.create(newJob({ id: "issue-1", issue: 1, kind: "docs", now: NOW }));
    await store.writeFile("issue-1", "round-1/build.md", "x");
    await store.remove("issue-1");
    expect(await store.list()).toEqual({ jobs: [], unreadable: [] });
    await expect(store.remove("issue-1")).resolves.toBeUndefined();
    await expect(store.remove("../escape")).rejects.toThrow();
  });

  it("refuses to update a job that does not exist", async () => {
    await expect(store.write(newJob({ id: "issue-9", issue: 9, kind: "docs", now: NOW }))).rejects.toThrow(
      /no job issue-9/,
    );
  });

  it("explains a missing job", async () => {
    await expect(store.read("issue-404")).rejects.toThrow(/no job issue-404/);
  });

  it("rejects a corrupt job.json instead of returning garbage", async () => {
    await mkdir(store.jobDir("issue-5"), { recursive: true });
    await writeFile(join(store.jobDir("issue-5"), "job.json"), '{"id":"issue-5"}');
    await expect(store.read("issue-5")).rejects.toThrow(/corrupt job issue-5/);
    await writeFile(join(store.jobDir("issue-5"), "job.json"), "{not json");
    await expect(store.read("issue-5")).rejects.toThrow(/corrupt job issue-5/);
  });

  it("records its format and the okala that wrote it, and gives back the job alone", async () => {
    const job = newJob({ id: "issue-5", issue: 5, kind: "docs", now: NOW });
    await jobStore({ home, owner: "mikamboo", repo: "okala-sandbox", version: "0.1.0" }).create(job);
    expect(await jsonOf("issue-5")).toEqual({ format: JOB_FORMAT, okala: "0.1.0", ...job });
    expect(await store.read("issue-5")).toEqual(job);
  });

  it("reads a job older than formats", async () => {
    const job = newJob({ id: "issue-5", issue: 5, kind: "docs", now: NOW });
    await store.create(job);
    await writeFile(join(store.jobDir("issue-5"), "job.json"), JSON.stringify(job));
    expect(await store.read("issue-5")).toEqual(job);
  });

  it("refuses the job of a newer okala, names the version to install and leaves the file as it is", async () => {
    await mkdir(store.jobDir("issue-5"), { recursive: true });
    const path = join(store.jobDir("issue-5"), "job.json");
    const text = JSON.stringify({ format: JOB_FORMAT + 1, okala: "0.3.0", id: "issue-5", stage: "a-stage-of-tomorrow" });
    await writeFile(path, text);
    await expect(store.read("issue-5")).rejects.toThrow(/written by a newer okala .*install okala 0\.3\.0 or later/);
    expect(await readFile(path, "utf8")).toBe(text);
    await writeFile(path, JSON.stringify({ format: JOB_FORMAT + 1, okala: "\u001b[31m", id: "issue-5" }));
    await expect(store.read("issue-5")).rejects.toThrow(/install the newer version to go on/);
  });

  it("refuses a field it does not know, which it would erase at the next write", async () => {
    const job = newJob({ id: "issue-5", issue: 5, kind: "docs", now: NOW });
    await store.create(job);
    const path = join(store.jobDir("issue-5"), "job.json");
    await writeFile(path, JSON.stringify({ ...job, priority: 1 }));
    await expect(store.read("issue-5")).rejects.toThrow(/corrupt job issue-5/);
    await writeFile(path, JSON.stringify({ ...job, approvals: { g4: true } }));
    await expect(store.read("issue-5")).rejects.toThrow(/corrupt job issue-5/);
  });

  it("lists the other jobs when one cannot be read, and says which", async () => {
    await store.create(newJob({ id: "issue-1", issue: 1, kind: "docs", now: NOW }));
    await store.create(newJob({ id: "issue-3", issue: 3, kind: "docs", now: NOW }));
    await mkdir(store.jobDir("issue-2"), { recursive: true });
    await writeFile(join(store.jobDir("issue-2"), "job.json"), "{not json");
    await mkdir(store.jobDir("issue-4"), { recursive: true });
    const { jobs, unreadable } = await store.list();
    expect(jobs.map(({ id }) => id)).toEqual(["issue-1", "issue-3"]);
    expect(unreadable).toEqual([{ id: "issue-2", reason: "corrupt job issue-2: invalid JSON" }, { id: "issue-4", reason: "no job issue-4" }]);
  });

  it("rejects ids that could escape the jobs folder", () => {
    for (const id of ["../x", "a/b", "", "UPPER", "a b"]) {
      expect(() => store.jobDir(id)).toThrow(StoreError);
    }
  });

  it("writes job files atomically and confines them to the job folder", async () => {
    await store.create(newJob({ id: "issue-7", issue: 7, kind: "feature", now: NOW }));
    await store.writeFile("issue-7", "round-1/checks.md", "## Summary\nok\n");
    expect(await readFile(join(store.jobDir("issue-7"), "round-1", "checks.md"), "utf8")).toBe(
      "## Summary\nok\n",
    );
    expect(await store.readFile("issue-7", "round-1/checks.md")).toBe("## Summary\nok\n");
    expect(await store.readFile("issue-7", "missing.md")).toBeNull();
    await store.moveFile("issue-7", "round-1/checks.md", "old/checks-1.md");
    expect(await store.readFile("issue-7", "old/checks-1.md")).toBe("## Summary\nok\n");
    await store.moveFile("issue-7", "nope.md", "other.md");
    await expect(store.readFile("issue-7", "../x")).rejects.toThrow(StoreError);
    await expect(store.writeFile("issue-7", "../escape.md", "x")).rejects.toThrow(StoreError);
    await expect(store.writeFile("issue-7", "/etc/passwd", "x")).rejects.toThrow(StoreError);
  });
});

describe("locks", () => {
  it("lets exactly one of two concurrent holders in", async () => {
    await store.create(newJob({ id: "issue-2", issue: 2, kind: "chore", now: NOW }));
    let release!: () => void;
    const blocker = new Promise<void>((resolve) => {
      release = resolve;
    });
    let entered!: () => void;
    const inside = new Promise<void>((resolve) => {
      entered = resolve;
    });
    const first = store.withLock("issue-2", () => {
      entered();
      return blocker.then(() => "first");
    });
    await inside;
    await expect(store.withLock("issue-2", () => Promise.resolve("second"))).rejects.toThrow(LockHeld);
    release();
    await expect(first).resolves.toBe("first");
    // Released after the holder finished, even on failure.
    await expect(store.withLock("issue-2", () => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
    await expect(store.withLock("issue-2", () => Promise.resolve(42))).resolves.toBe(42);
  });

  it("takes over a lock left by a dead process", async () => {
    const path = join(home, "stale.lock");
    await writeFile(path, "999999\n");
    const release = await acquireLock(path, { pid: 123, isAlive: () => false });
    expect(await readFile(path, "utf8")).toMatch(/^123\n/);
    await release();
    await expect(readFile(path, "utf8")).rejects.toThrow(/ENOENT/);
  });

  it("keeps a lock held by a live process and names its pid", async () => {
    const path = join(home, "live.lock");
    await writeFile(path, "4242\n");
    await expect(acquireLock(path, { pid: 1, isAlive: () => true })).rejects.toThrow(/pid 4242/);
  });

  it("takes over a lock whose pid now belongs to another process, as after a power cut", async () => {
    const path = join(home, "reused.lock");
    await (await acquireLock(path))();
    await writeFile(path, `${String(process.pid)}\nan-earlier-boot:1\n`);
    const release = await acquireLock(path);
    await expect(acquireLock(path)).rejects.toThrow(LockHeld);
    await release();
  });

  it("treats an unreadable lock owner as live (never steals blindly)", async () => {
    const path = join(home, "garbled.lock");
    await writeFile(path, "not-a-pid");
    await expect(acquireLock(path, { pid: 1, isAlive: () => false })).rejects.toThrow(LockHeld);
  });

  it("tells whether a lock is held, without taking it", async () => {
    const path = join(home, "watched.lock");
    expect(await isLocked(path)).toBe(false);
    const release = await acquireLock(path);
    expect(await isLocked(path)).toBe(true);
    await release();
    expect(await isLocked(path)).toBe(false);
    await writeFile(path, `${String(process.pid)}\nan-earlier-boot:1\n`);
    expect(await isLocked(path)).toBe(false);
  });

  it("leaves nothing behind for a job that does not exist", async () => {
    await expect(store.withLock("issue-99", () => Promise.resolve())).rejects.toThrow("no job issue-99");
    expect(await store.list()).toEqual({ jobs: [], unreadable: [] });
  });

  it("guards a whole run with okala.pid", async () => {
    const release = await store.acquireRunLock();
    expect((await readFile(join(store.root, "okala.pid"), "utf8")).split("\n")[0]).toBe(String(process.pid));
    await expect(store.acquireRunLock()).rejects.toThrow(LockHeld);
    await release();
    const again = await store.acquireRunLock();
    await again();
  });
});
