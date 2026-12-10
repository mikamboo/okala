import { describe, expect, it } from "vitest";
import { githubHttpsUrl, parseGitHubRemote } from "../../src/github/remote.js";

describe("parseGitHubRemote", () => {
  it.each([
    ["https://github.com/mikamboo/okala-sandbox.git", "mikamboo", "okala-sandbox"],
    ["https://github.com/mikamboo/okala-sandbox", "mikamboo", "okala-sandbox"],
    ["git@github.com:mikamboo/okala-sandbox.git", "mikamboo", "okala-sandbox"],
    ["ssh://git@github.com/mikamboo/okala.sandbox.git", "mikamboo", "okala.sandbox"],
    ["https://x-access-token:abc@github.com/o/r.git\n", "o", "r"],
  ])("reads %s", (url, owner, repo) => {
    expect(parseGitHubRemote(url)).toEqual({ owner, repo });
  });

  it("refuses other hosts and shapes", () => {
    expect(() => parseGitHubRemote("https://gitlab.com/o/r.git")).toThrow(/not a github.com remote/);
    expect(() => parseGitHubRemote("/tmp/bare")).toThrow(/not a github.com remote/);
  });
});

describe("githubHttpsUrl", () => {
  it("builds the canonical https URL the spine pushes to, whatever the origin shape", () => {
    expect(githubHttpsUrl({ owner: "mikamboo", repo: "okala.sandbox" })).toBe("https://github.com/mikamboo/okala.sandbox.git");
  });
});
