import { mkdir, mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import { newJob } from "../../src/core/state.js";
import { findTranscripts, recordSessionCost } from "../../src/io/cost.js";
import { jobStore, type JobStore } from "../../src/io/job-store.js";

const NOW = "2026-12-08T12:00:00.000Z";
let projects: string;
let store: JobStore;

function assistant(id: string, input: number): string {
  return JSON.stringify({ type: "assistant", message: { id, model: "m", usage: { input_tokens: input, output_tokens: 0 } } });
}

async function writeTranscript(slug: string, session: string, name: string, jobFolder: string, input: number) {
  const dir = join(projects, slug, session, "subagents");
  await mkdir(dir, { recursive: true });
  const first = JSON.stringify({ type: "user", message: { content: `Job folder: ${jobFolder}` } });
  await writeFile(join(dir, name), `${first}\n${assistant(name, input)}\n`);
}

const result = JSON.stringify({
  type: "result",
  subtype: "success",
  is_error: false,
  session_id: "sess-9",
  total_cost_usd: 1,
  usage: { input_tokens: 0, output_tokens: 0 },
  modelUsage: { m: { inputTokens: 1000, outputTokens: 0, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, costUSD: 1 } },
});

beforeEach(async () => {
  projects = await mkdtemp(join(tmpdir(), "okala-projects-"));
  const home = await mkdtemp(join(tmpdir(), "okala-home-"));
  store = jobStore({ home, owner: "o", repo: "r" });
  await store.create(newJob({ id: "issue-1", issue: 1, kind: "chore", now: NOW }));
});

describe("findTranscripts", () => {
  it("finds the session's subagent transcripts in any project folder", async () => {
    await writeTranscript("-home-okala-agent-repo", "sess-9", "agent-a.jsonl", "/x/jobs/issue-1", 1);
    await writeTranscript("-home-okala-agent-repo", "sess-9", "notes.txt", "/x/jobs/issue-1", 1);
    await writeTranscript("-other", "sess-8", "agent-b.jsonl", "/x/jobs/issue-1", 1);
    const found = await findTranscripts(projects, "sess-9");
    expect(found).toEqual([join(projects, "-home-okala-agent-repo", "sess-9", "subagents", "agent-a.jsonl")]);
  });

  it("returns nothing when the projects folder is missing", async () => {
    expect(await findTranscripts(join(projects, "nope"), "sess-9")).toEqual([]);
  });
});

describe("recordSessionCost", () => {
  it("adds each job's share to its job.json and reports overhead", async () => {
    await writeTranscript("p", "sess-9", "agent-a.jsonl", "/x/jobs/issue-1", 300);
    await writeTranscript("p", "sess-9", "agent-b.jsonl", "/x/jobs/issue-1", 200);
    await writeTranscript("p", "sess-9", "agent-c.jsonl", "/x/jobs/issue-77", 100);
    const report = await recordSessionCost({ resultText: result, projectsDir: projects, store, now: NOW });
    expect((await store.read("issue-1")).costUsd).toBeCloseTo(0.5, 10);
    expect(report.totalUsd).toBe(1);
    // issue-77 is not a known job: its 0.1 USD counts as overhead.
    expect(report.unattributedUsd).toBeCloseTo(0.5, 10);
    expect(report.warnings).toEqual(["cost for unknown job issue-77 not recorded"]);
  });

  it("warns and records nothing when the session result is unreadable", async () => {
    const report = await recordSessionCost({ resultText: "garbage", projectsDir: projects, store, now: NOW });
    expect(report).toEqual({ totalUsd: 0, unattributedUsd: 0, perJob: {}, warnings: ["session result is not JSON"] });
    expect((await store.read("issue-1")).costUsd).toBe(0);
  });
});
