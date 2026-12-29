/** `okala-admin`: runs inside one okala account, started by root for `okala auth` and `okala doctor`. */
import { userInfo } from "node:os";
import { OctokitGitHub } from "../github/octokit.js";
import { serveAdmin } from "../ops/admin.js";
import { realSystem } from "../ops/system.js";
import { installedRunner } from "./installed-runner.js";
import { serveOnce } from "./serve.js";

await serveOnce((frame) => {
  const { username: user, homedir: home } = userInfo();
  return serveAdmin({ user, home, system: realSystem, runner: installedRunner(home), now: () => Date.now(), github: ({ owner, repo }, token) => new OctokitGitHub({ owner, repo, token }) }, frame);
});
