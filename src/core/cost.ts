/**
 * API-equivalent cost of the agents, per job.
 *
 * One session is one agent on one job, so the total Claude Code reports at the
 * end of a session (its `result` message) is that agent's cost: okala carries
 * no price list (decision 029).
 */
import { z } from "zod";
import type { Job } from "./state.js";
import { lastResult } from "./stream.js";

/** Below this, a session would end before it did anything useful: the budget counts as used up. */
export const MIN_SESSION_USD = 0.1;

const sessionSchema = z.object({ total_cost_usd: z.number().nonnegative() });

/** What a session cost, or `null` when its result does not say: it was cut short, or the format changed. */
export function sessionCost(stdout: string): number | null {
  return sessionSchema.safeParse(lastResult(stdout)).data?.total_cost_usd ?? null;
}

/** Adds an agent run's cost to a job. Cost is not a stage, so it bypasses `advance`. */
export function withCost(job: Job, usd: number, now: string): Job {
  if (usd < 0) throw new RangeError(`negative cost ${String(usd)} for job ${job.id}`);
  return { ...job, costUsd: job.costUsd + usd, updatedAt: now };
}
