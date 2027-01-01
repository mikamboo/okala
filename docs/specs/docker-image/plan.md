# Official Docker image: implementation plan

**Goal:** publish `ghcr.io/mikamboo/okala` with its documentation, in `v0.4.0`.
**Spec:** [design.md](design.md). Where the plan and the spec differ, stop and ask.

## How to run it

- **One lot, one new Claude Code session, one pull request.** Start each from an up-to-date `main`, once the previous pull request is merged **into `main`**.
- Tests first. Run only the affected tests while you work, and the full set once at the end: `pnpm lint && pnpm typecheck && pnpm coverage && pnpm build && pnpm docs:build`.
- No new npm dependency. Docs change in English and French in the same pull request, with the same section ids.
- Never weaken a check of the accounts, sudo rules or tokens to make a test pass.

| Lot | Pull request | Branch | Model, effort |
|---|---|---|---|
| 1 | Bring `watch --web --host` to `main` | `fix/watch-host-main` | Sonnet, low |
| 2 | `okala upgrade` knows it came with an image | `feat/docker-channel` | Sonnet, medium |
| 3 | The image, its `compose.yaml` and its tests in CI | `feat/docker-image` | Sonnet, high |
| 4 | Publication on ghcr.io | `feat/docker-publish` | Sonnet, high; then a review with Opus, because this job can write to the registry |
| 5 | The documentation | `docs/docker` | Sonnet, medium |
| 6 | Release `v0.4.0` | `release/0.4.0` | Sonnet, medium |

---

## Lot 1: bring `watch --web --host` to `main`

PR 26 was merged into `spike/container` after that branch had reached `main`, so `main` does not have it.

**Files:** those of PR 26, `docs/decisions.md`, `test/docs/` only if a test names the number.

- [ ] `git switch -c fix/watch-host-main origin/main && git merge origin/spike/container`. One conflict is expected, in `docs/decisions.md`.
- [ ] Keep both decisions. The videos stay **056**; `--host` becomes **057**, above it.
- [ ] Replace "decision 056" by "decision 057" where it means `--host`: `CHANGELOG.md`, `docs/roadmap.md`, `docs/fr/roadmap.md`, `spike/container/REPORT.md`. Leave the lines about the videos alone. Check with `git grep -n "decision 056\|décision 056"`.
- [ ] Add the missing rows 055 and 057 to the table at the top of `docs/decisions.md`.

**Accepted when**
- `git grep -n -- '--host' src/cli/ops.ts` finds the option on the branch.
- Every `### NNN` of `docs/decisions.md` has one row in the table, and the reverse.

**Test:** `pnpm vitest run test/cli/watch.test.ts test/ops/watch-server.test.ts test/docs`, then the full set.

---

## Lot 2: `okala upgrade` knows it came with an image

**Files:** `src/ops/build.ts`, `src/ops/package.ts`, `scripts/package.mjs`, `src/ops/upgrade.ts`, `src/cli/ops.ts`, `test/ops/package.test.ts`, `test/ops/upgrade.test.ts`, `docs/upgrade.md`, `docs/fr/upgrade.md`, `CHANGELOG.md`.

- [ ] `build.ts`: replace `cameFromNpm` by one function, and use it in `doctor.ts` and `upgrade.ts`:

  ```ts
  export type Channel = "npm" | "docker";
  /** Where the okala in `dir` takes its upgrades; `null` for a clone or a file. */
  export function channelOf(dir: string): Channel | null;
  ```

- [ ] `package.ts`: `PackOptions` becomes `{ readonly channel?: Channel }`. `package.mjs` accepts `--npm` or `--docker`, not both; any other argument still prints the usage.
- [ ] `upgrade.ts`: export `refuseInImage(dir: string): void`. For the channel `docker` it throws a `SetupError` that says okala comes with its image, that nothing was changed, and to run on the host, in the folder of `compose.yaml`:

  ```text
  docker compose pull
  docker compose up --detach --wait
  ```

- [ ] `cli/ops.ts`: the `upgrade` action calls `refuseInImage(installRoot)` **before** `refuseRoot`. In the container the person is root, and "run it without sudo" would mislead them. `--check` and `--to` refuse the same way.

