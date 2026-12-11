# Changelog

All notable changes to okala are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and okala uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html). Before 1.0.0, any minor version may break compatibility.

Every pull request that changes behaviour (`src/`, `templates/`, `INSTALL.md`, `labels.yml`) adds a line under **Unreleased**. CI enforces it; a maintainer can waive it with the `skip-changelog` label for purely internal changes.

## [Unreleased]

### Changed
- `/retry` resumes a paused job at the step where it stopped, in the same round, when the pause says nothing about the code: an invalid agent file, a build that changed nothing, a merge blocked by a hold, failed CI or GitHub (decision 021). Other pauses still go back to build in a new round. The pause comment names the file and says what `/retry` will do; a file still invalid at `/retry` is archived under `history/`.
- The gate records the commit it passed (`gatedSha` in `job.json`); `approve` and `merge` refuse any other HEAD and pause the job instead.

### Fixed
- `/retry` or `/revise` after an invalid `spec.md` or `design.md` sent the job to build, skipping the design step and the G1/G2 gates. It now goes back to the stage that paused.
- An invalid `intake.md` left `/reject` as the only way out; `/retry` now resumes intake.

### Added
- `docs/os-users.md`: which OS user runs okala (your own for the M2 test, a dedicated unprivileged `okala` user otherwise, never `root`), setup on Linux, WSL and macOS, and the risks of using your own account. Linked from the M2 guide and the security model.
- `docs/github-token.md`: what `OKALA_GITHUB_TOKEN` is for, least-privilege permissions, how to create and set it, security caveats.
- Project scaffold: TypeScript strict, vitest with coverage thresholds, eslint `strictTypeChecked`, CI, MIT license.
- `okala config validate [path]`: validates `.okala/config.yml` and prints the resolved values.
- Config schema with defaults and strict keys (`src/config`).
- Spine core, without I/O (`src/core`): state machine with G1/G2/G3 gates, rounds, budget and manual merges; risk routing; agent output contract; Prow-style slash commands.
- User documentation (`docs/`): architecture diagram, concepts, configuration, commands and labels, agent output contract, security model.
- Phase 0 spike scripts and result (`spike/`): GO, 9 of 9 criteria.
- Docs sync tests: CI fails when a config key, command or agent is missing from the docs.
- Changelog check in CI, roadmap and design decision log (`docs/roadmap.md`, `docs/decisions.md`).
- Job store (`src/io/job-store.ts`): `~/.okala/<owner>/<repo>/jobs/<id>/`, atomic writes, fail-fast job locks with stale-lock takeover, `okala.pid` run lock.
- Merge guards (`src/core/guards.ts`, `src/io/git.ts`): protected paths, binary files, diff size, new dependencies, major bumps, non-semver specs, lockfile-only changes.
- Checks gate (`src/io/gate.ts`): runs `checks.sh` from the base ref with a minimal environment and a timeout, writes `round-N/checks.md`.
- Per-job cost (`src/core/cost.ts`, `src/io/cost.ts`) from `claude -p` JSON and subagent transcripts, priced with the session's own rates.
- GitHub adapter (`src/github/`): `GitHubPort`, an Octokit implementation and an in-memory `FakeGitHub`; merges pinned to the checked sha.
- `issue.md` builder (`src/core/issue-md.ts`): issue text as quoted data, third-party comments dropped, hidden HTML comments flagged.
- Spine CLI `okala job queue|create|route|advance|gate|merge|sync|feedback|reject|summary` (`src/spine`, `src/cli/job.ts`): evidence-driven moves, labels and comments, draft PR on first build, G3 resync + CI wait + sha-pinned merge, owner slash commands applied by `sync`.
- `reroute` in the state machine for `/risk` and `/kind` before build.
- Manual test guide for the spine (`docs/testing-m2.md`).
- Documentation site on GitHub Pages (https://mikamboo.github.io/okala/), built with VitePress from `docs/`; CI fails on broken internal links.

### Fixed
- Rejecting a job (`/reject`, `okala job reject`, a closed issue) did not close its open pull request, as the docs said it would. It now does. The issue itself stays open, and the docs and the M2 guide now say so.
- A failed `okala job create` (for example a token without `Issues: Read and write`) left a half-made job, so every retry said `job issue-N already exists`. It now rolls back the job folder, the worktree and the local `agent/*` branch before reporting the error. The M2 guide gains a troubleshooting section.
- `okala job merge` failed with a fine-grained token: the check-runs API serves GitHub App tokens only. On `403` the spine now reads the commit's GitHub Actions workflow runs (`Actions: Read`), and names the missing permission if it can read neither. The token docs list `Actions: Read` instead of `Checks`, which fine-grained tokens don't offer.
- The spine pushed and fetched with the OS user's own git credentials (ssh key, `gh`, keychain) instead of `OKALA_GITHUB_TOKEN`. It now targets the repository's https URL with its own credential helper, clears every other helper, disables hooks and prompts during those calls, and keeps the token out of every other git process. A token with whitespace inside is refused.
- CI and the docs deploy install pnpm with corepack instead of `pnpm/action-setup`, which the repository's Actions policy (GitHub-owned and verified actions only) blocks.
- The state machine refused to reject a job that had no routing decision yet (for example a job escalated at intake).

[Unreleased]: https://github.com/mikamboo/okala/commits/main
