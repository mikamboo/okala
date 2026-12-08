# Agent output contract

Every agent writes **exactly one file**. okala reads it to decide the next move, so the file has a machine-readable header and a human-readable summary. Status: validator **available** (`src/core/contract.ts`), agents **planned**.

```markdown
---
agent: reviewer-code
verdict: CHANGES
---
## Summary
- Missing test for negative amounts
- Rounding happens twice

## Detail
Free-form explanation, evidence, file references…
```

## Rules

- The file starts with YAML frontmatter between `---` lines. Its `agent` field must match the agent that wrote it.
- `## Summary` holds 1 to 8 bullets (3 to 5 recommended). It is what you see in GitHub comments and on the dashboard.
- Everything after the frontmatter is kept unchanged as the body.
- Unknown fields are rejected. Windows line endings are accepted.

## Fields per agent

| Agent | Required fields | Allowed values |
|---|---|---|
| `intake` | `verdict`; `risk` and `kind` when accepting; optional `surfaces` | `ACCEPT`, `NEEDS-INFO`, `REJECT`; risk `low/medium/high`; kind `feature/bug/chore/docs`; surfaces default `[]` |
| `spec-writer`, `architect` | none besides `agent` | — |
| `builder` | `verdict` | `READY`, `BLOCKED` |
| `reviewer-<name>` (e.g. `reviewer-code`, `reviewer-ux`) | `verdict` | `PASS`, `CHANGES` |
| `approver` | `verdict`; `question` when escalating | `APPROVE`, `ESCALATE` |

## When a file is invalid

okala does not guess. A missing file, a missing summary, an unknown verdict or a mismatched `agent` raises a contract error, and the job escalates to `needs-human` with the reason.
