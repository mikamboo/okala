#!/usr/bin/env bash
# Replays the attacks of decision 023 with real OS users and real sudo rules.
#
# DISPOSABLE MACHINE ONLY (a CI runner, a container): it runs the real
# `okala install`, `auth` and `doctor`, then the attacks. It refuses to run
# where okala is installed already, and needs a system-wide Node.js. Run it after
# `pnpm build`:
#
#   sudo env "PATH=$PATH" OKALA_DISPOSABLE=1 bash test/isolation/run.sh
set -euo pipefail

[[ $EUID -eq 0 ]] || { echo "run with sudo" >&2; exit 1; }
[[ ${OKALA_DISPOSABLE:-} == 1 ]] || { echo "set OKALA_DISPOSABLE=1 to confirm this machine is disposable" >&2; exit 1; }
for path in /usr/local/lib/okala /etc/okala /etc/sudoers.d/okala /etc/sudoers.d/okala-test /usr/local/bin/okala; do
  [[ ! -e $path ]] || { echo "$path already exists: not a disposable machine" >&2; exit 1; }
done
for user in okala okala-agent okala-checks; do
  ! id -u "$user" >/dev/null 2>&1 || { echo "user $user already exists: not a disposable machine" >&2; exit 1; }
done

root="$(cd "$(dirname "$0")/../.." && pwd)"
lib=/usr/local/lib/okala
unset XDG_CONFIG_HOME # would point git at the caller's home

okala() { node "$root/dist/cli/index.js" "$@"; }

# Everything okala install owns: names, modes, owners and contents.
state() {
  for user in okala okala-agent okala-checks; do getent passwd "$user"; id "$user"; done
  find /home/okala /home/okala-agent /home/okala-checks /etc/okala /etc/sudoers.d/okala "$lib" /usr/local/bin/okala -printf '%p %M %u:%g\n' | sort
  find /etc/okala /etc/sudoers.d/okala "$lib" /usr/local/bin/okala -type f -print0 | sort -z | xargs -0 sha256sum
}

if okala install 2>/dev/null; then echo "okala install accepted no repository" >&2; exit 1; fi
if id -u okala >/dev/null 2>&1; then echo "a refused okala install created a user" >&2; exit 1; fi
okala install --repo o/r
first="$(state)"
/usr/local/bin/okala setup-users # its old name
diff <(echo "$first") <(state)
[[ -z "$(find "$lib" /etc/okala /etc/sudoers.d/okala /usr/local/bin/okala \( ! -user root -o ! -group root -o -perm /022 \) -print -quit)" ]]
echo "ok - okala install: a second run, by its old name, changes nothing"

token=/home/okala/.config/okala/tokens/o__r
if echo ghp_CLASSIC | okala auth github 2>/tmp/okala-auth.err; then echo "auth stored a classic token" >&2; exit 1; fi
grep -q 'fine-grained' /tmp/okala-auth.err
[[ ! -e $token ]] || { echo "auth left a refused token behind" >&2; exit 1; }
echo sk-ant-oat01-FAKE | okala auth claude
[[ "$(stat -c '%U %a' /home/okala-agent/.config/okala/claude-token)" == "okala-agent 600" ]]
echo "ok - auth: a refused token is never stored, a stored one is private"

sudo -u okala -H bash -c 'umask 077; mkdir -p ~/.config/okala/tokens; echo FAKE_FACTORY_TOKEN > ~/.config/okala/tokens/o__r'

# No GitHub token, so doctor must fail; the boundary itself must be green.
report="$(okala doctor --no-checks)" && { echo "doctor is green with a fake token" >&2; exit 1; }
echo "$report"
for line in 'user okala' 'user okala-agent' 'user okala-checks' "okala in $lib" 'sudo rules' 'secrets, seen by okala-agent' \
  'secrets, seen by okala-checks' 'sudo for okala-agent' 'sudo for okala-checks' 'spine, called by okala-agent'; do
  grep -qF "✓ $line:" <<<"$report" || { echo "doctor: expected ✓ $line" >&2; exit 1; }
done
grep -qF '✗ GitHub token for o/r:' <<<"$report"
# A hole must turn it red.
chmod 755 /home/okala
report="$(okala doctor --no-checks || true)"
grep -qF '✗ user okala:' <<<"$report"
okala install >/dev/null
echo "ok - doctor: green on the boundary, red on a fake token and on an open home"

# Test only: lets the scenario, which runs as okala, act as the agent.
echo 'okala ALL=(okala-agent) NOPASSWD: /bin/bash' > /etc/sudoers.d/okala-test
chmod 0440 /etc/sudoers.d/okala-test
visudo -cf /etc/sudoers.d/okala-test
install -m 0644 "$root/test/isolation/scenario.mjs" "$lib/scenario.mjs"
sudo -u okala-agent -H bash -c 'umask 077; mkdir -p ~/.claude; echo FAKE_CLAUDE_LOGIN > ~/.claude/.credentials.json'

cd /
sudo -u okala -H node "$lib/scenario.mjs"
bash "$root/test/isolation/session.sh"
bash "$root/test/isolation/upgrade.sh"
bash "$root/test/isolation/npm.sh"
