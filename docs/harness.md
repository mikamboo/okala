# Harness engineering

What surrounds the model in okala: what an agent is told, what it may do, and what checks its work. This page says what is in place, what is missing and what comes next. It changes in the same pull request as the harness.

Legend: ✅ done · 🚧 in progress · 💤 later · ⬜ to do

## What a harness is {#what-is-a-harness}

A model alone only produces text. The harness is everything that lets it work: the prompt, the tools and their rights, the isolation, the checks, the budget, the loop that starts and stops it. Improving the harness is how okala gets better results with less supervision, whatever the model.

One rule does not depend on the harness: **agents judge, the spine decides**. A deterministic program reads what an agent wrote and picks the next step ([architecture](architecture.md)). Replacing the harness must not change this.

## Map {#map}

A **guide** acts before the agent does, to get it right the first time. A **sensor** acts after, to catch what went wrong. Either is **code** (same answer every time, cheap) or an **LLM** (it can judge meaning, and it can be wrong).

### Guides {#guides}

| Guide | Kind | State |
|---|---|---|
| One prompt per role and shared rules (`agents/`) | text | ✅ |
| The project's `CLAUDE.md` or `AGENTS.md`, read before writing or judging code | text | ✅ |
| The issue quoted as data, never part of the prompt ([security](security.md#trust-boundaries)) | code | ✅ |
| Spec and design written before the code | LLM | ✅ |
| Your gates on the spec and the design | a person | ✅ |
| Rights, model, budget and time limit per agent | code | ✅ |

### Sensors {#sensors}

| Sensor | Kind | State |
|---|---|---|
| The [output contract](agent-output.md): a missing or invalid file never passes | code | ✅ |
| The `Stop` hook sends an agent back to work until its file is valid; for the builder, also until its work is committed and the checks pass | code | ✅ |
| The project's checks, read from the base branch and run on the exact commit | code | ✅ |
| Merge guards: protected paths, size of the diff, commit that was checked | code | ✅ |
| Reviewers of code, security and UX | LLM | ✅ |
| The approver, who merges or asks you | LLM | ✅ |
| Evals: reference issues with hidden tests | code | 💤 |
| Measure of real jobs: merges without rework, rounds, cost | code | 💤 |
| Findings that come back turned into a better guide or sensor | LLM, then a person | 💤 |

### Around the agent {#around-the-agent}

| Protection | State |
|---|---|
| Three OS users: the token, the agents and the checks are apart ([security](security.md#os-users)) | ✅ |
| A session ignores the project's Claude settings, hooks and MCP servers, and keeps no memory | ✅ |
| Live view of a run (`okala watch`) | ✅ |
| Permanent journal of the sessions | 💤 |
| Sandbox around a session | 💤 |
| The builder in its own container | 💤 |
| Network allowlist | 💤 |

The known holes are in [residual risks](security.md#residual-risks): the builder shares its OS user with the agents that judge it, and agents and checks have open network access.

## What depends on Claude Code {#claude-code}

Claude Code is today's harness, and it must stay replaceable. This table is what another harness has to provide, or okala has to do itself. A test fails when a file of `src/` starts to name Claude Code or its models without being listed here.

| Need | Today | Where |
|---|---|---|
| One session per agent, and `okala chat` | `claude -p` and its options | `src/ops/agent-session.ts`, `src/ops/run.ts` |
| Rights per tool | permission rules, `--tools` | `src/ops/agent-session.ts` |
| Ignore the project's settings, keep no memory | options and `CLAUDE_CODE_*` variables | `src/ops/agent-session.ts` |
| Send an agent back to work | `Stop` hook; the verification itself is okala's | `src/ops/agent-session.ts`, `src/ops/verify.ts` |
| Budget and cost | `--max-budget-usd`, `total_cost_usd` | `src/ops/agent-session.ts`, `src/core/cost.ts` |
| Live activity | `stream-json` events | `src/core/stream.ts` |
| Sign in | token of `claude setup-token` | `src/ops/admin.ts`, `src/ops/guide.ts`, `src/ops/install.ts`, `src/cli/ops.ts` |
| Install and check | Claude Code's installer, minimum version | `src/ops/admin.ts`, `src/ops/guide.ts`, `docker/` |
| Wait for quota | label for the quota of the Claude plan | `src/core/labels.ts` |
| Models | `haiku`, `sonnet`, `opus` as defaults | `src/config/schema.ts` |
| Project instructions | `okala init` writes a section of `CLAUDE.md` | `src/ops/init.ts`, `src/ops/templates.ts`, `src/ops/upgrade.ts` |
| Prompts | they name Claude Code's tools | `agents/` |

The key `orchestrator` of `.okala/config.yml` already names what launches the agents; `claude-code` is the only one that runs.

## Checklist {#checklist}

The [roadmap](roadmap.md) gives the order. Evals come first, then other models, then other harnesses ([decision 051](decisions.md)).

### Replaceable harness {#replaceable}

[Phase 3](roadmap.md#phase-3-evals-models-and-harnesses), lots 5 and 6.

- ⬜ Write what a harness must provide, as an interface
- ⬜ Move the Claude Code code behind it, without changing behaviour
- ⬜ Accept model names and prices that are not Claude's
- ⬜ Sign in, install and `doctor` for each harness
- ⬜ Prompts that name no tool of one harness
- ⬜ A second harness: OpenCode

### Measure {#measure}

[Phase 3](roadmap.md#phase-3-evals-models-and-harnesses), lots 1 to 3 and 7.

- ⬜ Permanent journal of the sessions
- ⬜ Evals with hidden tests, and a baseline
- ⬜ What each part of the harness brings: remove it, run the evals, compare

### Isolate {#isolate}

[Phase 4](roadmap.md#phase-4-real-use-and-trust), lots 4 to 7.

- ⬜ Try a sandbox around the builder's whole session, its `Stop` hook included: does it stop a forged verdict? It must wrap the process. Claude Code's own sandbox covers its shell tool, not its hooks, and another harness would not have it.
- ⬜ Cut or filter the network of the checks
- ⬜ The builder in its own container
- ⬜ Network allowlist, protected API keys

### Learn from runs {#learn}

[Phase 4](roadmap.md#phase-4-real-use-and-trust), lot 8.

- ⬜ Find the review findings that come back, and propose a change to `CLAUDE.md` or the checks, approved by a person

## Sources {#sources}

- [Harness engineering for coding agent users](https://martinfowler.com/articles/harness-engineering.html), Birgitta Böckeler, April 2026: guides and sensors.
- [Harness design for long-running application development](https://www.anthropic.com/engineering/harness-design-long-running-apps), Anthropic, March 2026: separate the one that builds from the one that judges, and check that each part of a harness still helps.
- [Sandboxing](https://code.claude.com/docs/en/sandboxing), Claude Code documentation.
