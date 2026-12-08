# Design decision log

Short records of the decisions that shape okala, newest first. Each entry says what was decided, why, and what it costs. A decision is changed by adding a new entry that supersedes the old one, never by editing history.

| # | Date | Decision | Status |
|---|---|---|---|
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
