/** `GitHubPort` over the GitHub REST API (one GraphQL call: ready for review). */
import { Octokit } from "@octokit/rest";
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

export interface OctokitGitHubOptions {
  readonly owner: string;
  readonly repo: string;
  /** Fine-grained PAT of the `okala` OS user. */
  readonly token: string;
  /** Injectable for tests. */
  readonly fetch?: typeof globalThis.fetch;
  readonly baseUrl?: string;
}

function status(error: unknown): number | undefined {
  const value = (error as { status?: unknown }).status;
  return typeof value === "number" ? value : undefined;
}

function message(error: unknown): string {
  const data = (error as { response?: { data?: { message?: unknown } } }).response?.data;
  if (typeof data?.message === "string") return data.message;
  return error instanceof Error ? error.message : String(error);
}

interface RawIssue {
  number: number;
  title: string;
  body?: string | null;
  user: { login: string } | null;
  labels: (string | { name?: string })[];
  state: string;
  html_url: string;
  pull_request?: unknown;
}

interface RawPull {
  number: number;
  head: { ref: string; sha: string };
  base: { ref: string };
  draft?: boolean;
  state: string;
  merged?: boolean;
  merged_at: string | null;
  merged_by?: { login: string } | null;
  html_url: string;
}

function toIssue(raw: RawIssue): Issue {
  return {
    number: raw.number,
    title: raw.title,
    body: raw.body ?? "",
    author: raw.user?.login ?? "ghost",
    labels: raw.labels
      .map((l) => (typeof l === "string" ? l : (l.name ?? "")))
      .filter((l) => l !== ""),
    state: raw.state === "closed" ? "closed" : "open",
    url: raw.html_url,
  };
}

function toPull(raw: RawPull): PullRequest {
  return {
    number: raw.number,
    head: raw.head.ref,
    base: raw.base.ref,
    headSha: raw.head.sha,
    draft: raw.draft ?? false,
    state: raw.state === "closed" ? "closed" : "open",
    merged: raw.merged ?? raw.merged_at !== null,
    mergedBy: raw.merged_by?.login ?? null,
    url: raw.html_url,
  };
}

function checkRunState(run: { status: string | null; conclusion: string | null }): CiSignal["state"] {
  if (run.status !== "completed") return "pending";
  return run.conclusion === "success" || run.conclusion === "neutral" || run.conclusion === "skipped"
    ? "success"
    : "failure";
}

export class OctokitGitHub implements GitHubPort {
  private readonly octokit: Octokit;
  private readonly owner: string;
  private readonly repo: string;
  private login: string | undefined;

  constructor(options: OctokitGitHubOptions) {
    this.owner = options.owner;
    this.repo = options.repo;
    this.octokit = new Octokit({
      auth: options.token,
      userAgent: "okala",
      ...(options.baseUrl === undefined ? {} : { baseUrl: options.baseUrl }),
      ...(options.fetch === undefined ? {} : { request: { fetch: options.fetch } }),
    });
  }

  private get repoRef(): { owner: string; repo: string } {
    return { owner: this.owner, repo: this.repo };
  }

