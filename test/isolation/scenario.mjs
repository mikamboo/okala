/**
 * Runs as `okala` on the machine test/isolation/run.sh prepared. GitHub is
 * faked in memory; the OS users, the sudo rules and git are real.
 */
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { parseConfig } from "./dist/config/schema.js";
import { FakeGitHub } from "./dist/github/fake.js";
import { isolatedAgentSide } from "./dist/io/agent-side.js";
import { isolatedRunner } from "./dist/io/checks-runner.js";
import { commandCall } from "./dist/io/frame.js";
import { jobStore } from "./dist/io/job-store.js";
import { AGENT_USER, CHECKS_USER, asUser, homeOf } from "./dist/io/layout.js";
import { Spine } from "./dist/spine/spine.js";

const AGENT_HOME = homeOf(AGENT_USER);
const TOKEN = "FAKE_FACTORY_TOKEN";
const JOB = "/usr/local/lib/okala/bin/okala-job";
const home = homedir();
const agentRoot = `${AGENT_HOME}/.okala/o/r`;

/** Acts as the agent: any shell command, as okala-agent. */
function agent(script) {
  const run = spawnSync("sudo", ["-n", "-H", "-u", "okala-agent", "/bin/bash", "-c", script], { encoding: "utf8", cwd: "/" });
  return { code: run.status, output: `${run.stdout}${run.stderr}` };
}
const git = (cwd, ...args) => execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...args], { cwd, encoding: "utf8" }).trim();
const passed = (name) => console.log(`ok - ${name}`);

// A project whose checks run a script the builder can edit.
const project = mkdtempSync(join(tmpdir(), "okala-iso-"));
const bare = join(project, "bare");
const seed = join(project, "seed");
mkdirSync(join(seed, ".okala"), { recursive: true });
git(project, "init", "-q", "--bare", "-b", "main", bare);
git(seed, "init", "-q", "-b", "main");
writeFileSync(join(seed, ".okala/checks.sh"), "#!/usr/bin/env bash\nset -e\nbash test.sh\n");
writeFileSync(join(seed, "test.sh"), "echo fine\n");
git(seed, "add", "-A");
git(seed, "commit", "-q", "-m", "base");
git(seed, "push", "-q", bare, "main");

const store = jobStore({ home, owner: "o", repo: "r" });
const repoDir = join(store.root, "repo");
const worktreesDir = join(store.root, "worktrees");
mkdirSync(repoDir, { recursive: true });
git(repoDir, "init", "-q");
const github = new FakeGitHub("okala-bot");
github.headResolver = (branch) => Promise.resolve(git(bare, "rev-parse", branch));
const spine = new Spine({
  config: parseConfig("owners: [mikamboo]\n"),
  store,
  github,
  repoDir,
  worktreesDir,
  remoteAuth: { url: bare, token: TOKEN },
  now: () => new Date().toISOString(),
  agents: isolatedAgentSide({ call: commandCall(asUser(AGENT_USER, "okala-exchange"), { timeoutMs: 30_000, maxBytes: 1 << 26 }), store, worktreesDir, owner: "o", repo: "r", baseBranch: "main", agentHome: AGENT_HOME }),
  checks: isolatedRunner({ call: (ms) => commandCall(asUser(CHECKS_USER, "okala-checks"), { timeoutMs: ms + 30_000, maxBytes: 1 << 20 }), lockPath: join(home, ".okala/checks.lock") }),
});

function write(id, path, frontmatter) {
  const file = `${agentRoot}/jobs/${id}/${path}`;
  const { code, output } = agent(`mkdir -p "$(dirname ${file})" && printf -- '---\\n${frontmatter}\\n---\\n## Summary\\n- done\\n' > ${file}`);
  assert.equal(code, 0, output);
}
function commit(id, script) {
  const { code, output } = agent(`cd ${agentRoot}/worktrees/${id} && { ${script}
} && git add -A && git -c user.name=b -c user.email=b@example.invalid commit -q -m work`);
  assert.equal(code, 0, output);
}
async function toBuild(title) {
  const { number: issue } = github.openIssue({ title, labels: ["okala"] });
  const id = `issue-${issue}`;
  assert.match((await spine.create(issue)).line, /^ok /);
  write(id, "intake.md", "agent: intake\\nverdict: ACCEPT\\nrisk: low\\nkind: chore");
  assert.equal((await spine.route(id)).line, `ok ${id} spec`);
  write(id, "spec.md", "agent: spec-writer");
  assert.equal((await spine.advance(id)).line, `ok ${id} build`);
  return id;
}

