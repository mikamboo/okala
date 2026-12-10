# Which OS user runs okala

**Short answer.** For the [M2 manual test](testing-m2.md) on a sandbox repository, your own user is fine. For anything real, run the spine as a dedicated, unprivileged OS user named `okala`. Never use `root`. Once the agents arrive (lot 7), Claude runs as a second user, `okala-agent`.

| Situation | Who runs `okala job …` | Why |
|---|---|---|
| M2 manual test, throwaway sandbox repo | your own user | No LLM runs. You write every file and every `checks.sh` yourself. The token is scoped to the sandbox and expires in 7 days. |
| Real repository, or any run with agents | `okala` (dedicated, not an admin) | Code you did not write runs here: the checks script, and soon the agents' commits. It must not see your keys, logins or other projects. |
| Never | `root`, or an admin account | One bad `checks.sh` or one manipulated agent would own the machine. |

## Target layout (v0.1.0)

| OS user | Runs | Holds |
|---|---|---|
| you | `okala run`, the timer, the dashboard; you administer the machine | your own keys and logins, which okala never uses |
| `okala` | the spine (`okala job …`), the checks gate | `OKALA_GITHUB_TOKEN`, the job store `~okala/.okala/`, the worktrees |
| `okala-agent` | Claude Code: the orchestrator and the subagents | its own `claude login`; **no GitHub token**. It reaches the spine only through `sudo -u okala okala job …` |

`sudo okala setup-users` will create both users and the sudo rule (lot 6, [roadmap](roadmap.md)). Until then, create `okala` by hand with the steps below. `okala-agent` is not needed before the agents exist.

## Why not your own account

Whatever runs as your user can read everything your user can. With okala, that includes code nobody reviewed yet:

- **The checks script runs the project's code** (tests, build scripts, `postinstall` of dependencies). It is read from the base branch, but whatever is merged there runs with your rights.
- **Agents write and run code** (lot 7). A prompt injection in an issue or a dependency can try to read files.
- **Your account holds far more than one repository:** `~/.ssh` keys and the ssh-agent, the `gh` login (`~/.config/gh/hosts.yml`), git credential stores and keychains, cloud credentials (`~/.aws`, `~/.config/gcloud`, `~/.kube`), `.env` files and clones of other projects, browser sessions, and possibly cached `sudo` rights.

The spine itself never uses your git credentials: since decision 019 it fetches and pushes with `OKALA_GITHUB_TOKEN` only ([GitHub token](github-token.md)). But code it executes is not bound by that rule. A dedicated user is what keeps a leak limited to one fine-grained token on one repository.

## Set up the `okala` user

The steps install okala from source in that user's home and clone the project with the factory token, so no personal credential is ever copied to it. Node 22 must be installed system-wide (a distribution package, the NodeSource repository, or Homebrew on macOS), not only in your own `nvm`.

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
git clone https://github.com/mikamboo/okala.git ~/okala
cd ~/okala && corepack pnpm install && corepack pnpm build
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

Nothing to undo for the M2 test. Before a real repository, move to the `okala` user: create it as above, then start over there (the job store under your own `~/.okala/` is not migrated). Delete the token you used, or keep it for the sandbox only.
