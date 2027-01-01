# Getting started: install okala and hand it an issue

Install okala, prepare a repository and give it a first issue, in about 30 minutes.

**You need:** Linux or WSL with `sudo`, git, Node.js 22.12 to 24 installed system-wide (not only under `nvm`), a Claude plan, and a GitHub repository to play with (here `your-name/your-project`). On Windows, [start from a fresh WSL](wsl.md): it replaces steps 1, 2 and 4. To create no account on your machine, [run okala with Docker](docker.md) instead of this tutorial.

::: warning Early version
The agents have only worked on okala's own sandbox so far. Start with a sandbox repository and small issues, and read what they merge. To learn the workflow first, [walk a job step by step](job-lifecycle.md#walk-a-job-step-by-step).
:::

## Who does what

**Agents judge, the spine decides.** Agents write the spec, the code and the reviews. The *spine* is plain code: it alone changes a job's state, talks to GitHub and merges, and it refuses any move the workflow does not allow. So an agent that makes a mistake, or is manipulated by the text of an issue, still cannot skip a check or merge.

Separate accounts on your machine enforce this. Click one to see what it runs, holds and cannot do:

<AccountsDiagram />

You work on GitHub, with issues and comments such as `/approve`. The terminal is only for installing, checking and starting okala.

More in [Concepts](concepts.md) and [Which OS user runs okala](os-users.md).

## With Claude Code

Claude Code can prepare the project for you. Open it at the root of your project and paste:

```text
Install okala in this project by following https://github.com/mikamboo/okala/blob/main/INSTALL.md
```

It opens a pull request with the files of step 3, for you to read and merge. It never runs `sudo` and never sees a token, so it then gives you the commands that prepare the machine. Go on from step 4 once they are done.

To do it all yourself, follow the steps below.

## Step 1: install okala

As yourself, and **without `sudo`**:

```bash
npx okala install
```

It asks for your repository (`your-name/your-project`), then for your password, and guides you:

```text
◆ 1/5 Machine
◆ 2/5 GitHub
◆ 3/5 Claude Code
◆ 4/5 Claude token
◆ 5/5 Check

★ The machine is ready
```

