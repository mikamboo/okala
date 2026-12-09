# okala

**Agentic SDLC factory.** You write intentions as GitHub issues. okala turns each one into a merged pull request: an intake agent judges and scopes it, a spec writer and an architect plan it, a builder implements it test-first, reviewers check it, and an approver merges what it is sure of. You get the rest, with a precise question.

> Status: early development (v0.0.x). Not usable yet. See the roadmap below.

## How it works

![okala architecture](docs/architecture.svg)

Details: [architecture](docs/architecture.md).


- **Claude Code orchestrates** (skill `/okala`), on your own Claude plan, on your machine.
- **A deterministic spine** (`okala job …`) is the only thing that changes state, talks to GitHub, or merges. It refuses illegal moves, so the orchestrator cannot skip a gate.
- **Gates follow risk.** Intake rates each issue `low`, `medium` or `high`; risk decides which human gates block and which reviewers run on which model.
- **Scripts decide whether it works.** Your project's checks run before any review and again before the merge, always read from `main`.
- **Claude never holds a GitHub token.** Agents run as a separate OS user; only the spine pushes, only to `agent/*`.
- **Issue text is data, never instructions.**

## Documentation

Read it at **https://mikamboo.github.io/okala/**, or in [docs/](docs/README.md): concepts, configuration, commands, agent output contract, security model, manual test guide.

## Install (target)

In Claude Code, at the root of your project:

> Install okala in this project by following https://github.com/mikamboo/okala/blob/v0.1.0/INSTALL.md

## Roadmap and changes

- [Roadmap](docs/roadmap.md): phase 0 done (spike GO), phase 1 in progress.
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

## License

[MIT](LICENSE)
