# Commands and labels

## Slash commands

Type them in a comment on the issue or its PR. Status: parsing **available**, effects **planned** for v0.1.0.

| Command | Effect |
|---|---|
| `/approve` | Clears the human gate the job is waiting on (G1 or G2). |
| `/revise <feedback>` | Sends your feedback to the agent of the current gate (spec-writer at G1, architect at G2, builder after an escalation). The feedback continues on the next lines until a blank line or another command. |
| `/hold` | Adds `do-not-merge/hold`: okala will not merge the PR. |
| `/hold cancel` | Removes the hold. |
| `/retry` | Retries the last step after a failure or an exhausted quota. |
| `/reject <reason>` | Ends the job and closes its PR. The reason is required. |
| `/risk low\|medium\|high` | Corrects the risk rated by intake; the job is re-routed. |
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
