# Harness engineering page: design

Approved on 2027-01-01.

**Goal:** one page that says what okala's harness does today, what it lacks and what is next, updated as the harness improves. The Claude Code harness must stay replaceable.

**Not in scope:** changing the harness itself (sandbox, interface, evals). The page and the roadmap only plan that work.

## Approaches

- **A. One page, `docs/harness.md` (chosen):** easy to keep current; it may grow long.
- **B. A folder `docs/harness/`:** more room, but mostly empty today and doubled in French. Planned later.
- **C. The roadmap only:** quick, but no overview.

## The page

`docs/harness.md` and `docs/fr/harness.md`, in the sidebar under **Understand**:

1. What a harness is, and the rule: the spine decides, whatever the harness.
2. Map: guides (before the agent acts) and sensors (after), deterministic or LLM, each ✅ 🚧 💤.
3. What a harness must provide, and where okala depends on Claude Code today (table below).
4. Checklist (below).
5. Sources.

## Dependencies on Claude Code

| Need | Today | Where in `src/` |
|---|---|---|
| Launch one session per agent | `claude -p` and its options; `okala chat` | `ops/agent-session.ts`, `ops/run.ts` |
| Rights per tool | permission rules, `--tools` | `ops/agent-session.ts` |
| Ignore the project's settings, keep no memory | CLI options, `CLAUDE_CODE_*` variables | `ops/agent-session.ts` |
| Send an agent back to work | `Stop` hook (the verification itself is okala's) | `ops/agent-session.ts` |
| Budget and cost | `--max-budget-usd`, `total_cost_usd` | `core/cost.ts` |
| Live activity | `stream-json` events | `core/stream.ts` |
| Sign in | token of `claude setup-token` | `ops/admin.ts`, `ops/guide.ts`, `cli/ops.ts` |
| Install and check | Claude Code installer, minimum version | `ops/admin.ts`, `ops/guide.ts` |
| Models | `haiku`, `sonnet`, `opus` as defaults | `config/schema.ts` |
| Project instructions | `okala init` writes a section of `CLAUDE.md` | `ops/init.ts`, `ops/templates.ts` |
| Prompts | name Claude Code's tools | `agents/` |

## Checklist

Replaceable harness (roadmap phase 3, lots 5 and 6):

- [ ] List what a harness must provide, as an interface
- [ ] Move the Claude Code code behind it, without changing behaviour
- [ ] Model names and prices that are not Claude's
- [ ] Sign in, install and `doctor` for each harness
- [ ] Prompts that name no tool of one harness
- [ ] A second harness: OpenCode

Measure (phase 3, lots 1 to 3):

- [ ] Permanent journal of the sessions
- [ ] Evals with hidden tests, and a baseline
- [ ] New: measure what each part of the harness brings

Isolate:

- [ ] New: try a sandbox around the builder's whole session, its `Stop` hook included. Does it stop a forged verdict?
- [ ] New: cut or filter the network of the checks
- [ ] Builder in its own container (phase 4, lot 4)
- [ ] Network allowlist, protected API keys (phase 4, lot 5)

Learn from runs:

- [ ] New: find the review findings that come back, and propose a change to `CLAUDE.md` or the checks, approved by a person

## Roadmap

- Phase 3 and phase 4 gain the lots for the "New" items; each links to the page.
- Phase 4 also gains: split the page into `docs/harness/` (approach B), once the sandbox and the evals give it content.
- The order of decision 051 stands: evals, then models, then harnesses.

## Calls made here, to correct if needed

- A sandbox wraps the process, not Claude Code's own sandbox: it must work with any harness, and the built-in one does not cover hooks.
- From now on, no new dependency on Claude Code outside the table. A test in `test/docs/` fails when another file of `src/` starts to depend on it, and when the French page drifts (existing test).
- `CLAUDE.md` gains a rule: a harness change updates this page in the same pull request.
- A new entry in `docs/decisions.md` records the page and the replaceability rule.
- A line in `CHANGELOG.md`.

## Left to the builder

The wording of both pages, the exact rule of the dependency test, and the numbers of the new lots.
