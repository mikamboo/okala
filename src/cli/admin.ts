/** `okala-admin`: runs inside one okala account, started by root for `okala auth` and `okala doctor`. */
import { userInfo } from "node:os";
import { fileURLToPath } from "node:url";
import { OctokitGitHub } from "../github/octokit.js";
import { serveAdmin } from "../ops/admin.js";
import { channelOf } from "../ops/build.js";
import { realSystem } from "../ops/system.js";
import { installedRunner } from "./installed-runner.js";
import { serveOnce } from "./serve.js";

await serveOnce((frame) => {
  const { username: user, homedir: home } = userInfo();
  return serveAdmin({ user, home, system: realSystem, runner: installedRunner(home), channel: channelOf(fileURLToPath(new URL("../..", import.meta.url))), now: () => Date.now(), github: ({ owner, repo }, token) => new OctokitGitHub({ owner, repo, token }) }, frame);
});
