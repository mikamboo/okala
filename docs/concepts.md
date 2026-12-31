# Concepts

## The idea in one paragraph

You write **intentions** as GitHub issues and label them `okala`. okala turns each issue into **one job, one branch (`agent/<n>-<slug>`) and one pull request**. Agents do the judgment (is it worth building, what exactly, the code, is it good). A deterministic **spine** does everything else: it is the only component that changes a job's state, talks to GitHub or merges, and it refuses any move the workflow does not allow.

## Who does what

| Component | Role | Status |
|---|---|---|
| **You** | Write issues, answer questions, approve gates, merge or hold | — |
| **Launcher** (`okala run`) | Starts the agents each job waits for, books their cost. Plain code: it judges nothing | available |
| **Spine** (`okala job …`) | State machine, routing, checks gate, merge guards, GitHub, cost | available |
| **Agents** (one Claude Code session each) | intake, spec-writer, architect, builder, reviewers, approver | available |

The launcher is replaceable: `okala run` today, a dedicated `okala serve` daemon for scale. Other models and harnesses than Claude Code come in [phase 3](roadmap.md#phase-3-evals-models-and-harnesses). The spine, the agents and the gates stay the same.

### What each agent may do

| Agent | Tools | May write |
|---|---|---|
| intake, spec-writer, architect, reviewers, approver | Read and search files; no shell | Its one file |
| builder | The same, and a shell | Its worktree, its one file, commits signed `okala builder` |

An agent cannot end its session until its file follows the [contract](agent-output.md). The builder must also have committed its work, and your project's checks must pass. This saves rounds; the spine still judges everything again on its side.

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
| `spec` | spec-writer | `spec.md`: need, user stories, testable acceptance criteria |
| `design` | architect | `design.md`: how to build it, and the structural decisions |
| `build` | builder | Code and tests, test-first, on the job branch |
| `gate` | spine (script) | Runs your project's checks; a red build goes back to the builder |
| `review` | reviewers, in parallel | One verdict each: PASS or CHANGES |
| `approve` | approver | APPROVE, or ESCALATE with a precise question |
| `merging` | spine | Re-sync with the base branch, re-run the checks, merge |
| `needs-human` | you | `/approve`, `/revise`, `/retry`, `/reject`, or merge the PR yourself |

A **round** is one build → gate → review pass. A new round starts only when the builder runs again; after `max_rounds` failed rounds the job escalates to you. When okala pauses a job for a reason that says nothing about the code (an invalid agent file, an empty build, a merge blocked by a hold, CI or GitHub, a used budget), `/retry` resumes it at the step where it stopped, in the same round. Nothing past the gate moves on a commit other than the one the gate passed. If you merge the PR yourself at any stage, the job ends as `merged`.

## Who did what, on GitHub

On the job's branch, the builder's commits have `okala builder` as author and end with `Okala-Job` and `Okala-Round`. Everything pushed, commented or merged goes through the factory's token, so GitHub shows its owner there.

At G1 and G2, okala's comment holds the full spec or design, folded: you approve the text the builder gets. HTML, mentions and link definitions in it are neutralised, so nothing in it is hidden and nobody is notified.

When the builder hands over, okala commits the spec and the design next to its code, in `docs/specs/issue-12/`. You review and merge them in the same PR, and they stay with the code. okala writes them itself from the text it judged, so the builder cannot change them. The job's other files (intake, reviews, check reports) stay out of your repository.

A squash replaces the job's commits with one. okala writes its message, so the base branch keeps the trace:

```text
Closes #12

Okala-Job: issue-12
Okala-Risk: high
Okala-Builder: opus, 2 rounds
Okala-Reviewer: code (sonnet) PASS
Okala-Approver: opus APPROVE
Okala-Owner-Approved: spec, design
```

`git log --grep "Okala-Job: issue-12"` finds it. When you merge the PR yourself, GitHub writes the message instead.

## Gates

| Gate | Kind | Blocks when | How you clear it |
|---|---|---|---|
| G0 intake | agent | NEEDS-INFO or REJECT | Answer the question on the issue |
| G1 spec | human | `risk: high`, or a `feature` at `risk: medium` (default routing) | `/approve` or `/revise <feedback>` |
| G2 design | human | `risk: high` (design is skipped entirely at `risk: low`) | `/approve` or `/revise <feedback>` |
| Checks | script | Checks fail, or the branch touches a protected path | Automatic: back to the builder |
| Reviews | agents | Any CHANGES verdict | Automatic: back to the builder |
| G3 merge | agent + script | ESCALATE, a guard fires, `do-not-merge/hold`, or `merge.mode: manual` | Merge yourself or `/revise`; `/hold cancel` when only the hold blocks |

**Merge is automatic unless you decide otherwise.** The approver merges what it is sure of. Deterministic guards override it and always escalate:

- protected paths (`.okala/**`, `.claude/**`, `CLAUDE.md`, `AGENTS.md`, `.github/workflows/**` by default);
- a new dependency, a major version bump (a minor bump below 1.0), or a dependency spec that is not a semver version (git URL, tag, path);
- a lockfile that changes while no `package.json` does;
- a binary file, or a diff larger than `merge.max_changed_lines`, not counting the spec and design okala commits;
- `max_rounds` reached, or the job's budget exceeded.

> **Merging is not deploying.** If merging to your base branch deploys to production, add a release gate (for example a separate production branch) before using `merge.mode: auto`.

### How GitHub sees the checks

GitHub does not run okala's checks, it only displays their result. The spine runs `.okala/checks.sh` **as it is on the base branch**, never the job branch's copy, and publishes the result as a commit status named `okala/checks` on the PR. Your project's own CI is separate: okala never starts it, but reads it before merging, waits while it is pending and refuses to merge when it is red. To make GitHub itself block merges until okala's checks pass, require the `okala/checks` status in a branch protection rule.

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
- Every write to `job.json` is atomic, and each job has a lock: two spine commands can never update the same job at once (the second fails fast). `okala.pid` stops two `okala run` sessions on the same repository. A lock left by a crash or a power cut is taken over.
- A job that okala cannot read is skipped and named; the others go on, and its issue is not started a second time.
- You can kill `okala run` at any time; the next run resumes every job from its stage.

## Cost

Each job records the API-equivalent cost of its agents. On a subscription plan this shows where your usage goes, not what you pay.

How it is measured: Claude Code reports the cost of each session, and a session is one agent on one job. okala carries no price list.

- **`budget.max_usd_per_job`** bounds each session to what the job has left; reviewers share it. When it is used, the job pauses with `needs-human`. Raise it on the base branch, then `/retry`: the job goes on where it stopped.
- **`budget.max_usd_per_run`** bounds what one `okala run` spends. The next run goes on.

Claude Code checks the limit between two steps, so a session can go slightly over. A session that was cut short reports no cost: okala cannot book it on the job, and counts all it could spend for the run. The agent side reports these costs, so they are bookkeeping, not proof.
