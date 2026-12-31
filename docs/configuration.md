# Configuration reference

Two files configure okala. They answer different questions:

| | `/etc/okala/repos.json` | `.okala/config.yml` |
|---|---|---|
| Says | **which** repositories okala works on | **how** okala works on one of them |
| Lives | on the machine, one file for all repositories | in each repository, read from its base branch |
| Written by | `sudo okala install` | you, or `okala init`; changed by a commit |

## Which repositories okala works on

Once [installed](os-users.md#set-up-the-three-users-linux-and-wsl), okala works only on the repositories registered in `/etc/okala/repos.json`. The folder you type `okala run` in does not matter, and a `.okala/config.yml` in a repository does not register it. Only root can write the list, so an agent cannot add a repository to it.

```json
{
  "repos": [
    { "owner": "your-name", "repo": "your-project", "base_branch": "main" }
  ]
}
```

With one repository registered, every command uses it. With several, `run`, `watch`, `chat`, `schedule`, `labels` and `auth github` ask you to choose with `--repo <owner/repo>`.

The [manual setup](os-users.md#manual-setup-one-user) is the exception: `okala job …` ignores this list and uses the `origin` remote of the current folder.

### See the list

| Command | Shows |
|---|---|
| `cat /etc/okala/repos.json` | The list itself. Needs no `sudo` and always works. |
| `okala status` | Each repository with its jobs. Stops with an error at the first one that has no valid token or config yet. |
| `sudo okala doctor` | The list on the `repositories` line, then the state of each one. |

### Add a repository

```bash
sudo okala install --repo <owner>/<repo>    # the ones already registered stay
sudo okala auth github --repo <owner>/<repo>    # each repository has its own token
okala init                                      # in its clone; then commit and merge the files
sudo okala labels --repo <owner>/<repo>
sudo okala doctor
```

If you use the timer, also run `sudo okala schedule --repo <owner>/<repo>`: there is one per repository.

If its base branch is not `main`, add `--base-branch <branch>` to `okala install`. It must be the same as `base_branch` in `.okala/config.yml`, or okala refuses to work on the repository.

### Remove a repository

No command does it yet. Remove its timer first, then its entry:

```bash
sudo okala schedule --off --repo <owner>/<repo>
sudoedit /etc/okala/repos.json
```

The list needs at least one repository; to stop okala altogether, [remove it](os-users.md#remove-it). The token and the job history stay on the machine: delete the token in GitHub's settings.

## Settings of a project

okala reads `.okala/config.yml` at the root of your project. Keys are snake_case. **Unknown keys are rejected**, so a typo fails loudly instead of silently falling back to a default.

Validate a file and print the resolved values (available today):

```bash
okala config validate              # reads .okala/config.yml
okala config validate path/to/config.yml
```

Exit code `0` on success, `2` on an invalid or missing file, with a message such as `invalid okala config: merge.mode: Invalid option: expected one of "auto"|"manual"`.

## Minimal file

[`okala init`](commands.md#prepare-a-project-okala-init) writes one for you, with a checks script.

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
| `orchestrator` | `claude-code` \| `daemon` | `claude-code` | What launches the agents. Only `claude-code` (`okala run`) works today; `daemon` is kept for `okala serve` ([phase 5](roadmap.md#phase-5-scale)). |
| `schedule_every` | duration (`10m`, `1h`) | `10m` | Time between two runs, used by `okala schedule`; run it again after a change. |
| `concurrency` | integer 1–10 | `1` | Jobs in progress at once: okala takes no new issue beyond it. Jobs that wait for you do not count. They still take turns: only the reviewers of one job run at the same time. |
| `max_rounds` | integer 1–10 | `3` | Build → gate → review rounds before escalating. |
| `step_timeout_minutes` | integer ≥ 1 | `30` | Time limit of an agent's session, and of the checks. The builder gets twice as long, because it runs the checks too. |
| `checks` | path | `.okala/checks.sh` | Your project's checks. Always read from `base_branch`, never from the job branch. |
| `budget.max_usd_per_job` | number > 0 | `5` | API-equivalent USD. When it is used, the job pauses; raise it, then `/retry`. |
| `budget.max_usd_per_run` | number > 0 | `15` | What one `okala run` may spend, all agents together. |
| `merge.mode` | `auto` \| `manual` | `auto` | `manual` turns G3 into a blocking human gate for every PR. |
| `merge.method` | `squash` \| `merge` \| `rebase` | `squash` | GitHub merge method. With `rebase`, okala cannot write [who did what](concepts.md#who-did-what-on-github) in the commit. |
| `merge.max_changed_lines` | integer > 0 | `400` | Larger diffs always escalate. The spec and design okala commits are not counted. |
| `protected_paths` | list of globs | `.okala/**`, `.claude/**`, `CLAUDE.md`, `AGENTS.md`, `.github/workflows/**` | Any change there fails the checks gate and escalates, except the spec and design okala commits. Replaces the default list when set. |
| `models.orchestrator` | model alias | `sonnet` | Model of `okala chat`. |
| `models.large` | model alias | `opus` | Intake, spec-writer, architect, builder, approver. |
| `routing.<risk>.code` | model alias | low `haiku`, medium/high `sonnet` | Model of the code reviewer. |
| `routing.<risk>.g1` | `auto` \| `feature` \| `human` | low `auto`, medium `feature`, high `human` | `feature` blocks G1 for features only. |
| `routing.<risk>.design` | `skip` \| `auto` \| `human` | low `skip`, medium `auto`, high `human` | `human` blocks G2. |
| `surface_reviewers` | map surface → map reviewer → model | `ui: {ux: sonnet}`, `security: {security: opus}` | Extra reviewers per surface, among those okala has: `code`, `security`, `ux`. Intake only uses the surfaces named here. A surface cannot replace the code reviewer. |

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
