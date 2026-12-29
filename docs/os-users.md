# Which OS user runs okala

**Short answer.** Run the spine as a dedicated, unprivileged OS user named `okala`. Never use `root` or your own account. Claude runs as a second user, `okala-agent`.

| Situation | Who runs `okala job …` | Why |
|---|---|---|
| Every repository | `okala` (dedicated, not an admin) | Code you did not write runs here: the checks script and the agents' commits. It must not see your keys, logins or other projects. |
| Never | `root`, an admin account, or your own | One bad `checks.sh` or one manipulated agent would own the machine, or everything your account can read. |

## Target layout (v0.1.0)

| OS user | Runs | Holds |
|---|---|---|
| you | nothing of okala; you administer the machine and type `okala run`, which enters `okala-agent` | your own keys and logins, which okala never uses |
| `okala` | the spine (`okala job …`) | the GitHub token, the job store `~okala/.okala/`, its own clone and worktrees |
| `okala-agent` | `okala run` (yours or the timer's) and Claude Code: one session per agent | its own Claude token; **no GitHub token**. It reaches the spine only through `sudo -u okala …/okala-job` |
| `okala-checks` | the project's `checks.sh`, on a fresh copy of the commit | nothing: no token, no Claude login, no sudo rule |

`sudo okala install` creates the three users and the sudo rules ([steps](#set-up-the-three-users-linux-and-wsl)). Why three: [decision 023](decisions.md).

## Why not your own account

Whatever runs as your user can read everything your user can. With okala, that includes code nobody reviewed yet:

- **The checks script runs the project's code** (tests, build scripts, `postinstall` of dependencies). It is read from the base branch, but whatever is merged there runs with your rights.
- **Agents write and run code.** A prompt injection in an issue or a dependency can try to read files.
- **Your account holds far more than one repository:** `~/.ssh` keys and the ssh-agent, the `gh` login (`~/.config/gh/hosts.yml`), git credential stores and keychains, cloud credentials (`~/.aws`, `~/.config/gcloud`, `~/.kube`), `.env` files and clones of other projects, browser sessions, and possibly cached `sudo` rights.

The spine itself never uses your git credentials: since decision 019 it fetches and pushes with `OKALA_GITHUB_TOKEN` only ([GitHub token](github-token.md)). But code it executes is not bound by that rule. A dedicated user is what keeps a leak limited to one fine-grained token on one repository.

## Set up the three users (Linux and WSL)

You need `git`, `sudo` and **Node.js 22.12 or later installed system-wide** (a distribution or NodeSource package). A Node.js under your own `nvm` is refused: the other users cannot read it, and whoever can change it could change okala. You can keep `nvm` for your own projects: okala picks `/usr/bin/node` or `/usr/local/bin/node`.

The short way is [the guided installation](commands.md#the-guided-installation): `npx okala install`, as yourself, does steps 2 to 4 below and creates the labels. The same by hand, from a clone:

```bash
# 1. Get okala and build it, as yourself.
git clone https://github.com/mikamboo/okala.git ~/okala && cd ~/okala
git switch --detach "$(git describe --tags --abbrev=0 origin/main 2>/dev/null || echo origin/main)"    # the latest release
corepack pnpm install && corepack pnpm build

# 2. Create the users, install okala for them and add the sudo rules.
sudo node dist/cli/index.js install --repo <owner>/<repo>

# 3. Store the GitHub token (docs: GitHub token). Nothing is shown as you paste.
sudo okala auth github

# 4. Install Claude Code for the agent, then give it a one-year token.
sudo -iu okala-agent bash -c 'curl -fsSL https://claude.ai/install.sh | bash'
claude setup-token          # as yourself; it prints a token
sudo okala auth claude

# 5. In your project's clone: prepare it, then commit and merge the files.
okala init
sudo okala labels

# 6. Check everything.
sudo okala doctor
```

Then try `okala run` and, once you trust it, `sudo okala schedule` ([commands](commands.md#run-okala-run-watch-status-chat-schedule)).

`doctor` prints `✔`, `▲` (warning) or `✖`, with the command that fixes the problem. It is done when no `✖` is left.

What `okala install` puts on the machine:

| Path | Content |
|---|---|
| `/home/okala`, `/home/okala-agent`, `/home/okala-checks` | one private home (`0700`) per user |
| `/usr/local/lib/okala` | okala and its dependencies, writable by root only |
| `/usr/local/bin/okala` | the `okala` command; left alone if another program has that name |
| `/etc/okala/repos.json` | the repositories okala may work on ([see, add or remove one](configuration.md#which-repositories-okala-works-on)) |
| `/etc/okala/source` | your clone of okala, when it was installed from one: `okala upgrade` builds there and `doctor` compares with it |
| `/etc/systemd/system/okala-<owner>__<repo>.timer` and `.service` | only after `sudo okala schedule` |
| `/etc/sudoers.d/okala` | three rules: the agent may run `okala-job` as `okala`; the spine may run `okala-exchange` as the agent and `okala-checks` as the checks user |
| `/etc/sudoers.d/okala-passwordless` | only after [`sudo okala passwordless`](commands.md#run-without-a-password): you may start `run`, `watch` and `status` without a password |

- **Already created `okala` by hand?** `okala install` reuses it if its home is `/home/okala` and it has no administrator group. The token in `~okala/.config/okala/token` is not used by the installed spine: run `sudo okala auth github`, then delete that file.
- **Upgrade:** follow [Upgrade okala](upgrade.md). Users, tokens and jobs are kept.
- **"writable by other users"** on `/usr/local`, `/usr/local/lib` or `/usr/local/bin` (some Debian versions give them to the `staff` group): whoever can write there could replace okala. Run `sudo chmod go-w /usr/local /usr/local/lib /usr/local/bin`.
- **The project's checks need a tool?** Install it system-wide. `okala-checks` starts with an empty home and sees nothing of yours.

### Remove it

This deletes the tokens, the job history and okala's clones. Nothing in your repositories changes.

```bash
sudo okala schedule --off
sudo okala passwordless --off
for user in okala okala-agent okala-checks; do sudo userdel --remove "$user"; done
sudo rm -r /usr/local/lib/okala /etc/okala
sudo rm /etc/sudoers.d/okala /usr/local/bin/okala
```

Then delete the GitHub token in GitHub's settings.

## Manual setup, one user

For macOS, or to drive the spine by hand. It runs the spine and the checks as one user, `okala`. That is fine while you write every commit yourself, **not once agents do**: it has none of the guarantees of [decision 023](decisions.md).

The steps install okala from source in that user's home and clone the project with the factory token, so no personal credential is ever copied to it. Node 22.12 or later must be installed system-wide (a distribution package, the NodeSource repository, or Homebrew on macOS), not only in your own `nvm`.

### Linux and WSL

```bash
# 1. A normal user, no sudo rights, no password login.
sudo useradd --create-home --shell /bin/bash okala
sudo passwd --lock okala
id okala                                   # groups must not include sudo, wheel or admin

# 2. Store the token, readable by okala only (prompted, never in your history).
sudo -iu okala bash -c 'umask 077 && mkdir -p ~/.config/okala && read -rsp "Token: " t && printf "%s\n" "$t" > ~/.config/okala/token && echo'
sudo -iu okala ls -l .config/okala/token   # -rw------- okala okala

# 3. Open a shell as okala for every step that follows.
sudo -iu okala
```

### macOS

```bash
# 1. A standard (non-admin) user, hidden from the login window.
sudo sysadminctl -addUser okala -fullName "okala factory" -password -   # prompts for a password
sudo dscl . -create /Users/okala IsHidden 1
dseditgroup -o checkmember -m okala admin                              # must answer "no …"

# 2. Store the token, readable by okala only.
sudo -iu okala bash -c 'umask 077 && mkdir -p ~/.config/okala && read -rsp "Token: " t && printf "%s\n" "$t" > ~/.config/okala/token && echo'

# 3. Open a shell as okala for every step that follows.
sudo -iu okala
```

You can also create the user in *System Settings → Users & Groups → Add User* as a **Standard** account.

### Then, as `okala` (both systems)

```bash
# Load the token for this shell only.
export OKALA_GITHUB_TOKEN="$(cat ~/.config/okala/token)"

# Build okala.
git clone https://github.com/mikamboo/okala.git ~/okala && cd ~/okala
git switch --detach "$(git describe --tags --abbrev=0 origin/main 2>/dev/null || echo origin/main)"    # the latest release
corepack pnpm install && corepack pnpm build
alias okala="node $HOME/okala/dist/cli/index.js"

# Clone the project with the factory token, never with a personal credential.
git -c credential.helper= \
    -c 'credential.helper=!f() { echo username=x-access-token; echo "password=$OKALA_GITHUB_TOKEN"; }; f' \
    clone https://github.com/<owner>/<repo>.git ~/work/<repo>
cd ~/work/<repo>
okala config validate
okala job queue
```

Every later session as `okala`: `sudo -iu okala`, then `export OKALA_GITHUB_TOKEN="$(cat ~/.config/okala/token)"`, `cd ~/work/<repo>`, and the alias. The job store lands in `/home/okala/.okala/` (`/Users/okala/.okala/` on macOS).

### Checks

Run these from your own shell (`~` expands to *your* home):

- `sudo -iu okala ls ~/.ssh ~/.config/gh` fails with `Permission denied` (or "No such file"): okala cannot read your keys or your `gh` login. If it can, `chmod 700 ~/.ssh ~/.config`. On Linux, also `chmod 700 ~` so your other projects are out of reach; macOS keeps the home readable but protects `.ssh` and the standard folders.
- `sudo -iu okala sudo -n true` fails: okala has no sudo rights.

## If you started as your own user

Move to the `okala` user: create it as above, then start over there (the job store under your own `~/.okala/` is not migrated). Delete the token you used.
