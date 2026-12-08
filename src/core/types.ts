/** Shared vocabulary of the okala spine. */
import type { Risk } from "../config/schema.js";

export type { Risk };

export const KINDS = ["feature", "bug", "chore", "docs"] as const;
export type Kind = (typeof KINDS)[number];

export const RISKS = ["low", "medium", "high"] as const satisfies readonly Risk[];

/** A surface is a sensitive area flagged by intake, e.g. `ui` or `security`. */
export type Surface = string;

export const STAGES = [
  "intake",
  "needs-info",
  "spec",
  "design",
  "build",
  "gate",
  "review",
  "approve",
  "merging",
  "needs-human",
  "merged",
  "rejected",
] as const;
export type Stage = (typeof STAGES)[number];

export type GateId = "g1" | "g2" | "g3";

/** What `route` decided for a job: which human gates block and who reviews. */
export interface RouteDecision {
  readonly risk: Risk;
  readonly g1: "auto" | "human";
  readonly design: "skip" | "auto" | "human";
  /** Reviewer name (e.g. `code`, `ux`) to model alias. */
  readonly reviewers: Readonly<Record<string, string>>;
}
