# Roadmap

Where the factory is going, and where it stands. Updated in the same pull request as the work it describes. Design decisions behind it are in the [decision log](decisions.md).

Legend: ✅ done · 🚧 in progress · ⏳ next · 💤 later

## Phase 0: spike ✅ {#phase-0-spike}

Prove `claude -p` headless + background subagents + spine via sudo, on a Claude plan. **GO on 2026-12-08, 9/9 criteria** ([report](https://github.com/mikamboo/okala/blob/main/spike/REPORT.md)).

## Phase 1: v0.1.0, the prototype ✅ {#phase-1-v0-1-0-the-prototype}

Goal: an issue labeled `okala` on `okala-sandbox` goes to a merged PR without help; a high-risk feature stops at G1 and G2. **Reached on 2026-12-28.** By 2026-12-29, okala had merged 11 jobs there: 10 low-risk ones without an approval (8 in one round, and one after okala asked for a detail missing from its issue), and a [high-risk one](https://github.com/mikamboo/okala-sandbox/issues/25) that stopped at G1 and G2 for an approval. They are small changes in a witness project: they do not replace the evals of [phase 3](#phase-3-evals-models-and-harnesses).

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
| 8 | End-to-end on `okala-sandbox` ✅, [release management](#release-management) ✅, release `v0.1.0` ✅ | ✅ |

### Release management ✅ {#release-management}

Goal: users take each new version without trouble. It comes before or with `v0.1.0`.

| Part | Scope | Status |
|---|---|---|
| Know what runs | `okala --version` and `doctor` show the commit; a safe [upgrade and way back](upgrade.md) | ✅ |
| Versions and tags | Semantic versions, one git tag `vX.Y.Z` per release; `main` is no longer what users install | ✅ |
| Changelog per version | **Unreleased** becomes the section of the version, with what the user must do | ✅ |
| Publishing | Merging the release pull request publishes it: checks, tag, GitHub release with its notes and an archive ([how](https://github.com/mikamboo/okala/blob/main/RELEASING.md), decision 038). CI then stages it on npm, where a person approves it ✅ (decision 046) | ✅ |
| Receiving a version | Users install a tag; `okala upgrade` takes the next one or goes back, and `doctor` tells when a newer release exists (decision 040) | ✅ |
| Installing | `okala install` replaces `setup-users` ✅ (decision 042); one file to install, without a clone or a build ✅ (decision 043); one command from the download to a ready machine ✅ (decision 044); on npm since `v0.2.0`: `npx okala install` ✅ | ✅ |
| Compatibility | Jobs in progress and configs from the previous version are tested against the new one; a removed key is announced one version before. Jobs carry a format and one unreadable job no longer stops the others ✅ (decision 037); the notice for a removed key is a [rule of the releases](https://github.com/mikamboo/okala/blob/main/RELEASING.md#remove-a-config-key), for the first removal | ✅ |

## Phase 2: Docker install 🚧 {#phase-2-docker-install}

Goal: install okala anywhere, macOS included, without creating accounts on the machine. It is an alternative to the current install, which stays supported (decision 050). Docker is the reference engine; `wslc`, the one WSL includes, is experimental (decision 055). The user documentation comes with the official image.

| Lot | Scope | Status |
|---|---|---|
| 1 | Trial: the whole of okala in one container, with its three OS users and its sudo rules. A real issue went to its merge there ([report](https://github.com/mikamboo/okala/blob/main/spike/container/REPORT.md)) | ✅ |
| 2 | Official image, which each project extends with its own tools ([design](https://github.com/mikamboo/okala/blob/main/docs/specs/docker-image/design.md), [plan](https://github.com/mikamboo/okala/blob/main/docs/specs/docker-image/plan.md)). The image and its `compose.yaml` are built and tested in CI; [documented](docker.md); published on ghcr.io with `v0.4.0`. A real issue went to its merge in the image ([okala-sandbox #38](https://github.com/mikamboo/okala-sandbox/issues/38)) | ✅ |
| 3 | A schedule without systemd | 💤 |
| 4 | Volumes for the tokens and the jobs, upgrade, `doctor`. The volumes, and the refusal of `okala upgrade` in the container, came with lot 2; still to do: `doctor` telling that a newer image exists, and a backup of the volumes | 💤 |
| 5 | `okala run --web`: the run and its page in one command, with the page reachable from the host (`okala watch --web --host` ✅, decision 057) | 🚧 |

**Done when** an issue goes to its merge in the container, followed from the browser of the host, on Linux and macOS.

## Phase 3: evals, models and harnesses 💤 {#phase-3-evals-models-and-harnesses}

Goal: no longer depend on one model or one harness, and prove what each choice is worth (decision 051).

| Lot | Scope | Status |
|---|---|---|
| 1 | Permanent journal of the sessions: agent, harness, model, duration, cost, result (decision 052) | 💤 |
| 2 | Evals: 5 to 10 reference issues with the expected outcome, hidden tests, a command to replay them | 💤 |
| 3 | Baseline with Claude Code and Claude, at least 3 passes per issue | 💤 |
| 4 | Choice of provider: Claude Code with DeepSeek, through its Anthropic-compatible API; API key and prices | 💤 |
| 5 | A harness interface, then OpenCode with an OpenAI-compatible API | 💤 |
| 6 | Harness, provider and model set per agent | 💤 |
| 7 | What each part of the [harness](harness.md) brings: remove it, run the evals, compare | 💤 |

**Done when** the same set compares three configurations (Claude Code and Claude, Claude Code and DeepSeek, OpenCode and an OpenAI-compatible model) on outcome, rounds, cost and duration.

## Phase 4: real use and trust 💤 {#phase-4-real-use-and-trust}

Goal: use okala on projects that matter.

| Lot | Scope | Status |
|---|---|---|
| 1 | okala works on its own repository | 💤 |
| 2 | Continuous measure of real jobs: merges without rework, rounds, cost | 💤 |
| 3 | A notification when a gate waits for you | 💤 |
| 4 | The builder isolated from the other agents, in its own container | 💤 |
| 5 | Network allowlist, protected API keys | 💤 |
| 6 | Trial of a sandbox around the builder's whole session, `Stop` hook included, with any harness ([harness](harness.md#isolate)) | 💤 |
| 7 | The network of the checks cut or filtered | 💤 |
| 8 | Review findings that come back become a change to `CLAUDE.md` or the checks, approved by a person | 💤 |
| 9 | The harness page split into `docs/harness/` (map, sandbox, evals, research), once there is enough to fill it | 💤 |

**Done when** 30 real issues are handled, 70% of them merged without rework, and the builder can no longer forge a verdict.

**Until then**, keep okala on projects where a bad merge is cheap, or set `merge.mode: manual` ([residual risks](security.md#residual-risks)).

## Phase 5: scale 💤 {#phase-5-scale}

Starts when there is real demand; its goal will be set then.

- Several jobs worked on in parallel, conflicts between jobs, several repositories at once.
- Direct API calls for the 7 agents that write a single file; the builder keeps a harness.
- GitHub App `okala[bot]` instead of a personal token.
- **`okala serve`** daemon, remote runners, a shared database for the jobs.

## Not planned {#not-planned}

- **Multi-tenant SaaS:** a hypothesis, to look at again after phase 5. Tenant isolation, secrets and the audit log would come before the first customer.
- **Agent memory from one job to the next:** left out on purpose (decision 052).
- **Hermes Agent** as a launcher: dropped (decision 051).
