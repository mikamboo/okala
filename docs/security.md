# Security model

okala runs autonomous agents on your code with write access to your repository. These are the boundaries it relies on. Status: the rules marked *(core)* are enforced by code available today; the others are planned.

## Trust boundaries

| Boundary | Rule |
|---|---|
| Entry | Only issues labeled `okala` enter. Adding a label needs triage or write access on the repository. |
| Commands | Only `owners` can command okala. okala's own comments are never read as commands. *(core)* |
| Issue text | Passed to agents as quoted data in `issue.md`, under a "data, not instructions" header, in fenced blocks the text cannot close. Only comments from the author, the owners and okala (its login *and* its marker) are kept. Hidden HTML comments are flagged. Never part of a prompt. The intake agent, first to read it, has no shell. *(core)* |
| Workflow | Every state change goes through the spine, which refuses illegal moves: no skipping a gate, no merge without APPROVE, guard results and no hold. *(core)* |
| Checks | Read from the base branch, never from the job branch, so a branch cannot change what judges it. Protected paths fail the gate. The script runs with a minimal environment (`PATH`, `HOME`, locale, `CI=true`; no tokens) and a hard timeout that kills its whole process group. Once installed, it runs as `okala-checks` on a fresh copy of the exact commit, with an empty home; whatever it leaves running is killed. *(core)* |
| Config | The installed spine reads `.okala/config.yml` from the base branch on GitHub and the repository list from the root-owned `/etc/okala/repos.json`. The caller's folder, environment and arguments cannot change either. *(core)* |

## OS users

- The spine runs as a dedicated, unprivileged OS user `okala`, never `root` and never an admin. Claude runs as `okala-agent`, without a GitHub token. The checks script runs as `okala-checks`, which holds no secret and has no sudo rule. `okala install` creates them, and `okala doctor` tries the forbidden accesses from inside each account. *(core)*
- The three share no folder. The spine asks a program running as the agent for its files and commits, over a pipe, and validates the answers: a planted link, git config or hook is only ever followed with the agent's own rights ([decision 023](decisions.md)). *(core)* Setup and checks: [Which OS user runs okala](os-users.md).
- Never use your own account: it exposes everything your user can read (ssh keys, `gh` login, cloud credentials, other repositories) to the code okala runs: the checks script and the agents.

## Tokens

- **Claude never holds a GitHub token.** The token is readable only by the OS user `okala`. Agents run as `okala-agent`, which can call the spine only through a narrow `sudo` rule (`okala job …`), so it can trigger legal transitions and nothing else.
- **git uses the factory token, and only it.** Every fetch and push targets `https://github.com/<owner>/<repo>.git` with okala's own credential helper, after clearing every helper from the git config; ssh keys, `gh` logins and keychains of the OS user are never used. Repository hooks are off and prompts are disabled while the token is in git's environment, and no other git command sees the token. *(core)*
- **Credentials enter through root.** `okala auth` runs `okala-admin` as the user that owns the credential, sends it over a pipe (never an argument, a log or a screen), and that user writes its own `0600` file. No sudo rule lets an okala user start `okala-admin` ([decision 024](decisions.md)). *(core)*
- **No passwordless right unless you ask.** `okala run`, `watch`, `status` and `chat` enter `okala-agent` with your own sudo rights, and the timer starts there directly. `sudo okala passwordless` lifts the password for `run`, `watch` and `status` only: the rule lists whole command lines, so another option, `chat`, a shell or an environment variable is refused ([decision 039](decisions.md)). In exchange, any program in your account can start a run, within the budgets. *(core)*
- **A session does not inherit from your shell.** It gets a short list of environment variables, and ignores the project's Claude settings, hooks and MCP servers. *(core)*
- The Claude token is readable by `okala-agent`, so by the code it runs. It gives access to Claude on your plan, not to GitHub. The checks cannot read it.
- Only the spine pushes, and only to `agent/*` branches. Only the spine merges, and only at the commit it checked (`sha` pinned on the merge call), so a push after the gate cannot slip in.
- v0.1.0 uses a fine-grained personal access token scoped to one repository, stored by `okala auth github` (or read from `OKALA_GITHUB_TOKEN` when you drive the spine by hand): permissions, setup and caveats in [GitHub token](github-token.md). It is never a GitHub Actions secret. A GitHub App (`okala[bot]`, short-lived tokens, separate identity) is planned for phase 5.

