# okala — instructions for agents working on this repository

okala is an agentic SDLC factory. Read `docs/architecture.md` and `docs/decisions.md` before changing its design.

## Commands

```bash
pnpm install
pnpm test          # vitest, includes the docs sync tests in test/docs/
pnpm coverage      # coverage thresholds on src/core, src/config, src/io, src/github, src/spine
pnpm lint && pnpm typecheck
pnpm build
```

## Rules

- **Test first.** Every change to `src/core`, `src/config`, `src/io`, `src/github` or `src/spine` starts with a failing test. I/O tests use temporary folders, fixture git repos and `FakeGitHub`, never the network. Coverage thresholds are enforced in CI.
- **Docs move with the code, in the same PR:**
  - user-visible behaviour → the matching page in `docs/`;
  - a new config key, command or agent → `docs/configuration.md`, `docs/commands.md` or `docs/agent-output.md` (the tests in `test/docs/` fail otherwise);
  - any behaviour change → a line under `## [Unreleased]` in `CHANGELOG.md` (CI fails otherwise);
  - a change to a page of `docs/` → the same change in French in `docs/fr/`, with the same section ids `{#…}` (`test/docs/pages.test.ts` compares the structure and the commands, not the sentences);
  - progress on a lot or phase → `docs/roadmap.md`;
  - a change to the harness (how agents are launched, their rights, hooks, sandbox, checks, budgets) → `docs/harness.md`; Claude Code stays replaceable (decision 059);
  - a design decision or a reversal → a new entry in `docs/decisions.md`. Never rewrite an old entry; supersede it.
- **The core stays pure.** `src/core` does no I/O: no filesystem, no network, no clock (pass `now` in).
- **Never weaken a gate to make a test pass.** The state machine refuses illegal moves on purpose.
- Dependencies: pin exact versions; prefer releases at least 14 days old.
- English for code, comments, docs and commit messages; French only in `docs/fr/` and its texts in `docs/.vitepress/`.
