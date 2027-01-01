# Commands and labels

## Slash commands

Type them in a comment on the issue or its PR. Status: **available** through `okala job sync`, which reads new comments on every active job.

| Command | Effect |
|---|---|
| `/approve` | Clears the human gate the job is waiting on (G1 or G2). |
| `/revise <feedback>` | Sends your feedback to the agent of the current gate (spec-writer at G1, architect at G2, builder after an escalation; the spec-writer, architect or intake again when the job paused at that stage). The feedback continues on the next lines until a blank line or another command. |
| `/hold` | Adds `do-not-merge/hold`: okala will not merge the PR. |
| `/hold cancel` | Removes the hold. A job that waited only for that goes on to the merge at the next run, without running an agent again. |
| `/retry` | Re-runs the step where okala paused the job, in the same round, when nothing about the code was judged: an invalid agent file, a build that changed nothing, a merge blocked by a hold, failed CI or GitHub, a used budget (raise it first). Past the gate, only if HEAD is still the commit the gate passed. Otherwise (blocked builder, max rounds, conflicting base, moved HEAD) it goes back to build in a new round, with a note in `feedback.md`. A spec, design or intake file that your feedback sends back is moved to `history/` too. The pause comment says which one `/retry` will do. A file still invalid when you retry is moved to `history/`, so the agent runs again. |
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

## What okala prints

In a terminal, each message starts with an icon: `◆` a step, `▶` an agent at work, `✔` done, `◌` waiting, `▲` a warning, `✖` a problem, `•` a note, `★` the end. A line that starts with `$` is a command to copy, without the `$`.

In a file, a pipe or the journal of the timer, the same messages are plain text: only `✓`, `!` and `✗` remain. The output of `okala job` and `--json` is for programs and has no icon anywhere.

`NO_COLOR=1` turns the colours off and keeps the icons. It has no effect on the commands that go through `sudo`, such as `doctor` or `run`: `sudo` does not pass it on.

## Spine commands (`okala job …`)

