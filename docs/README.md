# okala user documentation

<video controls preload="none" poster="/video/okala-en-poster.jpg" width="1600" height="900" aria-label="okala presented in 1 minute 45">
  <source src="/video/okala-en.mp4" type="video/mp4">
  <track kind="captions" src="/video/okala-en.vtt" srclang="en" label="English">
</video>

> okala is in early development (v0.x). Pages mark each feature as **available** or **planned**. Usable today, on a sandbox repository: the installation, the spine and the agents (start with the [Getting started tutorial](getting-started.md)). What comes next is in the [roadmap](roadmap.md).

| Page | What it covers |
|---|---|
| [Roadmap](roadmap.md) | Phases and lots, with their status |
| [Design decisions](decisions.md) | Why okala is built this way, newest first |
| [Architecture](architecture.md) | The components, the sudo boundary, how the launcher evolves |
| [Concepts](concepts.md) | The pipeline, stages, gates, risk routing, agents, who decides what |
| [Configuration](configuration.md) | Which repositories okala works on; every key of `.okala/config.yml`, defaults, validation |
| [Commands and labels](commands.md) | Slash commands you type on issues and PRs, labels okala uses |
| [Agent output contract](agent-output.md) | The file each agent must write, and why okala rejects malformed ones |
| [Which OS user runs okala](os-users.md) | A dedicated `okala` user, never your own; setup on Linux, WSL and macOS |
| [GitHub token](github-token.md) | `OKALA_GITHUB_TOKEN`: what reads it, least-privilege permissions, how to set it, caveats |
| [Getting started](getting-started.md) | Tutorial: install okala, prepare a repository, check it and hand over a first issue |
| [Upgrade okala](upgrade.md) | Take a new version: what is kept, the steps, how to go back |
| [Start from a fresh WSL](wsl.md) | From an empty Windows machine to a green `okala doctor`, in a dedicated distribution |
| [Job lifecycle](job-lifecycle.md) | Interactive diagram of the stages, the commands that leave them and the gates |
| [Security model](security.md) | Trust boundaries, tokens, prompt injection, what okala will never do |

## Quick start

1. In Claude Code, at the root of your project:
   > Install okala in this project by following https://github.com/mikamboo/okala/blob/main/INSTALL.md
2. Review and merge the install PR the agent opens.
3. Do the manual steps it lists: create a fine-grained GitHub token, `sudo okala install`, `sudo okala auth github`, `sudo okala auth claude`.
4. Run `sudo okala doctor`, then a first supervised `okala run`, then `sudo okala schedule`.
5. Label an issue `okala`. Watch it become a pull request.

## Available today

```bash
git clone https://github.com/mikamboo/okala.git ~/okala && cd ~/okala
git switch --detach "$(git describe --tags --abbrev=0 origin/main 2>/dev/null || echo origin/main)"    # the latest release
corepack pnpm install && corepack pnpm build
node dist/cli/index.js config validate <your project>/.okala/config.yml
```

On Linux and WSL, the [three OS users](os-users.md) and the [administration commands](commands.md#administration-install-auth-labels-doctor) are available too, and so are [`okala run`, `watch`, `status`, `chat` and `schedule`](commands.md#run-okala-run-watch-status-chat-schedule). [`okala watch`](commands.md#follow-a-run-okala-watch) shows a run live, in a terminal or on a local page. [`okala init`](commands.md#prepare-a-project-okala-init) prepares a project on any system.

`okala config validate` prints the resolved configuration (defaults filled in) or exits with code 2 and a message naming the offending key.

## Reading these docs

They are published at [okala-docs.vercel.app](https://okala-docs.vercel.app), open to everyone and rebuilt on every merge to `main`. Locally: `pnpm docs:dev`. Every page of the guide also exists [in French](fr/README.md).

## Keeping these docs current

Docs change in the same pull request as the code, in English and in French. `test/docs/` fails when a config key, command or agent is undocumented, or when a French page no longer has the structure of the English one. CI fails when behaviour changes without a [changelog](https://github.com/mikamboo/okala/blob/main/CHANGELOG.md) entry.
