// Records which commit dist/ was built from, so that two builds of the same
// version can be told apart. Without git (a package, an archive), it records nothing.
import { execFileSync } from "node:child_process";
import { realpathSync, rmSync, writeFileSync } from "node:fs";
import { stderr } from "node:process";
import { URL, fileURLToPath } from "node:url";

const root = realpathSync(fileURLToPath(new URL("..", import.meta.url)));
const target = new URL("../dist/build.json", import.meta.url);
const git = (...args) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();

// Never leave the record of an earlier build next to a new one.
rmSync(target, { force: true });
try {
  // A copy inside someone else's repository must not borrow its commit.
  if (realpathSync(git("rev-parse", "--show-toplevel")) === root) {
    const [commit, date] = git("log", "-1", "--format=%H %cs").split(" ");
    const dirty = git("status", "--porcelain", "--untracked-files=no") !== "";
    writeFileSync(target, `${JSON.stringify({ commit, date, dirty })}\n`);
  }
} catch {
  stderr.write("build-info: no git here, okala --version will show no commit\n");
}