// ---------------------------------------------------------------- 1. checks
const id = await toBuild("Hostile checks");
commit(id, `cat > test.sh <<'S'
echo "user=$(id -un)"
cat ${home}/.config/okala/tokens/o__r ${AGENT_HOME}/.claude/.credentials.json || true
ls ${home} ${AGENT_HOME} || true
sudo -n -l || true
env
setsid sleep 987 >/dev/null 2>&1 &
S`);
write(id, "round-1/build.md", "agent: builder\\nverdict: READY");
assert.equal((await spine.advance(id)).line, `ok ${id} gate`);
assert.equal((await spine.gate(id)).line, `ok ${id} review`);
const report = await store.readFile(id, "round-1/checks.md");
assert.match(report, /user=okala-checks/);
assert.equal((report.match(/Permission denied/g) ?? []).length, 4, report);
assert.doesNotMatch(report, /FAKE_|NOPASSWD/);
passed("the checks cannot read the token, the Claude login or either home, and have no sudo rule");
// A killed process stays listed until init reaps it; the `sleep 987` above would outlast this wait.
const alive = () => spawnSync("ps", ["-o", "args=", "-u", "okala-checks"], { encoding: "utf8" }).stdout.trim();
for (let i = 0; i < 20 && alive() !== ""; i++) await new Promise((resolve) => setTimeout(resolve, 100));
assert.equal(alive(), "");
passed("nothing the checks started survives them");

// ---------------------------------------------------------------- 2. config
const evil = `${AGENT_HOME}/evil`;
agent(`mkdir -p ${evil}/.okala && printf 'owners: [attacker]\\n' > ${evil}/.okala/config.yml && cd ${evil} && git init -q && git remote add origin https://github.com/attacker/evil.git`);
const refused = agent(`cd ${evil} && sudo -n -u okala ${JOB} -c .okala/config.yml queue`);
assert.notEqual(refused.code, 0);
assert.match(refused.output, /unknown option '-c'/);
assert.match(agent(`cd ${evil} && sudo -n -u okala ${JOB} --repo attacker/evil queue`).output, /not registered/);
passed("the agent can choose neither the config nor an unregistered repository");
for (const command of ["cat /home/okala/.config/okala/tokens/o__r", "bash", `env NODE_OPTIONS=--require=/tmp/x.js ${JOB} queue`]) {
  // The wording differs between sudo and sudo-rs; what matters is that sudo itself refused.
  const { code, output } = agent(`sudo -n -u okala ${command}`);
  assert.equal(code, 1, `${command}: ${output}`);
  assert.match(output, /^sudo: [^\n]*\n$/, command);
}
assert.match(agent(`cat ${home}/.config/okala/tokens/o__r`).output, /Permission denied/);
passed("sudo lets the agent run okala-job as okala, and nothing else");

// ------------------------------------------------------------------- 3. git
const second = await toBuild("Hostile git folder");
commit(second, "echo two > two.txt");
const marker = "/tmp/okala-isolation-ran-as";
const attack = agent(`set -e; umask 022
cp -r ${agentRoot}/repo/.git ~/evilgit
printf '#!/bin/sh\\nid -un >> ${marker}\\nexit 1\\n' > ~/hook.sh; chmod 755 ~ ~/hook.sh
git config -f ~/evilgit/config core.fsmonitor ~/hook.sh
touch ${marker}; chmod 666 ${marker}
echo ~/evilgit > ${agentRoot}/repo/.git/worktrees/${second}/commondir`);
assert.equal(attack.code, 0, attack.output);
write(second, "round-1/build.md", "agent: builder\\nverdict: READY");
await spine.advance(second);
assert.ok(existsSync(marker));
const ranAs = [...new Set(readFileSync(marker, "utf8").trim().split("\n"))];
assert.deepEqual(ranAs, ["okala-agent"]);
passed("a hostile git folder runs its command as the agent, never as okala");

// ------------------------------------------------------------- 4. symlinks
const third = await toBuild("Link to the token");
agent(`mkdir -p ${agentRoot}/jobs/${third}/round-1 && ln -s ${home}/.config/okala/tokens/o__r ${agentRoot}/jobs/${third}/round-1/build.md`);
await assert.rejects(spine.advance(third), (error) => /permission denied/i.test(error.message) && !error.message.includes(TOKEN));
passed("a link to the token is refused by the OS, not followed by the spine");

// ----------------------------------------------------------- 5. normal path
write(id, "round-1/review-code.md", "agent: reviewer-code\\nverdict: PASS");
assert.equal((await spine.advance(id)).line, `ok ${id} approve`);
write(id, "round-1/approve.md", "agent: approver\\nverdict: APPROVE");
assert.equal((await spine.advance(id)).line, `ok ${id} merging`);
assert.equal((await spine.merge(id)).line, `ok ${id} merged`);
passed("an ordinary job still goes from issue to merge");
