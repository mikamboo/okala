<div class="start-hero">

# Okala SDLC

GitHub issues in, merged pull requests out.

```bash
npx okala install                  # 1. prepare the machine
cd ~/your-project && okala init    # 2. prepare the project
okala run                          # 3. turn issues into pull requests
okala watch --web                  # 4. follow the agents live, in your browser
```

</div>

Run the commands one at a time, without `sudo`, on Linux or WSL. Between 2 and 3, push the files `okala init` wrote to your base branch, and label an issue `okala`. Start 4 in a second terminal, while 3 works.

[Getting started](getting-started.md) explains every step. Prefer to let Claude Code prepare the project? [Give it this prompt](getting-started.md#with-claude-code).

<video controls preload="none" poster="/video/okala-en-poster.jpg" width="1600" height="900" aria-label="okala presented in 1 minute 45">
  <source src="/video/okala-en.mp4" type="video/mp4">
  <track kind="captions" src="/video/okala-en.vtt" srclang="en" label="English">
</video>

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

## Reading these docs

They are published at [okala-sdlc.vercel.app](https://okala-sdlc.vercel.app), open to everyone and rebuilt on every merge to `main`. Locally: `pnpm docs:dev`. Every page of the guide also exists [in French](fr/README.md).

## Keeping these docs current

Docs change in the same pull request as the code, in English and in French. `test/docs/` fails when a config key, command or agent is undocumented, or when a French page no longer has the structure of the English one. CI fails when behaviour changes without a [changelog](https://github.com/mikamboo/okala/blob/main/CHANGELOG.md) entry.

## Project status

okala is in early development (v0.x). Pages mark each feature as **available** or **planned**. Usable today, on a sandbox repository: the installation, the spine and the agents (start with the [Getting started tutorial](getting-started.md)). What comes next is in the [roadmap](roadmap.md).
