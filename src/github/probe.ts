/** Checks a factory token against GitHub, reading only. */

export interface TokenReport {
  readonly login: string;
  readonly privateRepo: boolean;
  /** Read permissions the token lacks, by their name in GitHub's settings. */
  readonly missing: readonly string[];
  readonly expiresAt: string | null;
}

export class TokenRefused extends Error {
  override readonly name = "TokenRefused";
}

/** GitHub could not answer; this says nothing about the token. */
export class ProbeUnavailable extends Error {
  override readonly name = "ProbeUnavailable";
}

const PROBES: readonly (readonly [permission: string, path: string])[] = [
  ["Issues", "issues?per_page=1"],
  ["Pull requests", "pulls?per_page=1"],
  ["Actions", "actions/runs?per_page=1"],
];

export async function probeToken(options: { owner: string; repo: string; token: string; baseBranch: string; fetch?: typeof globalThis.fetch }): Promise<TokenReport> {
  const { owner, repo, token } = options;
  if (!token.startsWith("github_pat_")) throw new TokenRefused("this is not a fine-grained personal access token (github_pat_…)");
  const send = options.fetch ?? globalThis.fetch;
  const get = async (path: string): Promise<Response> => {
    let response: Response;
    try {
      response = await send(`https://api.github.com/${path}`, {
        headers: { authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "user-agent": "okala" },
        signal: AbortSignal.timeout(20_000),
      });
    } catch (error) {
      const cause = error instanceof Error && error.cause instanceof Error ? error.cause.message : String(error);
      throw new ProbeUnavailable(`cannot reach api.github.com: ${cause}`);
    }
    const limited = response.status === 429 || (response.status === 403 && response.headers.get("x-ratelimit-remaining") === "0");
    if (limited) throw new ProbeUnavailable("GitHub's rate limit is reached; try again later");
    if (response.status >= 500) throw new ProbeUnavailable(`GitHub is failing (${String(response.status)}); try again later`);
    return response;
  };
  const expected = (response: Response, what: string): Response => {
    if (!response.ok) throw new TokenRefused(`GitHub answered ${String(response.status)} for ${what}`);
    return response;
  };

  const user = await get("user");
  if (user.status === 401) throw new TokenRefused("GitHub does not accept this token (expired, revoked or mistyped)");
  const { login } = (await expected(user, "the token's account").json()) as { login: string };
  const name = `${owner}/${repo}`;
  const found = await get(`repos/${name}`);
  if (found.status === 404) throw new TokenRefused(`this token has no access to ${name}`);
  const { private: privateRepo } = (await expected(found, name).json()) as { private: boolean };

  // First: without the branch, the other answers would blame the token. An empty repository answers 409.
  const contents = `git/ref/heads/${options.baseBranch}`;
  const branch = await get(`repos/${name}/${contents}`);
  if (branch.status === 404 || branch.status === 409) {
    throw new TokenRefused(`${name} has no branch ${options.baseBranch}, or the token cannot read Contents. If its base branch has another name: sudo okala install --repo ${name} --base-branch <branch>`);
  }

  const missing: string[] = [];
  const probes = [...PROBES, ["Commit statuses", `commits/${encodeURIComponent(options.baseBranch)}/status`], ["Contents", contents]] as const;
  for (const [permission, path] of probes) {
    const { status } = path === contents ? branch : await get(`repos/${name}/${path}`);
    if (status === 403) missing.push(permission);
    else if (status !== 200) throw new TokenRefused(`GitHub answered ${String(status)} for ${permission} on ${name}`);
  }
  return { login, privateRepo, missing, expiresAt: user.headers.get("github-authentication-token-expiration") };
}
