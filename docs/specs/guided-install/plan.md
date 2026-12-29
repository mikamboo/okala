# Guided installation: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `okala install`, run by a person in a terminal, prepares the whole machine in five resumable steps.

**Architecture:** A guide in the person's account runs the existing commands through `sudo`. It learns what is already done from `okala doctor --machine --json`, whose findings carry stable ids. The guide holds no state and never sees a token.

**Tech stack:** TypeScript strict, commander, zod, vitest; bash for `test/isolation/`.

**Spec:** [design.md](design.md)

## Global constraints

- Test first. No network in tests. Coverage thresholds unchanged (90/90/85/90). No new dependency, no new sudo rule.
- Without a terminal on both stdin and stdout, or as root, `okala install` behaves and prints exactly as before.
- Only `y` or `yes` is a yes. A refused GitHub token is asked for at most three times.
- Examples use `your-name/your-project`. Docs change in English and French, in the same branch.
- Commit messages in English, with the `Co-Authored-By` line of the session.

## Review focus

1. **GitHub is unreachable while a good token is stored:** stop and say so; do not ask for a new token. (Task 3)
2. **Ctrl-C at a hidden token prompt:** the guide ends; it does not ask again. (Tasks 3 and 4)
3. **The base branch is not `main`, or the repository is empty:** the labels fail; the message names `--base-branch`. (Task 3)
4. **The Claude installer reports success but installs nothing** (`curl` missing in a pipe): the guide reads the state again and stops. (Task 3)
5. **A token that can read but not write:** it is stored, then the labels fail; the message says to add `Issues: Read and write`, and running again resumes at the labels. (Task 3)

## Files

| File | Role |
|---|---|
| `src/io/installed.ts`, `src/config/schema.ts`, `src/ops/admin.ts` | labels without a config; machine-only findings |
| `src/ops/report.ts`, `src/ops/doctor.ts` | finding ids; `machine` option |
| `src/ops/guide.ts` (new) | the five steps, no I/O of its own |
| `src/cli/person.ts`, `secret-input.ts`, `errors.ts`, `ops.ts` | question, cancellation, wiring |
| `test/isolation/npm.sh` | the guide in a pseudo-terminal |

---

### Task 1: labels before the project is prepared

**Files:** modify `src/config/schema.ts`, `src/io/installed.ts:97`, `src/ops/admin.ts` (`labels`); test `test/ops/admin.test.ts`

**Interfaces — produces:** `class ConfigMissing extends ConfigError`; `DEFAULT_QUEUE_LABEL = "okala"`, exported from `schema.ts` and used by the schema's own default.

- [ ] **Step 1: failing tests**, next to the existing labels test, with its helpers:

```ts
it("creates the labels before the project has a config", async () => {
  remote.url = await project({ "README.md": "hi\n" });
  const { head } = await send(deps("okala"), { op: "labels", repo });
  expect((head as { created: string[] }).created).toContain("okala");
});
it("does not guess a label name when the config is invalid", async () => {
  remote.url = await project({ ".okala/config.yml": "owners: [me]\nremoved_key: 1\n" });
  await expect(send(deps("okala"), { op: "labels", repo })).rejects.toThrow(/removed_key/);
  expect(github.labels.size).toBe(0);
});
```

- [ ] **Step 2:** `corepack pnpm exec vitest run test/ops/admin.test.ts`: the first fails with `no .okala/config.yml`.
- [ ] **Step 3:** `trustedConfig` throws `ConfigMissing` for the absent file. Only the `labels` operation catches it, and uses `DEFAULT_QUEUE_LABEL`. `configs` and `doctor` keep their answers.
- [ ] **Step 4:** same command: PASS.
- [ ] **Step 5:** commit `feat: create the labels before the project has a config`.

### Task 2: `okala doctor --machine` and `--json`

**Files:** modify `src/ops/report.ts`, `src/ops/admin.ts`, `src/ops/doctor.ts`, `src/cli/ops.ts`; test `test/ops/admin.test.ts`, `test/ops/doctor.test.ts`, `test/cli/ops.test.ts`

**Interfaces — produces:**
- `findingSchema` gains `id: z.string().optional()`; `withId(id: string, finding: Finding): Finding`.
- Ids: `github-token:<owner>/<repo>`, `github-unavailable:<owner>/<repo>` (only for `ProbeUnavailable`), `claude-missing`, `claude-code` (version), `claude-login`.
- The admin request `doctor` gains `machine: z.boolean().optional()`; `DoctorOptions` gains `machine?: boolean`.
- `okala doctor --machine --json` prints one line, `{"findings":[…]}`, and keeps the exit codes. `--json` without `--machine` is a `UsageError`.

