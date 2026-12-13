# Session helpers for driving okala by hand (docs/getting-started.md, docs/testing-m2.md).
# Source it in every new terminal, from bash or zsh:
#
#   source ~/okala/scripts/m2-env.sh
#
# Override OKALA_HOME, M2_OWNER or M2_REPO before sourcing if your paths differ.

OKALA_HOME="${OKALA_HOME:-$HOME/okala}"
M2_OWNER="${M2_OWNER:-mikamboo}"
M2_REPO="${M2_REPO:-okala-sandbox}"

alias okala="node $OKALA_HOME/dist/cli/index.js"
J="$HOME/.okala/$M2_OWNER/$M2_REPO/jobs"
WT="$HOME/.okala/$M2_OWNER/$M2_REPO/worktrees"
export J WT

if [ -z "${OKALA_GITHUB_TOKEN:-}" ]; then
  printf 'OKALA_GITHUB_TOKEN (input hidden): '
  read -rs OKALA_GITHUB_TOKEN
  echo
  export OKALA_GITHUB_TOKEN
fi

# af <job> <file> <yaml lines…>: writes an agent output file by hand (you play the agent).
af() {
  local id=$1 file=$2; shift 2
  mkdir -p "$(dirname "$J/$id/$file")"
  { echo '---'; printf '%s\n' "$@"; echo '---'; echo '## Summary'; echo '- written by hand for M2'; } > "$J/$id/$file"
}

# commit_in <job> <file> <content>: commits in the job worktree, as the builder would.
commit_in() {
  local id=$1 file=$2 content=$3
  if [ ! -e "$WT/$id/.git" ]; then
    echo "commit_in: $id has no worktree; run okala job create first (okala job summary lists the jobs)" >&2
    return 1
  fi
  mkdir -p "$(dirname "$WT/$id/$file")"
  printf '%s\n' "$content" > "$WT/$id/$file"
  git -C "$WT/$id" add -A && git -C "$WT/$id" commit -qm "M2: $file"
}

# job_next <job>: prints the job's stage and the next thing to do.
# Mirrors the stage → command rules of src/spine/spine.ts; it only reads job.json.
job_next() {
  local id=$1
  if [ ! -f "$J/$id/job.json" ]; then
    echo "job_next: no job $id in $J (okala job summary lists the jobs)" >&2
    return 1
  fi
  node -e '
    const job = JSON.parse(require("fs").readFileSync(process.argv[1], "utf8"));
    const id = job.id, r = `round-${job.round}`;
    const last = [...job.history].reverse().find((t) => t.to === job.stage);
    const next = {
      intake: `write intake.md (you are the intake agent), then: okala job route ${id}`,
      spec: `write spec.md (you are the spec-writer), then: okala job advance ${id}`,
      design: `write design.md (you are the architect), then: okala job advance ${id}`,
      build: `commit_in ${id} <file> <content>, write ${r}/build.md (you are the builder), then: okala job advance ${id}`,
      gate: `no file to write (the checks run), just: okala job gate ${id}`,
      review: `write ${r}/review-<name>.md for each reviewer, then: okala job advance ${id}`,
      approve: `write ${r}/approve.md (you are the approver), then: okala job advance ${id}`,
      merging: `okala job merge ${id} (run it again if it answers waiting)`,
      "needs-info": `the author answers on the issue, then: okala job sync`,
      "needs-human": `comment /approve, /revise <feedback>, /retry or /reject <reason> on the issue (or merge the PR yourself at G3), then: okala job sync`,
      merged: "nothing: the job is done (merged)",
      rejected: "nothing: the job is done (rejected)",
    }[job.stage] ?? "unknown stage";
    console.log(`${id}: stage ${job.stage}, round ${job.round}` +
      (job.routing ? `, risk ${job.routing.risk}` : "") +
      (job.pendingGate ? `, waiting at ${job.pendingGate}` : "") +
      (last?.reason ? `\n  why: ${last.reason}` : ""));
    console.log(`  next: ${next}`);
  ' "$J/$id/job.json"
}
