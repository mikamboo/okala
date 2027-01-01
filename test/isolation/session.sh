#!/usr/bin/env bash
# One job from the issue to the merge, then `status`, `chat`, a stop and `schedule`,
# with real users and sudo rules. Called by run.sh, last: it replaces GitHub and
# Claude Code with fakes, and nothing else.
set -euo pipefail
[[ $EUID -eq 0 && ${OKALA_DISPOSABLE:-} == 1 ]] || { echo "called by test/isolation/run.sh only" >&2; exit 1; }

here="$(cd "$(dirname "$0")" && pwd)"
lib=/usr/local/lib/okala
agent=/home/okala-agent
session="$agent/.okala/o/job"
unit=/etc/systemd/system/okala-o__job
die() { echo "$*" >&2; exit 1; }

/usr/local/bin/okala install --repo o/job >/dev/null
install -m 0644 "$here/fake-job.mjs" "$lib/fake-job.mjs"
cat > "$lib/bin/okala-job" <<'SH'
#!/bin/bash
# Notes who called, then runs the real commands on a fake GitHub.
[[ "$1 $2" == "--repo o/job" ]] || { echo "unexpected: $*" >&2; exit 1; }
echo "$SUDO_USER>$(id -un) ${*:3}" >> ~/calls
exec node /usr/local/lib/okala/fake-job.mjs "$@"
SH
install -d -o okala-agent -g okala-agent "$agent/.local" "$agent/.local/bin"
install -o okala-agent -g okala-agent -m 0755 "$here/fake-claude.mjs" "$agent/.local/bin/claude"

issue() { (cd / && sudo -u okala -H node "$lib/fake-job.mjs" issue "$1"); }
run() { okala run --repo o/job "$@"; }
launches() { grep -c '"args"' "$agent/claude.log" || true; }
export OKALA_LEAK=secret

run > /tmp/okala-run.out
[[ ! -e $agent/claude.log ]] || die "Claude started with nothing for an agent to do"
echo "ok - run: nothing to do needs no Claude session"

issue "Say which round it is"
run | tee /tmp/okala-run.out || die "run failed: $(cat "$agent/claude.log")"
okala status --repo o/job | tee /tmp/okala-status.out
grep -qE 'issue-1 merged, round 2, .*\$1\.75' /tmp/okala-status.out
grep -qE 'Last session: approver on issue-1, .*\$0\.25, done' /tmp/okala-status.out
[[ "$(cut -d' ' -f1 /home/okala/calls | sort -u)" == "okala-agent>okala" ]]
echo "ok - run: one pass takes a job from the issue to the merge, through a second round, and books its cost"

node - "$agent/claude.log" "$session" <<'JS'
const assert = require("node:assert/strict");
const [, , path, session] = process.argv;
const entries = require("node:fs").readFileSync(path, "utf8").trim().split("\n").map((line) => JSON.parse(line));
const launches = entries.filter((entry) => entry.args);
assert.deepEqual(launches.map(({ agent }) => agent), ["intake", "spec-writer", "builder", "reviewer-code", "builder", "reviewer-code", "approver"]);
for (const { user, cwd, env } of launches) {
  assert.equal(user, "okala-agent");
  assert.equal(cwd, `${session}/worktrees/issue-1`);
  assert.ok(env.includes("CLAUDE_CODE_OAUTH_TOKEN"));
  assert.ok(!env.some((name) => /OKALA|SUDO/.test(name)), env.join(" "));
}
const reasons = (name) => entries.filter((entry) => entry.reasons && entry.agent === name).map((entry) => entry.reasons);
assert.match(reasons("spec-writer")[0][0], /not written your file/);
assert.match(reasons("spec-writer")[0][1], /cannot read/);
assert.match(reasons("builder")[0][0], /uncommitted changes/);
assert.match(reasons("builder")[0][1], /failed with exit code 1/);
assert.equal(reasons("builder")[0].length, 2);
JS
echo "ok - agents: each runs as okala-agent in the job's worktree, and cannot stop before its work holds"

