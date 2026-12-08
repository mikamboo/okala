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

## Tokens

- **Claude never holds a GitHub token.** The token is readable only by the OS user `okala`. Agents run as `okala-agent`, which can call the spine only through a narrow `sudo` rule (`okala job …`), so it can trigger legal transitions and nothing else.
- Only the spine pushes, and only to `agent/*` branches. Only the spine merges, and only at the commit it checked (`sha` pinned on the merge call), so a push after the gate cannot slip in.
- v0.1.0 uses a fine-grained personal access token scoped to one repository. A GitHub App (`okala[bot]`, short-lived tokens, separate identity) is planned for phase 2.

## Claude Code harness

- Project `.claude/settings.json` denies `git push`, `gh`, `curl`, `wget`, reading `.env*`, and calling `okala job` from subagents.
- A `PreToolUse` hook blocks dangerous commands deterministically.
- Each job works in its own git worktree.

## What okala will never do

- Push to your base branch directly, or to any branch outside `agent/*`.
- Merge a PR that touches its own configuration (`.okala/**`, `.claude/**`, `CLAUDE.md`, `AGENTS.md`, workflows) without you.
- Deploy. okala stops at the merge. If your base branch deploys on merge, add a release gate first (see [Concepts](concepts.md#gates)).

## Residual risks

- On a private repository without GitHub Pro, branch protection is unavailable: "only okala merges, after the gates" is enforced by design, not by GitHub. With branch protection, require the `okala/checks` status on the base branch.
- An agent can still write bad code that passes your checks and the reviewers. Your checks and the approver's escalation rules are the safety net; start with `concurrency: 1` and read every merged PR until you trust the factory.
