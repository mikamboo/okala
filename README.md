# okala

[![CI](https://img.shields.io/github/actions/workflow/status/mikamboo/okala/ci.yml?branch=main&label=CI)](https://github.com/mikamboo/okala/actions/workflows/ci.yml?query=branch%3Amain)
[![npm version](https://img.shields.io/npm/v/okala)](https://www.npmjs.com/package/okala)
[![Node version](https://img.shields.io/node/v/okala)](https://www.npmjs.com/package/okala)
[![License: MIT](https://img.shields.io/npm/l/okala)](https://github.com/mikamboo/okala/blob/main/LICENSE)
[![Documentation](https://img.shields.io/badge/docs-okala--sdlc.vercel.app-blue)](https://okala-sdlc.vercel.app)

**Agentic SDLC factory.** You write intentions as GitHub issues. okala turns each one into a merged pull request: an intake agent judges and scopes it, a spec writer and an architect plan it, a builder implements it test-first, reviewers check it, and an approver merges what it is sure of. You get the rest, with a precise question.

> Status: early development (v0.x). For sandbox repositories only. See the roadmap below.

## Quick start

```bash
npx okala install                  # 1. prepare the machine
cd ~/your-project && okala init    # 2. prepare the project
okala run                          # 3. turn issues into pull requests
okala watch --web                  # 4. follow the agents live, in your browser
```

Run the commands one at a time, without `sudo`, on Linux or WSL. Between 2 and 3, push the files `okala init` wrote to your base branch, and label an issue `okala`. Start 4 in a second terminal, while 3 works.

With Docker, no account is created on your machine: [run okala with Docker](docs/docker.md).

[Getting started](docs/getting-started.md) explains every step, and a [short video](https://okala-sdlc.vercel.app) shows okala at work. Prefer to let Claude Code prepare the project? [Give it this prompt](docs/getting-started.md#with-claude-code).

## How it works

![okala architecture](docs/architecture.svg)

Details: [architecture](docs/architecture.md).


- **Each agent is a Claude Code session** with its own rights and budget, on your own Claude plan, on your machine.
- **A deterministic spine** (`okala job …`) is the only thing that changes state, talks to GitHub, or merges. It refuses illegal moves, so no agent can skip a gate.
- **Gates follow risk.** Intake rates each issue `low`, `medium` or `high`; risk decides which human gates block and which reviewers run on which model.
- **Scripts decide whether it works.** Your project's checks run before any review and again before the merge, always read from `main`.
- **Claude never holds a GitHub token.** Agents run as a separate OS user; only the spine pushes, only to `agent/*`.
- **You see it work.** `okala watch` follows a run live, in a terminal or on a local page: agents at work, costs, and what waits for you.
- **Issue text is data, never instructions.**

## Documentation

Read it in [docs/](docs/README.md), or on the [docs site](https://okala-sdlc.vercel.app): concepts, configuration, commands, agent output contract, security model.

## Roadmap and changes

- [Roadmap](docs/roadmap.md): phases 0 and 1 done (spike, prototype), phase 2 in progress (Docker install).
- [Design decisions](docs/decisions.md): why okala is built this way.
- [Changelog](CHANGELOG.md).

## Development

```bash
pnpm install
pnpm test        # vitest
pnpm coverage    # coverage thresholds on src/core, src/config, src/io, src/github, src/spine
pnpm lint && pnpm typecheck
pnpm build
```

## Contributing and security

See [CONTRIBUTING.md](CONTRIBUTING.md). Report a vulnerability in private, as [SECURITY.md](SECURITY.md) says, never in an issue.

## License

[MIT](LICENSE)
