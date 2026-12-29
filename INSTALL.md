# Install okala in a project

These instructions are for the coding agent a person asked to install okala in their project. The person can follow them too; the [Getting started tutorial](docs/getting-started.md) explains more.

okala turns GitHub issues into merged pull requests, on the person's own machine. Installing it has two halves:

| Half | Who | What |
|---|---|---|
| The project | You | A config, a checks script and a section in `CLAUDE.md`, in a pull request |
| The machine | The person | Three OS users, two tokens, everything that needs `sudo` |

## Rules for the agent

- **Never run `sudo`, and never ask for a password or a token.** Give the person the commands of [part 2](#part-2-the-machine-the-person) and let them type the secrets in their own terminal. A token pasted in a chat must be revoked.
- **Never push to the base branch and never merge.** Your work ends with a pull request. okala trusts the config and the checks of the base branch, so a person must read them first.
- Do not invent checks. A script that always passes lets okala merge anything.
- Stop and say why when a step fails. Do not work around it.

## Part 1: the project (the agent)

### 1. Check that okala fits

| Needed | How to check |
|---|---|
| Linux or WSL | `uname -s` prints `Linux` |
| Node.js 22.12 to 24, installed system-wide | `/usr/bin/node --version` or `/usr/local/bin/node --version`; a version under nvm is not enough |
| git, and a GitHub remote named `origin` | `git remote get-url origin` |
| A clean working tree | `git status --short` prints nothing |

If the machine is a Mac, or if Node.js is missing, stop and point the person to [Which OS user runs okala](docs/os-users.md) or [Start from a fresh WSL](docs/wsl.md).

**Ask the person one question if merging to the base branch deploys to production** (look at the workflows, `vercel.json`, `netlify.toml` and the like). okala merges by itself what passes every gate. If it deploys, set `merge.mode: manual` in step 3.

### 2. Get okala

```bash
git clone https://github.com/mikamboo/okala.git ~/okala
cd ~/okala
git switch --detach "$(git describe --tags --abbrev=0 origin/main 2>/dev/null || echo origin/main)"    # the latest release
corepack pnpm install && corepack pnpm build
```

If `~/okala` exists already, use it: `git fetch origin --tags`, then the last two lines again.

### 3. Prepare the project

In the project, on a new branch:

```bash
git switch -c okala-setup
node ~/okala/dist/cli/index.js init
```

`init` creates what is missing and never overwrites a config or a checks script. Then review each file:

- **`.okala/config.yml`:** `owners` lists the GitHub logins okala obeys. They must be people, not an organization. Add the project's sensitive folders (migrations, authentication, payments) to `protected_paths`, and keep the default entries: the list replaces them. Every key is in [Configuration](docs/configuration.md).
- **`.okala/checks.sh`:** it must run everything that decides whether a change is sound, usually lint, types, tests and build. It runs without secrets, with an empty home, on a fresh checkout. If `init` recognised nothing, the script fails on purpose: write it from the project's own commands or CI.
- **`CLAUDE.md`:** only the section between the okala markers is new.

### 4. Try the checks as okala runs them

Commit, then run the script on a fresh clone:

```bash
git add .okala CLAUDE.md && git commit -m "Set up okala"
node ~/okala/dist/cli/index.js config validate
fresh="$(mktemp -d)" && git clone --quiet . "$fresh/tree" && mkdir "$fresh/home"
(cd "$fresh/tree" && env -i PATH="$PATH" HOME="$fresh/home" CI=true bash .okala/checks.sh)
```

It must pass. When it needs a file that is not committed, a secret or a running service, tell the person: okala cannot work on the project until the checks do without it.

### 5. Open the pull request

Push the branch and open a pull request. In its description, list what the checks run, what `protected_paths` holds and the value of `merge.mode`. Then give the person part 2, with the repository's name filled in.

## Part 2: the machine (the person)

Merge the pull request first. Then, in your own terminal, replace `<owner/repo>` and run, **without `sudo`**:

```bash
cd ~/okala
node dist/cli/index.js install --repo <owner/repo>
```

It guides you through the accounts, both tokens and the labels, and goes on where it stopped when you run it again. Then go to **Check everything**. The same by hand:

```bash
cd ~/okala
sudo node dist/cli/index.js install --repo <owner/repo>
```

Add `--base-branch <branch>` if it is not `main`. This creates the accounts `okala`, `okala-agent` and `okala-checks`, and the `okala` command.

**GitHub.** Create a fine-grained token limited to this repository, with [these permissions](docs/github-token.md#permissions), then paste it here:

```bash
sudo okala auth github --repo <owner/repo>
```

**Claude.** Once per machine:

```bash
sudo -iu okala-agent bash -c 'curl -fsSL https://claude.ai/install.sh | bash'
sudo -iu okala-agent /home/okala-agent/.local/bin/claude setup-token   # prints a token
sudo okala auth claude                                                 # paste it
```

**Check everything.** Go on only when no `✗` is left; each one comes with the command that fixes it.

```bash
sudo okala labels --repo <owner/repo>
sudo okala doctor
```

**First job.** Open a small issue, say how to tell that it works, and add the label `okala`. Then watch the first run:

```bash
okala run --repo <owner/repo>
okala status
```

Read what it merges. Once you trust it on this project, `sudo okala schedule --repo <owner/repo>` runs it every 10 minutes.

## Upgrade

The person does it: without `sudo`:

```bash
okala upgrade
```

It shows the notes of the new version, asks for a yes, builds it, installs it, then checks it. [Upgrade okala](docs/upgrade.md) says what is kept, how to go back, and how to upgrade a version that has no `okala upgrade` yet.

## Remove

In the project, delete `.okala/` and the okala section of `CLAUDE.md`. On the machine, follow [Remove it](docs/os-users.md#remove-it), then delete the token on GitHub.
