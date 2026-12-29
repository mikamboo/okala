/**
 * In-memory GitHub with the same rules as the real adapter, for tests.
 * Methods are `async` without awaiting so that a thrown error becomes a
 * rejected promise, as with the real API.
 */
/* eslint-disable @typescript-eslint/require-await */
import {
  CHECKS_CONTEXT,
  GitHubError,
  combineCi,
  withMarker,
  type CiSignal,
  type CiState,
  type CommitState,
  type GitHubPort,
  type Issue,
  type IssueComment,
  type LabelSpec,
  type MergeResult,
  type PullRequest,
} from "./port.js";

type MutablePullRequest = { -readonly [K in keyof PullRequest]: PullRequest[K] };

export class FakeGitHub implements GitHubPort {
  readonly issues = new Map<number, Issue>();
  readonly comments = new Map<number, IssueComment[]>();
  readonly pulls = new Map<number, MutablePullRequest>();
  readonly labels = new Map<string, LabelSpec>();
  /** Signals per sha (statuses and check runs). */
  readonly ci = new Map<string, CiSignal[]>();
  /** Every write, in order, for assertions. */
  readonly log: string[] = [];
  /** Body of each merge commit, by pull request. */
  readonly mergeMessages = new Map<number, string>();

  /**
   * Resolves a branch to its real head sha (e.g. from a fixture git remote),
   * so merges pinned to a sha behave as on GitHub. Without it, the fake
   * invents shas.
   */
  headResolver: ((branch: string) => Promise<string>) | undefined;

  /** Pull requests are issues on GitHub too (labels, comments). */
  private readonly pullNumbers = new Set<number>();
  private nextNumber = 1;
  private nextCommentId = 1;
  private shaCounter = 0;

  constructor(
    private readonly login = "okala-bot",
    private readonly repo = "o/r",
  ) {}

  /** Test helper: opens an issue. */
  openIssue(input: { title: string; body?: string; author?: string; labels?: string[] }): Issue {
    const number = this.nextNumber++;
    const issue: Issue = {
      number,
      title: input.title,
      body: input.body ?? "",
      author: input.author ?? "owner",
      labels: input.labels ?? [],
      state: "open",
      url: `https://github.com/${this.repo}/issues/${String(number)}`,
    };
    this.issues.set(number, issue);
    this.comments.set(number, []);
    return issue;
  }

  /** Test helper: a comment written by a person. */
  addComment(issue: number, author: string, body: string): IssueComment {
    const comment: IssueComment = {
      id: this.nextCommentId++,
      author,
      body,
      createdAt: new Date(Date.UTC(2026, 11, 8, 0, 0, this.nextCommentId)).toISOString(),
    };
    this.requireIssue(issue);
    this.comments.get(issue)?.push(comment);
    return comment;
  }

  /** Test helper: a person merges the PR on GitHub. */
  mergeManually(number: number, by: string): void {
    const pr = this.requirePull(number);
    Object.assign(pr, { merged: true, mergedBy: by, state: "closed" });
  }

  /** Test helper: a new commit lands on the PR branch. */
  pushTo(number: number): string {
    const pr = this.requirePull(number);
    pr.headSha = this.newSha();
    return pr.headSha;
  }

  /** Test helper: CI reports on a commit. */
  report(sha: string, name: string, state: CiSignal["state"]): void {
    const signals = (this.ci.get(sha) ?? []).filter((s) => s.name !== name);
    this.ci.set(sha, [...signals, { name, state }]);
  }

  async whoami(): Promise<string> {
    return this.login;
  }

  async listOpenIssues(label: string): Promise<Issue[]> {
    return [...this.issues.values()].filter(
      (i) => i.state === "open" && i.labels.includes(label) && !this.pullNumbers.has(i.number),
    );
  }

  async getIssue(number: number): Promise<Issue> {
    return this.requireIssue(number);
  }

  async listComments(issue: number): Promise<IssueComment[]> {
    this.requireIssue(issue);
    return [...(this.comments.get(issue) ?? [])];
  }

  async comment(issue: number, body: string): Promise<IssueComment> {
    const comment = this.addComment(issue, this.login, withMarker(body));
    this.log.push(`comment #${String(issue)}`);
    return comment;
  }

