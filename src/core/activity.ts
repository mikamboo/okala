/**
 * What `okala run` tells about itself while it works, one event per line of
 * `activity.jsonl`. A reader finds the past in the session files; this is the
 * last run only.
 */
import type { Board } from "./board.js";
import type { Action } from "./stream.js";
import type { Stage } from "./types.js";

/** Changes when a reader of an older version would misread the journal. */
export const ACTIVITY_VERSION = 1;

/** An agent's session, or the spine alone at the checks gate (`gate`) and the merge (`merging`). */
interface StepId {
  readonly job: string;
  readonly stage: Stage;
  readonly round: number;
  /** `null` when no agent works: the spine does. */
  readonly agent: string | null;
}

export type ActivityEvent = { readonly at: string } & (
  | { readonly type: "run-started"; readonly v: typeof ACTIVITY_VERSION }
  | { readonly type: "jobs"; readonly board: Board }
  | ({ readonly type: "step-started"; readonly model: string | null } & StepId)
  | ({ readonly type: "action"; readonly job: string; readonly agent: string } & Action)
  /** `costUsd` is `null` when nobody knows: no agent, or a session cut short. */
  | ({ readonly type: "step-ended"; readonly ok: boolean; readonly reason: string; readonly costUsd: number | null } & StepId)
  | { readonly type: "run-ended"; readonly healthy: boolean; readonly spentUsd: number }
);

/** The same for a whole file: its lines and tabs stay. */
export function plainText(text: string): string {
  return text.replace(/\r\n?/g, "\n").replace(/(?![\n\t])[\p{Cc}\p{Cf}]/gu, "");
}

/**
 * Text from an issue, an agent or a program, as one harmless line: without the
 * control characters that drive a terminal, nor the invisible ones that reorder
 * or hide text.
 */
export function plain(text: string, max = 200): string {
  const line = text.replace(/\p{Cf}/gu, "").replace(/\s+/g, " ").replace(/\p{Cc}/gu, "").trim();
  const characters = Array.from(line);
  return characters.length <= max ? line : `${characters.slice(0, max - 1).join("")}…`;
}
