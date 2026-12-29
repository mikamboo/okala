/**
 * Words and links every view of `okala watch` shares. The page loads this file
 * as it is, so it imports types only.
 */
import type { JobView, WatchState } from "./watch.js";

export const usd = (amount: number): string => `$${amount.toFixed(2)}`;
const two = (n: number): string => String(n).padStart(2, "0");
/** `4:07`, or `1:04:07` from an hour on. */
export function duration(ms: number): string {
  const seconds = Math.max(0, Math.floor(ms / 1000));
  const [h, m, s] = [Math.floor(seconds / 3600), Math.floor(seconds / 60) % 60, seconds % 60];
  return h === 0 ? `${String(m)}:${two(s)}` : `${String(h)}:${two(m)}:${two(s)}`;
}
/** Local time, with the date when it is not today. */
export function clock(iso: string, now: number): string {
  const date = new Date(iso);
  const day = `${String(date.getFullYear())}-${two(date.getMonth() + 1)}-${two(date.getDate())}`;
  const time = `${two(date.getHours())}:${two(date.getMinutes())}`;
  return new Date(now).toDateString() === date.toDateString() ? time : `${day} ${time}`;
}

/** The job on display: the chosen one, else the one at work, else the one that waits for a person. */
export function shownJob(state: WatchState, chosen: string | null): JobView | undefined {
  const { jobs } = state;
  return jobs.find(({ id }) => id === chosen) ?? jobs.find((job) => job.state === "live") ?? jobs[0];
}

/** Links hold only the repository and a number, never a text from an issue or an agent. */
export const issueUrl = (repo: string, job: JobView): string => `https://github.com/${repo}/issues/${String(job.issue)}`;
export const prUrl = (repo: string, pr: number): string => `https://github.com/${repo}/pull/${String(pr)}`;
/** Where a person goes from a job: what waits for them, else the pull request, else the issue. */
export function jobUrl(repo: string, job: JobView): string {
  return job.pr !== null && job.ask?.on !== "issue" ? prUrl(repo, job.pr) : issueUrl(repo, job);
}

export function progress(state: WatchState, job: JobView, now: number): string {
  const live = job.steps.filter((step) => step.state === "live");
  switch (job.state) {
    case "you": return `waits for you: ${job.stage ?? ""}`;
    case "live": {
      const since = live[0]?.startedAt ?? null;
      return `${job.stage ?? ""}${since === null ? "" : `, ${duration(now - Date.parse(since))}`}${live.length > 1 ? `, ${String(live.length)} agents` : ""}`;
    }
    case "idle": return waitsUntil(job, now) ?? (state.run.state === "running" ? `next: ${job.stage ?? ""}` : `${job.stage ?? ""} at the next run`);
    default: return job.state;
  }
}
export const waitsUntil = (job: JobView, now: number): string | undefined => (job.nextTry !== null && Date.parse(job.nextTry) > now ? `next try ${clock(job.nextTry, now)}` : undefined);
