/**
 * Deterministic routing: risk, kind and surfaces decide which human gates
 * block and which reviewers run on which model. No LLM is involved.
 */
import type { OkalaConfig } from "../config/schema.js";
import type { Kind, Risk, RouteDecision, Surface } from "./types.js";

export interface RouteInput {
  readonly risk: Risk;
  readonly kind: Kind;
  readonly surfaces: readonly Surface[];
}

const CODE_REVIEWER = "code";

export function route(input: RouteInput, config: OkalaConfig): RouteDecision {
  const riskRoute = config.routing[input.risk];
  const g1 =
    riskRoute.g1 === "human" || (riskRoute.g1 === "feature" && input.kind === "feature")
      ? "human"
      : "auto";

  const reviewers: Record<string, string> = {};
  for (const surface of input.surfaces) {
    const extra = config.surfaceReviewers[surface];
    if (extra === undefined) continue;
    for (const [name, model] of Object.entries(extra)) {
      reviewers[name] = model;
    }
  }
  // The code reviewer always runs, on the model the risk level dictates.
  reviewers[CODE_REVIEWER] = riskRoute.code;

  const ordered: Record<string, string> = { [CODE_REVIEWER]: riskRoute.code };
  for (const [name, model] of Object.entries(reviewers)) {
    if (name !== CODE_REVIEWER) ordered[name] = model;
  }

  return { risk: input.risk, g1, design: riskRoute.design, reviewers: ordered };
}
