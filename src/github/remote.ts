/** Reads `owner/repo` from a github.com remote URL (https, ssh or scp-like). */
export function parseGitHubRemote(url: string): { owner: string; repo: string } {
  const match = /^(?:https:\/\/(?:[^@/]+@)?github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(
    url.trim(),
  );
  if (match?.[1] === undefined || match[2] === undefined) {
    throw new Error(`${url.trim()} is not a github.com remote`);
  }
  return { owner: match[1], repo: match[2] };
}

/**
 * The canonical https URL of a repository. The spine fetches and pushes here
 * with its own token, whatever URL (ssh, embedded credentials...) `origin` has.
 */
export function githubHttpsUrl({ owner, repo }: { owner: string; repo: string }): string {
  return `https://github.com/${owner}/${repo}.git`;
}
