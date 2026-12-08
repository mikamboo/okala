/**
 * API-equivalent cost of a `claude -p` session, split per job.
 *
 * The session result (`--output-format json`) gives the total cost and, when
 * present, the cost per model. Subagent transcripts give the tokens each job
 * used; the job is found from the `Job folder: <path>` line every okala
 * subagent prompt starts with. Each job is priced with the session's own
 * per-model rates, so okala never hardcodes a price list. Whatever no job
 * claims (the orchestrator's own turns) is reported as overhead.
 *
 * Formats owned by Claude Code can change: anything unexpected becomes a
 * warning, never a crash.
 */
import { z } from "zod";
import type { Job } from "./state.js";

export interface Usage {
  readonly input: number;
  readonly output: number;
  readonly cacheRead: number;
  /** Cache writes with the default 5 minute lifetime. */
  readonly cacheWrite: number;
  /** Cache writes with the 1 hour lifetime, priced higher. */
  readonly cacheWrite1h: number;
}

export interface SessionResult {
  readonly sessionId: string;
  readonly totalCostUsd: number;
  readonly isError: boolean;
  readonly subtype: string;
  /** The orchestrator session's own usage. */
  readonly usage: Usage;
  /** Per-model usage and cost for the whole session, subagents included. */
  readonly models: Readonly<Record<string, { readonly usage: Usage; readonly costUsd: number }>>;
}

export interface TranscriptUsage {
  readonly jobId: string | null;
  readonly usage: Readonly<Record<string, Usage>>;
  readonly warnings: readonly string[];
}

export interface CostAttribution {
  readonly perJob: Readonly<Record<string, number>>;
  readonly unattributedUsd: number;
  readonly warnings: readonly string[];
}

const ZERO: Usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cacheWrite1h: 0 };

/**
 * Tokens weighted by their price relative to an input token: output 5x,
 * cache write 1.25x (5 min) or 2x (1 h), cache read 0.1x. These ratios hold
 * across the Claude model families; absolute prices come from the session.
 */
export function weightedUnits(usage: Usage): number {
  return usage.input + 5 * usage.output + 1.25 * usage.cacheWrite + 2 * usage.cacheWrite1h + 0.1 * usage.cacheRead;
}

function add(a: Usage, b: Usage): Usage {
  return {
    input: a.input + b.input,
    output: a.output + b.output,
    cacheRead: a.cacheRead + b.cacheRead,
    cacheWrite: a.cacheWrite + b.cacheWrite,
    cacheWrite1h: a.cacheWrite1h + b.cacheWrite1h,
  };
}

const count = z.number().nonnegative().catch(0).default(0);

const apiUsage = z
  .object({
    input_tokens: count,
    output_tokens: count,
    cache_read_input_tokens: count,
    cache_creation_input_tokens: count,
    cache_creation: z
      .object({ ephemeral_5m_input_tokens: count, ephemeral_1h_input_tokens: count })
      .optional()
      .catch(undefined),
  })
  .transform((u): Usage => {
    // Without the split, every cache write is assumed to be a 5 minute one.
    const oneHour = u.cache_creation?.ephemeral_1h_input_tokens ?? 0;
    return {
      input: u.input_tokens,
      output: u.output_tokens,
      cacheRead: u.cache_read_input_tokens,
      cacheWrite: Math.max(0, u.cache_creation_input_tokens - oneHour),
      cacheWrite1h: oneHour,
    };
  });

const modelUsage = z.object({
  inputTokens: count,
  outputTokens: count,
  cacheReadInputTokens: count,
  cacheCreationInputTokens: count,
  cacheCreationEphemeral1hInputTokens: count,
  costUSD: count,
});

const sessionSchema = z.object({
  session_id: z.string(),
  total_cost_usd: z.number().nonnegative(),
  is_error: z.boolean().default(false),
  subtype: z.string().default("unknown"),
  usage: apiUsage.default(ZERO),
  modelUsage: z.record(z.string(), modelUsage).optional(),
});

export function parseSessionResult(text: string): { session: SessionResult | null; warnings: string[] } {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return { session: null, warnings: ["session result is not JSON"] };
  }
  const parsed = sessionSchema.safeParse(data);
  if (!parsed.success) {
    const fields = parsed.error.issues.map((i) => i.path.join(".") || "(root)").join(", ");
    return { session: null, warnings: [`unexpected session result format (${fields})`] };
  }
  const raw = parsed.data;
  const models: Record<string, { usage: Usage; costUsd: number }> = {};
  for (const [model, u] of Object.entries(raw.modelUsage ?? {})) {
    models[model] = {
      usage: {
        input: u.inputTokens,
        output: u.outputTokens,
        cacheRead: u.cacheReadInputTokens,
        cacheWrite: Math.max(0, u.cacheCreationInputTokens - u.cacheCreationEphemeral1hInputTokens),
        cacheWrite1h: u.cacheCreationEphemeral1hInputTokens,
      },
      costUsd: u.costUSD,
    };
  }
  return {
    session: {
      sessionId: raw.session_id,
      totalCostUsd: raw.total_cost_usd,
      isError: raw.is_error,
      subtype: raw.subtype,
      usage: raw.usage,
      models,
    },
    warnings: [],
  };
}

