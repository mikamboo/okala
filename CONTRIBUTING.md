# Contribute to okala

For a bug or an idea, open an issue first. For a vulnerability, follow [SECURITY.md](SECURITY.md) instead.

## Set up

You need Node.js 22.12 or later.

```bash
corepack pnpm install
corepack pnpm test
corepack pnpm lint && corepack pnpm typecheck
corepack pnpm coverage
corepack pnpm build
```

Read [the architecture](docs/architecture.md) and [the design decisions](docs/decisions.md) before you change the design.

## Rules for a pull request

- **Tests first.** Every change in `src/` starts with a failing test. Tests use temporary folders, git fixtures and `FakeGitHub`, never the network. CI enforces the coverage thresholds.
- **Changelog.** A change in behaviour adds a line under `## [Unreleased]` in [CHANGELOG.md](CHANGELOG.md), written for the people who use okala.
- **Documentation, in both languages.** Update the page in `docs/` and its French version in `docs/fr/`, in the same pull request. If you do not write French, say so and a maintainer will help.
- **Decisions.** A design choice adds an entry to `docs/decisions.md`. Never rewrite an old entry: supersede it.
- **Never weaken a gate to make a test pass.** The state machine refuses illegal moves on purpose.
- **Dependencies:** exact versions, released at least 14 days ago when possible.
- **English** for code, comments and commit messages.

## The documentation

The pages of `docs/` are published at [okala-sdlc.vercel.app](https://okala-sdlc.vercel.app), in English and in French, and rebuilt on every merge to `main`: write nothing private there. To read them locally, run `corepack pnpm docs:dev`.

Videos are not in Git (decision 056): the maintainer uploads each version under a new name to the `okala-media` Blob store, then the page takes the new address.

```bash
scripts/publish-video.sh <render-dir> <version>   # uploads, checks playback, updates the page and captions
```

The video sources are not in this repository. The maintainer keeps them, with the production steps in their `README.md`.

`test/docs/` fails when a config key, a command or an agent is undocumented, or when a French page no longer has the structure of the English one. CI fails when behaviour changes without a changelog entry.

## The Docker image

`docker/` holds the official image and its `compose.yaml`. To build and check it, with Docker and git only:

```bash
bash test/container/run.sh
```

It builds from a clone of the last commit, so commit first. It needs port 48080 free and the network, and removes the containers and volumes it creates. CI runs it on `amd64` and `arm64`.

## Isolation tests

`test/isolation/` creates real OS users: run it on a disposable machine only, or let CI do it.

By contributing, you agree that your work is published under the [MIT license](LICENSE).
