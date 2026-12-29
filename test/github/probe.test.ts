import { describe, expect, it } from "vitest";
import { ProbeUnavailable, TokenRefused, probeToken } from "../../src/github/probe.js";

type Answer = [status: number, body?: unknown, headers?: Record<string, string>];
const healthy: Record<string, Answer> = {
  "/user": [200, { login: "bot" }, { "github-authentication-token-expiration": "2027-01-30 10:00:00 UTC" }],
  "/repos/o/r": [200, { private: true }],
};
const probe = (answers: Record<string, Answer> = {}, token = "github_pat_x", asked: string[] = []) =>
  probeToken({
    owner: "o", repo: "r", baseBranch: "main", token,
    fetch: (input) => {
      const path = new URL(input).pathname;
      asked.push(path);
      const [status, body, headers] = { ...healthy, ...answers }[path] ?? [200, {}];
      return Promise.resolve(new Response(JSON.stringify(body ?? {}), { status, headers: headers ?? {} }));
    },
  });

describe("probeToken", () => {
  it("reports the account, the expiry and the missing permissions", async () => {
    expect(await probe()).toEqual({ login: "bot", privateRepo: true, missing: [], expiresAt: "2027-01-30 10:00:00 UTC" });
    expect((await probe({ "/repos/o/r/issues": [403], "/repos/o/r/commits/main/status": [403] })).missing).toEqual(["Issues", "Commit statuses"]);
  });

  it("never sends a classic token to GitHub", async () => {
    const asked: string[] = [];
    await expect(probe({}, "ghp_classic", asked)).rejects.toThrow(/fine-grained/);
    expect(asked).toEqual([]);
  });

  it.each([
    [{ "/user": [401] }, /does not accept this token/],
    [{ "/user": [418] }, /answered 418 for the token's account/],
    [{ "/repos/o/r": [404] }, /no access to o\/r/],
    [{ "/repos/o/r/git/ref/heads/main": [404] }, /no branch main/],
    [{ "/repos/o/r/pulls": [418] }, /answered 418 for Pull requests/],
  ] as [Record<string, Answer>, RegExp][])("refuses the token on %o", async (answers, message) => {
    const error: unknown = await probe(answers).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(TokenRefused);
    expect((error as Error).message).toMatch(message);
  });

  it.each([404, 409])("names --base-branch when the branch is missing (%i), whatever else fails with it", async (status) => {
    const answers: Record<string, Answer> = { "/repos/o/r/git/ref/heads/main": [status], "/repos/o/r/commits/main/status": [422] };
    await expect(probe(answers)).rejects.toThrow(/no branch main.*okala install --repo o\/r --base-branch/s);
  });

  it("does not blame the token when GitHub cannot answer", async () => {
    for (const answer of [[503], [429], [403, {}, { "x-ratelimit-remaining": "0" }]] as Answer[]) {
      await expect(probe({ "/repos/o/r/issues": answer })).rejects.toBeInstanceOf(ProbeUnavailable);
    }
    const offline = probeToken({ owner: "o", repo: "r", baseBranch: "main", token: "github_pat_x", fetch: () => Promise.reject(new TypeError("fetch failed", { cause: new Error("ENOTFOUND") })) });
    await expect(offline).rejects.toThrow(/cannot reach api.github.com: ENOTFOUND/);
  });
});