**Tests to write first**
- A package made with `--docker` has the channel `docker`; with `--npm`, `npm`; without a flag, `null`; with an unknown channel, `null`.
- `refuseInImage` throws for `docker` and names both commands; it does nothing for the three other cases.
- `doctor` says nothing about releases for the channel `docker`.

**Accepted when** the npm and clone upgrades behave as before: their tests pass, changed only for the name of the option.

**Test:** `pnpm vitest run test/ops/package.test.ts test/ops/upgrade.test.ts test/ops/doctor.test.ts test/cli`, then the full set.

---

## Lot 3: the image, its `compose.yaml` and its tests in CI

**Files:** `docker/Dockerfile`, `docker/entrypoint.sh`, `docker/managed-settings.json`, `docker/compose.yaml`, `.dockerignore`, `test/container/run.sh`, `.github/workflows/ci.yml`, `test/scripts/ci.test.ts`, `docs/decisions.md` (058), `docs/roadmap.md`, `docs/fr/roadmap.md`, `CONTRIBUTING.md`, `CHANGELOG.md`.

Start from `spike/container/Dockerfile`, `entrypoint.sh` and `trial.sh`. Leave these three as they are.

### Dockerfile
- [ ] Keep the stages `machine`, `build`, `package` and `okala` of the trial. Drop `attacks`: CI already runs it on a machine.
- [ ] Pin `node:22-bookworm-slim` with the digest of its multi-architecture index (`docker buildx imagetools inspect node:22-bookworm-slim`), not the one of a single architecture.
- [ ] Add `curl` to the packages. Remove `npm install … claude-code`.
- [ ] Pack with `node scripts/package.mjs /out --docker`.
- [ ] `ENV OKALA_CLAUDE_VERSION=2.1.351`, the version of the trial.
- [ ] Copy `managed-settings.json` to `/etc/claude-code/`, root, mode 644: `{ "env": { "DISABLE_AUTOUPDATER": "1" } }`.
- [ ] Labels `org.opencontainers.image.source`, `.licenses` (MIT) and `.description`. `source` links the package to the repository.
- [ ] `HEALTHCHECK --interval=30s --start-period=600s --start-interval=2s CMD test -e /run/okala-ready`.
- [ ] `.dockerignore`: `node_modules`, `dist`, `coverage`, `.env*`. Not `.git`: the build records its commit. Nothing that git tracks, or the build would say "with local changes".

### entrypoint.sh

```bash
#!/usr/bin/env bash
# At each start: puts back what the container lost, keeps what the volumes hold.
set -euo pipefail
rm -f /run/okala-ready

# The installed copy repairs itself without asking the projects' configs.
okala=/usr/local/lib/okala/dist/cli/index.js
[[ -f $okala ]] || okala=/opt/okala/dist/cli/index.js
node "$okala" install ${OKALA_REPO:+--repo "$OKALA_REPO"}

# Claude Code comes from Anthropic, not from this image (decision 058).
as_agent() { sudo -H -u okala-agent "$@"; }
wanted="$OKALA_CLAUDE_VERSION"
current="$(as_agent /home/okala-agent/.local/bin/claude --version 2>/dev/null | cut -d' ' -f1 || true)"
if [[ $current != "$wanted" ]]; then
  echo "Claude Code $wanted: downloading it from Anthropic"
  if ! as_agent timeout 300 bash -c 'set -o pipefail; curl -fsSL https://claude.ai/install.sh | bash -s -- "$1"' -- "$wanted"; then
    echo "Claude Code $wanted was not installed (${current:-none} is there). Check the network, then: docker compose restart okala" >&2
  fi
fi

touch /run/okala-ready
echo "okala is ready"
exec "$@"
```

### compose.yaml

```yaml
# okala in one container. In .env, next to this file: OKALA_REPO=your-name/your-project
name: okala
services:
  okala:
    image: ghcr.io/mikamboo/okala:${OKALA_VERSION:-latest}
    environment:
      OKALA_REPO: ${OKALA_REPO:?write OKALA_REPO=your-name/your-project in .env}
    ports:
      - "127.0.0.1:48080:48080" # the page of okala watch --web
    volumes:
      - spine:/home/okala # the GitHub token and the jobs
      - agent:/home/okala-agent # the Claude token and Claude Code
      - etc:/etc/okala # the repositories
    restart: unless-stopped
volumes:
  spine:
  agent:
  etc:
```

