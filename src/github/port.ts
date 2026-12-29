/**
 * Everything the okala spine needs from GitHub, behind one interface.
 *
 * `OctokitGitHub` talks to the real API; `FakeGitHub` keeps the same
 * behaviour in memory for tests. Only the spine (OS user `okala`) ever
 * constructs a real adapter: agents never hold a GitHub token.
 */
import { OKALA_MARKER } from "../core/commands.js";

export interface Issue {
  readonly number: number;
  readonly title: string;
  readonly body: string;
  readonly author: string;
  readonly labels: readonly string[];
  readonly state: "open" | "closed";
  readonly url: string;
}

export interface IssueComment {
  readonly id: number;
  readonly author: string;
  readonly body: string;
  readonly createdAt: string;
}

export interface PullRequest {
  readonly number: number;
  readonly head: string;
  readonly base: string;
  readonly headSha: string;
  readonly draft: boolean;
  readonly state: "open" | "closed";
  readonly merged: boolean;
  /** Login that merged the PR, `null` while unmerged. */
  readonly mergedBy: string | null;
  readonly url: string;
}

export type CommitState = "pending" | "success" | "failure" | "error";
/** Aggregated CI on a commit. `none` means no check reported at all. */
export type CiState = "pending" | "success" | "failure" | "none";

export interface MergeResult {
  readonly merged: boolean;
  readonly sha: string | null;
  readonly message: string;
}

export interface LabelSpec {
  readonly name: string;
  readonly color: string;
  readonly description: string;
}

/** Commit status context the checks gate publishes. */
export const CHECKS_CONTEXT = "okala/checks";

export interface GitHubPort {
  /** Login the adapter acts as (owner of the token). */
  whoami(): Promise<string>;
  listOpenIssues(label: string): Promise<Issue[]>;
  getIssue(number: number): Promise<Issue>;
  listComments(issue: number): Promise<IssueComment[]>;
  /** Posts a comment; the okala marker is added so okala never reads it back as a command. */
  comment(issue: number, body: string): Promise<IssueComment>;
  addLabels(issue: number, labels: readonly string[]): Promise<void>;
  /** Removing a label that is not there is not an error. */
  removeLabel(issue: number, label: string): Promise<void>;
  /** Names of the repository's labels. */
  labelNames(): Promise<string[]>;
  /** Creates or updates a repository label. */
  ensureLabel(label: LabelSpec): Promise<void>;
  findOpenPullRequest(head: string): Promise<PullRequest | null>;
  getPullRequest(number: number): Promise<PullRequest>;
  createPullRequest(input: { head: string; base: string; title: string; body: string; draft: boolean }): Promise<PullRequest>;
  markReadyForReview(number: number): Promise<void>;
  /** Closes a pull request without merging it. */
  closePullRequest(number: number): Promise<void>;
  setCommitStatus(sha: string, state: CommitState, description: string, context?: string): Promise<void>;
  /** CI on a commit, ignoring okala's own `okala/checks` status. */
  ciState(sha: string): Promise<CiState>;
  /** Merges only if the head is still `sha`; returns `merged: false` with GitHub's reason otherwise. */
  merge(number: number, options: { method: "squash" | "merge" | "rebase"; sha: string; title?: string; body?: string }): Promise<MergeResult>;
}

export class GitHubError extends Error {
  override readonly name = "GitHubError";
}

export function withMarker(body: string): string {
  return body.includes(OKALA_MARKER) ? body : `${OKALA_MARKER}\n${body}`;
}

/** A commit status or a check run, reduced to what CI aggregation needs. */
export interface CiSignal {
  readonly name: string;
  readonly state: "pending" | "success" | "failure";
}

/** Failure wins, then pending; `none` when nothing but okala reported. */
export function combineCi(signals: readonly CiSignal[], ignore: string = CHECKS_CONTEXT): CiState {
  const relevant = signals.filter((s) => s.name !== ignore);
  if (relevant.length === 0) return "none";
  if (relevant.some((s) => s.state === "failure")) return "failure";
  if (relevant.some((s) => s.state === "pending")) return "pending";
  return "success";
}
