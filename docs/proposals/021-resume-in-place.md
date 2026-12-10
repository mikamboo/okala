# 021 · Resume a paused job at the step where it stopped (draft)

**Status:** Proposed, waiting for the owner's choice. Nothing here is implemented. Once an option is chosen, the decision log gets entry 021 as Accepted and the implementation follows, test first.

## The problem

When the spine pauses a job outside a planning gate (`needs-human` with no `pendingGate`), the only ways out are `/revise <feedback>` and `/retry`. Both send the job back to `build` and add a round (`checkFromNeedsHuman` in `src/core/state.ts`, `applyCommand` in `src/spine/spine.ts`).

During M2, one `round-1/review-code.md` without a `verdict` paused the job. `/retry` then forced round 2: a new `build.md`, the gate again, every review again, the approver again. The code was fine, the checks had passed, and only one file was malformed. A round should mean "the builder tries again", not "someone mistyped a file".

## Two bugs found while studying this

Both come from the same rule ("leave a non-gate pause only to build") and both exist today, whatever option is chosen. A probe test on `advance` confirmed them.

1. **G1/G2 bypass.** An invalid `spec.md` or `design.md` pauses the job at `spec` or `design`. `/retry` (or `/revise`) then moves it to `build`. The design step is skipped and `approvals.g1`/`g2` are never checked, even when the routing says `g1: human` and `design: human`. A typo at the spec stage gets a high-risk feature past both human gates.
2. **Intake dead end.** An invalid `intake.md` pauses the job before routing. `/retry` and `/revise` are then refused (`no routing decision`), so `/reject` is the only exit.

A third, smaller gap: the pause comment says `an agent wrote an invalid file (missing verdict)` but not which file. `ContractError` doesn't carry the path.

## Every way a job pauses today

| # | Where | Cause | Today `/retry` does | Should resume | Why |
|---|---|---|---|---|---|
| 1 | intake | `intake.md` invalid | refused (dead end) | **in place: intake** | Nothing was built; re-read the fixed file and route |
| 2 | spec | `spec.md` invalid | build (skips G1, design, G2) | **in place: spec** | The gates after spec must still run |
| 3 | design | `design.md` invalid | build (skips G2) | **in place: design** | Same |
| 4 | build | `build.md` invalid | build, new round | **in place: build, same round** | The builder's attempt was not judged yet |
| 5 | build | READY but the branch changes nothing | build, new round | **in place: build, same round** | No code reached the gate, so no round was spent |
| 6 | review | a `review-<name>.md` invalid | build, new round | **in place: review, same round** | The gated code didn't change; keep the valid reviews |
| 7 | approve | `approve.md` invalid | build, new round | **in place: approve, same round** | Same |
| 8 | merging | `do-not-merge/hold` set | build, new round | **in place: merging** | Lift the hold, merge again; `merge` re-checks everything |
| 9 | merging | CI failed on HEAD | build, new round | **in place: merging** | Usually flaky CI; `merge` re-reads CI on HEAD. A real failure needs `/revise` |
| 10 | merging | GitHub refused the merge | build, new round | **in place: merging** | Often transient (branch protection, mergeability) |
| 11 | merging | no PR recorded | build, new round | **in place: merging** | Fixed by hand in `github.json`; `merge` refuses again if not |
| 12 | build | builder BLOCKED | build, new round | **back to build, new round** | A real question; `/revise <answer>` is the better command |
| 13 | gate | checks failed at `max_rounds` | build, new round | **back to build, new round** | The code is wrong; the owner grants one more round |
| 14 | review | CHANGES at `max_rounds` | build, new round | **back to build, new round** | Same |
| 15 | merging | base moved and conflicts | build, new round | **back to build, new round** | The code must change |
| 16 | merging | checks fail after syncing with base | build, new round | **back to build, new round** | Same |
| — | spec, design, approve | G1, G2, G3 | refused | unchanged | Gates have their own commands (`/approve`, `/revise`, merge by hand) |
| — | any | budget exceeded | refused at every move | unchanged | Out of scope; needs its own decision (raise the budget or reject) |

The rule behind the table: **resume in place when the pause says nothing about the code (a malformed file, a missing commit, an external blocker). Go back to build when the pause is a verdict on the code.**

## Invariants any option must keep

1. **Never merge without a gate on the current HEAD.** Today the gate verdict is not bound to a commit. A resume at `review`, `approve` or `merging` is only safe if the code has not moved since the gate passed. So the gate records the SHA it passed (`gatedSha`), and a resume in place past the gate requires `worktree HEAD == remote branch head == gatedSha`. If not, the job goes back to build in a new round: a same-round resume would reuse review files written for older code. `merge` also checks `HEAD == gatedSha` before reading CI. That closes a gap that exists today too.
2. **Evidence decides, not the caller** (decision 016). The owner says "retry". The spine decides where the job goes from the recorded cause and the current evidence.
3. **Gates stay gates.** A resume can never land past a G1/G2 approval it doesn't hold. Resume targets are the stage the job paused at, nothing later.
4. **Rounds count builder attempts.** A round starts only when the builder runs again on purpose. A resume in place never changes `round` and never counts toward `max_rounds`.

## Options

### Option A · Keep `/retry` as is, fix the two bugs only

Non-gate pauses still go back to build in a new round. Invalid spec/design pauses go back to their own stage. Intake pauses resume at intake.

- Pros: smallest change, no new state.
- Cons: the M2 pain stays. Every typo costs a full round and counts toward `max_rounds`, so a job can escalate for typos, not for bad code.

### Option B · Add `/resume` next to `/retry`

`/resume` returns the job to the stage it paused at, in the same round. The spine refuses it for causes 12 to 16 and for a moved HEAD. `/retry` keeps its current meaning (back to build, new round).