  async addLabels(issue: number, labels: readonly string[]): Promise<void> {
    const current = this.requireIssue(issue);
    const next = [...new Set([...current.labels, ...labels])];
    this.issues.set(issue, { ...current, labels: next });
    this.log.push(`label #${String(issue)} +${labels.join(",")}`);
  }

  async removeLabel(issue: number, label: string): Promise<void> {
    const current = this.requireIssue(issue);
    this.issues.set(issue, { ...current, labels: current.labels.filter((l) => l !== label) });
    this.log.push(`label #${String(issue)} -${label}`);
  }

  labelNames(): Promise<string[]> {
    return Promise.resolve([...this.labels.keys()]);
  }

  async ensureLabel(label: LabelSpec): Promise<void> {
    this.labels.set(label.name, label);
  }

  async findOpenPullRequest(head: string): Promise<PullRequest | null> {
    const found = [...this.pulls.values()].find((p) => p.head === head && p.state === "open");
    return found === undefined ? null : { ...found };
  }

  async getPullRequest(number: number): Promise<PullRequest> {
    const pr = this.requirePull(number);
    await this.refreshHead(pr);
    return { ...pr };
  }

  async createPullRequest(input: { head: string; base: string; title: string; body: string; draft: boolean }): Promise<PullRequest> {
    if ((await this.findOpenPullRequest(input.head)) !== null) {
      throw new GitHubError(`a pull request already exists for ${input.head}`);
    }
    const number = this.nextNumber++;
    const pr: MutablePullRequest = {
      number,
      head: input.head,
      base: input.base,
      headSha: this.newSha(),
      draft: input.draft,
      state: "open",
      merged: false,
      mergedBy: null,
      url: `https://github.com/${this.repo}/pull/${String(number)}`,
    };
    this.pulls.set(number, pr);
    this.pullNumbers.add(number);
    this.issues.set(number, { number, title: input.title, body: input.body, author: this.login, labels: [], state: "open", url: pr.url });
    this.comments.set(number, []);
    this.log.push(`pr #${String(number)} ${input.draft ? "draft" : "open"}`);
    return { ...pr };
  }

  async closePullRequest(number: number): Promise<void> {
    this.requirePull(number).state = "closed";
    this.log.push(`close #${String(number)}`);
  }

  async markReadyForReview(number: number): Promise<void> {
    this.requirePull(number).draft = false;
    this.log.push(`ready #${String(number)}`);
  }

  async setCommitStatus(sha: string, state: CommitState, description: string, context = CHECKS_CONTEXT): Promise<void> {
    this.report(sha, context, state === "success" ? "success" : state === "pending" ? "pending" : "failure");
    this.log.push(`status ${sha} ${context}=${state} ${description}`);
  }

  async ciState(sha: string): Promise<CiState> {
    return combineCi(this.ci.get(sha) ?? []);
  }

  async merge(number: number, options: { method: "squash" | "merge" | "rebase"; sha: string; title?: string; body?: string }): Promise<MergeResult> {
    const pr = this.requirePull(number);
    await this.refreshHead(pr);
    if (pr.merged || pr.state !== "open") {
      return { merged: false, sha: null, message: "Pull Request is not mergeable" };
    }
    if (pr.draft) return { merged: false, sha: null, message: "Pull Request is still a draft" };
    if (pr.headSha !== options.sha) {
      return { merged: false, sha: null, message: "Head branch was modified. Review and try the merge again." };
    }
    Object.assign(pr, { merged: true, mergedBy: this.login, state: "closed" });
    this.mergeMessages.set(number, options.body ?? "");
    this.log.push(`merge #${String(number)} ${options.method}`);
    return { merged: true, sha: this.newSha(), message: "Pull Request successfully merged" };
  }

  private async refreshHead(pr: MutablePullRequest): Promise<void> {
    if (this.headResolver !== undefined && pr.state === "open") pr.headSha = await this.headResolver(pr.head);
  }

  private newSha(): string {
    this.shaCounter++;
    return this.shaCounter.toString(16).padStart(40, "0");
  }

  private requireIssue(number: number): Issue {
    const issue = this.issues.get(number);
    if (issue === undefined) throw new GitHubError(`issue #${String(number)} not found`);
    return issue;
  }

  private requirePull(number: number): MutablePullRequest {
    const pr = this.pulls.get(number);
    if (pr === undefined) throw new GitHubError(`pull request #${String(number)} not found`);
    return pr;
  }
}
