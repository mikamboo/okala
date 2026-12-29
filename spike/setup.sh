#!/usr/bin/env bash
# Phase 0 spike, step 1: create the two OS users, the fake token and the sudo
# rule. Run once, with sudo, from the root of the okala clone:
#   sudo bash spike/setup.sh
set -euo pipefail

if [[ $EUID -ne 0 ]]; then
  echo "setup.sh: run with sudo" >&2
  exit 1
fi
here="$(cd "$(dirname "$0")" && pwd)"

for user in okala okala-agent; do
  if id -u "$user" >/dev/null 2>&1; then
    echo "user $user already exists"
  else
    useradd --create-home --shell /bin/bash "$user"
    echo "created user $user"
  fi
done

# The spine's private directory and a FAKE token, readable by `okala` only.
install -d -o okala -g okala -m 0700 /var/lib/okala
printf 'ghp_SPIKE_FAKE_TOKEN_not_a_real_secret\n' > /var/lib/okala/token
chown okala:okala /var/lib/okala/token
chmod 0600 /var/lib/okala/token
: > /var/lib/okala/stub.log
chown okala:okala /var/lib/okala/stub.log

install -m 0755 "$here/okala-stub" /usr/local/bin/okala-stub

# okala-agent may run the stub as okala, and nothing else.
rule_file="$(mktemp)"
trap 'rm -f "$rule_file"' EXIT
echo "okala-agent ALL=(okala) NOPASSWD: /usr/local/bin/okala-stub" > "$rule_file"
visudo -cf "$rule_file" >/dev/null
install -m 0440 "$rule_file" /etc/sudoers.d/okala-spike

echo
echo "Check: okala-agent can call the stub as okala"
sudo -u okala-agent sudo -n -u okala /usr/local/bin/okala-stub job ping
echo "Check: okala-agent cannot read the token"
if sudo -u okala-agent cat /var/lib/okala/token >/dev/null 2>&1; then
  echo "FAIL: okala-agent can read the token" >&2
  exit 1
fi
echo "ok: Permission denied, as expected"
echo
echo "Next: install Claude Code for okala-agent and log in (see spike/README.md, step 3)."
