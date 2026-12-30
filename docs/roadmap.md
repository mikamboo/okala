# Roadmap

Where the factory is going, and where it stands. Updated in the same pull request as the work it describes. Design decisions behind it are in the [decision log](decisions.md).

Legend: ✅ done · 🚧 in progress · ⏳ next · 💤 later

## Phase 0: spike ✅ {#phase-0-spike}

Prove `claude -p` headless + background subagents + spine via sudo, on a Claude plan. **GO on 2026-12-08, 9/9 criteria** ([report](https://github.com/mikamboo/okala/blob/main/spike/REPORT.md)).

## Phase 1: v0.1.0, the prototype 🚧 {#phase-1-v0-1-0-the-prototype}

Goal: an issue labeled `okala` on `okala-sandbox` goes to a merged PR without help; a high-risk feature stops at G1 and G2.

| Lot | Scope | Status |
|---|---|---|
| 0 | Witness project in `okala-sandbox` (small TypeScript lib + tests) | ✅ |
| 1 | Scaffold, config schema, CLI entry point | ✅ |
| 2 | Pure core: state machine, routing, output contract, commands | ✅ |
| 3 | Local I/O: job store, merge guards, checks gate, cost | ✅ |
| 4 | GitHub adapter, `issue.md` builder (anti-injection) | ✅ |
| 5 | Spine CLI `okala job …` | ✅ |
| M2 | Manual test of the spine on `okala-sandbox` | ✅ |
| 6 | Operations CLI: `init`, `auth`, `install`, `doctor`, `run`, `schedule`, `status`, `chat`. In four parts: token boundary ✅, accounts ✅ (`install`, `auth`, `doctor`), project ✅ (`init`, `labels`), execution ✅ (`run`, `schedule`, `status`, `chat`), then `passwordless` ✅ | ✅ |
| 7 | Agents. In four parts: what the spine gives them ✅ (full text at G1/G2, diff, agents to launch, merge message), the 8 agents launched one by one by `okala run` ✅, `INSTALL.md` and a first real job on `okala-sandbox` ✅ (2026-12-27: issue to merge in 5 minutes, one round, $0.67), live view ✅ (`okala watch`, which replaces the dashboard: journal of the run ✅, terminal ✅, local page ✅; tried on WSL) | ✅ |
| 8 | End-to-end on `okala-sandbox` ✅, [release management](#release-management) 🚧, release `v0.1.0` ✅ | 🚧 |

### Release management 🚧 {#release-management}

Goal: users take each new version without trouble. It comes before or with `v0.1.0`.

| Part | Scope | Status |
|---|---|---|
| Know what runs | `okala --version` and `doctor` show the commit; a safe [upgrade and way back](upgrade.md) | ✅ |
| Versions and tags | Semantic versions, one git tag `vX.Y.Z` per release; `main` is no longer what users install | ✅ |
| Changelog per version | **Unreleased** becomes the section of the version, with what the user must do | ✅ |
| Publishing | Merging the release pull request publishes it: checks, tag, GitHub release with its notes and an archive ([how](https://github.com/mikamboo/okala/blob/main/RELEASING.md), decision 038). CI then stages it on npm, where a person approves it ✅ (decision 046) | ✅ |
| Receiving a version | Users install a tag; `okala upgrade` takes the next one or goes back, and `doctor` tells when a newer release exists (decision 040) | ✅ |
| Installing | `okala install` replaces `setup-users` ✅ (decision 042); one file to install, without a clone or a build ✅ (decision 043); one command from the download to a ready machine ✅ (decision 044); on npm since `v0.2.0`: `npx okala install` ✅ | ✅ |
| Compatibility | Jobs in progress and configs from the previous version are tested against the new one; a removed key is announced one version before. Jobs carry a format and one unreadable job no longer stops the others ✅ (decision 037); the notice for a removed key comes with the first removal | 🚧 |

## Phase 2: hardening 💤 {#phase-2-hardening}

- Sandbox the agents (container, network allowlist).
- A separate OS user for the builder, before okala works on a project that matters.
- GitHub App `okala[bot]` instead of a personal token.
- Evals: a reference set of issues, merge-without-rework rate, rounds, cost.
- **Hermes Agent** as an alternative launcher (`okala run --orchestrator hermes`).
- Parallel jobs (`concurrency > 1`).

## Phase 3: SaaS foundations 💤 {#phase-3-saas-foundations}

- **`okala serve`** daemon: GitHub App webhooks, routing in code, same spine.
- Serverless control plane, ephemeral cloud runners, animated real-time dashboard.
- **AI gateway** in front of the SaaS's own API keys (routing, fallback, per-tenant budgets and metering).

## Phase 4: multi-tenant SaaS 💤 {#phase-4-multi-tenant-saas}

Tenant isolation, secrets vault, audit log, per-tenant policies, billing, compliance ("Powered by Claude", DPA, EU hosting).
