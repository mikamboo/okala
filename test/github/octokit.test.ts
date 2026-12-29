import { describe, expect, it } from "vitest";
import { OKALA_MARKER } from "../../src/core/commands.js";
import { OctokitGitHub } from "../../src/github/octokit.js";
import { GitHubError } from "../../src/github/port.js";

interface Call {
  method: string;
  path: string;
  body: unknown;
}

type Route = (call: Call) => { status: number; body?: unknown } | undefined;

/** A fetch that answers from `routes` and records every request. */
function fakeFetch(routes: Route[]): { fetch: typeof globalThis.fetch; calls: Call[] } {
  const calls: Call[] = [];
  const fetch = (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = new URL(typeof input === "string" ? input : input instanceof URL ? input.href : input.url);
    const raw = init?.body;
    const call: Call = {
      method: (init?.method ?? "GET").toUpperCase(),
      path: `${url.pathname}${url.search}`,
      body: typeof raw === "string" && raw !== "" ? JSON.parse(raw) : undefined,
    };
    calls.push(call);
    for (const route of routes) {
      const answer = route(call);
      if (answer !== undefined) {
        const response = new Response(answer.body === undefined ? null : JSON.stringify(answer.body), {
          status: answer.status,
          headers: { "content-type": "application/json" },
        });
        // A real fetch sets the final URL; octokit's paginator reads it.
        Object.defineProperty(response, "url", { value: url.href });
        return Promise.resolve(response);
      }
    }
    return Promise.resolve(new Response(JSON.stringify({ message: `no route for ${call.method} ${call.path}` }), { status: 500 }));
  };
  return { fetch: fetch, calls };
}

const on =
  (method: string, pattern: RegExp, status: number, body?: unknown): Route =>
  (call) =>
    call.method === method && pattern.test(call.path) ? { status, body } : undefined;

function adapter(routes: Route[]) {
  const fake = fakeFetch(routes);
  const github = new OctokitGitHub({ owner: "o", repo: "r", token: "test-token", fetch: fake.fetch });
  return { github, calls: fake.calls };
}

const rawPull = (overrides: Record<string, unknown> = {}) => ({
  number: 5,
  node_id: "PR_node5",
  head: { ref: "agent/issue-1", sha: "abc" },
  base: { ref: "main" },
  draft: true,
  state: "open",
  merged: false,
  merged_at: null,
  merged_by: null,
  html_url: "https://github.com/o/r/pull/5",
  ...overrides,
});

