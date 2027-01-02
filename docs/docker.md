# Run okala with Docker

okala in one container: one `compose.yaml`, two tokens, no account created on your machine. The image `ghcr.io/mikamboo/okala` is published with each release, from `v0.4.0`.

<div class="start-hero">

## Quick start {#quick-start}

**1. Start okala.** Replace `your-name/your-project` with your repository.

```bash
mkdir ~/okala-docker && cd ~/okala-docker
curl -fsSLO \
  https://raw.githubusercontent.com/mikamboo/okala/main/docker/compose.yaml
echo "OKALA_REPO=your-name/your-project" > .env
docker compose up --detach --wait
```

**2. Connect GitHub and Claude.** One command at a time: they ask you for a [GitHub token](github-token.md), then give you the Claude token to paste.

```bash
docker compose exec okala okala auth github
docker compose exec okala sudo -iu okala-agent claude setup-token
docker compose exec okala okala auth claude
docker compose exec okala okala labels
```

**3. Prepare your project,** in your clone. Check that `.okala/checks.sh` runs your tests ([why](#project)), then commit the files and merge them into `main`.

```bash
cd ~/your-project
docker run --rm --user "$(id -u):$(id -g)" --volume "$PWD:/project" \
  --workdir /project --entrypoint node ghcr.io/mikamboo/okala \
  /opt/okala/dist/cli/index.js init
```

**4. Label an issue `okala`,** and turn it into a pull request.

```bash
cd ~/okala-docker
docker compose exec okala okala doctor
docker compose exec okala okala run
```

**Watch it live,** from a second terminal in `~/okala-docker`, and open the link it prints.

```bash
docker compose exec okala okala watch --web --port 48080 --host 0.0.0.0
```

</div>

::: tip Always go through `docker compose`
For a shell in your okala, type `docker compose exec okala bash`. `docker run … bash` starts another, empty container, which stops because no repository is named.
:::

**You need:**

- Docker with Compose, `curl`, and the port `48080` free;
- a Claude plan;
- a **sandbox** GitHub repository (here `your-name/your-project`), cloned on your machine. okala is still young: do not start with a project that matters.

| | With Docker | [Normal install](getting-started.md) |
|---|---|---|
| You need | Docker | Linux or WSL with `sudo`, git, Node.js |
| On your machine | a container and three volumes | three users, sudo rules, the program |
| `okala run` on a schedule | not yet | `sudo okala schedule` |
| Upgrade | a new image | `okala upgrade` |

```text
ghcr.io/mikamboo/okala            container                  volumes
  Debian, Node.js, git, sudo  ─▶    okala install         ─▶   okala_spine  /home/okala
  /opt/okala                        sudo rules                 okala_agent  /home/okala-agent
  okala, okala-agent,               Claude Code                okala_etc    /etc/okala
  okala-checks                      (claude.ai/install.sh)
```

The image holds no Claude Code: the container downloads it from Anthropic at its first start.

## Start the container {#start}

The quick start downloads `compose.yaml` into a new folder, outside your project. You can also save it yourself:

```yaml
# okala in one container. In .env, next to this file: OKALA_REPO=your-name/your-project
name: okala
services:
  okala:
    image: ghcr.io/mikamboo/okala:${OKALA_VERSION:-latest}
    environment:
      OKALA_REPO: ${OKALA_REPO:?write OKALA_REPO=your-name/your-project in .env}
      # Another Claude Code: add OKALA_CLAUDE_VERSION here, an exact version, never empty.
      # A line in .env alone does not reach the container.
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

Next to it, in `.env`, name your repository:

```bash
OKALA_REPO=your-name/your-project
```

Then, in that folder:

```bash
docker compose up --detach --wait
```

The first start takes a few minutes, for the downloads. If Claude Code could not be downloaded, the container starts anyway: read `docker compose logs`, then run `docker compose restart okala`.

Every command below runs in this folder. Where a message of okala says `sudo okala …`, type `docker compose exec okala okala …`: in the container you are already root.

## Store the two tokens {#tokens}

Create a fine-grained GitHub token for your repository: [GitHub token](github-token.md) lists its permissions. Then:

```bash
docker compose exec okala okala auth github                        # paste the GitHub token
docker compose exec okala sudo -iu okala-agent claude setup-token  # prints the Claude token
docker compose exec okala okala auth claude                        # paste the Claude token
docker compose exec okala okala labels                             # creates the labels okala uses
```

Do not put a token in `compose.yaml`, in `.env` or in any variable: `docker inspect` shows variables, and every process of the container could receive them. Typed this way, each token goes into a file that only its user can read, in a volume.

## Prepare the project {#project}

At the root of your clone of the project, on your machine, let the image write the files okala needs:

```bash
docker run --rm --user "$(id -u):$(id -g)" --volume "$PWD:/project" --workdir /project --entrypoint node ghcr.io/mikamboo/okala:${OKALA_VERSION:-latest} /opt/okala/dist/cli/index.js init
```

With Node.js on your machine, `npx okala init` does the same. If the repository belongs to an organization, add `--owner <your GitHub login>`.

Read `.okala/config.yml`, `.okala/checks.sh` and `CLAUDE.md`. Write the checks of your project in `.okala/checks.sh` if `init` recognised none: until then they fail. They run in the container, with [its tools](#tools). Then commit these files and merge them into `main` (another base branch: see [Repositories](#repositories)).

## Run okala {#run}

Check the installation:

```bash
docker compose exec okala okala doctor
```

Fix what it marks with `✗` until it passes. Then open an issue on your repository, add the label `okala`, and:

```bash
docker compose exec okala okala run
```

To follow the agents in your browser, in a second terminal, in the same folder:

```bash
docker compose exec okala okala watch --web --port 48080 --host 0.0.0.0
```

Open the link it prints. `0.0.0.0` is inside the container only: `compose.yaml` publishes the port on `127.0.0.1` of your machine.

From here, you work on GitHub as with any installation: see [the job lifecycle](job-lifecycle.md) and [the commands](commands.md).

## Add your project's tools {#tools}

The image has git and Node.js. For other tools, extend it. For Python with [uv](https://docs.astral.sh/uv/), write this `Dockerfile` next to `compose.yaml`:

```dockerfile
FROM ghcr.io/mikamboo/okala:0.4.0
RUN apt-get update && apt-get install -y --no-install-recommends python3 && rm -rf /var/lib/apt/lists/*
COPY --from=ghcr.io/astral-sh/uv:0.14.0 /uv /uvx /usr/local/bin/
```

In `compose.yaml`, replace the `image:` line with `build: .`, then:

```bash
docker compose up --detach --wait --build
```

Install tools for the whole system, as above: the checks run as `okala-checks`, which does not see what another user installed in its home. Do not change the user (`root`) or the entrypoint of the image.

## Add a repository or a base branch {#repositories}

```bash
docker compose exec okala okala install --repo your-name/other-project --base-branch develop
docker compose exec okala okala auth github --repo your-name/other-project
docker compose exec okala okala labels --repo your-name/other-project
```

`--base-branch` is `main` unless you say so. For your first repository too, if its base branch is not `main`, run the first line with its name. With more than one repository, `okala run` and `okala watch` take `--repo`.

## Upgrade {#upgrade}

Wait for the end of any `okala run`, then:

```bash
docker compose pull
docker compose up --detach --wait
docker compose exec okala okala doctor
```

The tokens, the repositories and the jobs stay in the volumes. Read the [notes of the release](https://github.com/mikamboo/okala/releases) first. `okala upgrade` does nothing in a container, and says so.

To go back, write `OKALA_VERSION=0.4.0` in `.env`, with the version you want, then run the same commands.

**With your own `Dockerfile`,** there is nothing to pull, and `OKALA_VERSION` has no effect: change the version after `FROM`, then run `docker compose up --detach --wait --build`.

## Limits {#limits}

- **No schedule yet.** You start `okala run` yourself. `okala schedule` refuses in the container; its advice about WSL does not apply there.
- **macOS has not been tried on a real Mac.** The `arm64` image is tested in CI.
- **One container per set of volumes.** Do not share the volumes between two containers.
- **Do not add `no-new-privileges`,** which many guides recommend: it stops `sudo`, and okala needs it to keep its three users apart.
- **The administrators of your machine, and anyone in its `docker` group, can read the volumes,** so your tokens.
- The container protects your machine, not the agents from each other, and does not filter the network: see the [Security model](security.md#docker).

## Remove {#remove}

```bash
docker compose down
```

This removes the container. The volumes stay: `docker compose up --detach --wait` finds everything again.

```bash
docker compose down --volumes
```

**This deletes for good** the GitHub token, the Claude token, the jobs and their history, the list of repositories and Claude Code. Then revoke the GitHub token on GitHub.
