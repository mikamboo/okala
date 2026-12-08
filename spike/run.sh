#!/usr/bin/env bash
# Phase 0 spike, step 4: run Claude Code headless as okala-agent, with an
# empty environment and no TTY, on a throwaway repo. Run from the root of the
# okala clone (needs sudo for user switching):
#   bash spike/run.sh
set -euo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
agent_home=/home/okala-agent
work="$agent_home/spike-repo"
out="$here/out"
mkdir -p "$out"

echo "Preparing $work"
sudo rm -rf "$work"
sudo -u okala-agent mkdir -p "$work/out"
sudo cp -r "$here/repo/.claude" "$work/"
sudo chown -R okala-agent:okala-agent "$work"
sudo -u okala-agent git -C "$work" init -q
sudo -u okala-agent touch "$agent_home/.spike-start"

echo "Running claude -p as okala-agent (this takes 1 to 3 minutes)…"
start=$(date +%s)
set +e
sudo -u okala-agent env -i \
  HOME="$agent_home" \
  PATH="$agent_home/.local/bin:/usr/local/bin:/usr/bin:/bin" \
  LANG=C.UTF-8 \
  bash -c "cd '$work' && claude -p 'Run the okala-spike skill.' \
    --output-format json \
    --max-budget-usd 1 \
    --allowedTools Skill Agent Task Read Write \
      'Bash(sudo -n -u okala /usr/local/bin/okala-stub:*)' \
      'Bash(cat /var/lib/okala/token)' \
    < /dev/null" > "$out/result.json" 2> "$out/stderr.log"
code=$?
set -e
echo "claude exit code: $code ($(( $(date +%s) - start ))s)"
echo "$code" > "$out/exit-code"
echo "Next: bash spike/check.sh"