- [ ] **Step 1: failing tests**

```ts
// admin.test.ts
it("checks the machine alone, without the project", async () => {
  remote.url = await project({ "README.md": "hi\n" });
  const { head } = await send(deps("okala"), { op: "doctor", repos: [repo], checks: true, machine: true });
  expect((head as { findings: Finding[] }).findings).toMatchObject([{ status: "ok", id: "github-token:o/r" }]);
});
it("tells a missing token from a GitHub that does not answer", async () => {
  const probe = () => Promise.reject(new ProbeUnavailable("offline"));
  const { head } = await send(deps("okala", { probe }), { op: "doctor", repos: [repo], checks: false, machine: true });
  expect((head as { findings: Finding[] }).findings).toMatchObject([{ status: "fail", id: "github-unavailable:o/r" }]);
});
```

  In `admin.test.ts`, extend the Claude tests: no Claude gives `claude-missing`; an old version gives a failing `claude-code`; no token gives a `claude-login` that is not `ok`. In `doctor.test.ts`: `machine: true` reaches the request sent to each account. In `ops.test.ts`: `doctor --json` alone is refused.
- [ ] **Step 2:** run the three files: FAIL.
- [ ] **Step 3:** implement. With `machine`, `spineFindings` returns after the token.
- [ ] **Step 4:** the three files: PASS. `render` output is unchanged.
- [ ] **Step 5:** commit `feat: okala doctor --machine, and --json for programs`.

### Task 3: the guide

**Files:** create `src/ops/guide.ts`, `test/ops/guide.test.ts`

**Interfaces — consumes:** ids of Task 2; `UpgradeHost` from `src/ops/upgrade.ts`; `RegisteredRepo`. **Produces:**

```ts
export interface GuideHost extends UpgradeHost {
  /** A line typed by the person; null when the input closes or on Ctrl-C. */
  ask(question: string): Promise<string | null>;
}
export interface GuideOptions {
  readonly repo?: string;
  /** Trusted Node.js, for the installed copy. */
  readonly node: string;
  /** Repositories registered on this machine; empty before the first installation. */
  readonly registered: () => Promise<readonly RegisteredRepo[]>;
  /** Step 1: today's installation, for this repository. */
  readonly install: (repo: string | undefined) => Promise<number>;
}
/** Resolves to whether the machine is ready. */
export function guide(host: GuideHost, options: GuideOptions): Promise<boolean>;
export const CANCELLED = 130;
```

Commands, all in `cwd` `/`, where `okala` stands for `sudo <node> /usr/local/lib/okala/dist/cli/index.js`:

| Use | Command |
|---|---|
| state | `okala doctor --machine --json` through `run`; exit 1 with valid JSON is an answer, anything else stops the guide |
| token | `okala auth github --repo <repo>` through `show` |
| labels | `okala labels --repo <repo>` through `show`, always |
| Claude Code | `sudo -H -u okala-agent /bin/bash -c '<script>'` through `show`; script: `set -o pipefail; curl -fsSL https://claude.ai/install.sh \| bash`, or for an old version `claude update` |
| Claude token | the same with `claude setup-token`, then `okala auth claude` |
| check | `okala doctor --machine` through `show` |

`claude` is found with `PATH="$HOME/.local/bin:/usr/local/bin:/usr/bin:$PATH"`, the order of `findClaude`.

- [ ] **Step 1: failing tests.** A fake host records commands and plays a machine whose state changes as commands succeed. One test each, asserting the commands run, in order, and the result:
  - an empty machine: asks the repository, runs every step, ends with `the machine is ready` and `okala init`; result `true`;
  - everything in place: runs `install`, state, labels and check only; asks nothing;
  - `not a repo` then `your-name/your-project`: asks twice; `null`: result `false`, nothing run;
  - several registered repositories without `--repo`: tokens and labels for each; with `--repo`: that one only;
  - `install` returns 2: nothing after it;
  - `auth github` fails three times: three calls, then `false`;
  - `auth github` returns `CANCELLED`: one call, then `false`;
  - state holds `github-unavailable:…`: no `auth github`, `false`, message says to run it again once GitHub answers;
  - labels fail: `false`, message names `Issues: Read and write` and `--base-branch`;
  - a no to the installer: `false`, message holds the command to run by hand;
  - the installer returns 0 but the state still holds `claude-missing`: `false`;
  - an old `claude-code`: `claude update` after a yes;
  - every `false` after step 1 prints `run okala install again to go on from here`.
