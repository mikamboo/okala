# Guided installation: design

Status: approved by the owner on 2026-12-28. Target: `v0.2.0`. Follows decisions 042 and 043.

## Intent

One command takes a person from the download to a machine that okala can work on. Today it takes about ten commands, two pasted tokens and a session opened as `okala-agent`.

```text
$ npx okala install

GitHub repository (owner/repo): your-name/your-project
1/5 Machine       ✓
2/5 GitHub        ✓ token checked, labels created
3/5 Claude Code   ✓ installed for okala-agent
4/5 Claude token  ✓ stored
5/5 Check         ✓ the machine is ready

Next, in your project: okala init, read the files, push them.
Then: sudo okala doctor
```

## Goals

- A person who has Node.js, `sudo`, a GitHub repository and a Claude plan needs no other command to prepare the machine.
- Running the command again resumes: what is already in place is skipped.
- Every step stays a command that can be run alone.

## Non-goals

- Preparing the project (`okala init`, commit, push). The person must read the config and the checks before they count, and `INSTALL.md` covers a coding agent doing it. Chosen by the owner.
- macOS, installing Node.js, creating the GitHub token for the person.
- Publishing on npm. Until then the command is `npx ./okala-X.Y.Z.tgz install`.

## What would make it a failure

- A token shown on screen, in an argument, in a log or in a file outside its account.
- More work done as root than today.
- A script that calls `okala install` and now waits for an answer.

## Approaches

1. **A guide in the person's account that runs the existing commands through `sudo`. Chosen by the owner.** It has no rights of its own, and the code that handles tokens and sudo rules barely changes. Cost: `sudo` may ask for the password again after a long pause, and the guide needs a way to read what is already done.
2. **One process started with `sudo` that does everything.** One password, direct access to the state. Rejected: a root program would stay open while the person is in a browser, and would launch the Claude Code installer.
3. **A shell script to download.** Rejected by decision 043.

## Behaviour

### When the guide runs

`okala install`, on Linux, without `sudo`, with a terminal on both input and output. In every other case (`sudo okala install`, a pipe, CI, `okala upgrade`), the command does what it does today and asks nothing.

### Steps

| Step | Skipped when | Otherwise |
|---|---|---|
| 1. Machine | never: it is safe to repeat, and is also how a new package is installed | runs today's `sudo … install` |
| 2. GitHub | the stored token reads everything okala needs; the labels are always checked, and only missing ones are created | shows the link to create a token, the repository to select and the permissions, then runs `okala auth github --repo …` and `okala labels --repo …` |
| 3. Claude Code | installed for `okala-agent`, recent enough | shows the official install command, asks for a yes, runs it as `okala-agent`; if it is too old, offers `claude update` the same way |
| 4. Claude token | a long-lived token is stored | runs `claude setup-token` as `okala-agent`, then `okala auth claude` |
| 5. Check | never | runs `okala doctor --machine` |

- **Repository:** asked only when no repository is registered and `--repo` is absent. With `--repo`, step 2 concerns that repository; without it, every registered one. A badly formed name is asked again.
- **After step 1,** the guide calls the installed copy in `/usr/local/lib/okala`, never the package `npx` downloaded.
- **Answers:** only `y` or `yes` is a yes. A no at step 3 stops the guide with the command to run by hand.
- **Failure:** the guide stops at the failing step, repeats the command that fixes it, says that running `okala install` again resumes, and exits with 1. A refused GitHub token is asked for again, three times at most.
- **Ctrl-C** ends the guide. Step 1 keeps ignoring it, as today.

### Labels before the project is prepared

`okala labels` reads one thing in the project's config: the name of the queue label. Today it fails without a config on the base branch. It will use the default name, `okala`, when the file is absent. A config that is there but invalid is still an error: okala does not guess. If the project later chooses another name, `doctor` already reports the missing label and the command that creates it. `okala init` cannot create the labels: it runs in the person's account, which never holds the token.

### Reading what is already done

A new option, `okala doctor --machine`, runs doctor without anything that needs the project to be prepared: config, labels and checks of the repositories. It is useful alone, and gives step 5 a result that can be entirely green.

With `--json` as well, it prints its findings for the guide to read. Findings get a stable `id` (`github-token`, `claude-code`, `claude-login`, …), so the guide never depends on their wording. The output names repositories and versions; it never holds a secret.

## Security

- Root runs only commands that exist today, plus the read-only `doctor --machine`. No new sudo rule.
- The guide never receives a token: `okala auth` reads it, hidden, in its own process.
- The Claude Code installer runs as `okala-agent`, never as root or as the person, and only after a yes.

## Tests

- Unit, with a fake host and written first: each step skipped, done and failed; resuming; no terminal; a badly formed name; a no; three refused tokens.
- `okala labels`: no config, a valid one with another queue label, an invalid one.
- `doctor --machine`: green without a project config, still red for a missing token.
- `test/isolation/npm.sh`: the existing run without a terminal must not change; a new run in a pseudo-terminal, checks that the guide starts, skips the known repository and stops cleanly at the GitHub step. The rest needs the network: unit tests cover it, and a person runs it once before `v0.2.0`.

## Documentation

- The tutorial, `INSTALL.md`, `wsl.md`, `os-users.md` and `commands.md` use the guided command; the separate commands stay documented for repairs. English and French.
- Examples use `your-name/your-project` instead of `mikamboo/okala-sandbox` in the tutorial, `wsl.md`, `github-token.md` and `configuration.md`. The decision log and the tests keep the real name.
- A new decision, 044, and a line in the changelog.
- The roadmap says npm comes before the repository opens; decision 043 says after. The roadmap is corrected.

## Left to the builder

File layout, exact wording of the messages, and how the pseudo-terminal test is driven.
