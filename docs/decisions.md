# Design decision log

Short records of the decisions that shape okala, newest first. Each entry says what was decided, why, and what it costs. A decision is changed by adding a new entry that supersedes the old one, never by editing history.

| # | Date | Decision | Status |
|---|---|---|---|
| 022 | 2026-12-10 | Rejecting a job closes okala's PR but leaves the issue open | Accepted |
| 021 | 2026-12-10 | A paused job resumes at the step where it stopped when nothing about the code was judged | Accepted |
| 020 | 2026-12-10 | With a fine-grained token, CI is read from commit statuses and Actions workflow runs | Accepted |
| 019 | 2026-12-10 | git fetch and push use the factory token only, never the OS user's credentials | Accepted |
| 018 | 2026-12-09 | Docs site with VitePress on GitHub Pages, built from `docs/` as is | Accepted |
| 017 | 2026-12-08 | Owners can reject a job at any stage; rejection never needs a routing decision | Accepted |
| 016 | 2026-12-08 | `okala job advance` decides the target from evidence; agents never name the next stage | Accepted |
| 015 | 2026-12-08 | Locks fail fast instead of waiting | Accepted |
| 014 | 2026-12-08 | Checks run with a minimal environment and a process-group timeout | Accepted |
| 013 | 2026-12-08 | Cost is priced with the session's own per-model rates, no price list | Accepted |
| 012 | 2026-12-08 | Docs, changelog and roadmap evolve in the same PR as the code; CI enforces it | Accepted |
| 011 | 2026-12-08 | TypeScript 6.0, not 7.0 | Accepted |
| 010 | 2026-12-08 | MIT license | Accepted |
| 009 | 2026-12-08 | `okala-sandbox` (empty repo) is the end-to-end sandbox; `le-chantier` comes later | Accepted |
| 008 | 2026-12-07 | Orchestrator by phase: Claude Code, then Hermes as an option, then `okala serve` | Accepted |
| 007 | 2026-12-07 | Hybrid design: keep a deterministic spine, adopt risk-driven gates, checks gate and approver | Accepted |
| 006 | 2026-12-06 | Merge is automatic unless the user decides otherwise | Accepted |
| 005 | 2026-12-06 | The SaaS uses its own API keys behind an AI gateway, never customers' subscriptions | Accepted |
| 004 | 2026-12-06 | Claude never holds a GitHub token; the spine does, behind a sudo boundary | Accepted |
| 003 | 2026-12-06 | No GitHub Actions runner: everything runs on the user's machine | Superseded in part by 008 |
| 002 | 2026-11-29 | Gates are workflow stages; blocking ones set `needs-human` | Accepted |
| 001 | 2026-11-29 | Labels and commands follow Kubernetes/Prow conventions | Accepted |

---

