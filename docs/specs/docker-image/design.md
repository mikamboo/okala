# Official Docker image: design

Phase 2, lot 2 of the [roadmap](../../roadmap.md). Builds on decisions 050 and 055 and on the [trial](https://github.com/mikamboo/okala/blob/main/spike/container/REPORT.md). Ships in `v0.4.0`. Approved by the owner on 2027-01-01.

## Goal

A person with Docker and a Claude plan hands an issue to okala without creating accounts on their machine: one `compose.yaml`, two tokens, one command. A project adds its own tools by extending the image.

**Success:** on a machine that has only Docker, the page `docs/docker.md` alone leads to a merged issue on a sandbox repository.

## Not in this lot

| Left out | Where it goes | Consequence today |
|---|---|---|
| A schedule without systemd | Lot 3 | `okala run` is started by hand; `okala schedule` already refuses and says why |
| `doctor` telling that a newer image exists; backup of the volumes | Lot 4 | The page says how to take a new image |
| `okala run --web` in one command | Lot 5 | Two terminals: `run`, then `watch --web --host` |
| `wslc` | Experimental (decision 055) | Not documented, not tested in CI |
| One container per agent, network filter | Phase 4 | The container protects the machine, not the agents from each other |

Two small parts of lot 4 come forward, because the image is misleading or useless without them: the volumes in `compose.yaml`, and a clear refusal of `okala upgrade`.

## Approaches

| Approach | For | Against |
|---|---|---|
| **A. Claude Code installed at the first start (chosen by the owner, 2027-01-01)** | okala does not redistribute proprietary software. Same installer and same place as the normal install | The first start needs the network |
| B. Claude Code in the image | Ready after the download | Anthropic asks for its Commercial Terms to preinstall Claude Code in a product ([source](https://code.claude.com/docs/en/legal-and-compliance)) |
| C. Each project adds it in its own Dockerfile | Nothing to download at the start | Everyone must build an image before trying okala |

## Design

```text
ghcr.io/mikamboo/okala:0.4.0        what the container adds         what the volumes keep
  Debian, Node.js 22, git, sudo       programs and sudo rules         okala-spine  /home/okala        GitHub token, jobs
  3 accounts, fixed ids               (okala install, each start)     okala-agent  /home/okala-agent  Claude token, Claude Code
  /opt/okala: the package                                            okala-etc    /etc/okala         repositories
```

### The image

- `docker/Dockerfile`, from `node:22-bookworm-slim` pinned by digest, multi-stage. The last stage holds no source, no pnpm store and **no Claude Code**.
- Packages: `ca-certificates curl git procps sudo tini`.
- Accounts `okala` 10001, `okala-agent` 10002, `okala-checks` 10003. These ids never change: the volumes depend on them.
- The okala package is packed with a new channel, `docker`, next to the existing `npm` one. It lets okala know that its upgrades are images.
- `latest` and one tag per version. A version tag is never overwritten.

### The start

`docker/entrypoint.sh`, run by `tini` as root, at each start:

1. Runs `okala install`, which puts back the programs and the sudo rules. From the installed copy when there is one, so that a config the spine refuses cannot stop the container from starting again.
2. Compares the Claude Code of `okala-agent` with `OKALA_CLAUDE_VERSION`, set in the image. When they differ, runs Anthropic's installer for that version, as `okala-agent`. The installer checks the checksum of what it downloads.
3. Says it is ready (`/run/okala-ready`, read by the health check), then waits. Commands enter with `docker compose exec`.

**When Claude Code cannot be downloaded,** the container still starts and says how to try again. Stopping it would make `restart: unless-stopped` loop, and would hide `okala doctor`.

**Its version does not move by itself.** `/etc/claude-code/managed-settings.json`, owned by root, sets `DISABLE_AUTOUPDATER`. A new okala image brings the next version. A person can set `OKALA_CLAUDE_VERSION` to take another one without waiting. okala itself still requires its minimum version.

### Tokens

Typed in the container, never in `compose.yaml`, `.env` or a variable: `docker inspect` shows variables, and every process of the container could receive them.

```bash
docker compose exec okala okala auth github
docker compose exec okala sudo -iu okala-agent claude setup-token
docker compose exec okala okala auth claude
```

They land where the normal install puts them, with mode 600, in volumes that survive an upgrade. The commands run as root in the container, so nothing asks for a password.

### Upgrade

`docker compose pull && docker compose up --detach --wait`, after the end of any `okala run`. To go back: `OKALA_VERSION=0.4.0` in `.env`, then the same commands.

`okala upgrade` in the container would change only the container, and lose it at the next start. It refuses, and prints these two commands.

### A project's own tools

```dockerfile
FROM ghcr.io/mikamboo/okala:0.4.0
RUN apt-get update && apt-get install -y --no-install-recommends python3 && rm -rf /var/lib/apt/lists/*
```

With `build: .` instead of `image:` in `compose.yaml`. Tools must be installed system-wide, because the checks run as `okala-checks`. The image must keep root as its user and its entrypoint.

### Publication

- On `ghcr.io`: free for public packages, no account or token to add. CI publishes with its own `GITHUB_TOKEN`.
- `linux/amd64` and `linux/arm64`, each built **and tested** on a runner of its own architecture, without emulation. arm64 runners are free for public repositories.
- After the GitHub release, next to the npm job. The image pushed is the one that was just tested. `latest` moves last.
- Only Docker commands, no third-party action: the Actions policy of the repository allows GitHub and verified ones only.
- `packages: write` is given to the two publishing jobs only. They check out without leaving the token in `.git`, and log in to the registry after the build and the tests.

## Security

- The boundary is the one of the normal install: three accounts and sudo rules (decision 055). `okala doctor` checks it from the inside.
- `no-new-privileges` cannot be used: it stops sudo. The page says so, because many guides recommend it.
- The container gets no Docker socket, no folder of the host, and publishes one port, on `127.0.0.1` only.
- Administrators of the host, and anyone in its `docker` group, can read the tokens in the volumes. The page says so.
- `docker compose down --volumes` deletes the tokens and the jobs. The page warns about it.

## Risks

| Risk | Answer |
|---|---|
| macOS was never tried | `arm64` is tested in CI. The page says "not tried yet on a real Mac" until someone did it. The phase is not done before that |
| The installer of Claude Code changes or is down | The container starts anyway; an installed version stays in its volume |
| The container is recreated during a job | Same as Ctrl-C: the lock of a dead process is taken over, and the next run resumes. The page asks to wait for the end first |
| A new image refuses a project's config | `okala doctor` says so after the upgrade. The notes of `v0.4.0` say it for `orchestrator: hermes` |
| The first publication on ghcr.io is private | One manual step, written in `RELEASING.md` |

## Calls made here

1. The folder is `docker/`; `spike/container/` stays as the record of the trial.
2. `compose.yaml` follows `latest` by default, so that an upgrade is one command. `OKALA_VERSION` fixes a version.
3. Publishing the image needs no human approval, unlike npm: merging the release pull request is that approval.
4. The five-step guide of `okala install` does not run in the container. Three commands replace it.
