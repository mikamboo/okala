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

/**
 * Why the spine paused a job outside a human gate (decision 021). The cause
 * decides what `/retry` does: resume at the stage where the job stopped, or
 * go back to build in a new round.
 */
export const PAUSE_CAUSES = [
  // Nothing about the code was judged: resumable in place.
  "invalid-output",
  "no-diff",
  "merge-hold",
  "merge-ci",
  "merge-refused",
  "merge-no-pr",
  "budget",
  // A verdict on the code: back to build, new round.
  "builder-blocked",
  "max-rounds",
  "base-conflict",
  "sync-checks-failed",
  "head-moved",
] as const;
export type PauseCause = (typeof PAUSE_CAUSES)[number];

export const RESUMABLE_CAUSES: ReadonlySet<PauseCause> = new Set<PauseCause>([
  "invalid-output",
  "no-diff",
  "merge-hold",
  "merge-ci",
  "merge-refused",
  "merge-no-pr",
  "budget",
]);

/** Where and why a job paused, recorded on the move into `needs-human`. */
export interface Pause {
  readonly at: Stage;
  readonly cause: PauseCause;
  /** The offending agent file, for `invalid-output`, e.g. `round-1/review-code.md`. */
  readonly file?: string;
}