describe("OctokitGitHub", () => {
  it("caches the login", async () => {
    const { github, calls } = adapter([on("GET", /^\/user$/, 200, { login: "okala-bot" })]);
    expect(await github.whoami()).toBe("okala-bot");
    expect(await github.whoami()).toBe("okala-bot");
    expect(calls).toHaveLength(1);
  });

  it("lists open issues with a label, skipping pull requests", async () => {
    const { github, calls } = adapter([
      on("GET", /^\/repos\/o\/r\/issues\?/, 200, [
        { number: 1, title: "A", body: null, user: { login: "alice" }, labels: ["okala", { name: "kind/bug" }], state: "open", html_url: "u1" },
        { number: 2, title: "PR", body: "", user: null, labels: [], state: "open", html_url: "u2", pull_request: {} },
      ]),
    ]);
    const issues = await github.listOpenIssues("okala");
    expect(issues).toEqual([
      { number: 1, title: "A", body: "", author: "alice", labels: ["okala", "kind/bug"], state: "open", url: "u1" },
    ]);
    expect(calls[0]?.path).toContain("labels=okala");
    expect(calls[0]?.path).toContain("state=open");
  });

  it("reads one issue and its comments", async () => {
    const { github } = adapter([
      on("GET", /^\/repos\/o\/r\/issues\/1$/, 200, { number: 1, title: "A", body: "b", user: { login: "x" }, labels: [], state: "closed", html_url: "u" }),
      on("GET", /^\/repos\/o\/r\/issues\/1\/comments/, 200, [
        { id: 9, user: { login: "x" }, body: "hi", created_at: "2026-12-08T00:00:00Z" },
        { id: 10, user: null, body: null, created_at: "2026-12-08T00:00:01Z" },
      ]),
    ]);
    expect((await github.getIssue(1)).state).toBe("closed");
    expect(await github.listComments(1)).toEqual([
      { id: 9, author: "x", body: "hi", createdAt: "2026-12-08T00:00:00Z" },
      { id: 10, author: "ghost", body: "", createdAt: "2026-12-08T00:00:01Z" },
    ]);
  });

  it("marks every comment it posts", async () => {
    const { github, calls } = adapter([
      on("POST", /^\/repos\/o\/r\/issues\/3\/comments$/, 201, { id: 1, user: { login: "okala-bot" }, body: "x", created_at: "t" }),
    ]);
    await github.comment(3, "Reply /approve to continue.");
    expect(calls[0]?.body).toEqual({ body: `${OKALA_MARKER}\nReply /approve to continue.` });
  });

  it("adds labels, and ignores removing a missing one", async () => {
    const { github, calls } = adapter([
      on("POST", /\/issues\/3\/labels$/, 200, []),
      on("DELETE", /\/issues\/3\/labels\/status%2Fbuild$/, 404, { message: "Label does not exist" }),
      on("DELETE", /\/issues\/3\/labels\/boom$/, 500, { message: "server error" }),
    ]);
    await github.addLabels(3, ["status/build"]);
    expect(calls[0]?.body).toEqual({ labels: ["status/build"] });
    await expect(github.removeLabel(3, "status/build")).resolves.toBeUndefined();
    await expect(github.removeLabel(3, "boom")).rejects.toThrow(GitHubError);
  });

  it("creates a label when updating it finds nothing", async () => {
    const { github, calls } = adapter([
      on("PATCH", /\/labels\/okala$/, 404, { message: "Not Found" }),
      on("POST", /\/repos\/o\/r\/labels$/, 201, {}),
      on("PATCH", /\/labels\/risk%2Flow$/, 200, {}),
    ]);
    expect(await adapter([on("GET", /^\/repos\/o\/r\/labels/, 200, [{ name: "bug" }, { name: "okala" }])]).github.labelNames()).toEqual(["bug", "okala"]);
    await github.ensureLabel({ name: "okala", color: "#5319e7", description: "Queued for okala" });
    expect(calls.map((c) => `${c.method} ${c.path}`)).toEqual(["PATCH /repos/o/r/labels/okala", "POST /repos/o/r/labels"]);
    expect(calls[1]?.body).toMatchObject({ name: "okala", color: "5319e7" });
    await github.ensureLabel({ name: "risk/low", color: "0e8a16", description: "" });
    expect(calls).toHaveLength(3);
  });

  it("finds, reads and opens pull requests", async () => {
    const { github, calls } = adapter([
      on("GET", /\/pulls\?.*head=o%3Aagent%2Fissue-1/, 200, [rawPull()]),
      on("GET", /\/pulls\?.*head=o%3Anone/, 200, []),
      on("GET", /\/pulls\/5$/, 200, rawPull({ state: "closed", merged: true, merged_by: { login: "mikamboo" } })),
      on("POST", /\/repos\/o\/r\/pulls$/, 201, rawPull()),
    ]);
    expect((await github.findOpenPullRequest("agent/issue-1"))?.headSha).toBe("abc");
    expect(await github.findOpenPullRequest("none")).toBeNull();
    expect(await github.getPullRequest(5)).toMatchObject({ merged: true, mergedBy: "mikamboo", state: "closed" });
    await github.createPullRequest({ head: "agent/issue-1", base: "main", title: "T", body: "Closes #1", draft: true });
    expect(calls.at(-1)?.body).toEqual({ head: "agent/issue-1", base: "main", title: "T", body: `${OKALA_MARKER}\nCloses #1`, draft: true });
  });

  it("marks a draft ready through GraphQL, and skips a non-draft", async () => {
    const { github, calls } = adapter([
      on("GET", /\/pulls\/5$/, 200, rawPull()),
      on("GET", /\/pulls\/6$/, 200, rawPull({ number: 6, draft: false })),
      on("POST", /^\/graphql$/, 200, { data: { markPullRequestReadyForReview: { clientMutationId: null } } }),
    ]);
    await github.markReadyForReview(5);
    expect(calls[1]?.body).toMatchObject({ variables: { id: "PR_node5" } });
    await github.markReadyForReview(6);
    expect(calls.filter((c) => c.path === "/graphql")).toHaveLength(1);
  });

  it("closes a pull request without merging it", async () => {
    const { github, calls } = adapter([on("PATCH", /\/pulls\/5$/, 200, rawPull({ state: "closed" }))]);
    await github.closePullRequest(5);
    expect(calls[0]).toMatchObject({ method: "PATCH", path: "/repos/o/r/pulls/5", body: { state: "closed" } });

    const broken = adapter([on("PATCH", /\/pulls\/5$/, 403, { message: "Resource not accessible" })]);
    await expect(broken.github.closePullRequest(5)).rejects.toThrow(GitHubError);
  });

  it("publishes okala/checks and truncates long descriptions", async () => {
    const { github, calls } = adapter([on("POST", /\/statuses\/abc$/, 201, {})]);
    await github.setCommitStatus("abc", "failure", "x".repeat(200));
    const body = calls[0]?.body as { context: string; description: string; state: string };
    expect(body.context).toBe("okala/checks");
    expect(body.state).toBe("failure");
    expect(body.description).toHaveLength(140);
  });

  it("aggregates statuses and check runs, ignoring okala/checks", async () => {
    const cases: [unknown[], unknown[], string][] = [
      [[{ context: "okala/checks", state: "failure" }], [], "none"],
      [[{ context: "ci/legacy", state: "success" }], [{ name: "test", status: "completed", conclusion: "success" }], "success"],
      [[], [{ name: "test", status: "in_progress", conclusion: null }], "pending"],
      [[], [{ name: "lint", status: "completed", conclusion: "skipped" }, { name: "test", status: "completed", conclusion: "timed_out" }], "failure"],
      [[{ context: "ci/legacy", state: "error" }], [], "failure"],
      [[{ context: "ci/legacy", state: "pending" }], [], "pending"],
    ];
    for (const [statuses, runs, expected] of cases) {
      const { github } = adapter([
        on("GET", /\/commits\/abc\/status/, 200, { state: "x", statuses }),
        on("GET", /\/commits\/abc\/check-runs/, 200, { total_count: runs.length, check_runs: runs }),
      ]);
      expect(await github.ciState("abc")).toBe(expected);
    }
  });

  it("falls back to workflow runs when the token cannot read check runs (fine-grained PAT)", async () => {
    const forbidden = { message: "Resource not accessible by personal access token" };
    const cases: [unknown[], string][] = [
      [[{ name: "CI", status: "completed", conclusion: "success" }], "success"],
      [[{ name: "CI", status: "in_progress", conclusion: null }], "pending"],
      [[{ name: "CI", status: "completed", conclusion: "success" }, { name: "Docs", status: "completed", conclusion: "failure" }], "failure"],
      [[], "none"],
    ];
    for (const [runs, expected] of cases) {
      const { github, calls } = adapter([
        on("GET", /\/commits\/abc\/status/, 200, { state: "x", statuses: [] }),
        on("GET", /\/commits\/abc\/check-runs/, 403, forbidden),
        on("GET", /\/actions\/runs\?.*head_sha=abc/, 200, { total_count: runs.length, workflow_runs: runs }),
      ]);
      expect(await github.ciState("abc")).toBe(expected);
      expect(calls.some((c) => c.path.startsWith("/repos/o/r/actions/runs"))).toBe(true);
    }
  });

  it("names the missing permission when it can read neither check runs nor workflow runs", async () => {
    const forbidden = { message: "Resource not accessible by personal access token" };
    const { github } = adapter([
      on("GET", /\/commits\/abc\/status/, 200, { state: "x", statuses: [] }),
      on("GET", /\/commits\/abc\/check-runs/, 403, forbidden),
      on("GET", /\/actions\/runs/, 403, forbidden),
    ]);
    await expect(github.ciState("abc")).rejects.toThrow(/Actions: Read/);

    const broken = adapter([
      on("GET", /\/commits\/abc\/status/, 200, { state: "x", statuses: [] }),
      on("GET", /\/commits\/abc\/check-runs/, 500, { message: "boom" }),
    ]);
    await expect(broken.github.ciState("abc")).rejects.toThrow(GitHubError);
  });

  it("merges only at the expected sha and reports refusals", async () => {
    const ok = adapter([on("PUT", /\/pulls\/5\/merge$/, 200, { merged: true, sha: "def", message: "merged" })]);
    expect(await ok.github.merge(5, { method: "squash", sha: "abc", title: "T (#5)" })).toEqual({ merged: true, sha: "def", message: "merged" });
    expect(ok.calls[0]?.body).toEqual({ merge_method: "squash", sha: "abc", commit_title: "T (#5)" });

    await ok.github.merge(5, { method: "squash", sha: "abc", title: "T (#5)", body: "Okala-Job: issue-1" });
    expect(ok.calls[1]?.body).toMatchObject({ commit_message: "Okala-Job: issue-1" });

    const stale = adapter([on("PUT", /\/pulls\/5\/merge$/, 409, { message: "Head branch was modified." })]);
    expect(await stale.github.merge(5, { method: "squash", sha: "old" })).toEqual({ merged: false, sha: null, message: "Head branch was modified." });

    const broken = adapter([on("PUT", /\/pulls\/5\/merge$/, 403, { message: "Resource not accessible" })]);
    await expect(broken.github.merge(5, { method: "squash", sha: "abc" })).rejects.toThrow(/merge #5: Resource not accessible/);
  });

  it("wraps API failures with what okala was doing", async () => {
    const { github } = adapter([on("GET", /\/issues\/404$/, 404, { message: "Not Found" })]);
    await expect(github.getIssue(404)).rejects.toThrow("get issue #404: Not Found");
  });
});