- Pros: explicit. Existing behaviour unchanged. Each command has one meaning.
- Cons: two near-synonyms the owner must choose between, and the spine already knows the right answer. Prow's `/retry` means "re-run what failed on the same code", so okala's `/retry` would stay the odd one out. One more command to document and parse.

### Option C · Cause-aware `/retry` (recommended)

When the spine pauses a job, it records a typed cause next to the stage. `/retry` looks the cause up in the policy table above. It resumes in place for causes 1 to 11 when the SHA check holds. Otherwise it does what it does today: back to build, new round. The pause comment states in advance what `/retry` will do, for example *"Reply `/retry` to resume at review (round 1), or `/revise <feedback>` to rebuild."* `/revise` keeps meaning "rebuild with my feedback", so the owner can always force a new round.

- Pros: one command, matching Prow's meaning. The decision stays deterministic and in the spine (016). The behaviour is announced before the owner types anything, so it is never a surprise.
- Cons: `/retry`'s outcome depends on the cause, which only the comment and the docs explain. `job.json` gains two optional fields.

**Why C:** the spine already knows why it paused. Asking the owner to pick between `/resume` and `/retry` hands a decision to a person that the evidence already makes. The main risk of C, a hidden outcome, goes away once the pause comment names the target.

### Later add-on, any option · No pause for an invalid file

In autonomous runs (lot 7), an invalid agent file shouldn't wake a person at all. The spine would answer `refused: <file> is invalid: <reason>` and archive the file. The orchestrator would re-run the agent, and the job would pause only after, say, 2 invalid outputs at the same stage. This needs a persisted attempt counter and an orchestrator to react, so it fits lot 7 better than M2. It doesn't replace C: external blockers (8 to 11) still need a person.

## Design of option C

**State (pure core)**

```ts
export type PauseCause =
  | "invalid-output" | "no-diff"                                  // in place
  | "merge-hold" | "merge-ci" | "merge-refused" | "merge-no-pr"   // in place, at merging
  | "builder-blocked" | "max-rounds" | "base-conflict" | "sync-checks-failed"; // back to build

export interface Pause {
  readonly at: Stage;          // the stage the job paused at
  readonly cause: PauseCause;
  readonly file?: string;      // for invalid-output, e.g. "round-1/review-code.md"
}

// Job gains:
readonly pause?: Pause;        // set on a non-gate escalation, cleared on leaving needs-human
readonly gatedSha?: string;    // HEAD the last PASS gate ran on, cleared when a new round starts
```

- `advance(job, "needs-human", { reason, cause, file })` records `pause`. A free-text-only escalation keeps working (`pause` absent, legacy behaviour).
- New evidence `resume: true` with `headSha`. From `needs-human` with a pause, the only in-place target is `pause.at`. It is refused when the cause is not resumable, or when `at` is past the gate and `headSha !== gatedSha`. `round` is unchanged.
- `TRANSITIONS["needs-human"]` grows to include `intake`, `review`, `approve` and `merging`. The pause binds each one to its cause, so no free move opens.
- Jobs written before the change have no `pause`. For them `/retry` behaves as today, except that the two bug fixes apply: the stage is read from the last `→ needs-human` transition.

**Spine**

- Every `Escalate` and `ContractError` site passes its cause. `ContractError` gets the file path (`agentFile` knows it).
- `/retry` re-validates the evidence that caused the pause before resuming. If the file now parses, it is kept. If it is still invalid, it moves to `history/<round>/<name>.<comment-id>.invalid.md`, so the orchestrator re-runs that agent. For `no-diff`, `build.md` moves aside the same way if the branch still changes nothing.
- `merge` refuses with an escalation when `HEAD !== gatedSha`. A gate run after syncing with the base updates `gatedSha`.

**Audit trail.** The transition reason reads `resumed at review by /retry from @owner (cause invalid-output: round-1/review-code.md)`. The archived file keeps the bad version. The comment that resumed the job is identified by its id. Nothing is appended to `feedback.md` for a resume in place, because no agent needs guidance.

**Labels.** No new label. `needs-human` comes off, and the `status/<stage>` label of the paused stage comes back, as today (`lastStatusLabel`). The cause lives in the comment and in `job.json`, not in a label. Labels only display state (decision 002), and one label per cause would multiply the label set for little gain.

**Commands.** No new command. `docs/commands.md` changes the `/retry` line to *"re-runs the step that failed when nothing about the code was judged (invalid file, empty build, merge blocked by hold, CI or GitHub); otherwise back to build in a new round."*

## Implementation plan (once chosen), test first

1. `test/core/state.test.ts`: the two bugs as failing tests, then the resume policy per cause, the round unchanged, the refusal on a moved SHA, the refusal past an unapproved gate, and legacy jobs without `pause`.
2. `src/core/types.ts` and `state.ts`: `PauseCause`, `Pause`, `gatedSha`, resume transitions. `src/io/job-store.ts`: optional fields in the zod schema.
3. `test/spine/*` with `FakeGitHub` and fixture repos: M2's case (invalid `review-code.md` → `/retry` → same round, reviews kept, merge), file archiving, `merge` refusing a HEAD that wasn't gated, comment wording.
4. `src/spine/spine.ts`: causes at every escalation, the `/retry` handler, the `gatedSha` write and check.
5. Docs in the same PR: `commands.md`, `concepts.md` (round definition), `testing-m2.md` (drop the "redo round 2" workaround), `decisions.md` entry 021 Accepted, `CHANGELOG.md`.

## Open questions for the owner

1. Option A, B or C?
2. Should the two bug fixes ship first in their own small PR? Recommended: they weaken G1/G2 today.
3. G3 out of scope: should `/approve` at G3 mean "merge anyway"? Today only a manual merge or `/revise` gets out.