If it stops, it says how to fix the problem. Run the same command again: it goes on from there. To install from a file instead of npm, see [Without a clone](upgrade.md#without-a-clone).

From now on, `okala` is a normal command, and `okala install` repairs the installation. To get a newer version later, follow [Upgrade okala](upgrade.md). You can [see the list of repositories or add one](configuration.md#which-repositories-okala-works-on) later.

## Step 2: give each account its credential

The guide asks for both. okala never shows them.

**GitHub, for the spine.** Create a [fine-grained token](https://github.com/settings/personal-access-tokens/new) limited to your repository, with the permissions listed in [GitHub token](github-token.md#permissions), and paste it. okala checks it against GitHub before it stores it, so a wrong one shows up now and not in the middle of a job. Then it creates its labels on GitHub. If the base branch of your repository is not `main`, add `--base-branch <branch>` to the command of step 1, with `--repo your-name/your-project`.

**Claude, for the agents.** The guide installs Claude Code for `okala-agent`, after your yes, then opens `claude setup-token`: sign in with your plan at the address it prints, and paste the code you get back into the terminal. It then prints a token: copy it **on one line**, and paste it when okala asks.

To change one of them later:

```bash
sudo okala auth github
sudo okala auth claude
```

## Step 3: prepare the repository

```bash
git clone https://github.com/your-name/your-project.git ~/your-project
cd ~/your-project
okala init                  # as yourself, without sudo
```

`init` tells you what it did with each file. It creates what is missing, and never overwrites a config or a checks script that already exists.

| File | What to look at |
|---|---|
| `.okala/config.yml` | `owners`: the only GitHub users okala obeys. Every other key has a default ([Configuration](configuration.md)). |
| `.okala/checks.sh` | The commands that decide whether a change is sound: lint, tests, build. If okala recognised none, the script **fails** until you write it. |
| `CLAUDE.md` | A short section with the rules for agents. The rest of the file is untouched. |

Read them, then put them on `main`. okala only trusts what is there, so an agent cannot change its own rules or checks on its branch:

```bash
git add .okala CLAUDE.md && git commit -m "Set up okala" && git push origin main
```

## Step 4: check everything

```bash
sudo okala doctor
```

`doctor` tests the installation from inside each account. For example, it tries to read the GitHub token as the agent, and expects to fail. It also runs your checks on `main`, because no job can pass if `main` itself is red. You are done when no `✖` is left; under each one, `→` gives the command that fixes it:

```text
✔ secrets, seen by okala-agent: out of reach
✔ spine, called by okala-agent: starts, and refuses a config chosen by the agent
✖ Claude Code: not installed for okala-agent
    → sudo -iu okala-agent bash -c 'curl -fsSL https://claude.ai/install.sh | bash'
```

## Step 5: hand over an issue

First look for open issues that still have the `okala` label, from an earlier test for example. Close them or remove the label, or okala will treat them as new work.

Then open an issue as you would for a colleague: what you want, and how to tell that it works. The clearer the second part, the better the spec and the tests. Add the label `okala`.

> **Add a greet function**
>
> `greet(name)` in `src/greet.ts` returns `hi <name>`. An empty name returns `hi there`.

You do not choose a risk or a kind: the intake agent rates them, and the risk decides how often okala asks for your approval. You can correct it later with `/risk` or `/kind`.

## Step 6: run okala

```bash
okala run                   # without sudo; it asks for your password; `sudo okala passwordless` stops that
okala watch                 # in a second terminal: follow it live (--web: on a page)
okala status                # the same jobs, in a few lines
```

One run is one pass over the repository. The spine first does everything it can alone: read your comments and merges on GitHub, then run the checks and the merges that are due. Then it opens **one Claude session per agent** a job waits for, each with its own rights and budget, until no job can move. Pick a situation:

<RunSimulator />

With the issue of step 5, you see each agent start and end, with its cost:

```text
okala run on your-name/your-project
✔ issue-1 is a new job, now at intake
▶ issue-1: intake is at work (opus, up to $5.00)
✔ issue-1: intake is done (0:48, $0.21)
✔ issue-1 is now at spec
▶ issue-1: spec-writer is at work (opus, up to $4.79)
```

A job takes minutes to an hour or more, depending on the issue and on your checks. You can stop with Ctrl-C and run again later: it resumes.

## What comes next

The job goes through the stages of the [Job lifecycle](job-lifecycle.md), which you can replay there. A low-risk job needs nothing from you. Otherwise okala adds `needs-human` or `needs-info`, says why in a comment, and waits for your answer:

| okala stops because | You reply on the issue |
|---|---|
| the spec or the design needs your approval (medium or high risk) | `/approve`, or `/revise <feedback>` |
| the issue is unclear (`needs-info`) | a normal comment, as the author of the issue |
| the PR is not one okala merges alone: new dependency, large diff, doubt of the approver | merge the PR yourself, `/revise <feedback>`, or `/reject <reason>` |
| something broke: invalid agent file, failed CI | `/retry` |
| the job used its budget | raise `budget.max_usd_per_job` on the base branch, then `/retry` |

`/hold` on the PR stops the merge at any time. The next `okala run` reads your answer. All commands: [Commands and labels](commands.md#slash-commands).

Once you trust it on this repository, a timer can replace the manual runs:

```bash
sudo okala schedule         # every 10 minutes by default
sudo okala schedule --off   # stops it
```

## Troubleshooting

Start with `sudo okala doctor`: it names the problem and the command that fixes it.

| Message | What to do |
|---|---|
| `no system-wide Node.js (a version under nvm cannot be used)` | Install Node.js 22.12+ from your distribution or NodeSource, then repeat step 1. |
| `… anyone who can write there could replace okala` | `sudo chmod go-w /usr/local /usr/local/lib /usr/local/bin`, then repeat step 1. |
| `cannot read the GitHub token …` | `sudo okala auth github` was not run, or refused the token. |
| `the token cannot read: …` | Add the named permissions in GitHub's token settings, then run `sudo okala auth github` again. |
| `run okala init as yourself, without sudo` | Run it without `sudo`, in your own clone. |
| `checks of …: red on origin/main` in `doctor` | Fix `main` first: with a red base, no job can pass. If a tool is missing, install it system-wide. |
| `… no progress in the last try` | The agent changed nothing: often your plan's limit, or a time limit. `okala status` shows the reason. okala waits before it tries again; `okala run --force` tries now. |
| `… the budget of this run is used` | `budget.max_usd_per_run` is reached. Run `okala run` again to go on. |

## Clean up

Close the issue, or remove its `okala` label. To remove okala from the machine, follow [Remove it](os-users.md#remove-it), then delete the token on GitHub.

## Where next

- [Job lifecycle](job-lifecycle.md): every stage and gate, with a job to walk step by step.
- [Commands and labels](commands.md): every command and option.
- [Upgrade okala](upgrade.md): take a new version without losing a job.
- [Security model](security.md): what okala protects, and how.