log="$(sudo -u okala git -C /home/okala/job-remote log --format='%an|%(trailers:key=Okala-Round,valueonly,separator=%x2C)' main..agent/issue-1 -- test.sh)"
[[ "$log" == $'okala builder|2\nokala builder|1\nokala builder|1' ]] || die "commits: $log"
sudo -u okala git -C /home/okala/job-remote cat-file -e agent/issue-1:docs/specs/issue-1/spec.md
[[ -z "$(find "$session/sessions" -type f ! -perm 600)" && ! -e $session/okala.pid ]]
echo "ok - commits: signed by the builder, with their job and round, next to the spec"

node - "$session/activity.jsonl" <<'JS'
const assert = require("node:assert/strict");
const text = require("node:fs").readFileSync(process.argv[2], "utf8");
const events = text.trim().split("\n").map((line) => JSON.parse(line));
assert.equal(events[0].type, "run-started");
assert.deepEqual([events.at(-1).type, events.at(-1).healthy, events.at(-1).spentUsd], ["run-ended", true, 1.75]);
assert.deepEqual(events.filter((event) => event.type === "step-ended").map(({ agent, stage }) => agent ?? stage), ["intake", "spec-writer", "builder", "gate", "reviewer-code", "builder", "gate", "reviewer-code", "approver", "merging"]);
assert.deepEqual(events.filter((event) => event.type === "action").map(({ target }) => target), ["intake.md", "spec.md", "round-1/build.md", "round-1/review-code.md", "round-2/build.md", "round-2/review-code.md", "round-2/approve.md"]);
const [job] = events.filter((event) => event.type === "jobs").at(-1).board.jobs;
assert.deepEqual([job.title, job.stage, job.costUsd], ["Say which round it is", "merged", 1.75]);
assert.ok(!text.includes("not for the journal"));
JS
[[ "$(stat -c '%U %a' "$session/activity.jsonl")" == "okala-agent 600" ]]
echo "ok - journal: tells each step, tool and cost of the run, to okala-agent only"

okala watch --repo o/job > /tmp/okala-watch.out
grep -qF 'no run in progress' /tmp/okala-watch.out
grep -qE '✓ issue-1 +Say which round it is +merged .*\$1\.75' /tmp/okala-watch.out
[[ "$(grep -cE '✓ build +builder|✓ checks +script|✓ merge +script' /tmp/okala-watch.out)" == 5 ]] || die "watch: $(cat /tmp/okala-watch.out)"
echo "ok - watch: tells the last run as plain text when nobody is at the terminal"

issue "Second"
touch "$agent/limit"
if run > /tmp/okala-run.out; then die "a failed session went unnoticed"; fi
grep -qF 'session limit' /tmp/okala-run.out
before="$(launches)"
run | grep -qF 'Next try in'
[[ "$(launches)" == "$before" ]] || die "an agent that moved nothing was started again at once"
rm "$agent/limit"
code=0; okala chat --repo o/job || code=$?
[[ $code == 7 ]] || die "chat: exit $code"
tail -n 1 "$agent/claude.log" | grep -qF '"--permission-mode","default"'
echo "ok - run: no useless repeat after a failure; chat asks before it acts"

