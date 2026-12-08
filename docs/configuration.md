# Configuration reference

okala reads `.okala/config.yml` at the root of your project. Keys are snake_case. **Unknown keys are rejected**, so a typo fails loudly instead of silently falling back to a default.

Validate a file and print the resolved values (available today):

```bash
okala config validate              # reads .okala/config.yml
okala config validate path/to/config.yml
```

Exit code `0` on success, `2` on an invalid or missing file, with a message such as `invalid okala config: merge.mode: Invalid option: expected one of "auto"|"manual"`.

## Minimal file

```yaml
owners: [your-github-login]
```

Everything else has a default.

## Full reference

| Key | Type | Default | Meaning |
|---|---|---|---|
| `owners` | list of GitHub logins, **required** | — | Who can command okala (`/approve`, `/hold`…). Commands from anyone else are ignored. |
| `base_branch` | string | `main` | Branch PRs target and checks are read from. |
| `queue_label` | string | `okala` | Label that lets an issue into the factory. |
| `orchestrator` | `claude-code` \| `hermes` \| `daemon` | `claude-code` | Who orchestrates. Only `claude-code` is planned for v0.1.0. |
| `schedule_every` | duration (`10m`, `1h`) | `10m` | Interval used by `okala schedule`. |
| `concurrency` | integer 1–10 | `1` | Jobs worked on at the same time. |
| `max_rounds` | integer 1–10 | `3` | Build → gate → review rounds before escalating. |
| `step_timeout_minutes` | integer ≥ 1 | `30` | Time limit for one agent step. |
| `checks` | path | `.okala/checks.sh` | Your project's checks. Always read from `base_branch`, never from the job branch. |
| `budget.max_usd_per_job` | number > 0 | `5` | API-equivalent USD; above it the job escalates. |
| `budget.max_usd_per_run` | number > 0 | `15` | Cap for one orchestration session. |
| `merge.mode` | `auto` \| `manual` | `auto` | `manual` turns G3 into a blocking human gate for every PR. |
| `merge.method` | `squash` \| `merge` \| `rebase` | `squash` | GitHub merge method. |
| `merge.max_changed_lines` | integer > 0 | `400` | Larger diffs always escalate. |
| `protected_paths` | list of globs | `.okala/**`, `.claude/**`, `CLAUDE.md`, `AGENTS.md`, `.github/workflows/**` | Any change there fails the checks gate and escalates. Replaces the default list when set. |
| `models.orchestrator` | model alias | `sonnet` | Model of the orchestrator session. |
| `models.large` | model alias | `opus` | Intake, spec-writer, architect, builder, approver. |
| `routing.<risk>.code` | model alias | low `haiku`, medium/high `sonnet` | Model of the code reviewer. |
| `routing.<risk>.g1` | `auto` \| `feature` \| `human` | low `auto`, medium `feature`, high `human` | `feature` blocks G1 for features only. |
| `routing.<risk>.design` | `skip` \| `auto` \| `human` | low `skip`, medium `auto`, high `human` | `human` blocks G2. |
| `surface_reviewers` | map surface → map reviewer → model | `ui: {ux: sonnet}`, `security: {security: opus}` | Extra reviewers per surface. A surface cannot replace the code reviewer. |

## Example: a cautious production project

```yaml
owners: [alice]
merge:
  mode: manual          # you merge every PR yourself
budget:
  max_usd_per_job: 3
protected_paths:
  - ".okala/**"
  - ".claude/**"
  - "CLAUDE.md"
  - ".github/workflows/**"
  - "prisma/**"         # schema changes always reach a human
  - "lib/auth/**"
routing:
  low:    { code: sonnet, g1: auto,  design: skip }
  medium: { code: sonnet, g1: human, design: auto }
  high:   { code: opus,   g1: human, design: human }
```
