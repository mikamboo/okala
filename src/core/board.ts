/** Every job as a person needs to see it: what `okala run` shows of the spine's store. */
import { z } from "zod";
import { plain } from "./activity.js";
import type { Job } from "./state.js";
import { PAUSE_CAUSES, RISKS, STAGES } from "./types.js";

const text = z.string().transform((value) => plain(value));

/** Read back by `okala run` and `okala watch`, which take nothing from another account on trust. */
export const boardSchema = z.object({
  jobs: z.array(z.object({
    id: text,
    issue: z.number(),
    /** `null` for a job created before okala kept titles. */
    title: text.nullable(),
    stage: z.enum(STAGES),
    round: z.number(),
    /** `null` until intake has decided. */
    risk: z.enum(RISKS).nullable(),
    design: z.enum(["skip", "auto", "human"]).nullable(),
    pr: z.number().nullable(),
    costUsd: z.number(),
    /** The gate that waits for a person. */
    waiting: z.enum(["g1", "g2", "g3"]).nullable(),
    /** Why okala paused the job, outside a gate. */
    pause: z.object({ at: z.enum(STAGES), cause: z.enum(PAUSE_CAUSES), file: text.optional() }).nullable(),
    history: z.array(z.object({ to: z.enum(STAGES), at: z.iso.datetime() })),
  })),
  /** Issues with the queue label and no job yet, oldest first. */
  queued: z.array(z.object({ issue: z.number(), title: text })),
  /** Why each job that cannot be read is missing here. */
  unreadable: z.array(text),
  limits: z.object({ maxUsdPerJob: z.number(), maxUsdPerRun: z.number(), maxRounds: z.number() }),
});
export type Board = z.infer<typeof boardSchema>;

/** Ended jobs pile up for ever; the board shows the ones that moved last. */
export const KEPT_ENDED = 10;

const hasEnded = (job: Job): boolean => job.stage === "merged" || job.stage === "rejected";

export function boardOf(input: {
  readonly jobs: readonly { readonly job: Job; readonly title: string | null; readonly pr: number | null }[];
  readonly queued: readonly { readonly number: number; readonly title: string }[];
  readonly unreadable: readonly string[];
  readonly limits: Board["limits"];
}): Board {
  const ended = input.jobs.map(({ job }) => job).filter(hasEnded).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const shown = new Set(ended.slice(0, KEPT_ENDED).map(({ id }) => id));
  return {
    jobs: input.jobs.filter(({ job }) => !hasEnded(job) || shown.has(job.id)).map(({ job, title, pr }) => {
      const paused = job.stage === "needs-human";
      return {
        id: job.id,
        issue: job.issue,
        title: title === null ? null : plain(title),
        stage: job.stage,
        round: job.round,
        risk: job.routing?.risk ?? null,
        design: job.routing?.design ?? null,
        pr,
        costUsd: job.costUsd,
        waiting: paused ? job.pendingGate : null,
        pause: (paused ? job.pause : undefined) ?? null,
        history: job.history.map(({ to, at }) => ({ to, at })),
      };
    }),
    queued: input.queued.map(({ number, title }) => ({ issue: number, title: plain(title) })),
    unreadable: input.unreadable.map((reason) => plain(reason)),
    limits: input.limits,
  };
}