`okala run` moves jobs only through these commands; with the [manual setup](os-users.md#manual-setup-one-user), you can run them by hand too. They run as the OS user `okala`, need [`OKALA_GITHUB_TOKEN`](github-token.md), and work on the repository in the current directory (`origin` must be a github.com remote). Each prints one line per result and exits `0` (ok or waiting), `3` (refused by the spine, with the reason) or `1` (unexpected error).

| Command | What it does |
|---|---|
| `okala job queue` | Lists open issues labeled `okala` without a job (`new #12 …`), then every active job. Like `summary` and `sync`, it ends with a `skipped: …` line for each job it cannot read. |
| `okala job create <issue>` | Starts a job: `job.json`, `issue.md` (quoted, filtered), a worktree on `agent/issue-<n>`, label `status/intake`. |
| `okala job route <id>` | Applies the intake verdict from `intake.md`: routes and labels (`kind/*`, `risk/*`), asks for info, or rejects. |
| `okala job advance <id> [to]` | Moves a job out of spec, design, build, review or approve. The spine reads the agents' files and decides the target (including G1, G2 and G3 escalations); `to`, if given, must match. At build it pushes the branch and opens a draft PR. At approve it runs the merge guards. |
| `okala job gate <id>` | Runs the checks gate, publishes `okala/checks`, then review, back to build, or escalation at `max_rounds`. |
| `okala job merge <id>` | G3: syncs with the base (escalates on conflict), re-runs the gate, waits for CI (`waiting …`), marks the PR ready and merges at the checked commit. |
| `okala job sync` | For every active job: owner commands, author replies to `needs-info`, PRs merged by hand, issues closed. |
| `okala job feedback <id>` | Says where the owner feedback (`feedback.md`) for a job is. |
| `okala job reject <id> --reason <text>` | Ends a job, as `/reject` does: comments, closes its open PR, leaves the issue open. |
| `okala job summary` | Every job with stage, round, PR and cost. |
| `okala job work` | What can move now, as JSON: gates, merges, issues to start, and jobs at an agent's stage with each agent to launch, its model and its file. A file already written is left out. Also what a person can be shown: every open job with its issue title, the last ended ones, the issues that wait, and why a job that cannot be read is left out. Used by `okala run`. |
| `okala job settings` | What `okala run` needs from the config, as JSON. |
| `okala job cost <id> <usd>` | Adds what a session spent on a job, and pauses the job once its budget is used. Used by `okala run`. |

### The installed spine (`okala-job`)

Agents do not call `okala job` but `okala-job`, the same commands behind a sudo rule. Two differences:

- `--config` does not exist. The config is the one on the base branch.
- `--repo <owner/repo>` picks a repository from [`/etc/okala/repos.json`](configuration.md#which-repositories-okala-works-on). It is optional when only one is registered.

`gate` and `merge` answer `waiting …` while another job on the machine runs its checks: run them again later. `okala install` installs it.

## Prepare a project (`okala init`)

Status: **available**. Run it as yourself, without `sudo`, anywhere in your clone. It only writes files in the working tree: you review them, commit them and merge them into the base branch.

| File | What `okala init` does |
|---|---|
| `.okala/config.yml` | Created with `owners` and `base_branch`. An existing one is validated and kept. |
| `.okala/checks.sh` (or the path in the config) | Created from the `lint`, `typecheck`, `test` and `build` scripts of a pnpm or npm project, and from `ruff` and `pytest` of a uv project. When nothing is recognised, or dependencies have no lockfile, the script **fails** until you write it. An existing one is kept. |
| `CLAUDE.md` | A section between `<!-- okala:start -->` and `<!-- okala:end -->` is added, with its diff. The rest of the file is never touched. |

| Option | Effect |
|---|---|
| `--owner <login...>` | Who can command okala. Default: the repository's owner. An organization cannot comment, so name people. |
| `--base-branch <branch>` | Default: the remote's default branch, else `main`. |
| `--update` | Replaces an okala section of `CLAUDE.md` that differs. Without it, okala shows the diff and changes nothing. |

Running it again changes nothing. Read the checks script before you commit it: it decides what okala may merge.

## Run okala (`run`, `watch`, `status`, `chat`, `schedule`)

Status: **available**, on Linux and WSL, once `okala doctor` is green. `run`, `watch`, `status` and `chat` enter the `okala-agent` account through `sudo`, which asks for *your* password; type them without `sudo`. To stop typing it, see [Run without a password](#run-without-a-password).

| Command | What it does |
|---|---|
| `okala run` | One pass over the repository, described below. `--force` tries again at once what moved nothing last time. Exits `0`, `1` when a session or a job failed, `2` when it cannot start. |
| `okala watch` | A run live, in a second terminal or, with `--web`, on a local page: [below](#follow-a-run-okala-watch). Changes nothing. |
| `okala status` | Every job with its stage, round, PR and cost, then the last session and the steps that wait before a new try. Changes nothing. Shows every registered repository unless `--repo` names one. |
| `okala chat` | An interactive Claude Code session as `okala-agent`, to ask what a job is doing and why. It reads the jobs and the spine's `summary` and `queue`, and asks you before anything else. Model: `models.orchestrator`. It has no budget and does not count in the jobs' costs. |
| `sudo okala schedule` | Installs a systemd timer that starts `okala run`. `--every <interval>` (`10m`, `1h`) replaces `schedule_every`. Run it again to change the interval. |
| `sudo okala schedule --off` | Removes the timer and its files; without `--repo`, those of every repository. A run in progress goes on to its end. |
| `sudo okala passwordless` | Lets your account start `run`, `watch` and `status` [without a password](#run-without-a-password). Off until you ask for it. |
| `sudo okala passwordless --off` | Asks for the password again. |

`--repo <owner/repo>` picks the repository when several are [registered](configuration.md#which-repositories-okala-works-on).

### What one run does

1. Takes the repository's lock. A second run at the same time says so and stops.
2. Reads the commands and merges made on GitHub (`okala job sync`).
3. Takes every job as far as it goes: merges first, then gates, then agents, then new issues within `concurrency`. Merges and gates need no Claude, and nothing to do costs nothing.
4. For a job that waits for agents, starts **one Claude Code session per agent**, books their cost, and lets the spine read their files and move the job. Reviewers run at the same time.
5. Keeps the result of each session in `~okala-agent/.okala/<owner>/<repo>/sessions/` (the last 200).

While it works, the run also writes `activity.jsonl` next to that folder: one JSON event per line, for the jobs, each step, the tools an agent uses and what it used them on, and the costs. It never holds the content of a file or an answer of Claude. The next run replaces it. A journal that cannot be written is reported and does not stop the run.

A single run can therefore take an issue to its merge. It stops at a gate that waits for you, when `budget.max_usd_per_run` is used, or when nothing can move.

**What bounds a session**

| Limit | Value |
|---|---|
| Time | `step_timeout_minutes`; twice that for the builder, which also runs the checks |
| Money | What is left of `max_usd_per_job` and of `max_usd_per_run`, the smaller one; reviewers share it |
| Rights | [Those of its role](concepts.md#what-each-agent-may-do), given on the command line by okala |

The project's Claude settings, hooks, skills and MCP servers are left out, because a job branch could change them. Agents do read `CLAUDE.md` or `AGENTS.md`, for your conventions.

The builder runs your checks as `okala-agent`: the tools they need (pnpm, uv…) must work for that account, not only for `okala-checks`.

**When an agent moves nothing** (your plan's limit is reached, Claude does not answer, the time is over), okala waits before it tries that step again: 10 minutes, then twice as long each time, up to 6 hours. Other jobs go on. `okala status` shows when the next try is due.

You can stop a run at any time (Ctrl-C): Claude and what it started are stopped, and the next run resumes every job from its stage. The builder finds its unfinished work in its worktree. Claude Code reports no cost for a session stopped this way, so none is booked.

### Run without a password

`sudo okala passwordless`, typed once from your own account, adds a sudo rule for you and the registered repositories. It survives upgrades.

| Without a password | Still asks for it | Why |
|---|---|---|
| `okala run`, `okala watch`, `okala status` | | They take no free argument |
| | `okala run --force` | It skips the pauses that spare your Claude plan |
| | `okala chat` | Claude holds a shell there, so it would open the whole `okala-agent` account |
| | Everything typed with `sudo`: installing, upgrading, tokens, `doctor` | They change the machine or its secrets |

**What you give up:** any program running in your account can start a run too, without you noticing. It can use your Claude plan within the budgets and pauses, and read what `watch` shows. It gets no shell and no token ([security](security.md#tokens)).

After you register another repository, run `sudo okala passwordless` again: until then, okala asks for the password there, and `doctor` says so. One person at a time can have this right.

### Follow a run (`okala watch`)

Open it in a second terminal, during a run or between two, whether you or the timer started the run. It shows every job, and for the one you choose: each step with its agent, duration and cost, what the agent at work is doing, and what waits for you.

| Key | Effect |
|---|---|
| `↑` `↓` | Choose a job. At first okala shows the one at work, else the one that waits for you. |
| `o` | Open the job on GitHub: what waits for you, else its PR, else its issue. Without a browser on this machine, the link is shown instead. |
| `q` | Leave. The run goes on. |

- **Marks:** `●` at work, `!` waits for you, `○` not started, `✓` done, `✗` failed.
- **It reads only.** You answer on GitHub, with the [slash commands](#slash-commands).
- **It costs no token** and at most one reading of GitHub, when it opens. Between two runs, the jobs are as they were at the time shown at the bottom: your answer appears at the next run.
- **An agent's cost** appears when it ends: Claude Code does not tell it before. The checks show their duration and result, not their output.
- **The timeline** leaves out the time when nothing worked. It is hidden, with the model, under 100 columns.
- **In a pipe or a file** (`okala watch | less`), it prints the state once, as plain text.

#### On a page (`okala watch --web`)

`okala watch --web` prints a link; open it in your browser. Ctrl+C stops the page, and the run goes on. The page shows the same thing as the terminal, as a line of agents:

- **An agent lights up while it works.** If your system asks for less motion, it lights up without moving.
- **Each job moves along the line**, from one agent to the next, through the gates `G1`, `G2`, checks and `G3`. A closed gate in orange waits for you.
- **The list gives each job an icon and a word:** Your turn, In progress, Failed, Waiting, Queued, Merged or Rejected. Choose a job to see its steps, its costs, and what the agent at work is doing.
- **Click the result of a step**, such as "wrote the spec", to read what its agent wrote: the spec, the design, the builder's report, a review or the approver's verdict, in each round. The switch at the top goes from the preview (eye) to the file as it is (`</>`); the buttons next to it copy the text or open it in a tab. It is the agent's own copy; what you approve is the text on GitHub.
- **When a job waits for you**, a button opens the issue or the PR to answer on. The page itself changes nothing.
- **Light or dark:** the page follows your system, unless you choose a theme at the top right.
- **The tab's title** starts with the number of jobs that wait for you.

`--port <n>` sets the port (1024 to 65535); without it, okala takes a free one. The link changes each time and works only on this machine, Windows included when okala runs in WSL. Do not share it: it is what gives access to the page ([why](security.md#the-local-page)).

`--host <address>` is for a container: there, `127.0.0.1` is the container itself, and a published port does not reach it. Publish the port under the same number, for your machine only, as with `-p 127.0.0.1:48080:48080`, then run `okala watch --web --port 48080 --host 0.0.0.0` in the container. The link stays the same. Outside a container, leave this option out.

If it asks for `okala install`, your `okala` and the installed one are not the same version.

### The timer

The interval starts when a run ends, so runs never pile up. Follow it with `systemctl list-timers 'okala-*'` and `journalctl -u 'okala-*'`.

On WSL, `schedule` needs systemd: put `[boot]` and `systemd=true` in `/etc/wsl.conf`, then `wsl --shutdown` from Windows. Windows stops a WSL machine that has no open terminal, timer included: keep one open while okala works.

## Administration (`install`, `auth`, `labels`, `doctor`)

Status: **available**, on Linux and WSL. You run them with `sudo`, except `okala upgrade`, which asks for your password itself; agents cannot. On macOS they stop: use the [manual setup](os-users.md#manual-setup-one-user). They exit `0`, or `2` with the reason. `doctor` exits `1` when a check fails.

| Command | What it does |
|---|---|
| `sudo okala install --repo <owner/repo>` | Creates `okala`, `okala-agent` and `okala-checks`, copies okala to `/usr/local/lib/okala`, registers the repository and adds the sudo rules once `visudo` accepts them. It refuses to replace okala while a run is in progress, and stops the timers meanwhile. Run it again to repair or to add a repository; to get a new version, use `okala upgrade`. From the clone of a new version, it first asks that version whether it accepts the config of each project. Without `sudo`, it asks for your password itself, so it also runs from npm: `npx okala install`, or from the file of a release: `npx ./okala-X.Y.Z.tgz install`. `--repo` is only required the first time; `--base-branch <branch>` defaults to `main`. Its name before `v0.1.0`, `okala setup-users`, still works. In a terminal and without `sudo`, it [guides you through the whole machine](#the-guided-installation). |
| `okala upgrade` | Installs the latest release: shows its notes, asks for a yes, builds it in your clone, installs it with `sudo`, then runs `doctor --no-checks`. `--check` only says whether there is a newer version; `--to <version>` installs that release, also to go back. A failure before the old version is replaced changes nothing. Without a clone, see [where the next version comes from](upgrade.md#without-a-clone). Exits `1` when `doctor` finds a problem. See [Upgrade okala](upgrade.md). |
| `sudo okala auth github` | Asks for the [GitHub token](github-token.md) without showing it, checks it against GitHub, and stores it for `okala` only. A refused token is never stored and the previous one stays. `--repo <owner/repo>` picks the repository when several are registered. |
| `sudo okala auth claude` | Asks for the token printed by `claude setup-token` and stores it for `okala-agent` only. |
| `sudo okala labels` | Creates the [labels](#labels) that are missing on GitHub. A label that exists keeps its colour and description. Until the project has a config on its base branch, the queue label is `okala`. `--repo <owner/repo>` as above. |
| `sudo okala doctor` | Checks everything below, and prints the command that fixes each problem. `--no-checks` skips the projects' checks, the slow part. `--machine` leaves out the projects altogether: no config, labels or checks. With it, `--json` prints one line of JSON for a program. |

`auth` also reads a pipe, for a password manager: `pass okala/github | sudo okala auth github`.

### The guided installation

`okala install`, typed in a terminal without `sudo`, prepares the whole machine:

1. **Machine:** the accounts, the programs and the sudo rules. It asks for the repository the first time.
2. **GitHub:** says which token to create, stores it, and creates the labels.
3. **Claude Code:** installs it for `okala-agent`, after your yes.
4. **Claude token:** opens `claude setup-token`, then stores the token you paste.
5. **Check:** `okala doctor --machine`.

It stops at the first problem and says how to fix it. Run it again to go on: what is already in place is skipped. Each step is one of the commands above, and the guide itself never sees a token. It exits `1` when the machine is not ready. Your project comes next: [prepare it](getting-started.md#step-3-prepare-the-repository).

With `sudo`, in a script or behind a pipe, `okala install` does step 1 only and asks nothing. `--guided` is what the guide passes to that step; you do not need it.

### What `doctor` checks

- **Accounts:** the three users exist, have no administrator group and a private home.
- **Installation:** only root can change the programs; the sudo rules are the installed ones; the installed version, with a warning when the clone it came from holds another build.
- **Release:** whether a newer version is available, read with the git access of the clone's owner, or on npm when okala came from there. Without network or access it says `not checked`, and does not fail.
- **Passwordless rule:** whether it is [on](#run-without-a-password), and that it holds nothing okala would not write.
- **Boundary, tried from inside each account:** `okala-agent` and `okala-checks` cannot read the token or run other commands as `okala`; the spine refuses a config chosen by the agent.
- **Per repository:** the GitHub token (read permissions, a warning 14 days before it expires), the config on the base branch, the labels, and the checks, run as `okala-checks` on the base branch.
- **Claude Code:** version 2.1.339 or later, and a login for `okala-agent`.

What it cannot tell, and says so: whether the GitHub token may **write**, which only the first write shows (on a public repository, reading proves no permission either), and whether Claude accepts its token, which only the first run shows.

### Where agents write

Files live in `~/.okala/<owner>/<repo>/jobs/<id>/`, and the job's code in its worktree under `worktrees/<id>`. Once installed, `~` is the home of `okala-agent`; the spine keeps its own copy of every file it judged.

| Agent | File |
|---|---|
| intake | `intake.md` |
| spec-writer | `spec.md` |
| architect | `design.md` |
| builder | `round-<n>/build.md` (and commits in the worktree; okala pushes) |
| reviewer-`<name>` | `round-<n>/review-<name>.md` |
| approver | `round-<n>/approve.md` |

okala commits `spec.md` and `design.md` with the code, in `docs/specs/<id>/`. The other files never enter the repository.

okala gives them `issue.md`, `feedback.md`, and per round `checks.md` and `diff.patch`: the change the gate passed, for reviewers, who have no shell.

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
