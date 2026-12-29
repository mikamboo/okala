/**
 * The output contract every agent follows: one file, YAML frontmatter the
 * spine can trust, then `## Summary` (3 to 5 bullets, shown to
 * humans on GitHub), then free-form detail.
 *
 * Anything that does not parse is a contract violation: the caller escalates
 * the job instead of guessing what the agent meant.
 */
import { parse as parseYaml, YAMLParseError } from "yaml";
import { z } from "zod";
import { KINDS, RISKS } from "./types.js";

export class ContractError extends Error {
  override readonly name = "ContractError";
}

const MAX_SUMMARY_BULLETS = 8;

const intakeMeta = z
  .object({
    agent: z.literal("intake"),
    verdict: z.enum(["ACCEPT", "NEEDS-INFO", "REJECT"]),
    risk: z.enum(RISKS).optional(),
    kind: z.enum(KINDS).optional(),
    surfaces: z.array(z.string().min(1)).default([]),
  })
  .strict()
  .superRefine((meta, issues) => {
    if (meta.verdict !== "ACCEPT") return;
    if (meta.risk === undefined) issues.addIssue({ code: "custom", path: ["risk"], message: "required when verdict is ACCEPT" });
    if (meta.kind === undefined) issues.addIssue({ code: "custom", path: ["kind"], message: "required when verdict is ACCEPT" });
  });

const writerMeta = <Name extends string>(name: Name) => z.object({ agent: z.literal(name) }).strict();

const builderMeta = z.object({ agent: z.literal("builder"), verdict: z.enum(["READY", "BLOCKED"]) }).strict();

const reviewerMeta = (name: string) =>
  z.object({ agent: z.literal(name), verdict: z.enum(["PASS", "CHANGES"]) }).strict();

const approverMeta = z
  .object({
    agent: z.literal("approver"),
    verdict: z.enum(["APPROVE", "ESCALATE"]),
    question: z.string().min(1).optional(),
  })
  .strict()
  .superRefine((meta, issues) => {
    if (meta.verdict === "ESCALATE" && meta.question === undefined) {
      issues.addIssue({ code: "custom", path: ["question"], message: "required when verdict is ESCALATE" });
    }
  });

export type IntakeMeta = z.infer<typeof intakeMeta>;
export type BuilderMeta = z.infer<typeof builderMeta>;
export type ApproverMeta = z.infer<typeof approverMeta>;
export interface ReviewerMeta {
  readonly agent: string;
  readonly verdict: "PASS" | "CHANGES";
}
export interface WriterMeta {
  readonly agent: "spec-writer" | "architect";
}
export type AgentMeta = IntakeMeta | BuilderMeta | ApproverMeta | ReviewerMeta | WriterMeta;

export interface AgentOutput<Meta extends AgentMeta = AgentMeta> {
  readonly meta: Meta;
  readonly summary: readonly string[];
  /** Everything after the frontmatter, unchanged. */
  readonly body: string;
}

const REVIEWER = /^reviewer-[a-z][a-z0-9-]*$/;

/** The reviewers okala ships, without their `reviewer-` prefix. */
export const REVIEWER_NAMES = ["code", "security", "ux"] as const;

/** Agents with a fixed name; reviewers follow the `reviewer-<name>` pattern. */
export const AGENT_NAMES = ["intake", "spec-writer", "architect", "builder", "approver"] as const;

function schemaFor(agent: string): z.ZodType<AgentMeta> {
  switch (agent) {
    case "intake":
      return intakeMeta;
    case "spec-writer":
      return writerMeta("spec-writer");
    case "architect":
      return writerMeta("architect");
    case "builder":
      return builderMeta;
    case "approver":
      return approverMeta;
    default:
      if (REVIEWER.test(agent)) return reviewerMeta(agent);
      throw new ContractError(`unknown agent ${agent}`);
  }
}

function splitFrontmatter(text: string): { yaml: string; body: string } {
  const normalized = text.replace(/\r\n/g, "\n");
  if (!normalized.startsWith("---\n")) throw new ContractError("missing YAML frontmatter (file must start with ---)");
  const end = normalized.indexOf("\n---\n", 3);
  if (end === -1) throw new ContractError("unterminated YAML frontmatter (no closing ---)");
  return { yaml: normalized.slice(4, end), body: normalized.slice(end + 5) };
}

function extractSummary(body: string): string[] {
  const lines = body.split("\n");
  const start = lines.findIndex((line) => line.trim() === "## Summary");
  if (start === -1) throw new ContractError("missing ## Summary section");
  const bullets: string[] = [];
  for (const line of lines.slice(start + 1)) {
    if (line.startsWith("#")) break;
    const match = /^\s*[-*]\s+(.+?)\s*$/.exec(line);
    if (match?.[1] !== undefined) bullets.push(match[1]);
  }
  if (bullets.length === 0) throw new ContractError("## Summary has no bullets");
  if (bullets.length > MAX_SUMMARY_BULLETS) {
    throw new ContractError(`## Summary has ${bullets.length} bullets (max ${MAX_SUMMARY_BULLETS})`);
  }
  return bullets;
}

/** Parses the file written by `agent`, or throws `ContractError` with the reason. */
export function parseAgentOutput(agent: "intake", text: string): AgentOutput<IntakeMeta>;
export function parseAgentOutput(agent: "builder", text: string): AgentOutput<BuilderMeta>;
export function parseAgentOutput(agent: "approver", text: string): AgentOutput<ApproverMeta>;
export function parseAgentOutput(agent: "spec-writer" | "architect", text: string): AgentOutput<WriterMeta>;
export function parseAgentOutput(agent: `reviewer-${string}`, text: string): AgentOutput<ReviewerMeta>;
export function parseAgentOutput(agent: string, text: string): AgentOutput;
export function parseAgentOutput(agent: string, text: string): AgentOutput {
  const schema = schemaFor(agent);
  const { yaml, body } = splitFrontmatter(text);

  let document: unknown;
  try {
    document = parseYaml(yaml);
  } catch (error) {
    if (error instanceof YAMLParseError) throw new ContractError(`invalid YAML frontmatter: ${error.message}`);
    throw error;
  }
  if (typeof document !== "object" || document === null || Array.isArray(document)) {
    throw new ContractError("frontmatter must be a mapping");
  }

  const result = schema.safeParse(document);
  if (!result.success) {
    const detail = result.error.issues
      .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
      .join("; ");
    throw new ContractError(`invalid ${agent} frontmatter: ${detail}`);
  }
  return { meta: result.data, summary: extractSummary(body), body };
}
