# Commands and labels

## Slash commands

Type them in a comment on the issue or its PR. Status: **available** through `okala job sync`, which reads new comments on every active job.

| Command | Effect |
|---|---|
| `/approve` | Clears the human gate the job is waiting on (G1 or G2). |
| `/revise <feedback>` | Sends your feedback to the agent of the current gate (spec-writer at G1, architect at G2, builder after an escalation; the spec-writer, architect or intake again when the job paused at that stage). The feedback continues on the next lines until a blank line or another command. |
| `/hold` | Adds `do-not-merge/hold`: okala will not merge the PR. |
| `/hold cancel` | Removes the hold. |
| `/retry` | Re-runs the step where okala paused the job, in the same round, when nothing about the code was judged: an invalid agent file, a build that changed nothing, a merge blocked by a hold, failed CI or GitHub. Past the gate, only if HEAD is still the commit the gate passed. Otherwise (blocked builder, max rounds, conflicting base, moved HEAD) it goes back to build in a new round, with a note in `feedback.md`. The pause comment says which one `/retry` will do. A file still invalid when you retry is moved to `history/`, so the agent runs again. |
| `/reject <reason>` | Ends the job and closes its PR. The reason is required. |
| `/risk low\|medium\|high` | Corrects the risk rated by intake; the job is re-routed. Only after intake and before build. |
| `/kind feature\|bug\|chore\|docs` | Corrects the kind. |

Merging the PR yourself always counts as final approval.

**Rules okala applies when reading comments**

- Only logins listed in `owners` can command okala (case-insensitive). Other comments are ignored.
- A command must start a line. Mid-sentence, quoted (`>`), inline code or fenced code blocks never count, so you can explain a command without triggering it.
- okala's own comments carry a hidden `<!-- okala -->` marker and are never read as commands.
- Unknown or malformed commands (`/lgtm`, `/risk extreme`, `/reject` without a reason) are reported back, never guessed.

```text
/revise Use integer CFA francs, never floats.
Add a test for a zero quantity.

/hold
```

This comment sends a two-line feedback, then puts the PR on hold.

## Spine commands (`okala job …`)

The orchestrator moves jobs only through these commands; you can run them by hand too (that is how the [manual test](testing-m2.md) works). They run as the OS user `okala`, need [`OKALA_GITHUB_TOKEN`](github-token.md), and work on the repository in the current directory (`origin` must be a github.com remote). Each prints one line per result and exits `0` (ok or waiting), `3` (refused by the spine, with the reason) or `1` (unexpected error).

| Command | What it does |
|---|---|
| `okala job queue` | Lists open issues labeled `okala` without a job (`new #12 …`), then every active job. |
| `okala job create <issue>` | Starts a job: `job.json`, `issue.md` (quoted, filtered), a worktree on `agent/issue-<n>`, label `status/intake`. |
| `okala job route <id>` | Applies the intake verdict from `intake.md`: routes and labels (`kind/*`, `risk/*`), asks for info, or rejects. |
| `okala job advance <id> [to]` | Moves a job out of spec, design, build, review or approve. The spine reads the agents' files and decides the target (including G1, G2 and G3 escalations); `to`, if given, must match. At build it pushes the branch and opens a draft PR. At approve it runs the merge guards. |
| `okala job gate <id>` | Runs the checks gate, publishes `okala/checks`, then review, back to build, or escalation at `max_rounds`. |
| `okala job merge <id>` | G3: syncs with the base (escalates on conflict), re-runs the gate, waits for CI (`waiting …`), marks the PR ready and merges at the checked commit. |
| `okala job sync` | For every active job: owner commands, author replies to `needs-info`, PRs merged by hand, issues closed. |
| `okala job feedback <id>` | Says where the owner feedback (`feedback.md`) for a job is. |
| `okala job reject <id> --reason <text>` | Ends a job, as `/reject` does: comments, closes its open PR, leaves the issue open. |
| `okala job summary` | Every job with stage, round and cost. |

### Where agents write

Files live in `~/.okala/<owner>/<repo>/jobs/<id>/`, and the job's code in its worktree under `worktrees/<id>`.

| Agent | File |
|---|---|
| intake | `intake.md` |
| spec-writer | `spec.md` |
| architect | `design.md` |
| builder | `round-<n>/build.md` (and commits in the worktree; okala pushes) |
| reviewer-`<name>` | `round-<n>/review-<name>.md` |
| approver | `round-<n>/approve.md` |

## Labels

| Family | Labels | Set by |
|---|---|---|
| Entry | `okala` | You |
| Kind | `kind/feature`, `kind/bug`, `kind/chore`, `kind/docs` | Intake (or `/kind`) |
| Risk | `risk/low`, `risk/medium`, `risk/high` | Intake (or `/risk`) |
| Stage | `status/intake`, `status/spec`, `status/design`, `status/build`, `status/review`, `status/approve` | okala, one at a time |
| Waiting | `needs-human`, `needs-info`, `okala:quota` | okala |
| Blocking | `do-not-merge/hold` | You or `/hold` |
| Priority (optional) | `priority/critical-urgent`, `priority/important-soon`, `priority/backlog` | You |

Label names follow Kubernetes/Prow conventions so they read naturally to anyone used to them.
