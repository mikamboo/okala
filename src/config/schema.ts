/**
 * Schema of `.okala/config.yml`.
 *
 * The file is written in snake_case (it is edited by people and by the
 * installer agent); the parsed object is camelCase. Unknown keys are rejected
 * so that a typo never silently falls back to a default.
 */
import { parse as parseYaml, YAMLParseError } from "yaml";
import { z } from "zod";
import { REVIEWER_NAMES } from "../core/contract.js";

export class ConfigError extends Error {
  override readonly name = "ConfigError";
}

/** Label of the issues okala takes, unless the project names another. */
export const DEFAULT_QUEUE_LABEL = "okala";

const modelName = z.string().min(1);

const riskRoute = z
  .object({
    code: modelName,
    g1: z.enum(["auto", "feature", "human"]),
    design: z.enum(["skip", "auto", "human"]),
  })
  .strict();

export const configFileSchema = z
  .object({
    owners: z.array(z.string().min(1)).min(1),
    base_branch: z.string().min(1).default("main"),
    queue_label: z.string().min(1).default(DEFAULT_QUEUE_LABEL),
    orchestrator: z.enum(["claude-code", "hermes", "daemon"]).default("claude-code"),
    schedule_every: z
      .string()
      .regex(/^\d+[mh]$/, "expected a duration such as 10m or 1h")
      .default("10m"),
    concurrency: z.number().int().min(1).max(10).default(1),
    max_rounds: z.number().int().min(1).max(10).default(3),
    step_timeout_minutes: z.number().int().min(1).default(30),
    checks: z.string().min(1).default(".okala/checks.sh"),
    budget: z
      .object({
        max_usd_per_job: z.number().positive().default(5),
        max_usd_per_run: z.number().positive().default(15),
      })
      .strict()
      .prefault({}),
    merge: z
      .object({
        mode: z.enum(["auto", "manual"]).default("auto"),
        method: z.enum(["squash", "merge", "rebase"]).default("squash"),
        max_changed_lines: z.number().int().positive().default(400),
      })
      .strict()
      .prefault({}),
    protected_paths: z
      .array(z.string().min(1))
      .default([".okala/**", ".claude/**", "CLAUDE.md", "AGENTS.md", ".github/workflows/**"]),
    models: z
      .object({
        orchestrator: modelName.default("sonnet"),
        large: modelName.default("opus"),
      })
      .strict()
      .prefault({}),
    routing: z
      .object({
        low: riskRoute.default({ code: "haiku", g1: "auto", design: "skip" }),
        medium: riskRoute.default({ code: "sonnet", g1: "feature", design: "auto" }),
        high: riskRoute.default({ code: "sonnet", g1: "human", design: "human" }),
      })
      .strict()
      .prefault({}),
    surface_reviewers: z
      .record(z.string().min(1), z.partialRecord(z.enum(REVIEWER_NAMES), modelName))
      .default({ ui: { ux: "sonnet" }, security: { security: "opus" } }),
  })
  .strict();

type RawConfig = z.infer<typeof configFileSchema>;

export type Risk = "low" | "medium" | "high";
export type RiskRoute = z.infer<typeof riskRoute>;

export interface OkalaConfig {
  readonly owners: readonly string[];
  readonly baseBranch: string;
  readonly queueLabel: string;
  readonly orchestrator: RawConfig["orchestrator"];
  readonly scheduleEvery: string;
  readonly concurrency: number;
  readonly maxRounds: number;
  readonly stepTimeoutMinutes: number;
  readonly checks: string;
  readonly budget: { readonly maxUsdPerJob: number; readonly maxUsdPerRun: number };
  readonly merge: {
    readonly mode: "auto" | "manual";
    readonly method: "squash" | "merge" | "rebase";
    readonly maxChangedLines: number;
  };
  readonly protectedPaths: readonly string[];
  readonly models: { readonly orchestrator: string; readonly large: string };
  readonly routing: Readonly<Record<Risk, RiskRoute>>;
  readonly surfaceReviewers: Readonly<Record<string, Readonly<Record<string, string>>>>;
}

function toConfig(raw: RawConfig): OkalaConfig {
  return {
    owners: raw.owners,
    baseBranch: raw.base_branch,
    queueLabel: raw.queue_label,
    orchestrator: raw.orchestrator,
    scheduleEvery: raw.schedule_every,
    concurrency: raw.concurrency,
    maxRounds: raw.max_rounds,
    stepTimeoutMinutes: raw.step_timeout_minutes,
    checks: raw.checks,
    budget: { maxUsdPerJob: raw.budget.max_usd_per_job, maxUsdPerRun: raw.budget.max_usd_per_run },
    merge: {
      mode: raw.merge.mode,
      method: raw.merge.method,
      maxChangedLines: raw.merge.max_changed_lines,
    },
    protectedPaths: raw.protected_paths,
    models: raw.models,
    routing: raw.routing,
    surfaceReviewers: raw.surface_reviewers,
  };
}

function formatIssues(error: z.ZodError): string {
  return error.issues
    .map((issue) => {
      const path = issue.path.length > 0 ? issue.path.join(".") : "(root)";
      return `${path}: ${issue.message}`;
    })
    .join("; ");
}

/** Parses and validates the YAML text of `.okala/config.yml`. */
export function parseConfig(text: string): OkalaConfig {
  let document: unknown;
  try {
    document = parseYaml(text);
  } catch (error) {
    if (error instanceof YAMLParseError) {
      throw new ConfigError(`invalid YAML: ${error.message}`);
    }
    throw error;
  }
  const result = configFileSchema.safeParse(document ?? {});
  if (!result.success) {
    throw new ConfigError(`invalid okala config: ${formatIssues(result.error)}`);
  }
  return toConfig(result.data);
}