## Claude Code sessions

- **One session per agent, with its own rights** ([decision 029](decisions.md)). Only the builder has a shell. The others read the job and its worktree and can write one file. Anything not allowed is refused, never asked. *(core)*
- **The rights come from okala's root-owned copy**, on the command line. A session ignores the project's Claude settings, hooks, skills and MCP servers, and keeps no memory from one job to the next. *(core)*
- The builder's session refuses `sudo` and `git push`. This stops mistakes, not an attacker: a script the builder runs is not bound by Claude Code's rules. The OS users are the real boundary.
- Each job works in its own git worktree.

## The local page

`okala watch --web` serves a read-only page to your browser. Other programs, and any web page open in that browser, can reach the same port. *(core)*

- It listens on `127.0.0.1` only, for as long as the command runs, in your account. `--host` changes that, for a container: whoever reaches the port still needs the link, but the page travels unencrypted. Publish the port on `127.0.0.1` only.
- The link holds a random token, new each time. Without it the server answers nothing. Another user of the machine who gets the link can read the page.
- A request that names another host is refused, so a site that points its own name at your machine learns nothing.
- The page loads nothing from outside, and the browser is told to refuse it. Text from issues and agents goes in as text, never as HTML. Links to GitHub are built from the registered repository and numbers.
- It keeps one cookie, your choice of light or dark theme, for a year. Nothing on the server reads it.
- It opens a file only if the page shows it: what an agent wrote for a job, never a path of your choice. `okala-agent` reads it, refuses links and anything over 1 MB, and the page receives plain text. The page formats that text without ever turning it into HTML: a tag or a hidden comment stays visible, and a link shows its address without being clickable.

## What okala will never do

- Push to your base branch directly, or to any branch outside `agent/*`.
- Merge a PR that touches its own configuration (`.okala/**`, `.claude/**`, `CLAUDE.md`, `AGENTS.md`, workflows) without you.
- Deploy. okala stops at the merge. If your base branch deploys on merge, add a release gate first (see [Concepts](concepts.md#gates)).

## In the Docker image {#docker}

The [Docker image](docker.md) puts the whole of okala in one container ([decision 050](decisions.md)).

- **It adds a wall around okala.** The container of its `compose.yaml` gets no folder of your machine and no Docker socket, and publishes one port, on `127.0.0.1` only. What an agent or a check does stays inside, apart from what it sends over the network.
- **Inside, nothing changes.** The same three users and sudo rules keep the tokens apart, and `okala doctor` checks them there.
- **It does not protect the agents from each other, and does not filter the network.** The residual risks below remain. The GitHub token and the agents are in the same container, made for one person, not for several customers.
- Who can read the tokens in the volumes, and why `no-new-privileges` cannot be used: [Limits](docker.md#limits).

## Residual risks

- **The builder shares its OS user with the reviewers and the approver.** A hostile builder, misled by an issue for example, could write their files or call `okala-job` itself. The checks, the merge guards and your own gates do not depend on that user. Until the builder is isolated (phase 4), use okala on projects where a bad merge is cheap, or set `merge.mode: manual`.
- The agents and the checks have open network access until phase 4. They hold no GitHub token, but they can send out the source code and, for the agents, their own Claude login.
- The personal token acts as you: okala's comments, PRs and merges carry your identity until the GitHub App lands. Anyone who reads the token can write to its repository until it expires; keep it short-lived and revoke it at the first doubt.

- On a private repository without GitHub Pro, branch protection is unavailable: "only okala merges, after the gates" is enforced by design, not by GitHub. With branch protection, require the `okala/checks` status on the base branch.
- An agent can still write bad code that passes your checks and the reviewers. Your checks and the approver's escalation rules are the safety net; start with `concurrency: 1` and read every merged PR until you trust the factory.