touch "$agent/hang"
run --force > /tmp/okala-stop.out 2>&1 & running=$!
for _ in $(seq 100); do [[ -s $agent/grandchild ]] && break; sleep 0.1; done
reads="$(grep -c ' work$' /home/okala/calls)"
{ sleep 4; printf q; sleep 1; } | script -qec 'stty cols 118 rows 40; okala watch --repo o/job' /dev/null > /tmp/okala-live.out || die "watch: $(cat /tmp/okala-live.out)"
grep -qF 'intake is working' /tmp/okala-live.out || die "watch does not show the agent at work: $(cat /tmp/okala-live.out)"
grep -qF ']8;;https://github.com/o/job/issues/3' /tmp/okala-live.out
[[ "$(grep -c ' work$' /home/okala/calls)" == "$reads" ]] || die "watch read GitHub during a run"
for _ in $(seq 20); do pgrep -f 'dist/cli/session.js watch' >/dev/null || break; sleep 0.1; done
! pgrep -f 'dist/cli/session.js watch' >/dev/null || die "the reader survived the view"
okala watch --web --repo o/job > /tmp/okala-web.out & page=$!
for _ in $(seq 100); do grep -q Ctrl /tmp/okala-web.out && break; sleep 0.1; done
url="$(head -n 1 /tmp/okala-web.out)"
curl -fsS "$url" | grep -qF '<title>okala watch</title>' || die "no page at $url"
curl -fsS "${url}web/page.js" "${url}web/view.js" "${url}web/markdown.js" "${url}core/present.js" "${url}style.css" >/dev/null
timeout 2 curl -fsSN "${url}events" > /tmp/okala-events.out || true
grep -qF '"agent":"intake"' /tmp/okala-events.out || die "the page gets no state: $(cat /tmp/okala-events.out)"
[[ "$(curl -s -o /dev/null -w '%{http_code}' "${url%/*/}/events")" == 404 ]] || die "the page answers without its token"
curl -fsS "${url}file?job=issue-1&path=spec.md" | grep -qF 'agent: spec-writer' || die "the page cannot open what an agent wrote"
[[ "$(curl -s -o /dev/null -w '%{http_code}' "${url}file?job=issue-1&path=job.json")" == 404 ]] || die "the page opens a file it does not show"
kill -TERM "$page"; wait "$page" || die "watch --web did not stop cleanly"
for _ in $(seq 20); do pgrep -f 'dist/cli/session.js watch' >/dev/null || break; sleep 0.1; done
! pgrep -f 'dist/cli/session.js watch' >/dev/null || die "the reader survived the page"
kill -0 "$running" || die "leaving the view stopped the run"
echo "ok - watch: shows the agent at work, in a terminal and on a page, reads nothing on GitHub, and leaves the run alone"
pkill -TERM -u okala-agent -f 'dist/cli/session.js run' || die "no session to stop"
code=0; wait "$running" || code=$?
[[ $code == 1 ]] || die "stopped run: exit $code: $(cat /tmp/okala-stop.out)"
# A zombie is dead: only waiting for this machine's init to collect it.
state="$(ps -o stat= -p "$(cat "$agent/grandchild")" || true)"
[[ -z $state || $state == Z* ]] || die "a process of the session survived ($state)"
[[ ! -e $session/okala.pid ]]
rm "$agent/hang"
echo "ok - run: a stop ends Claude and what it started"

# A person with full sudo rights, for a password they are never given here.
id -u okala-dev >/dev/null 2>&1 || useradd --create-home okala-dev
echo 'okala-dev ALL=(ALL:ALL) ALL' > /etc/sudoers.d/okala-dev
chmod 0440 /etc/sudoers.d/okala-dev
# setsid: without a terminal, sudo cannot ask and says so.
dev() { (cd / && setsid -w setpriv --reuid okala-dev --regid okala-dev --clear-groups env HOME=/home/okala-dev NODE_OPTIONS=--no-warnings "$@") 2>&1; }
enter() { dev sudo -n -H -u okala-agent "$@"; }
# sudo itself must refuse: sudo and sudo-rs (Ubuntu 26.04) word it differently, okala's own errors start with "okala:".
asks() {
  local said
  if said="$("$@")"; then die "no password asked: $*"; fi
  if ! grep -qE '^sudo(-rs)?: ' <<<"$said" || grep -qE '^(okala: |okala run on|o/job|issue-|[✓!✗] )' <<<"$said"; then die "$*: $said"; fi
}
asks dev okala status
if (unset SUDO_USER; okala passwordless) 2>/dev/null; then die "root got the passwordless right"; fi
SUDO_USER=okala-dev okala passwordless
SUDO_USER=okala-dev okala passwordless | grep -qF 'already on'
[[ "$(stat -c '%U %a' /etc/sudoers.d/okala-passwordless)" == "root 440" ]]
visudo -c >/dev/null
okala doctor --no-checks > /tmp/okala-doctor.out || true
grep -qF '✓ okala without password: run, watch and status, for okala-dev' /tmp/okala-doctor.out || die "$(cat /tmp/okala-doctor.out)"
# The fake spine only knows o/job, so the other repository makes the bare command fail, after the password.
said="$(dev okala status || true)"
grep -qF 'issue-1 merged' <<<"$said" || die "status: $said"
dev okala status --repo O/JOB | grep -qF 'issue-1 merged' || die "status --repo: $(dev okala status --repo O/JOB)"
dev okala watch --repo o/job | grep -qF 'no run in progress' || die "watch: $(dev okala watch --repo o/job)"
said="$(dev okala run --repo o/job || true)"
grep -qE 'issue-|Nothing more to do' <<<"$said" || die "run: $said"
asks dev okala run --repo o/job --force
asks dev okala chat --repo o/job
for words in "" "run" "run --repo o/job --force" "run --repo o/job --repo o/r" "chat --repo o/job" "verify --repo o/job --job x --agent x --file x --checks /tmp/x --minutes 1"; do
  # shellcheck disable=SC2086
  asks enter "$lib/bin/okala-session" $words
done
asks enter /bin/bash -c id
asks enter "$lib/bin/okala-admin"
asks enter --preserve-env=NODE_OPTIONS "$lib/bin/okala-session" status
asks enter NODE_OPTIONS=--inspect "$lib/bin/okala-session" status
asks dev sudo -n -u okala "$lib/bin/okala-job" summary
asks dev sudo -n okala doctor
okala passwordless --off
asks dev okala status
[[ "$(okala passwordless --off)" == "✓ Nothing to turn off: it was not on." ]]
echo "ok - passwordless: opens run, watch and status to one person, and nothing else; --off takes it back"

if [[ ! -d /run/systemd/system ]]; then
  code=0; okala schedule --repo o/job 2>/tmp/okala-schedule.err || code=$?
  [[ $code == 2 ]] && grep -q 'systemd=true' /tmp/okala-schedule.err
  [[ ! -e $unit.timer ]]
  echo "skip - schedule: no systemd on this machine, and it says so"
  exit 0
fi
okala schedule --repo o/job
okala schedule --repo o/job
[[ "$(systemctl is-active okala-o__job.timer) $(systemctl is-enabled okala-o__job.timer)" == "active enabled" ]]
grep -qx 'OnUnitInactiveSec=20m' "$unit.timer"
systemd-analyze verify "$unit.service" "$unit.timer"
rm -f "$session/stalls.json"
before="$(launches)"
systemctl start okala-o__job.service || { journalctl -u okala-o__job.service --no-pager; exit 1; }
[[ "$(launches)" -gt "$before" ]] || die "the service started no agent"
[[ "$(systemctl show okala-o__job.timer -p NextElapseUSecMonotonic --value)" != infinity ]] || die "the timer has no next run"
okala schedule --repo o/job --off
[[ ! -e $unit.timer && ! -e $unit.service ]]
! systemctl is-active --quiet okala-o__job.timer
[[ "$(okala schedule --repo o/job --off)" == "✓ There was no timer to remove." ]]
echo "ok - schedule: systemd runs the agents as okala-agent, and --off leaves nothing"

# An upgrade from the clone, with a timer and somebody at work. Last: it removes the fakes.
upgrade() { node "$here/../../dist/cli/index.js" install; }
okala schedule --repo o/job --every 45m
# Its input stays open without a pipe, so that `wait` below does not sit out the sleep.
(cd / && sudo -u okala-agent "$lib/bin/okala-session" watch --repo o/job) < <(sleep 30) >/dev/null 2>&1 &
for _ in {1..50}; do pgrep -f "^\S*node $lib/dist/cli/session.js watch" >/dev/null && break; sleep 0.2; done
if upgrade 2>/tmp/okala-upgrade.err; then die "okala install replaced okala while it was at work"; fi
grep -qF 'okala is working (okala watch for o/job)' /tmp/okala-upgrade.err || die "$(cat /tmp/okala-upgrade.err)"
[[ -e $lib/fake-job.mjs ]] || die "a refused upgrade replaced okala"
systemctl is-active --quiet okala-o__job.timer || die "a refused upgrade left the timer stopped"
pkill -f "^\S*node $lib/dist/cli/session.js watch"
wait || true
upgrade
[[ ! -e $lib/fake-job.mjs ]] || die "the upgrade did not replace okala"
systemctl is-active --quiet okala-o__job.timer || die "the upgrade left the timer stopped"
grep -qx 'OnUnitInactiveSec=45m' "$unit.timer"
okala schedule --off
echo "ok - upgrade: refused while okala works, then done, and the timer keeps its interval"
