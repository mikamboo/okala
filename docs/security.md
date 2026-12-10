# Security model

okala runs autonomous agents on your code with write access to your repository. These are the boundaries it relies on. Status: the rules marked *(core)* are enforced by code available today; the others are planned for v0.1.0.

## Trust boundaries

| Boundary | Rule |
|---|---|
| Entry | Only issues labeled `okala` enter. Adding a label needs triage or write access on the repository. |
| Commands | Only `owners` can command okala. okala's own comments are never read as commands. *(core)* |
| Issue text | Passed to agents as quoted data in `issue.md`, under a "data, not instructions" header, in fenced blocks the text cannot close. Only comments from the author, the owners and okala (its login *and* its marker) are kept. Hidden HTML comments are flagged. Never part of a prompt. The intake agent, first to read it, has no shell. *(core)* |
| Workflow | Every state change goes through the spine, which refuses illegal moves: no skipping a gate, no merge without APPROVE, guard results and no hold. *(core)* |
| Checks | Read from the base branch, never from the job branch, so a branch cannot change what judges it. Protected paths fail the gate. The script runs with a minimal environment (`PATH`, `HOME`, locale, `CI=true`; no tokens) and a hard timeout that kills its whole process group. *(core)* |

## OS users

- The spine runs as a dedicated, unprivileged OS user `okala`, never `root` and never an admin. Claude runs as `okala-agent`, without a GitHub token. Setup and checks: [Which OS user runs okala](os-users.md).
- Your own account is acceptable only for the M2 manual test on a sandbox. For anything else it exposes everything your user can read (ssh keys, `gh` login, cloud credentials, other repositories) to the code okala runs: the checks script and, soon, the agents.

## Tokens

- **Claude never holds a GitHub token.** The token is readable only by the OS user `okala`. Agents run as `okala-agent`, which can call the spine only through a narrow `sudo` rule (`okala job …`), so it can trigger legal transitions and nothing else.
- **git uses the factory token, and only it.** Every fetch and push targets `https://github.com/<owner>/<repo>.git` with okala's own credential helper, after clearing every helper from the git config; ssh keys, `gh` logins and keychains of the OS user are never used. Repository hooks are off and prompts are disabled while the token is in git's environment, and no other git command sees the token. *(core)*
- Only the spine pushes, and only to `agent/*` branches. Only the spine merges, and only at the commit it checked (`sha` pinned on the merge call), so a push after the gate cannot slip in.
- v0.1.0 uses a fine-grained personal access token scoped to one repository, read from `OKALA_GITHUB_TOKEN`: permissions, setup and caveats in [GitHub token](github-token.md). It is never a GitHub Actions secret. A GitHub App (`okala[bot]`, short-lived tokens, separate identity) is planned for phase 2.

## Claude Code harness

- Project `.claude/settings.json` denies `git push`, `gh`, `curl`, `wget`, reading `.env*`, and calling `okala job` from subagents.
- A `PreToolUse` hook blocks dangerous commands deterministically.
- Each job works in its own git worktree.

## What okala will never do

- Push to your base branch directly, or to any branch outside `agent/*`.
- Merge a PR that touches its own configuration (`.okala/**`, `.claude/**`, `CLAUDE.md`, `AGENTS.md`, workflows) without you.
- Deploy. okala stops at the merge. If your base branch deploys on merge, add a release gate first (see [Concepts](concepts.md#gates)).

## Residual risks

- The personal token acts as you: okala's comments, PRs and merges carry your identity until the GitHub App lands. Anyone who reads the token can write to its repository until it expires; keep it short-lived and revoke it at the first doubt.

- On a private repository without GitHub Pro, branch protection is unavailable: "only okala merges, after the gates" is enforced by design, not by GitHub. With branch protection, require the `okala/checks` status on the base branch.
- An agent can still write bad code that passes your checks and the reviewers. Your checks and the approver's escalation rules are the safety net; start with `concurrency: 1` and read every merged PR until you trust the factory.