const JOB_FOLDER = /Job folder:\s*(\S+)/;
const JOB_ID = /^[a-z0-9][a-z0-9-]*$/;

const transcriptLine = z.object({
  type: z.string(),
  message: z
    .object({
      id: z.string().optional(),
      model: z.string().optional(),
      content: z.unknown().optional(),
      usage: apiUsage.optional(),
    })
    .optional(),
});

function textOf(content: unknown): string {
  if (typeof content === "string") return content;
  if (!Array.isArray(content)) return "";
  return content
    .map((part: unknown) =>
      typeof part === "object" && part !== null && typeof (part as { text?: unknown }).text === "string"
        ? (part as { text: string }).text
        : "",
    )
    .join("\n");
}

function jobIdFrom(text: string): string | null {
  const match = JOB_FOLDER.exec(text);
  if (match?.[1] === undefined) return null;
  const segments = match[1].split("/").filter((s) => s !== "");
  const last = segments.at(-1);
  return last !== undefined && JOB_ID.test(last) ? last : null;
}

/** Reads one subagent transcript (`agent-*.jsonl`). */
export function parseTranscript(text: string): TranscriptUsage {
  const usage: Record<string, Usage> = {};
  const seen = new Set<string>();
  let jobId: string | null = null;
  let firstUserSeen = false;
  let skipped = 0;

  for (const raw of text.split("\n")) {
    if (raw.trim() === "") continue;
    let data: unknown;
    try {
      data = JSON.parse(raw);
    } catch {
      skipped++;
      continue;
    }
    const parsed = transcriptLine.safeParse(data);
    if (!parsed.success) {
      skipped++;
      continue;
    }
    const { type, message } = parsed.data;
    if (type === "user" && !firstUserSeen) {
      firstUserSeen = true;
      jobId = jobIdFrom(textOf(message?.content));
    }
    if (type !== "assistant" || message?.usage === undefined) continue;
    if (message.id !== undefined) {
      if (seen.has(message.id)) continue;
      seen.add(message.id);
    }
    const model = message.model ?? "unknown";
    usage[model] = add(usage[model] ?? ZERO, message.usage);
  }

  const warnings = skipped > 0 ? [`skipped ${String(skipped)} unreadable transcript line(s)`] : [];
  return { jobId, usage, warnings };
}

export function attributeCost(session: SessionResult, transcripts: readonly TranscriptUsage[]): CostAttribution {
  const warnings: string[] = transcripts.flatMap((t) => t.warnings);

  const rates = new Map<string, number>();
  let modelUnits = 0;
  let modelCost = 0;
  for (const [model, { usage, costUsd }] of Object.entries(session.models)) {
    const units = weightedUnits(usage);
    modelUnits += units;
    modelCost += costUsd;
    if (units > 0) rates.set(model, costUsd / units);
  }

  let blended: number;
  if (modelUnits > 0) {
    blended = modelCost / modelUnits;
  } else {
    const allUnits =
      weightedUnits(session.usage) +
      transcripts.reduce((sum, t) => sum + Object.values(t.usage).reduce((s, u) => s + weightedUnits(u), 0), 0);
    blended = allUnits > 0 ? session.totalCostUsd / allUnits : 0;
  }

  const perJob: Record<string, number> = {};
  const unrated = new Set<string>();
  let orphans = 0;
  for (const transcript of transcripts) {
    if (transcript.jobId === null) {
      orphans++;
      continue;
    }
    let usd = 0;
    for (const [model, usage] of Object.entries(transcript.usage)) {
      const rate = rates.get(model);
      if (rate === undefined && rates.size > 0) unrated.add(model);
      usd += weightedUnits(usage) * (rate ?? blended);
    }
    perJob[transcript.jobId] = (perJob[transcript.jobId] ?? 0) + usd;
  }

  for (const model of unrated) warnings.push(`no session rate for ${model}; used the blended rate`);
  if (orphans > 0) warnings.push(`${String(orphans)} transcript(s) without a Job folder header`);

  const attributed = Object.values(perJob).reduce((sum, usd) => sum + usd, 0);
  return { perJob, unattributedUsd: Math.max(0, session.totalCostUsd - attributed), warnings };
}

/** Adds an agent run's cost to a job. Cost is not a stage, so it bypasses `advance`. */
export function withCost(job: Job, usd: number, now: string): Job {
  if (usd < 0) throw new RangeError(`negative cost ${String(usd)} for job ${job.id}`);
  return { ...job, costUsd: job.costUsd + usd, updatedAt: now };
}
