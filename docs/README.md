<div class="start-hero">

# Okala SDLC

You write the intent, the factory does the rest.

<video controls preload="none" poster="/video/okala-en-poster.jpg" width="1600" height="900" aria-label="okala presented in 1 minute 48">
  <source src="https://ys2gq0f90ekz6wqw.public.blob.vercel-storage.com/video/okala-en-v2.mp4" type="video/mp4">
  <track kind="captions" src="/video/okala-en.vtt" srclang="en" label="English">
</video>

## Quick start

```bash
npx okala install                  # 1. prepare the machine
cd ~/your-project && okala init    # 2. prepare the project
okala run                          # 3. turn issues into pull requests
okala watch --web                  # 4. follow the agents live, in your browser
```

</div>

**You need** Linux or WSL, Node.js 22.12 to 24 installed system-wide, a Claude plan, and a **sandbox** GitHub repository: okala is still young, so do not start with a project that matters. Allow about 30 minutes.

Run the commands one at a time, without `sudo`. Between 2 and 3, push the files `okala init` wrote to your base branch, and label an issue `okala`. Start 4 in a second terminal, while 3 works.

With Docker, no account is created on your machine: [run okala with Docker](docker.md).

[Getting started](getting-started.md) explains every step. Prefer to let Claude Code prepare the project? [Give it this prompt](getting-started.md#with-claude-code).

## Why you can let it merge

- **Agents never hold your GitHub token.** They run in a separate account on your machine. Only okala's own program, with fixed rules, pushes and merges.
- **Your checks decide, not an agent.** Your lint, tests and build run before the review and again before the merge, from a script on your base branch that agents cannot change.
- **Risky work waits for you.** Each issue gets a risk level. For high risk, and for new features at medium risk, okala stops and asks for your approval on GitHub before it writes code.

More in the [Security model](security.md).

## Where next

- **Try it:** [Getting started](getting-started.md) takes you from the installation to a first merged issue. On Windows, [start from a fresh WSL](wsl.md).
- **See how it works:** [walk a job step by step](job-lifecycle.md#walk-a-job-step-by-step), from the issue to the merge.
- **Adapt it to your project:** the [configuration](configuration.md) sets the budgets, the models, the protected files and who approves what.
- **Use it every day:** the [commands](commands.md) you type in the terminal and on your issues.

## Project status

okala is in early development (v0.x). Pages mark each feature as **available** or **planned**. Usable today, on a sandbox repository: the installation, the spine and the agents (start with the [Getting started tutorial](getting-started.md)). What comes next is in the [roadmap](roadmap.md).