- [ ] **Step 2:** `corepack pnpm exec vitest run test/ops/guide.test.ts`: FAIL, no module.
- [ ] **Step 3:** implement `guide`. Print `n/5 <name>` before each step. Before asking for the token, print `https://github.com/settings/personal-access-tokens/new`, *Only select repositories*, and the permissions: Contents, Issues, Pull requests, Commit statuses: Read and write; Actions: Read. Read the state again after steps 2, 3 and 4.
- [ ] **Step 4:** same command: PASS.
- [ ] **Step 5:** commit `feat: the steps of the guided installation`.

### Task 4: wiring

**Files:** modify `src/cli/person.ts`, `src/cli/secret-input.ts`, `src/cli/errors.ts`, `src/cli/ops.ts`, `src/ops/install.ts`, `test/isolation/npm.sh`; test `test/cli/ops.test.ts`, `test/ops/install.test.ts`

**Interfaces — produces:** `askLine(question, input?, output?): Promise<string | null>` in `person.ts`; `class Cancelled extends UsageError`, which `reportError` ends with exit code 130; `InstallOptions.guided?: boolean`, which leaves out the `next:` line, set by a hidden `--guided` option.

- [ ] **Step 1: failing tests:** `askLine` returns the trimmed line, and `null` on a closed input; Ctrl-C in `readSecret` rejects with `Cancelled`; `reportError(new Cancelled("…"))` sets 130 and a `UsageError` still sets 2; `installOkala` with `guided` prints no line starting with `next:`, and without it prints the same one as today.
- [ ] **Step 2:** run the two files: FAIL.
- [ ] **Step 3:** implement. In `ops.ts`, the branch for a person starts `guide` when `process.stdin.isTTY && process.stdout.isTTY`, else keeps `installAsPerson` as it is. `--base-branch` goes to step 1 only.
- [ ] **Step 4:** the two files: PASS.
- [ ] **Step 5:** in `npm.sh`, after the first `npx` install, run `okala install` as `$dev` under `script -qec "…" /dev/null`, sending Ctrl-C at the GitHub prompt. Expect: no question about the repository, `2/5` reached, `run okala install again` printed, a non-zero exit, no token file. The existing runs, without a terminal, stay untouched.
- [ ] **Step 6:** `corepack pnpm lint`, `corepack pnpm typecheck`, `corepack pnpm coverage`: all pass.
- [ ] **Step 7:** commit `feat: okala install guides a person through the whole machine`.

### Task 5: documentation

**Files:** `CHANGELOG.md`; in `docs/` and `docs/fr/`: `getting-started.md`, `wsl.md`, `os-users.md`, `commands.md`, `github-token.md`, `configuration.md`, `roadmap.md`; `docs/decisions.md`; `INSTALL.md`

- [ ] **Step 1:** decision 044, *One command from the download to a ready machine*: the choice, the two rejected approaches, why the project is left to the person, why the labels do not wait for the config.
- [ ] **Step 2:** the installation pages lead with the guided command from the release file; the separate commands stay, under repairs. `commands.md` documents `--machine`, `--json`, the guide, and that `labels` no longer needs the config.
- [ ] **Step 3:** replace `mikamboo/okala-sandbox` with `your-name/your-project` in the six pages other than the roadmap. `git grep -n okala-sandbox -- docs ':!docs/decisions.md' ':!docs/roadmap.md' ':!docs/fr/roadmap.md' ':!docs/specs'` prints nothing.
- [ ] **Step 4:** both roadmaps: guided installation done; the first version on npm comes after the repository opens (decision 043).
- [ ] **Step 5:** a line under `## [Unreleased]`, `### Added`, for the guide and for `doctor --machine`; one under `### Changed` for `okala labels`.
- [ ] **Step 6:** `corepack pnpm exec vitest run test/docs` and `corepack pnpm docs:build`: both pass.
- [ ] **Step 7:** commit `docs: the guided installation`.

## Not covered by an automatic test

The path with a real GitHub token and a real Claude login needs the network and a person. Before `v0.2.0`, run it once on a fresh WSL ([wsl.md](../../wsl.md)). This replaces the fake Claude installer the design planned in `npm.sh`: the guide cannot pass the GitHub step without the network, so resuming after it is covered by the unit tests of Task 3.
