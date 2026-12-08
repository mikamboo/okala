/** Reads a session's result and transcripts from disk and books the cost on each job. */
import { readFile, readdir } from "node:fs/promises";
import { join } from "node:path";
import { attributeCost, parseSessionResult, parseTranscript, withCost } from "../core/cost.js";
import { StoreError, type JobStore } from "./job-store.js";

export interface CostReport {
  readonly totalUsd: number;
  readonly unattributedUsd: number;
  readonly perJob: Readonly<Record<string, number>>;
  readonly warnings: readonly string[];
}

async function listDir(path: string): Promise<string[]> {
  try {
    return await readdir(path);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT" || (error as NodeJS.ErrnoException).code === "ENOTDIR") {
      return [];
    }
    throw error;
  }
}

/**
 * Subagent transcripts of a session:
 * `<projectsDir>/<project-slug>/<sessionId>/subagents/agent-*.jsonl`.
 * The slug is derived by Claude Code from the working directory, so every
 * project folder is searched rather than recomputing it.
 */
export async function findTranscripts(projectsDir: string, sessionId: string): Promise<string[]> {
  const found: string[] = [];
  for (const slug of (await listDir(projectsDir)).sort()) {
    const dir = join(projectsDir, slug, sessionId, "subagents");
    for (const name of (await listDir(dir)).sort()) {
      if (name.startsWith("agent-") && name.endsWith(".jsonl")) found.push(join(dir, name));
    }
  }
  return found;
}

export async function recordSessionCost(options: {
  resultText: string;
  /** Usually `~/.claude/projects` of the user that ran `claude -p`. */
  projectsDir: string;
  store: JobStore;
  now: string;
}): Promise<CostReport> {
  const { session, warnings } = parseSessionResult(options.resultText);
  if (session === null) return { totalUsd: 0, unattributedUsd: 0, perJob: {}, warnings };

  const paths = await findTranscripts(options.projectsDir, session.sessionId);
  const transcripts = await Promise.all(paths.map(async (path) => parseTranscript(await readFile(path, "utf8"))));
  const attribution = attributeCost(session, transcripts);
  const allWarnings = [...warnings, ...attribution.warnings];

  const booked: Record<string, number> = {};
  for (const [jobId, usd] of Object.entries(attribution.perJob)) {
    try {
      await options.store.withLock(jobId, async () => {
        const job = await options.store.read(jobId);
        await options.store.write(withCost(job, usd, options.now));
      });
      booked[jobId] = usd;
    } catch (error) {
      if (!(error instanceof StoreError)) throw error;
      allWarnings.push(`cost for unknown job ${jobId} not recorded`);
    }
  }

  return {
    totalUsd: session.totalCostUsd,
    unattributedUsd: attribution.unattributedUsd + Object.entries(attribution.perJob)
      .filter(([jobId]) => !(jobId in booked))
      .reduce((sum, [, usd]) => sum + usd, 0),
    perJob: booked,
    warnings: allWarnings,
  };
}
