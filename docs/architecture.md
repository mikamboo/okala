# Architecture

![okala architecture, phase 1](architecture.svg)

## Components

| Component | Runs as | Kind | Responsibility |
|---|---|---|---|
| **systemd timer** | you | — | Starts `okala run` every `schedule_every` (default 10 min). You can also run it by hand. |
| **`okala run`** | you → `okala-agent` | deterministic | Takes a per-repo lock, then starts one headless Claude Code session (`claude -p --model sonnet --max-budget-usd …`) on the `/okala` skill. |
| **Orchestrator** | `okala-agent` | LLM | Drains the queue: resumes jobs, starts new ones up to `concurrency`, launches subagents in the background, and calls the spine for every move. It writes no code and no state. |
| **Subagents** | `okala-agent` | LLM | intake, spec-writer, architect, builder, reviewers, approver. One git worktree per job, one output file per agent ([contract](agent-output.md)). Models are routed by risk. |
| **Spine** (`okala job …`) | `okala` | deterministic | State machine, risk routing, checks gate, merge guards, cost and budget, GitHub adapter. Refuses every illegal move. The only holder of the GitHub token and the only link to GitHub. |
| **Job store** | `okala` | data | `~/.okala/<owner>/<repo>/jobs/<id>/`: `job.json`, quoted issue, agent files, check logs, cost. |
| **Dashboard** | you | — | Local HTML view of the job store (`okala dashboard`). |

## The two boundaries that matter

1. **Privilege boundary (sudo).** Claude Code runs as `okala-agent`, which has no GitHub credentials. A single sudo rule lets it run `okala job …` as `okala`. The agent can therefore ask for legal transitions and nothing else; the spine checks the evidence and refuses the rest. Verified by the [phase 0 spike](https://github.com/mikamboo/okala/blob/main/spike/REPORT.md).
2. **Judgment vs decision.** Agents judge (is it worth building, what to build, is it good). The spine decides what is allowed (which gate blocks, whether checks pass, whether a merge may happen). A wrong or manipulated agent can produce a bad verdict, but it cannot skip a gate, merge without the guards, or push outside `agent/*`.

## Code layout

| Folder | Rule | Contents |
|---|---|---|
| `src/core` | Pure: no filesystem, network or clock | State machine, routing, output contract, commands, merge guards, cost attribution, `issue.md` builder |
| `src/config` | Pure parsing, one loader | `.okala/config.yml` schema and loader |
| `src/io` | Local side effects only | Job store and locks, git diff collection, checks gate, cost recording |
| `src/github` | The only code that talks to GitHub | `GitHubPort`, the Octokit adapter, `FakeGitHub` for tests |
| `src/cli` | Wires the rest together | `okala` commands |

## Evolution

The orchestrator is the only part that changes between phases. The spine, agents, gates and config stay the same.

| Phase | Orchestrator | Why |
|---|---|---|
| 1 | Claude Code + skill `/okala` | Fastest path: native background subagents, one runtime, your Claude plan |
| 2 | Claude Code **or** Hermes Agent | Hermes adds cron, a Telegram/Slack gateway and memory; it delegates the work to `claude -p` |
| 3+ | `okala serve` daemon | Webhooks, many jobs and tenants, cloud runners, an AI gateway in front of the model APIs |
