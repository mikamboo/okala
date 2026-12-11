# Concepts

## The idea in one paragraph

You write **intentions** as GitHub issues and label them `okala`. okala turns each issue into **one job, one branch (`agent/<n>-<slug>`) and one pull request**. Agents do the judgment (is it worth building, what exactly, the code, is it good). A deterministic **spine** does everything else: it is the only component that changes a job's state, talks to GitHub or merges, and it refuses any move the workflow does not allow.

## Who does what

| Component | Role | Status |
|---|---|---|
| **You** | Write issues, answer questions, approve gates, merge or hold | — |
| **Orchestrator** (Claude Code, skill `/okala`) | Starts agents, calls the spine, never writes code or state itself | planned |
| **Spine** (`okala job …`) | State machine, routing, checks gate, merge guards, GitHub, cost | core available, CLI planned |
| **Agents** (Claude Code subagents) | intake, spec-writer, architect, builder, reviewers, approver | planned |

The orchestrator is replaceable: Claude Code in phase 1, Hermes Agent as an alternative in phase 2, a dedicated `okala serve` daemon for scale. The spine, the agents and the gates stay the same.

## Pipeline

```
intake ─ACCEPT─► spec ─[G1?]─► design? ─[G2?]─► build ─► gate ─PASS─► review ─all PASS─► approve ─APPROVE─► merging ─► merged
  │                                               ▲        │FAIL        │CHANGES             │ESCALATE
  ├─NEEDS-INFO─► needs-info                       └────────┴────────────┘ (≤ max_rounds)     ▼
  └─REJECT─► rejected                                          last round failed ────────► needs-human
```

| Stage | Done by | Produces |
|---|---|---|
| `intake` | intake agent | Decision (ACCEPT, NEEDS-INFO, REJECT), risk, kind, surfaces |
| `needs-info` | you or the issue author | An answer on the issue |
| `spec` | spec-writer | `docs/specs/<n>-<slug>.md`: need, user stories, testable acceptance criteria |
| `design` | architect | `docs/design/<n>-<slug>.md`, plus an ADR for structural decisions |
| `build` | builder | Code and tests, test-first, on the job branch |
| `gate` | spine (script) | Runs your project's checks; a red build goes back to the builder |
| `review` | reviewers, in parallel | One verdict each: PASS or CHANGES |
| `approve` | approver | APPROVE, or ESCALATE with a precise question |
| `merging` | spine | Re-sync with the base branch, re-run the checks, merge |
| `needs-human` | you | `/approve`, `/revise`, `/retry`, `/reject`, or merge the PR yourself |

A **round** is one build → gate → review pass. A new round starts only when the builder runs again; after `max_rounds` failed rounds the job escalates to you. When okala pauses a job for a reason that says nothing about the code (an invalid agent file, an empty build, a merge blocked by a hold, CI or GitHub), `/retry` resumes it at the step where it stopped, in the same round. Nothing past the gate moves on a commit other than the one the gate passed. If you merge the PR yourself at any stage, the job ends as `merged`.

## Gates

| Gate | Kind | Blocks when | How you clear it |
|---|---|---|---|
| G0 intake | agent | NEEDS-INFO or REJECT | Answer the question on the issue |
| G1 spec | human | `risk: high`, or a `feature` at `risk: medium` (default routing) | `/approve` or `/revise <feedback>` |
| G2 design | human | `risk: high` (design is skipped entirely at `risk: low`) | `/approve` or `/revise <feedback>` |
| Checks | script | Checks fail, or the branch touches a protected path | Automatic: back to the builder |
| Reviews | agents | Any CHANGES verdict | Automatic: back to the builder |
| G3 merge | agent + script | ESCALATE, a guard fires, `do-not-merge/hold`, or `merge.mode: manual` | Merge yourself, `/revise`, or `/hold cancel` |

**Merge is automatic unless you decide otherwise.** The approver merges what it is sure of. Deterministic guards override it and always escalate:

- protected paths (`.okala/**`, `.claude/**`, `CLAUDE.md`, `AGENTS.md`, `.github/workflows/**` by default);
- a new dependency, a major version bump (a minor bump below 1.0), or a dependency spec that is not a semver version (git URL, tag, path);
- a lockfile that changes while no `package.json` does;
- a binary file, or a diff larger than `merge.max_changed_lines`;
- `max_rounds` reached, or the job's budget exceeded.

> **Merging is not deploying.** If merging to your base branch deploys to production, add a release gate (for example a separate production branch) before using `merge.mode: auto`.

## Risk routing

Intake rates every accepted issue `low`, `medium` or `high`, its kind (`feature`, `bug`, `chore`, `docs`) and its surfaces (for example `ui`, `security`). A table in your config, not an LLM, turns that into gates, reviewers and models:

| Risk | Code reviewer | G1 | Design step |
|---|---|---|---|
| low | haiku | auto | skipped |
| medium | sonnet | human for features | auto |
| high | sonnet | human | human (G2) |

Surfaces add reviewers on top of the code reviewer: `ui` adds a UX reviewer (sonnet), `security` adds a security reviewer (opus). The intake, spec-writer, architect, builder and approver always run on the large model (`models.large`), because that is where mistakes are expensive. You can correct the risk with `/risk <level>`; the job is re-routed.

## State and recovery

- Visible state lives on GitHub: one `status/<stage>` label at a time, plus `needs-human` or `needs-info` while a job waits.
- Detailed state lives on your machine under `~/.okala/<owner>/<repo>/jobs/<id>/`: `job.json`, the quoted issue, every agent's file, check logs, cost.
- Specs and designs are committed on the job branch: they are project deliverables, not logs.
- Every write to `job.json` is atomic, and each job has a lock: two spine commands can never update the same job at once (the second fails fast and the orchestrator retries). `okala.pid` stops two `okala run` sessions on the same repository.
- You can kill `okala run` at any time; the next run resumes every job from its stage.

## Cost

Each job records the API-equivalent cost of its agents. On a subscription plan this shows where your usage goes, not what you pay.

How it is measured: after each orchestration session okala reads the session's JSON result (total cost, and cost per model) and the transcript of every subagent. Each subagent prompt starts with `Job folder: <path>`, which tells okala which job the tokens belong to. Tokens are priced with the session's own per-model rates, so okala carries no price list that could go stale. What no job claims (the orchestrator's own turns) is reported as session overhead. If Claude Code changes these formats, okala warns and keeps going. `budget.max_usd_per_job` escalates a job that overspends; `budget.max_usd_per_run` caps one orchestration session.