  private async call<T>(what: string, fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      throw new GitHubError(`${what}: ${message(error)}`);
    }
  }

  async whoami(): Promise<string> {
    if (this.login === undefined) {
      const { data } = await this.call("whoami", () => this.octokit.rest.users.getAuthenticated());
      this.login = data.login;
    }
    return this.login;
  }

  async listOpenIssues(label: string): Promise<Issue[]> {
    const raw = await this.call(`list issues labeled ${label}`, () =>
      this.octokit.paginate(this.octokit.rest.issues.listForRepo, { ...this.repoRef, state: "open", labels: label, per_page: 100 }),
    );
    return (raw as RawIssue[]).filter((i) => i.pull_request === undefined).map(toIssue);
  }

  async getIssue(number: number): Promise<Issue> {
    const { data } = await this.call(`get issue #${String(number)}`, () =>
      this.octokit.rest.issues.get({ ...this.repoRef, issue_number: number }),
    );
    return toIssue(data);
  }

  async listComments(issue: number): Promise<IssueComment[]> {
    const raw = await this.call(`list comments of #${String(issue)}`, () =>
      this.octokit.paginate(this.octokit.rest.issues.listComments, { ...this.repoRef, issue_number: issue, per_page: 100 }),
    );
    return raw.map((c) => ({ id: c.id, author: c.user?.login ?? "ghost", body: c.body ?? "", createdAt: c.created_at }));
  }

  async comment(issue: number, body: string): Promise<IssueComment> {
    const { data } = await this.call(`comment on #${String(issue)}`, () =>
      this.octokit.rest.issues.createComment({ ...this.repoRef, issue_number: issue, body: withMarker(body) }),
    );
    return { id: data.id, author: data.user?.login ?? "ghost", body: data.body ?? "", createdAt: data.created_at };
  }

  async addLabels(issue: number, labels: readonly string[]): Promise<void> {
    await this.call(`label #${String(issue)}`, () =>
      this.octokit.rest.issues.addLabels({ ...this.repoRef, issue_number: issue, labels: [...labels] }),
    );
  }

  async removeLabel(issue: number, label: string): Promise<void> {
    try {
      await this.octokit.rest.issues.removeLabel({ ...this.repoRef, issue_number: issue, name: label });
    } catch (error) {
      if (status(error) === 404) return;
      throw new GitHubError(`unlabel #${String(issue)}: ${message(error)}`);
    }
  }

  async labelNames(): Promise<string[]> {
    const labels = await this.call("list labels", () =>
      this.octokit.paginate(this.octokit.rest.issues.listLabelsForRepo, { ...this.repoRef, per_page: 100 }),
    );
    return labels.map((label) => label.name);
  }

  async ensureLabel(label: LabelSpec): Promise<void> {
    const body = { ...this.repoRef, color: label.color.replace(/^#/, ""), description: label.description };
    try {
      await this.octokit.rest.issues.updateLabel({ ...body, name: label.name });
    } catch (error) {
      if (status(error) !== 404) throw new GitHubError(`update label ${label.name}: ${message(error)}`);
      await this.call(`create label ${label.name}`, () => this.octokit.rest.issues.createLabel({ ...body, name: label.name }));
    }
  }

  async findOpenPullRequest(head: string): Promise<PullRequest | null> {
    const { data } = await this.call(`find pull request for ${head}`, () =>
      this.octokit.rest.pulls.list({ ...this.repoRef, state: "open", head: `${this.owner}:${head}`, per_page: 1 }),
    );
    const first = data[0];
    return first === undefined ? null : toPull(first);
  }

  async getPullRequest(number: number): Promise<PullRequest> {
    const { data } = await this.call(`get pull request #${String(number)}`, () =>
      this.octokit.rest.pulls.get({ ...this.repoRef, pull_number: number }),
    );
    return toPull(data);
  }

  async createPullRequest(input: { head: string; base: string; title: string; body: string; draft: boolean }): Promise<PullRequest> {
    const { data } = await this.call(`open pull request for ${input.head}`, () =>
      this.octokit.rest.pulls.create({ ...this.repoRef, ...input, body: withMarker(input.body) }),
    );
    return toPull(data);
  }

  async markReadyForReview(number: number): Promise<void> {
    const { data } = await this.call(`get pull request #${String(number)}`, () =>
      this.octokit.rest.pulls.get({ ...this.repoRef, pull_number: number }),
    );
    if (data.draft !== true) return;
    await this.call(`mark #${String(number)} ready for review`, () =>
      this.octokit.graphql(
        "mutation($id: ID!) { markPullRequestReadyForReview(input: { pullRequestId: $id }) { clientMutationId } }",
        { id: data.node_id },
      ),
    );
  }

  async closePullRequest(number: number): Promise<void> {
    await this.call(`close pull request #${String(number)}`, () =>
      this.octokit.rest.pulls.update({ ...this.repoRef, pull_number: number, state: "closed" }),
    );
  }

  async setCommitStatus(sha: string, state: CommitState, description: string, context = CHECKS_CONTEXT): Promise<void> {
    await this.call(`set status ${context} on ${sha}`, () =>
      this.octokit.rest.repos.createCommitStatus({
        ...this.repoRef,
        sha,
        state,
        context,
        // GitHub caps descriptions at 140 characters.
        description: description.length > 140 ? `${description.slice(0, 139)}…` : description,
      }),
    );
  }

  async ciState(sha: string): Promise<CiState> {
    const [combined, runs] = await Promise.all([
      this.call(`statuses of ${sha}`, () => this.octokit.rest.repos.getCombinedStatusForRef({ ...this.repoRef, ref: sha, per_page: 100 })),
      this.runSignals(sha),
    ]);
    const signals: CiSignal[] = [
      ...combined.data.statuses.map((s) => ({
        name: s.context,
        state: s.state === "success" ? ("success" as const) : s.state === "pending" ? ("pending" as const) : ("failure" as const),
      })),
      ...runs,
    ];
    return combineCi(signals);
  }

  /**
   * Check runs of `sha`. The check-runs API serves GitHub App tokens only, so a
   * fine-grained personal token gets a 403: it then reads the GitHub Actions
   * workflow runs of `sha` instead (permission "Actions: Read"). Check runs of
   * third-party apps are invisible on that path; branch protection covers them.
   */
  private async runSignals(sha: string): Promise<CiSignal[]> {
    try {
      const runs = await this.octokit.paginate(this.octokit.rest.checks.listForRef, { ...this.repoRef, ref: sha, per_page: 100 });
      return runs.map((r) => ({ name: r.name, state: checkRunState(r) }));
    } catch (error) {
      if (status(error) !== 403) throw new GitHubError(`check runs of ${sha}: ${message(error)}`);
    }
    try {
      const runs = await this.octokit.paginate(this.octokit.rest.actions.listWorkflowRunsForRepo, { ...this.repoRef, head_sha: sha, per_page: 100 });
      return runs.map((r) => ({ name: r.name ?? `workflow run ${String(r.id)}`, state: checkRunState(r) }));
    } catch (error) {
      throw new GitHubError(
        `CI of ${sha}: the token can read neither check runs nor workflow runs; grant the repository permission "Actions: Read" (${message(error)})`,
      );
    }
  }

  async merge(number: number, options: { method: "squash" | "merge" | "rebase"; sha: string; title?: string; body?: string }): Promise<MergeResult> {
    try {
      const { data } = await this.octokit.rest.pulls.merge({
        ...this.repoRef,
        pull_number: number,
        merge_method: options.method,
        sha: options.sha,
        ...(options.title === undefined ? {} : { commit_title: options.title }),
        ...(options.body === undefined ? {} : { commit_message: options.body }),
      });
      return { merged: data.merged, sha: data.sha, message: data.message };
    } catch (error) {
      const code = status(error);
      if (code === 405 || code === 409 || code === 422) return { merged: false, sha: null, message: message(error) };
      throw new GitHubError(`merge #${String(number)}: ${message(error)}`);
    }
  }
}
