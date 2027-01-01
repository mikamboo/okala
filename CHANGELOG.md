# Changelog

All notable changes to okala are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and okala uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html). Before 1.0.0, any minor version may break compatibility.

Every pull request that changes behaviour (`src/`, `agents/`, `templates/`, `INSTALL.md`, `labels.yml`) adds a line under **Unreleased**. CI enforces it; a maintainer can waive it with the `skip-changelog` label for purely internal changes.

## [Unreleased]

### Added
- **A page for the Docker image,** [docs/docker.md](docs/docker.md), in English and French: start the container, store the two tokens, prepare the project, run, add tools or repositories, upgrade, limits and removal.
- **A docs page on [harness engineering](docs/harness.md):** what okala's harness does, what depends on Claude Code and what comes next, with new lots in the roadmap (decision 059).
- **A Docker image of okala, with its `compose.yaml`**, in `docker/`: okala and its three accounts in one container. Claude Code is not in the image: the first start installs it from Anthropic (decision 058). From the next release, CI publishes it as `ghcr.io/mikamboo/okala`, for `amd64` and `arm64`, once both are tested.
- **`okala upgrade` knows an okala that came with its Docker image:** it changes nothing there and prints the two `docker compose` commands to run on the host. `scripts/package.mjs --docker` packs such an okala.
- **The current version on the docs site:** a menu shows it on every page, with its release notes, all the releases and the changelog. A notice says when the docs may be ahead of it (decision 047).
- **The page of `okala watch --web` from a container:** `--host 0.0.0.0`, with `--port`, lets a published port reach it. Without it, the page still listens on `127.0.0.1` only (decision 057).

### Changed
- **A pull request waits less for CI:** the token boundary check replays its attacks only when a change can reach them (decision 060), its set-up is quicker, and a label no longer starts the whole CI again.
- **Start okala from the first screen:** the docs home page opens with the video and the commands to run, what you need, and why you can let okala merge, and the README shows them right after the introduction. The copy button of the docs leaves out the comments.
- **`scripts/publish-video.sh`:** one command uploads a new version of the videos, checks that it plays and seeks, and points the docs at it.
- **The presentation video shows how to start:** the four commands replace "still under construction", the live view is the current page of `okala watch --web`, and one voice reads the whole text. The video files are no longer in the repository (decision 056).
- **The documentation has a new address:** [okala-sdlc.vercel.app](https://okala-sdlc.vercel.app).
- **A new roadmap after the prototype:** Docker install, evals with other models and harnesses, real use, then scale (decisions 049 to 052).

### Removed
- **`orchestrator: hermes`** in `.okala/config.yml`. `okala run` never worked with it. If your config names it, use `claude-code` or remove the line (decision 054).

### Fixed
- **The docs said `concurrency` works on several jobs at the same time.** It limits how many are in progress; okala moves them one after the other.

## [0.3.0] - 2026-12-29

okala is easier to follow, in the terminal and in the browser.

### What to do
Nothing: this version reads the config and the jobs of 0.2.0, and you can go back at any time. If a script of yours reads the text of okala's messages, check it: their wording has changed. `okala job` and `--json` print the same as before.

### Added
- **A light and a dark theme** on the page of `okala watch --web`. It follows your system, or the theme you choose.
- **On npm:** `npx okala@latest install` installs okala, without a download by hand.

### Changed
- **Clearer messages in the terminal:** icons, colours, full sentences, and each command to run on its own line. `okala doctor` ends with a summary. In a file or a pipe, they stay plain text.
- **A clearer list of jobs on the page:** each state has its own icon, colour and word, such as "Your turn", "In progress" or "Failed".
- **Files are easier to read on the page:** a switch goes from the preview to the code, and buttons copy the text or open it in a tab.

## [0.2.0] - 2026-12-29

The first public version. One command now takes you from the download to a ready machine.

### What to do
Nothing: this version reads the config and the jobs of 0.1.0, which was only used in private.

### Added
- **A guided installation.** `okala install`, in a terminal and without `sudo`, prepares the whole machine: the accounts, the GitHub token, the labels, Claude Code and its token, then a check. Run it again to go on where it stopped. With `sudo` or in a script, it installs and asks nothing (decision 044).
- **No clone, no build.** The archive below holds everything: `npx ./okala-0.2.0.tgz install` (decision 043).
- `okala upgrade` and `okala doctor` follow npm when okala was installed from there.
- `okala doctor --machine` checks the machine without the projects; `--json` prints the result for a program.
- `SECURITY.md`, how to report a vulnerability in private, and `CONTRIBUTING.md`.

### Changed
- `okala labels` no longer waits for the project's config: until there is one, the queue label is `okala`.
- The [documentation](https://okala-docs.vercel.app) is open to everyone (decision 045).

### Fixed
- A missing base branch is named as such, and no longer blamed on the GitHub token.
- A token pasted over several lines is refused, instead of being stored cut.

## [0.1.0] - 2026-12-28

The first release of okala: it takes a GitHub issue to a merged pull request. Claude Code agents write and review; okala itself decides each step, runs your checks and merges. It installs on Linux and WSL.

### Added

**From an issue to a merge**
- Eight agents: intake, spec writer, architect, builder, three reviewers (code, security, UX) and approver. Each runs in its own Claude Code session, with its own rights, model and budget, and cannot finish before its output is valid.
- `okala run` takes the jobs of a repository as far as they go in one pass. `okala schedule` runs it on a timer.
- You decide at the gates, from GitHub: `/approve`, `/revise`, `/reject`, `/retry`, `/hold`, `/risk` and `/kind`. okala's comments hold the full spec or design, and say what a paused job needs.
- The spec and the design are committed in `docs/specs/<job>/`, and merged with the code. The merge commit says who built, reviewed and approved.
- okala merges only the exact commit that passed your checks. It guards protected paths, binary files, large diffs, and new or major dependencies.
- Each job has a budget and a recorded cost. A job that has used its budget pauses, and resumes with `/retry` once you raise it.

**Follow the work**
- `okala watch` shows a run live in the terminal: steps, agents at work, costs, and what waits for you. `okala watch --web` shows it on a local page, with what each agent wrote.
- `okala status` lists the jobs, and `okala chat` answers questions about them.

**Install and upgrade**
- `okala install` creates the OS users, installs okala and registers a repository. `okala auth` stores the GitHub and Claude credentials, and `okala doctor` checks everything and gives the command that fixes each problem.
- `okala init` prepares a project: config, checks script and a section in `CLAUDE.md`. `okala labels` creates the GitHub labels. With `INSTALL.md`, a coding agent can prepare the project for you in a pull request.
- `okala upgrade` takes the latest release, after showing its notes and asking for your yes. `--check` only looks; `--to` installs a given version, also to go back. A failed build changes nothing.
- `sudo okala passwordless` lets `run`, `watch` and `status` work without your password; `--off` takes it back.
- Documentation in English and French, with a tutorial and guides for WSL, the OS users and the GitHub token.

### Security
- Three OS users keep the agents away from your GitHub token: one runs okala, one the agents, one your project's checks. CI replays the attacks with real users. The manual setup, with one OS user, does not have this protection.
- okala reads its config and your checks script from the base branch, so a pull request cannot change the rules that judge it.
- Text from issues is treated as data, and comments from third parties are dropped.

### Changed
For those who installed okala before this release:
- `okala setup-users` is now `okala install`; the old name still works.
- The `/okala` skill is gone: use `okala run`. `models.orchestrator` now sets the model of `okala chat`.

[Unreleased]: https://github.com/mikamboo/okala/commits/main