To fix another version of Claude Code, a person adds `OKALA_CLAUDE_VERSION` under `environment`. Do not pass it empty: that would replace the value of the image.

### test/container/run.sh

Docker only. It builds from a clean clone as `trial.sh` does, tags the image `ghcr.io/mikamboo/okala:$OKALA_VERSION` (default `test`), and starts it with `docker/compose.yaml` under `--project-name okala-test`. A trap removes the containers and volumes of that project, and nothing else. `PORT` is not an option: 48080 must be free, and the script says so. Each check prints `ok` or `FAIL`; the script fails if one does.

- [ ] The image holds no Claude Code: nothing named `claude` under `/usr/local`, `/opt` or `/home` in `docker run --rm --entrypoint find …`. `/etc/claude-code` is expected.
- [ ] `docker compose up --detach --wait` ends well.
- [ ] `okala doctor --machine` shows `✓` for the 12 lines of `trial.sh`.
- [ ] Claude Code is at `OKALA_CLAUDE_VERSION` and belongs to `okala-agent`. `claude doctor`, run as that user, says that updates are disabled by `DISABLE_AUTOUPDATER`. If it does not read the managed settings, stop and report: do not work around it.
- [ ] `okala upgrade` fails, and prints `docker compose pull`.
- [ ] `okala watch --web --port 48080 --host 0.0.0.0` answers 404 on the host, without the secret part of the link.
- [ ] After `restart`, then after `up --force-recreate`: same repository, same fake job, same fake Claude token with owner `okala-agent` and mode 600, and no second download of Claude Code in the logs.
- [ ] With `docker run --network none` and no volume: the container becomes ready, and its logs say that Claude Code was not installed.
- [ ] An image that extends it with one script in `/usr/local/bin` starts, and `okala-checks` can run that script.
- [ ] `okala init` works from the image, on a temporary git repository with a GitHub `origin`, as the calling user:

  ```bash
  docker run --rm --user "$(id -u):$(id -g)" --volume "$PWD:/project" --workdir /project \
    --entrypoint node ghcr.io/mikamboo/okala:$OKALA_VERSION /opt/okala/dist/cli/index.js init
  ```

### CI
- [ ] New job `container`, matrix `ubuntu-latest` and `ubuntu-24.04-arm`, 15 minutes at most: `actions/checkout@v4`, then `bash test/container/run.sh`.
- [ ] `release` needs `[verify, isolation, container]`. Assert it in `test/scripts/ci.test.ts` first.

### Decision 058
- [ ] The official image holds no Claude Code; it is installed at the first start, at a version the image fixes. Why: the terms of Anthropic. Rejected: B and C of the spec. Also: ghcr.io, two architectures, tokens typed in the container. Chosen by the owner on 2027-01-01.

**Accepted when** `bash test/container/run.sh` passes locally, the job `container` passes on both architectures, and a second local run passes too (the clean-up works).

**Test:** `bash test/container/run.sh`, `pnpm vitest run test/scripts test/docs`, then the full set.

**By hand, by the owner, before lot 6:** one real issue on `okala-sandbox`, to its merge, with the image built here and `OKALA_VERSION=test`. Write the result in the pull request or in `docs/roadmap.md`.

---

## Lot 4: publication on ghcr.io

**Files:** `.github/workflows/ci.yml`, `test/scripts/ci.test.ts`, `RELEASING.md`, `CHANGELOG.md`.

- [ ] Job `image`, `needs: release`, `if: needs.release.outputs.version != ''`, matrix of two entries: `amd64` on `ubuntu-latest`, `arm64` on `ubuntu-24.04-arm`. Permissions: `contents: read`, `packages: write`. Steps, in this order:
  1. `actions/checkout@v4` with `persist-credentials: false`. The build copies `.git`, and code of the dependencies runs in it.
  2. `OKALA_VERSION=$VERSION bash test/container/run.sh`.
  3. `docker login ghcr.io`, with the token through `--password-stdin`. Only this step and the next ones see it.
  4. Tag the tested image `$VERSION-$ARCH`, and push it.
- [ ] Job `image-tags`, `needs: [release, image]`, same condition, `packages: write` only, no checkout:
  1. Log in. If `docker buildx imagetools inspect ghcr.io/mikamboo/okala:$VERSION` finds the version, leave it as it is; otherwise create it from the two images with `docker buildx imagetools create`.
  2. Point `latest` at `$VERSION`.
