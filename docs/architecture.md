# Architecture

![okala architecture, phase 1](architecture.svg)

## Components

| Component | Runs as | Kind | Responsibility |
|---|---|---|---|
| **systemd timer** | `okala-agent` | — | Starts `okala run` `schedule_every` (default 10 min) after the previous one ended. Installed by `sudo okala schedule`. You can also run it by hand. |
| **`okala run`** | you → `okala-agent` | deterministic | Takes a per-repo lock, lets the spine sync, check and merge, then launches the agents each job waits for, one job at a time, until nothing can move. Books each cost through the spine. It judges nothing ([decision 029](decisions.md)). |
| **Agents** | `okala-agent` | LLM | intake, spec-writer, architect, builder, reviewers, approver. Each is one headless Claude Code session with its own prompt (`agents/`), model, rights and budget. One git worktree per job, one output file per agent ([contract](agent-output.md)). |
| **Spine** (`okala job …`) | `okala` | deterministic | State machine, risk routing, checks gate, merge guards, cost and budget, GitHub adapter. Refuses every illegal move. The only holder of the GitHub token and the only link to GitHub. |
| **Job store** | `okala` | data | `~/.okala/<owner>/<repo>/jobs/<id>/`: `job.json`, quoted issue, agent files, check logs, cost. |
| **`okala watch`** | you → `okala-agent` | deterministic | Live view of a run, in a terminal or on a local page (`--web`). A reader in the `okala-agent` account computes the state from the journal `okala run` writes; your account draws it ([decision 031](decisions.md)). The page comes from a small server in your account, on `127.0.0.1` only ([decision 032](decisions.md)). It also opens what an agent wrote, which the reader reads on demand ([decision 033](decisions.md)). |

## The two boundaries that matter

1. **Privilege boundary (sudo).** Claude Code runs as `okala-agent`, which has no GitHub credentials. A single sudo rule lets it run `okala job …` as `okala`. The agent can therefore ask for legal transitions and nothing else; the spine checks the evidence and refuses the rest. Verified by the [phase 0 spike](https://github.com/mikamboo/okala/blob/main/spike/REPORT.md). Nothing on disk is shared across it: the agents have their own clone, and the project's checks, which run code the agents wrote, have a third user, `okala-checks` ([decision 023](decisions.md)).
2. **Judgment vs decision.** Agents judge (is it worth building, what to build, is it good). The spine decides what is allowed (which gate blocks, whether checks pass, whether a merge may happen). A wrong or manipulated agent can produce a bad verdict, but it cannot skip a gate, merge without the guards, or push outside `agent/*`.

## Code layout

| Folder | Rule | Contents |
|---|---|---|
| `src/core` | Pure: no filesystem, network or clock | State machine, routing, output contract, commands, merge guards, cost, `issue.md` builder, the state and the screen of `okala watch` |
| `src/config` | Pure parsing, one loader | `.okala/config.yml` schema and loader |
| `src/io` | Local side effects only | Job store and locks, git diff collection, checks gate, and the exchange between OS users (`frame`, `exchange`, `agent-side`, `checks-runner`, `installed`) |
| `src/github` | The only code that talks to GitHub | `GitHubPort`, the Octokit adapter, `FakeGitHub` for tests |
| `src/web` | The only code that runs in a browser | The page of `okala watch --web`, with its HTML and CSS in `web/` |
| `src/ops` | What runs around the spine | `okala run` and the sessions it launches, `okala watch`, the `Stop` hook, `install`, `auth`, `doctor`, `schedule`, `passwordless`, `init` |
| `agents` | Prompts only | One role per file, the rules they share (`common.md`), and `chat.md` for `okala chat` |
| `src/cli` | Wires the rest together | `okala` commands, and the installed programs (`okala-job`, `okala-exchange`, `okala-checks`, `okala-session`, `okala-admin`) |

## Who talks to whom, once installed

| Program | Runs as | Started by | Receives | Returns |
|---|---|---|---|---|
| `okala-session` | `okala-agent` | you, through sudo, or the timer; Claude Code for the `Stop` hook | `run`, `watch`, `status`, `chat` or `verify` | progress on the terminal or in the journal; for `watch`, one JSON state per line; for the hook, why the agent must go on |
| `okala-job` | `okala` | `okala-agent`, through sudo | a spine command | one line per result |
| `okala-exchange` | `okala-agent` | `okala`, through sudo | one request, and commits as a git bundle | an agent's file, or the builder's commits |
| `okala-checks` | `okala-checks` | `okala`, through sudo | the commit to check and the base branch's `checks.sh` | exit code and end of the log |

The builder's commits reach the spine when the job leaves `build`. Commits made later are ignored until the next build round, so what was checked is what is merged.

## Evolution

What launches the agents, and the harness that runs them, are the parts that change between phases. The spine, the roles and the gates stay the same.

| Phase | Launcher | Why |
|---|---|---|
| 1 | `okala run`, which starts Claude Code | One runtime, your Claude plan, no LLM between the agents |
| 2 | The same, also in a container | Another way to install okala, macOS included ([decision 050](decisions.md)) |
| 3 | `okala run`, with a choice of provider and harness | Claude Code or OpenCode, with other models, compared by evals ([decision 051](decisions.md)) |
| 4 | The same, with the builder in its own container | A hostile builder can no longer forge a verdict |
| 5 | `okala serve` daemon | Webhooks, jobs in parallel, remote runners |
