# Start from a fresh WSL

From an empty Windows machine to a green `okala doctor`, in about 30 minutes. You use a WSL distribution for okala only. If you already have a Linux or WSL you want to use, start with [Getting started](getting-started.md).

**Why a dedicated WSL?** By default, every account of a distribution can read your Windows files under `/mnt/c`, and `okala-agent` is one of them. Here you turn that access off without touching your usual WSL.

Blocks marked *PowerShell* run in Windows, the others in the new WSL, as your usual user.

## 1. Create the distribution

```powershell
# PowerShell
wsl --update
wsl --install Ubuntu-24.04 --name okala
```

Ubuntu asks for a user name and a password. **Do not pick `okala`, `okala-agent` or `okala-checks`**: okala creates those accounts itself. To come back later: `wsl -d okala --cd ~`.

## 2. Cut the access to Windows

Run this once:

```bash
printf '\n[automount]\nenabled=false\n\n[interop]\nenabled=false\nappendWindowsPath=false\n' | sudo tee -a /etc/wsl.conf
cat /etc/wsl.conf
```

Keep the `[boot]` section with `systemd=true`, which Ubuntu 24.04 already has: `okala schedule` needs it. Then restart the distribution:

```powershell
# PowerShell
wsl --terminate okala
wsl -d okala --cd ~
```

```bash
ps -p 1 -o comm=                       # systemd
ls -A /mnt/c 2>/dev/null | wc -l       # 0
```

## 3. Install Node.js, git and gh

```bash
sudo apt-get update && sudo apt-get install -y git curl gh
curl -fsSL https://deb.nodesource.com/setup_24.x | sudo -E bash -
sudo apt-get install -y nodejs
/usr/bin/node --version && corepack --version
```

okala needs Node.js 22.12 or later. Take 24 rather than 26: Node.js no longer ships Corepack since version 25, and the next steps use it.

## 4. Get okala, and connect git to GitHub

```bash
git clone https://github.com/mikamboo/okala.git ~/okala
```

To push to your own project from here, log in to GitHub too. This login is for your own account; okala never uses it.

```bash
gh auth login --hostname github.com --git-protocol https --web
gh auth setup-git
```

`gh` prints a one-time code. No browser opens, because Windows is out of reach: go to [github.com/login/device](https://github.com/login/device) in Windows and type the code.

## 5. Install okala

Build okala, then start `okala install` from the clone. The `okala` command does not exist yet, so its full path stands in for it this first time. Use your own account, **without `sudo`**:

```bash
cd ~/okala
corepack pnpm install && corepack pnpm build
node dist/cli/index.js install          # this is `okala install`
```

It asks for your repository (`your-name/your-project`), then for your password, and guides you:

```text
1/5 Machine
2/5 GitHub
3/5 Claude Code
4/5 Claude token
5/5 Check

the machine is ready
```

- **GitHub:** create a fine-grained token for your repository ([permissions](github-token.md#permissions)), then paste it. Nothing is shown. okala then creates its labels.
- **Claude Code:** say yes, and the guide installs it for `okala-agent`. You do not need it on your own account.
- **Claude token:** the guide prints an address. Open it in your Windows browser, sign in, and paste the code you get back into the terminal. Then copy the token it prints, **on one line**, and paste it when okala asks.

If it stops, it says how to fix the problem. Once step 1 is done, `okala` is a normal command: run `okala install` to go on from there. More in [The guided installation](commands.md#the-guided-installation).

Then check that the agent cannot read your files:

```bash
sudo -u okala-agent ls "$HOME"         # Permission denied
```

## 6. Change a credential later

The guide already stored both: skip this section the first time. By hand:

```bash
sudo okala auth github                 # paste the new GitHub token
sudo -iu okala-agent /home/okala-agent/.local/bin/claude setup-token
sudo okala auth claude                 # paste the token it printed, on one line
```

## 7. Check

```bash
sudo okala doctor
okala status
```

`doctor` must show no `✗`, and `status` answers `no job yet`. A `!` about the expiry of a 7-day GitHub token is normal: okala warns 14 days ahead.

Until the config of your project is on its base branch, `doctor` shows a `✗` for it: go through [step 3 of Getting started](getting-started.md#step-3-prepare-the-repository), then run it again. Then continue with [step 5](getting-started.md#step-5-hand-over-an-issue).

## Start over

```powershell
# PowerShell: deletes this distribution and everything in it, tokens included
wsl --unregister okala
```

Then delete the tokens on GitHub too.
