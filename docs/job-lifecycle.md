# Job lifecycle

How one `okala` issue travels from intake to merge: which agent works at each stage, which file it writes, and which spine command moves the job on.

::: tip The one rule to remember
`okala job route` is used **once**, to leave `intake`. Every other agent stage is left with `okala job advance`. The two script stages have their own command: `okala job gate` and `okala job merge`. A command run at the wrong stage is refused (exit code 3), and **a refusal never moves the job**.
:::

## The pipeline

Click a stage to see who works there and how to leave it. Change the risk and the kind to see how routing reshapes the path.

<PipelineDiagram />

## route vs advance

**`okala job route <id>`** is valid only at `intake`. It reads `intake.md` and decides the whole path: it stores the routing (risk, kind, G1 behaviour, design step, reviewers), adds the `risk/*` and `kind/*` labels, then moves the job to `spec`, `needs-info` or `rejected`. Run it a second time and the spine answers:

```text
refused issue-4: issue-4 is spec, not intake
```

Nothing is broken: the first call worked and the job is already further on.

**`okala job advance <id>`** is valid at `spec`, `design`, `build`, `review` and `approve`. It reads the file of the current stage's agent and follows the routing that `route` stored, including the G1, G2 and G3 stops. Leaving `build` commits the spec and design under `docs/specs/<id>/`, pushes the branch and opens a draft PR; leaving `approve` runs the merge guards. At the other stages it tells you which command to use instead, for example `issue-1 is at gate; use okala job gate issue-1`.

## Walk a job, step by step

Follow a job through the commands `okala run` gives to the spine. At each step, guess the next spine command before you press **Next step**. The diagram above follows along.

<JobWalkthrough />

## Reference

### Stage by stage

| Stage | Who works | File written first | Command to leave | Can go to |
|---|---|---|---|---|
| `intake` | intake agent | `intake.md`: `verdict`, `risk`, `kind` | `okala job route` | spec, needs-info, rejected |
| `spec` | spec-writer | `spec.md` | `okala job advance` | design, build (design skipped), G1 stop |
| `design` | architect | `design.md` | `okala job advance` | build, G2 stop |
| `build` | builder | commits in the worktree + `round-N/build.md` | `okala job advance` | gate (branch pushed, draft PR), needs-human if BLOCKED |
| `gate` | script | — (a pass writes `round-N/diff.patch` for the reviewers) | `okala job gate` | review, build (next round) |
| `review` | reviewers | `round-N/review-<name>.md` | `okala job advance` | approve, build (next round) |
| `approve` | approver | `round-N/approve.md` | `okala job advance` | merging, needs-human (G3) |
| `merging` | script | — | `okala job merge` | merged, or `waiting` while CI runs |

Any stage can also pause in `needs-human`, for example on an invalid agent file or an exceeded budget.

### What `route` sets, by risk

| Risk | G1 (spec) | Design | Code reviewer |
|---|---|---|---|
| low | auto | skipped | haiku |
| medium | human for features, else auto | auto | sonnet |
| high | human | human (G2) | sonnet |

Surfaces add reviewers: `ui` adds a UX reviewer, `security` a security reviewer. `/risk <level>` corrects the risk between intake and build and re-routes the job. See [Concepts](./concepts.md) for the full routing rules.

### Waiting and final states

| State | Why | How to get out |
|---|---|---|
| `needs-info` | intake asked a question | the author answers on the issue, then `okala job sync` |
| `needs-human` | G1, G2 or G3 stop; blocked builder; invalid agent file; budget or `max_rounds` exceeded | `/approve`, `/revise …`, `/retry` or `/reject …` as an owner, then `okala job sync` |
| `rejected` | REJECT verdict, `/reject` or `okala job reject` | final |
| `merged` | G3 passed, or you merged the PR yourself | final |

::: info Where is my job?
`okala job summary` lists every job with its stage, round and cost. The raw state is the `stage` field of `~/.okala/<owner>/<repo>/jobs/<id>/job.json`.
:::
