# Harness engineering page: plan

**Goal:** publish `docs/harness.md`, plan the harness work in the roadmap, and guard the list of what depends on Claude Code.

**Spec:** [design.md](design.md), approved on 2027-01-01.

**Constraints:** no change in `src/`. Every page exists in English and French with the same section ids, code blocks and table rows. English outside `docs/fr/`. Commits wait for the owner's word.

## Review focus

- "Claude" only in a comment: not a dependency, the test stays green.
- A listed file is renamed or removed: the test fails.
- A new file that names Claude Code or one of its models: the test fails and names the file.
- The French page lists other files than the English one: the test fails.
- VitePress does not draw `- [ ]`: the checklist uses ⬜ and ✅, which read the same on the site and on GitHub.

## Task 1: the guard and the page

**Files:** create `test/docs/harness.test.ts`, `docs/harness.md`, `docs/fr/harness.md`; modify `docs/.vitepress/config.mts` (sidebar, after "Security model", EN and FR).

**Interfaces:** the page has a section `{#claude-code}` whose table names files as `` `src/…` ``. A file depends on Claude Code when a line that is not a comment matches `/claude|\b(haiku|sonnet|opus)\b|total_cost_usd|stream-json|setup-token/i`.

- [ ] Write the test: every dependent file is listed; every listed file exists; the French page lists the same files.
- [ ] Run `pnpm vitest run test/docs/harness.test.ts`: fails, the page does not exist.
- [ ] Write both pages: sections `what-is-a-harness`, `map` (guides, sensors, around the agent, each with ✅ 🚧 💤), `claude-code`, `checklist`, `sources`. Add the sidebar entries.
- [ ] Run `pnpm vitest run test/docs`: passes.

## Task 2: roadmap and decision

**Files:** `docs/roadmap.md`, `docs/fr/roadmap.md`, `docs/decisions.md`.

- [ ] Phase 3: lot 7, measure what each part of the harness brings.
- [ ] Phase 4: lot 6 sandbox trial for the builder's session, lot 7 network of the checks, lot 8 recurring review findings, lot 9 split the page into `docs/harness/`.
- [ ] Decision 059: the harness has its page; the Claude Code harness stays replaceable. The order of 051 stands.

## Task 3: rules, changelog, checks

**Files:** `CLAUDE.md`, `CHANGELOG.md`, `docs/specs/harness-page/design.md` (status).

- [ ] `CLAUDE.md`: a change to the harness updates `docs/harness.md` in the same PR.
- [ ] `CHANGELOG.md`: one line under `## [Unreleased]`, `### Added`.
- [ ] Run `pnpm test && pnpm lint && pnpm typecheck`, then `pnpm docs:build` if the script exists: all pass.