### 022 · Reject leaves the issue open
- **Decision:** rejecting a job (`/reject`, `okala job reject`, intake REJECT) comments on the issue and closes the job's open, unmerged PR. It never closes the issue.
- **Why:** rejecting the job is not rejecting the need. The issue belongs to the people who track it: they may do the work by hand, or close it with the reason they choose. Chosen by the owner on 2026-12-10.
- **Cost:** a rejected job's issue stays open and labeled `okala`; okala does not pick it up again (the job exists), so closing or relabeling it is a manual step.
### 021 · Resume in place
- **Decision:** option C of the [study](proposals/021-resume-in-place.md). `/retry` resumes a paused job at the stage where it stopped, in the same round, when the pause says nothing about the code (an invalid agent file, an empty build, a merge blocked by a hold, CI or GitHub). Otherwise it goes back to build in a new round, as before. The spine records a typed cause with every non-gate pause, and the pause comment says what `/retry` will do. The gate records the commit it passed (`gatedSha`); nothing moves past the gate, merge included, on another HEAD. A job paused before build goes back to that stage, never to build. Rejected: keeping `/retry` as is (a typo cost a round and counted toward `max_rounds`), and a separate `/resume` (two near-synonyms for a decision the evidence already makes, and Prow's `/retry` already means re-running what failed).
- **Why:** in M2, one malformed reviewer file cost a full round. The study also found that an invalid `spec.md` or `design.md` followed by `/retry` skips G1/G2, and that an invalid `intake.md` can only be rejected.
- **Cost:** `/retry`'s outcome depends on the cause, so the comment must say it; `job.json` gains two optional fields. Jobs paused before this change have no recorded cause: `/retry` restarts them like `/revise`, at the stage they paused before build, else in a new build round.

### 020 · Reading CI with a personal token
- **Decision:** `ciState` reads commit statuses and check runs; when the check-runs API answers `403` (it serves GitHub App tokens only, and fine-grained tokens have no "Checks" permission), it reads the commit's GitHub Actions workflow runs instead, with `Actions: Read`. If that fails too, it errors; it never treats unreadable CI as green.
- **Why:** with a fine-grained token, `okala job merge` failed on every private repository. Actions runs are the CI most projects have.
- **Cost:** check runs of third-party apps are invisible until the GitHub App of phase 2; branch protection with required checks covers them.

### 019 · git credentials
- **Decision:** the spine fetches and pushes to `https://github.com/<owner>/<repo>.git` with `OKALA_GITHUB_TOKEN` through its own credential helper, after clearing every configured helper. Hooks are off and prompts disabled during those calls; every other git command runs without the token in its environment. Completes 004.
- **Why:** `git push origin` used whatever the OS user had (ssh key, `gh`, keychain), often a credential far wider than the one-repository token. The token boundary of 004 only holds if the token is the spine's *only* way to GitHub.
- **Cost:** the remote must be reachable over https; `origin` may still be ssh, it only names the repository. The token sits in git's environment during fetch and push, so hooks are disabled there.

### 018 · Docs site
- **Decision:** publish `docs/` with VitePress (a pnpm dev dependency) to GitHub Pages through an Actions workflow on `main`. The Markdown files stay the source and stay readable on GitHub; `docs/README.md` is the home page. Links that leave `docs/` point to github.com.
- **Why:** same toolchain as the code (Node, pnpm), no second language to install; CI builds the site on every PR, so a broken internal link fails before merge.

### 017 · Rejection at any stage
- **Decision:** `/reject` (and a closed issue) ends a job wherever it is: the spine escalates to `needs-human`, then rejects. The state machine no longer requires a routing decision to reject.
- **Why:** an owner must always be able to stop the factory; found by the lot 5 scenarios (a job closed at intake could not be rejected).

### 016 · Evidence decides the move
- **Decision:** `advance` reads the agents' files, the gate result, the guards and GitHub, and picks the next stage itself; an optional `to` is only an assertion. Escalations (G1, G2, G3, blocked builder, max rounds) are moves the spine makes, with a comment saying how to unblock.
- **Why:** the orchestrator is an LLM; letting it name targets invites wrong or manipulated moves. Asking it only "advance" keeps every decision deterministic and testable.

### 015 · Locks fail fast
- **Decision:** a job lock or the `okala.pid` run lock that is held makes the command fail at once (`LockHeld`); a lock whose pid is dead is taken over, a lock whose owner cannot be read is never stolen.
- **Why:** the caller is an LLM orchestrator that retries anyway; waiting would hide deadlocks and burn session time.

### 014 · Checks environment
- **Decision:** `.okala/checks.sh` runs with an allowlisted environment (`PATH`, `HOME`, `USER`, locale, `TMPDIR`, `SHELL`, `TERM`, `CI=true`) and is killed with its whole process group at the timeout.
- **Why:** the checks execute code an agent wrote, inside the spine's OS user, which holds the GitHub token. Nothing secret may be in its environment.
- **Cost:** a project whose checks need a secret must fetch it itself; okala will not pass it through.

### 013 · Cost without a price list
- **Decision:** per-job cost = subagent tokens (from transcripts) × the session's own per-model rate (`costUSD` ÷ weighted tokens from `claude -p` JSON). Tokens are weighted by Anthropic's stable price ratios (output 5×, cache write 1.25× for 5 min or 2× for 1 h, cache read 0.1× input). Checked on the real spike output: the subagents' haiku cost is reproduced exactly. Without per-model data, the session total is spread over all known tokens.
- **Why:** prices change and new models appear; a hardcoded table would drift silently. The session already knows what it cost.
- **Limit:** an estimate. The phase 2 move to OpenTelemetry replaces it.

### 012 · Docs evolve with the code
- **Decision:** a PR that changes behaviour updates `CHANGELOG.md` and the affected docs. Tests in `test/docs/` fail when a config key, command or agent is undocumented; a CI job fails when `src/`, `templates/`, `INSTALL.md` or `labels.yml` change without a changelog entry (waivable with the `skip-changelog` label). `CLAUDE.md` gives the same rule to any agent working on okala, okala itself included.
- **Why:** the factory will increasingly change itself; docs drift silently unless something deterministic catches it.
- **Cost:** a little friction on every PR.

### 011 · TypeScript 6.0
- **Decision:** pin TypeScript 6.0.x.
- **Why:** `typescript-eslint` 8.74 supports TypeScript `<6.1`; TypeScript 7 (native port) is not supported by the linter yet.
- **Revisit:** when `typescript-eslint` supports 7.x.

### 010 · MIT license
- **Why:** maximal reuse, compatible with a future SaaS. Rules out copying GPLv3 code (zazencodes) into okala: ideas only.

### 009 · Sandbox repository
- **Decision:** end-to-end tests run on `okala-sandbox`, a repo with no CI and no deployment.
- **Why:** on `le-chantier`, merging to `main` deploys to production and runs database migrations; auto-merge there needs a release gate first.

### 008 · Orchestrator by phase
- **Decision:** phase 1 uses Claude Code with a `/okala` skill as orchestrator; phase 2 adds Hermes Agent as an alternative; scale uses a dedicated `okala serve` daemon. The spine is the invariant.
- **Why:** don't rebuild what Claude Code already does (loop, background subagents); keep in code only what must be deterministic and safe. Validated by the phase 0 spike.
- **Cost:** an LLM orchestrator costs tokens (≈ $0.46 API-equivalent for a trivial run, mostly context re-reads), hence `--model sonnet` and a short skill.

### 007 · Hybrid design
- **Decision:** adopt from zazencodes software-factory v2 (ideas, not code): intake rating risk and surfaces, routing by script, checks gate before review and before merge, approver APPROVE/ESCALATE, one output file with `## Summary`, cost per job, local dashboard, issue text as quoted data. Keep okala's own: no token for Claude, autonomous trigger.

### 006 · Auto-merge by default
- **Decision:** G3 merges automatically when the approver approves and every deterministic guard passes; `/hold`, `do-not-merge/hold` or `merge.mode: manual` give control back.
- **Guards:** protected paths, new or major dependencies, diff size, max rounds, budget.
- **Limit:** merging is not deploying; projects that deploy on merge need a release gate.

### 005 · SaaS licensing
- **Decision:** a multi-tenant SaaS never runs on customers' Claude subscriptions; it uses its own API keys behind an AI gateway.
- **Why:** Anthropic does not allow third-party products to offer claude.ai login or plan limits without prior approval. The user's own plan stays fine for personal use of Claude Code.

### 004 · Token boundary
- **Decision:** the GitHub token is readable only by the OS user `okala`; Claude runs as `okala-agent` and reaches the spine only through `sudo -u okala okala job …`.
- **Why:** on a free private repo there is no branch protection; the rule "only okala pushes `agent/*` and merges after the gates" must hold by construction. Verified by the spike.

### 003 · Local execution
- **Decision:** no GitHub-hosted or self-hosted Actions runner for the factory; it runs on the user's machine, triggered by a timer.
- **Why:** no Actions minutes, no VM, the token never leaves the machine.

### 002 · Gates as workflow stages
- **Decision:** each gate is a stage; blocking gates label the issue `needs-human` and wait for `/approve` or `/revise`.

### 001 · Prow conventions
- **Decision:** `kind/*`, `priority/*`, `do-not-merge/hold`, `/approve`, `/hold`, `/retry` instead of a home-made vocabulary.
