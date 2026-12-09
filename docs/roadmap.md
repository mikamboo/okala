# Roadmap

Where the factory is going, and where it stands. Updated in the same pull request as the work it describes. Design decisions behind it are in the [decision log](decisions.md).

Legend: ✅ done · 🚧 in progress · ⏳ next · 💤 later

## Phase 0: spike ✅

Prove `claude -p` headless + background subagents + spine via sudo, on a Claude plan. **GO on 2026-12-08, 9/9 criteria** ([report](https://github.com/mikamboo/okala/blob/main/spike/REPORT.md)).

## Phase 1: v0.1.0, the prototype 🚧

Goal: an issue labeled `okala` on `okala-sandbox` goes to a merged PR without help; a high-risk feature stops at G1 and G2.

| Lot | Scope | Status |
|---|---|---|
| 0 | Witness project in `okala-sandbox` (small TypeScript lib + tests) | ⏳ blocked on GitHub App access |
| 1 | Scaffold, config schema, CLI entry point | ✅ |
| 2 | Pure core: state machine, routing, output contract, commands | ✅ |
| 3 | Local I/O: job store, merge guards, checks gate, cost | ✅ |
| 4 | GitHub adapter, `issue.md` builder (anti-injection) | ✅ |
| 5 | Spine CLI `okala job …` | ✅ |
| M2 | Manual test of the spine on `okala-sandbox` ([guide](testing-m2.md)) | ⏳ |
| 6 | Operations CLI: `init`, `auth`, `setup-users`, `doctor`, `run`, `schedule`, `status`, `chat` | 💤 |
| 7 | Harness: `/okala` skill, 8 agents, settings, hooks, `INSTALL.md`, dashboard | 💤 |
| 8 | End-to-end on `okala-sandbox`, release `v0.1.0` | 💤 |

## Phase 2: hardening 💤

- Sandbox the agents (container, network allowlist).
- `PreToolUse` hooks; GitHub App `okala[bot]` instead of a personal token.
- Evals: a reference set of issues, merge-without-rework rate, rounds, cost.
- OpenTelemetry instead of transcript parsing for cost.
- **Hermes Agent** as an alternative orchestrator (`okala run --orchestrator hermes`).
- Parallel jobs (`concurrency > 1`).

## Phase 3: SaaS foundations 💤

- **`okala serve`** daemon: GitHub App webhooks, routing in code, same spine.
- Serverless control plane, ephemeral cloud runners, animated real-time dashboard.
- **AI gateway** in front of the SaaS's own API keys (routing, fallback, per-tenant budgets and metering).

## Phase 4: multi-tenant SaaS 💤

Tenant isolation, secrets vault, audit log, per-tenant policies, billing, compliance ("Powered by Claude", DPA, EU hosting).
