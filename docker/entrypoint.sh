#!/usr/bin/env bash
# At each start: puts back what the container lost, keeps what the volumes hold.
set -euo pipefail
rm -f /run/okala-ready

# The installed copy repairs itself without asking the projects' configs.
okala=/usr/local/lib/okala/dist/cli/index.js
[[ -f $okala ]] || okala=/opt/okala/dist/cli/index.js
node "$okala" install ${OKALA_REPO:+--repo "$OKALA_REPO"}

# Claude Code comes from Anthropic, not from this image (decision 058).
as_agent() { sudo -H -u okala-agent "$@"; }
wanted="$OKALA_CLAUDE_VERSION"
current="$(as_agent /home/okala-agent/.local/bin/claude --version 2>/dev/null | cut -d' ' -f1 || true)"
if [[ ! $wanted =~ ^[0-9]+\.[0-9]+\.[0-9]+(-[^[:space:]]+)?$ ]]; then
  # A word such as stable would never match, and be downloaded at every start.
  echo "OKALA_CLAUDE_VERSION must be a version number, such as 2.1.351, not '$wanted'. Claude Code was not changed (${current:-none} is there)." >&2
elif [[ $current != "$wanted" ]]; then
  echo "Claude Code $wanted: downloading it from Anthropic"
  if ! as_agent timeout 300 bash -c 'set -o pipefail; curl -fsSL https://claude.ai/install.sh | bash -s -- "$1"' -- "$wanted"; then
    echo "Claude Code $wanted was not installed (${current:-none} is there). Check the network, then: docker compose restart okala" >&2
  fi
fi

touch /run/okala-ready
echo "okala is ready"
exec "$@"
