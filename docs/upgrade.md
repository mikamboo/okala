# Upgrade okala

Install a newer okala on a machine that already runs it, in about 2 minutes. Your tokens, repositories and jobs stay in place.

This page is for the [installation with three users](os-users.md#set-up-the-three-users-linux-and-wsl), on Linux and WSL. For the other one, see [Manual setup](#manual-setup).

## Upgrade in one command

```bash
okala upgrade                # the latest version
okala upgrade --check        # only says whether there is one
```

Run it as yourself, **without `sudo`**: building okala runs code of its dependencies, which must not be root. It asks for your password when it installs.

These steps are for an okala installed from your clone. From npm, nothing is built: see [Without a clone](#without-a-clone).

1. It finds the latest [release](https://github.com/mikamboo/okala/releases) with your own git access, and shows the notes of every version you cross. Read **What to do** first, if it is there.
2. It asks for your yes. Nothing has changed until then.
3. It builds that version in your clone of okala (`~/okala`).
4. It hands over to the new version, with `sudo`. That one reads the config of each project, starts once, then replaces the old version.
5. It runs `sudo okala doctor`, without the checks of your projects.

**If a step fails before the old version is replaced, nothing changes:** the old one stays installed, and your clone goes back to where it was.

Close `okala watch` and `okala chat` first, and wait for the end of the current run: okala must not be replaced while it works, and the command refuses. Jobs do not have to be finished: one that waits for your `/approve` can wait through the upgrade.

`sudo okala doctor` tells you when a new version is available. `okala --version` shows the one you run, with its commit: `0.1.0 (a1b2c3d, 2026-12-30)`.

### What the numbers mean

okala is before 1.0.0. A **fix** (`0.1.0` to `0.1.1`) never asks you to do anything. A **minor version** (`0.1.1` to `0.2.0`) may: its notes say what. Only the latest version gets fixes.

### Without a clone {#without-a-clone}

`npx okala install` takes okala from npm, already built, with its dependencies inside. Each release also comes as a file, `okala-X.Y.Z.tgz`. Nothing is compiled, so neither needs git or a clone. How okala was installed decides where the next version comes from:

| Installed from | `okala upgrade` |
|---|---|
| Your clone | builds the next release tag there, as above |
| The file of a [release](https://github.com/mikamboo/okala/releases) | stops, and tells you to download the next file, then run `npx ./okala-X.Y.Z.tgz install` in its folder |
| npm | downloads the next version from npm, shows its notes, asks for your yes, then installs it |

Installing from npm or from a file makes okala forget your clone. Install from the clone again to go back to building there.

### With the Docker image {#with-the-docker-image}

An okala that came with its [Docker image](docker.md#upgrade) takes its upgrades with a new image. `okala upgrade` changes nothing there, with or without `--check` and `--to`: an upgrade inside the container would be lost when the container is recreated. Wait for the end of any `okala run`, then run this on the host, in the folder of `compose.yaml`:

```bash
docker compose pull
docker compose up --detach --wait
```

If you built your own image on top of it, [change its `FROM` line](docker.md#upgrade) instead.

## What an upgrade touches

With a clone, there are two copies of okala: your clone, where you build it, and the installed copy, which runs. `okala upgrade` builds the first, then `okala install` copies it over the second.

| | After `okala install` |
|---|---|
| Programs and agents, in `/usr/local/lib/okala` | **Replaced** |
| Sudo rules, in `/etc/sudoers.d/okala` | Updated if the new version changes them |
| [Passwordless rule](commands.md#run-without-a-password), if you turned it on | Kept |
| GitHub and Claude tokens | Kept |
| Registered repositories, in `/etc/okala/repos.json` | Kept |
| Jobs, their history and their worktrees | Kept; the next run resumes each job from its stage |
| Timers | Stopped during the installation, then started again at the same interval |
| `.okala/` and `CLAUDE.md` in your projects | Not touched: [you update them](#update-your-projects) |

## Update your projects

A new version can bring new labels, or new rules for the agents in `CLAUDE.md`. For each project:

```bash
sudo okala labels --repo <owner>/<repo>           # creates only what is missing
cd ~/<your project>
okala init                                        # shows what differs in CLAUDE.md, if anything
okala init --update                               # applies it; then commit and merge
```

`init` never overwrites your config or your checks script.

## Go back to the previous version

```bash
okala upgrade --to v0.1.0    # the version you want
```

- If both versions write jobs in the same format, this is safe at any time.
- If the newer one changed the format, going back is only safe before its first run. After it, the old version skips each job the new one wrote, says so (`skipped: job … was written by a newer okala`) and leaves it untouched. Install the version it names to go on with that job.
- If you added a new key to a config, remove it first: the old version refuses to install over a config it cannot read.

## Compatibility

- **Jobs:** a version reads the jobs of the previous minor version. The format changes only when it has to.
- **Config:** the config of the previous minor version is still read.
- **How it is checked:** `test/compat/` keeps files as each version wrote them, a config and a job at every stage. The tests read them with the current code.

## Upgrade by hand

For an okala older than `v0.1.0`, which has no `okala upgrade`, or to see each step:

```bash
cd ~/okala
git fetch origin --tags
git switch --detach "$(git describe --tags --abbrev=0 origin/main 2>/dev/null || echo origin/main)"    # the latest release
corepack pnpm install && corepack pnpm build
sudo node dist/cli/index.js install
sudo okala doctor
```

::: warning Not `sudo okala install`
That command runs the installed copy, which can repair itself but not upgrade itself. It answers `repaired, still …`.
:::

## Manual setup

With the [manual setup](os-users.md#manual-setup-one-user), for example on macOS, the clone is the installation. There is no `okala upgrade`, `okala install`, timer or `doctor`. As the user `okala`, with no `okala job` command running, do the first four lines [above](#upgrade-by-hand), then try the new version on the config of each project:

```bash
cd ~/work/<repo>
git fetch origin
git show origin/main:.okala/config.yml > /tmp/okala-config.yml
okala config validate /tmp/okala-config.yml
```

## Troubleshooting

| What you see | What to do |
|---|---|
| `okala is working (…)` | A run, `okala watch` or `okala chat` is open. Wait or close it, then run `okala upgrade` again. |
| `the new okala refuses a project's config` | Fix the key it names on the base branch ([Configuration](configuration.md)), then run `okala upgrade` again. |
| `config of …: not checked (…)` | Its token or GitHub did not answer. The upgrade goes on; `sudo okala doctor` checks that config again. |
| `… holds changes of its own` | Your clone was edited. `git -C ~/okala status` shows what; commit it on a branch or remove it. |
| `… is not its git clone any more` | The clone was moved or deleted. Clone okala again at the path of the message. |
| `… was installed from a file` | okala does not know where the next version is. Download its file and [install it](#without-a-clone). |
| `git ls-remote failed`, or `not checked` in `doctor` | git cannot read the repository of okala from your account. Try `git -C ~/okala fetch`, and sign in to GitHub again if it asks. |
| `… could not be built` | The old version is still in place. The lines above say why; try again, or open an issue with them. |
| `the new okala does not start` | The old version is still in place. Open an issue with the message. |
| `no system-wide Node.js …` | The new version needs a newer Node.js. The message gives the version; install it system-wide, then run `okala upgrade` again. |
| `the new version is installed, but its timer did not start` | Run `sudo okala schedule --repo <owner>/<repo>` for each repository, with `--every` if you had chosen an interval. |
| `… was built from … but is now at …` | You upgraded by hand and did not build. Run the commands of the message, then `okala install` again. |
| `okala and its installed copy are not the same version` | Run the command of the message in your clone of okala. |
| `skipped: job … was written by a newer okala …` | You went back to an older version. Install the version the message names; the other jobs go on meanwhile. |
| `skipped: corrupt job …` | The `job.json` of that job is damaged, or holds something okala does not know. The other jobs go on. Open an issue with the message. |