- [ ] `RELEASING.md`: a section on the image. What CI does; what to do when a job fails (run the failed jobs again); how to check (`docker buildx imagetools inspect` shows two platforms); how to raise `OKALA_CLAUDE_VERSION` (a version at least 14 days old, then `test/container/run.sh`). **Once, after the first publication:** on GitHub, in the settings of the package `okala`, make it public, then check with `docker logout ghcr.io && docker pull ghcr.io/mikamboo/okala:latest`.

**Tests to write first,** in `ci.test.ts`
- `packages: write` exists in `image` and `image-tags` only; neither has `id-token` or `contents: write`.
- Both run only when there is a version to publish.
- In `image`, the checkout does not keep its credentials, and the login comes after the tests.
- `image-tags` checks out nothing.
- No job uses an action outside `actions/`.

**Accepted when** these tests pass and CI on the pull request skips both jobs. The publication itself is only seen at lot 6.

**Test:** `pnpm vitest run test/scripts`, then the full set. Then a review in a new session, with Opus: `/code-review high`.

---

## Lot 5: the documentation

**Files:** `docs/docker.md` and `docs/fr/docker.md` (new), `docs/.vitepress/config.mts` (both menus, after "Start from a fresh WSL"), `README.md`, `docs/README.md`, `docs/getting-started.md`, `docs/upgrade.md`, `docs/security.md`, `docs/roadmap.md` and their French versions, `test/docs/docker.test.ts` (new), `CHANGELOG.md`.

Sections of `docker.md`:

| Section | What it says |
|---|---|
| Introduction | What you need: Docker, a Claude plan, a sandbox repository. Docker or the normal install: a table of 4 lines. A small diagram of the image, the container and the volumes |
| `{#start}` | The `compose.yaml` to copy, `.env`, `docker compose up --detach --wait` |
| `{#tokens}` | The three commands of the spec, then `okala labels`. A link to `github-token.md`. Why not in `.env` |
| `{#project}` | `okala init` from the image, or `npx okala init`; read the files, push them |
| `{#run}` | `okala doctor`, `okala run`, and the page in a second terminal with `--port 48080 --host 0.0.0.0` |
| `{#tools}` | Extend the image; one example, Python with uv |
| `{#repositories}` | Add a repository or another base branch, with `okala install --repo … --base-branch …` in the container |
| `{#upgrade}` | Wait for the end of the run, pull, recreate, `okala doctor`. Go back with `OKALA_VERSION` |
| `{#limits}` | No schedule yet. macOS not tried on a real Mac. One container per set of volumes. No `no-new-privileges`. Who can read the volumes |
| `{#remove}` | `docker compose down`, and what `--volumes` deletes for good |

- [ ] `test/docs/docker.test.ts`, first: the `yaml` block of both pages equals `docker/compose.yaml`; every `okala …` command of both pages exists (reuse the method of `sync.test.ts`).
- [ ] `getting-started.md` and the two home pages: one sentence and a link, not a second tutorial.
- [ ] `security.md`: what the container adds, and what it does not (decision 050).
- [ ] Roadmap: lot 2 ✅, and what lot 4 still has to do.

**Accepted when** the page, followed word for word on a machine with Docker only, leads to a green `okala doctor`, with the local image and `OKALA_VERSION=test`.

**Test:** `pnpm vitest run test/docs && pnpm docs:build`, then the full set.

---

## Lot 6: release `v0.4.0`

Follow `RELEASING.md`. Needs the real job of lot 3.

- [ ] `test/compat/0.4.0/` from `test/compat/0.3.0/`; remove the folders older than the previous minor version.
- [ ] `corepack pnpm release:prepare 0.4.0`, then edit the section. It starts with `### What to do`: a config that names `orchestrator: hermes` is refused by every command, `okala upgrade` included; use `claude-code` or remove the line **before** the upgrade (decision 054).
- [ ] Then the Docker image, with a link to its page.
- [ ] Open the pull request `Release 0.4.0`.

**After the merge, by the owner:** approve the version on npm, make the package public on ghcr.io, pull it without being logged in, and start it once with the published `compose.yaml`.

**Accepted when** `docker buildx imagetools inspect ghcr.io/mikamboo/okala:0.4.0` shows `linux/amd64` and `linux/arm64`, and `npx okala@latest --version` shows `0.4.0`.
