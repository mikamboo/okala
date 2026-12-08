import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import {
  attributeCost,
  parseSessionResult,
  parseTranscript,
  weightedUnits,
  withCost,
} from "../../src/core/cost.js";
import { newJob } from "../../src/core/state.js";

const SONNET = "claude-sonnet-test";
const HAIKU = "claude-haiku-test";

/** Shape of `claude -p --output-format json`, trimmed to what okala reads. */
function sessionJson(extra: Record<string, unknown> = {}): string {
  return JSON.stringify({
    type: "result",
    subtype: "success",
    is_error: false,
    session_id: "sess-1",
    total_cost_usd: 1.2,
    usage: { input_tokens: 10, cache_creation_input_tokens: 0, cache_read_input_tokens: 1000, output_tokens: 100 },
    modelUsage: {
      [SONNET]: { inputTokens: 1000, outputTokens: 1000, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, costUSD: 0.6 },
      [HAIKU]: { inputTokens: 600, outputTokens: 0, cacheReadInputTokens: 0, cacheCreationInputTokens: 0, costUSD: 0.6 },
    },
    ...extra,
  });
}

function line(value: unknown): string {
  return JSON.stringify(value);
}

function transcript(jobFolder: string | null, entries: { id: string; model: string; input: number; output: number }[]): string {
  const first = jobFolder === null ? "Do the thing." : `Job folder: ${jobFolder}\nRead the issue.`;
  return [
    line({ type: "user", message: { role: "user", content: [{ type: "text", text: first }] } }),
    ...entries.map((e) =>
      line({
        type: "assistant",
        message: {
          id: e.id,
          model: e.model,
          usage: { input_tokens: e.input, output_tokens: e.output, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
        },
      }),
    ),
  ].join("\n");
}

describe("weightedUnits", () => {
  it("weights tokens like Anthropic prices them relative to input", () => {
    expect(weightedUnits({ input: 100, output: 10, cacheRead: 1000, cacheWrite: 100, cacheWrite1h: 10 })).toBe(
      100 + 50 + 100 + 125 + 20,
    );
  });
});

describe("real spike output (claude -p 2.1.339, redacted)", () => {
  const fixture = (name: string) => readFileSync(join(import.meta.dirname, "..", "fixtures", "spike", name), "utf8");
  const real = parseSessionResult(fixture("result.json"));
  const a = parseTranscript(fixture("agent-a.jsonl"));
  const b = parseTranscript(fixture("agent-b.jsonl"));
  const session = real.session;
  if (session === null) throw new Error("spike fixture did not parse");
  const haiku = session.models["claude-haiku-5-5"]?.costUsd ?? Number.NaN;

  it("parses the session result, splitting 5 min and 1 h cache writes", () => {
    expect(real.warnings).toEqual([]);
    expect(real.session?.totalCostUsd).toBeCloseTo(0.4603, 4);
    expect(real.session?.models["claude-opus-5-5"]?.usage).toEqual({
      input: 14,
      output: 1372,
      cacheRead: 330192,
      cacheWrite: 0,
      cacheWrite1h: 45618,
    });
  });

  it("sums transcript usage once per message, matching the session's haiku total", () => {
    const sum = [a, b].reduce(
      (acc, t) => {
        const u = t.usage["claude-haiku-5-5"];
        return u === undefined
          ? acc
          : { input: acc.input + u.input, output: acc.output + u.output, cacheRead: acc.cacheRead + u.cacheRead, cacheWrite: acc.cacheWrite + u.cacheWrite };
      },
      { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    );
    expect(sum).toEqual({ input: 8, output: 260, cacheRead: 4543, cacheWrite: 13079 });
    expect(a.warnings).toEqual([]);
  });

  it("leaves spike transcripts unattributed: their prompts had no Job folder header", () => {
    expect(a.jobId).toBeNull();
    const result = attributeCost(session, [a, b]);
    expect(result.perJob).toEqual({});
    expect(result.unattributedUsd).toBeCloseTo(0.4603, 4);
  });

  it("prices headed transcripts at the session's haiku cost exactly", () => {
    const headed = (text: string, job: string) =>
      parseTranscript(text.replace(/"content": "Write the file/, `"content": "Job folder: /x/jobs/${job}\\nWrite the file`));
    const result = attributeCost(session, [
      headed(fixture("agent-a.jsonl"), "issue-1"),
      headed(fixture("agent-b.jsonl"), "issue-2"),
    ]);
    expect((result.perJob["issue-1"] ?? 0) + (result.perJob["issue-2"] ?? 0)).toBeCloseTo(haiku, 12);
    expect(result.unattributedUsd).toBeCloseTo(session.totalCostUsd - haiku, 12);
    expect(result.warnings).toEqual([]);
  });
});

describe("parseSessionResult", () => {
  it("reads cost, usage and per-model usage", () => {
    const { session, warnings } = parseSessionResult(sessionJson());
    expect(warnings).toEqual([]);
    expect(session).toMatchObject({ sessionId: "sess-1", totalCostUsd: 1.2, isError: false });
    expect(session?.models[SONNET]).toEqual({
      usage: { input: 1000, output: 1000, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0 },
      costUsd: 0.6,
    });
  });

  it("tolerates a missing modelUsage", () => {
    const { session } = parseSessionResult(sessionJson({ modelUsage: undefined }));
    expect(session?.models).toEqual({});
  });

  it("warns instead of crashing on an unknown format", () => {
    expect(parseSessionResult("not json")).toEqual({ session: null, warnings: ["session result is not JSON"] });
    const { session, warnings } = parseSessionResult(JSON.stringify({ hello: "world" }));
    expect(session).toBeNull();
    expect(warnings[0]).toMatch(/unexpected session result format/);
  });
});

describe("parseTranscript", () => {
  it("finds the job from the Job folder header and sums usage per model, once per message", () => {
    const text = transcript("/home/okala/.okala/o/r/jobs/issue-12", [
      { id: "m1", model: SONNET, input: 100, output: 10 },
      { id: "m1", model: SONNET, input: 100, output: 10 },
      { id: "m2", model: SONNET, input: 50, output: 5 },
    ]);
    expect(parseTranscript(text)).toEqual({
      jobId: "issue-12",
      usage: { [SONNET]: { input: 150, output: 15, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0 } },
      warnings: [],
    });
  });

  it("accepts a plain-string first message and a trailing slash", () => {
    const text = [
      line({ type: "user", message: { content: "Job folder: /x/jobs/issue-3/\n" } }),
      line({ type: "assistant", message: { id: "a", model: HAIKU, usage: { input_tokens: 1, output_tokens: 1 } } }),
    ].join("\n");
    expect(parseTranscript(text).jobId).toBe("issue-3");
  });

  it("leaves a transcript without header unattributed", () => {
    expect(parseTranscript(transcript(null, [{ id: "a", model: SONNET, input: 1, output: 1 }])).jobId).toBeNull();
  });

  it("skips unreadable lines with one warning", () => {
    const text = `${transcript("/j/jobs/issue-1", [{ id: "a", model: SONNET, input: 1, output: 0 }])}\n{oops\n\n[1]`;
    const result = parseTranscript(text);
    expect(result.usage[SONNET]?.input).toBe(1);
    expect(result.warnings).toEqual(["skipped 2 unreadable transcript line(s)"]);
  });
});

describe("attributeCost", () => {
  const { session } = parseSessionResult(sessionJson());
  if (session === null) throw new Error("fixture");

  it("prices each job with the session's own per-model rates", () => {
    // sonnet: 0.6 USD / (1000 + 5*1000) units = 0.0001 per unit
    // haiku:  0.6 USD / 600 units = 0.001 per unit
    const result = attributeCost(session, [
      parseTranscript(transcript("/j/jobs/issue-1", [{ id: "a", model: SONNET, input: 1000, output: 200 }])),
      parseTranscript(transcript("/j/jobs/issue-1", [{ id: "b", model: HAIKU, input: 100, output: 0 }])),
      parseTranscript(transcript("/j/jobs/issue-2", [{ id: "c", model: HAIKU, input: 200, output: 0 }])),
    ]);
    expect(result.perJob["issue-1"]).toBeCloseTo(0.2 + 0.1, 10);
    expect(result.perJob["issue-2"]).toBeCloseTo(0.2, 10);
    expect(result.unattributedUsd).toBeCloseTo(1.2 - 0.5, 10);
    expect(result.warnings).toEqual([]);
  });

  it("falls back to a blended rate for a model the session does not list", () => {
    const result = attributeCost(session, [
      parseTranscript(transcript("/j/jobs/issue-1", [{ id: "a", model: "claude-new", input: 100, output: 0 }])),
    ]);
    // blended: 1.2 USD / (6000 + 600) units
    expect(result.perJob["issue-1"]).toBeCloseTo((100 * 1.2) / 6600, 10);
    expect(result.warnings).toEqual(["no session rate for claude-new; used the blended rate"]);
  });

  it("uses total cost over all known units when modelUsage is absent", () => {
    const { session: bare } = parseSessionResult(sessionJson({ modelUsage: undefined }));
    if (bare === null) throw new Error("fixture");
    // session usage units: 10 + 0.1*1000 + 5*100 = 610; transcript units: 390 → total 1000
    const result = attributeCost(bare, [
      parseTranscript(transcript("/j/jobs/issue-1", [{ id: "a", model: SONNET, input: 390, output: 0 }])),
    ]);
    expect(result.perJob["issue-1"]).toBeCloseTo(1.2 * 0.39, 10);
  });

  it("counts unattributed transcripts as overhead and passes their warnings on", () => {
    const parsed = parseTranscript(`${transcript(null, [{ id: "a", model: SONNET, input: 1000, output: 0 }])}\n{bad`);
    const result = attributeCost(session, [parsed]);
    expect(result.perJob).toEqual({});
    expect(result.unattributedUsd).toBeCloseTo(1.2, 10);
    expect(result.warnings).toEqual(["skipped 1 unreadable transcript line(s)", "1 transcript(s) without a Job folder header"]);
  });

  it("never reports negative overhead", () => {
    const cheap = { ...session, totalCostUsd: 0.01 };
    const result = attributeCost(cheap, [
      parseTranscript(transcript("/j/jobs/issue-1", [{ id: "a", model: HAIKU, input: 600, output: 0 }])),
    ]);
    expect(result.unattributedUsd).toBe(0);
  });

  it("handles a session with zero usage", () => {
    const empty = { ...session, usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0 }, models: {} };
    expect(attributeCost(empty, []).perJob).toEqual({});
  });
});

describe("withCost", () => {
  it("adds to a job's cost and stamps the update", () => {
    const job = newJob({ id: "issue-1", issue: 1, kind: "chore", now: "2026-12-08T10:00:00.000Z" });
    const next = withCost(job, 0.25, "2026-12-08T11:00:00.000Z");
    expect(next.costUsd).toBe(0.25);
    expect(next.updatedAt).toBe("2026-12-08T11:00:00.000Z");
    expect(() => withCost(job, -1, "x")).toThrow(/negative/);
  });
});
