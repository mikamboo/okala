# okala user documentation

> okala is in early development (v0.0.x). Pages mark each feature as **available** or **planned**. Usable today: `okala config validate` and the spine commands `okala job …` (driven by hand: start with the [Getting started tutorial](getting-started.md)). The rest describes the target v0.1.0 behaviour that the code is being built against.

| Page | What it covers |
|---|---|
| [Roadmap](roadmap.md) | Phases and lots, with their status |
| [Design decisions](decisions.md) | Why okala is built this way, newest first |
| [Architecture](architecture.md) | The components, the sudo boundary, how the orchestrator evolves |
| [Concepts](concepts.md) | The pipeline, stages, gates, risk routing, agents, who decides what |
| [Configuration](configuration.md) | Every key of `.okala/config.yml`, defaults, validation |
| [Commands and labels](commands.md) | Slash commands you type on issues and PRs, labels okala uses |
| [Agent output contract](agent-output.md) | The file each agent must write, and why okala rejects malformed ones |
| [Which OS user runs okala](os-users.md) | Your own user for the M2 test, a dedicated `okala` user for real runs; setup on Linux, WSL and macOS |
| [GitHub token](github-token.md) | `OKALA_GITHUB_TOKEN`: what reads it, least-privilege permissions, how to set it, caveats |
| [Getting started](getting-started.md) | Tutorial: learn okala by driving the spine by hand on a sandbox repository, lesson by lesson |
| [Job lifecycle](job-lifecycle.md) | Interactive diagram of the stages, the commands that leave them and the gates |
| [M2 validation checklist](testing-m2.md) | The same scenarios as a compact test run to report on |
| [Security model](security.md) | Trust boundaries, tokens, prompt injection, what okala will never do |

## Quick start (planned for v0.1.0)

1. In Claude Code, at the root of your project:
   > Install okala in this project by following https://github.com/mikamboo/okala/blob/v0.1.0/INSTALL.md
2. Review and merge the install PR the agent opens.
3. Do the manual steps it lists: create a fine-grained GitHub token, `okala auth`, `sudo okala setup-users`, `claude login` for the agent user.
4. Run `okala doctor`, then a first supervised `okala run`, then `okala schedule --every 10m`.
5. Label an issue `okala`. Watch it become a pull request.

## Available today

```bash
pnpm add -g github:mikamboo/okala      # or clone and `pnpm install && pnpm build`
okala config validate .okala/config.yml
```

`okala config validate` prints the resolved configuration (defaults filled in) or exits with code 2 and a message naming the offending key.

## Reading these docs

They are published at **https://mikamboo.github.io/okala/**, rebuilt on every merge to `main`. Locally: `pnpm docs:dev`.

## Keeping these docs current

Docs change in the same pull request as the code. `test/docs/` fails when a config key, command or agent is undocumented, and CI fails when behaviour changes without a [changelog](https://github.com/mikamboo/okala/blob/main/CHANGELOG.md) entry.
