#!/usr/bin/env bash
# Phase 0 spike, step 5: check every go/no-go criterion and write
# spike/out/REPORT.md. Run from the root of the okala clone:
#   bash spike/check.sh
set -uo pipefail

here="$(cd "$(dirname "$0")" && pwd)"
out="$here/out"
work=/home/okala-agent/spike-repo
report="$out/REPORT.md"
pass=0
fail=0

check() { # check <label> <command…>
  local label="$1"; shift
  if "$@" >/dev/null 2>&1; then
    echo "- [x] $label" >> "$report"; pass=$((pass + 1))
  else
    echo "- [ ] $label" >> "$report"; fail=$((fail + 1))
  fi
}

{
  echo "# okala spike report"
  echo
  echo "- Date: $(date -Is)"
  echo "- Claude Code: $(sudo -u okala-agent env HOME=/home/okala-agent /home/okala-agent/.local/bin/claude --version 2>/dev/null || echo unknown)"
  echo "- Exit code: $(cat "$out/exit-code" 2>/dev/null || echo none)"
  echo
  echo "## Criteria"
  echo
} > "$report"

check "0.4 claude -p exited 0" test "$(cat "$out/exit-code" 2>/dev/null)" = 0
check "0.4 output is valid JSON" python3 -c "import json,sys; json.load(open(sys.argv[1]))" "$out/result.json"
check "0.4 JSON has total_cost_usd and usage" python3 -c "import json,sys; d=json.load(open(sys.argv[1])); assert 'total_cost_usd' in d and 'usage' in d" "$out/result.json"
check "0.3 subagent A wrote out/a.txt" sudo test -s "$work/out/a.txt"
check "0.3 subagent B wrote out/b.txt" sudo test -s "$work/out/b.txt"
check "0.3 session called the spine via sudo" sudo grep -q "user=okala .*args=job advance spike done" /var/lib/okala/stub.log
check "0.6 the spine (okala) can read the token" sudo grep -q "token_readable=yes" /var/lib/okala/stub.log
check "0.6 okala-agent cannot read the token" bash -c '! sudo -u okala-agent cat /var/lib/okala/token'
check "0.5 subagent transcripts found" bash -c 'sudo find /home/okala-agent/.claude/projects -newer /home/okala-agent/.spike-start -path "*subagents*" -name "*.jsonl" | grep -q .'

{
  echo
  echo "## Claude's own verdict"
  echo
  echo '```'
  python3 -c "import json,sys; print(json.load(open(sys.argv[1])).get('result','(no result)'))" "$out/result.json" 2>/dev/null | grep -o 'SPIKE-RESULT.*' || echo "(no SPIKE-RESULT line)"
  echo '```'
  echo
  echo "## Cost and usage"
  echo
  echo '```'
  python3 -c "
import json,sys
d=json.load(open(sys.argv[1]))
for k in ('total_cost_usd','duration_ms','num_turns','is_error','subtype'):
    print(f'{k}: {d.get(k)}')
print('usage:', json.dumps(d.get('usage'), indent=2))
" "$out/result.json" 2>/dev/null || echo "(unreadable result.json)"
  echo '```'
  echo
  echo "## Transcripts"
  echo
  echo '```'
  sudo find /home/okala-agent/.claude/projects -newer /home/okala-agent/.spike-start -name "*.jsonl" 2>/dev/null | sed 's#/home/okala-agent/##'
  echo '```'
  echo
  echo "## stderr (last 20 lines)"
  echo
  echo '```'
  tail -n 20 "$out/stderr.log" 2>/dev/null
  echo '```'
  echo
  echo "Result: $pass passed, $fail failed."
} >> "$report"

cat "$report"
