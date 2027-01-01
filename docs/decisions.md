# Design decision log

Short records of the decisions that shape okala, newest first. Each entry says what was decided, why, and what it costs. A decision is changed by adding a new entry that supersedes the old one, never by editing history.

| # | Date | Decision | Status |
|---|---|---|---|
| 060 | 2027-01-01 | The token boundary job reports on every pull request, and replays the attacks only when a change can reach the boundary | Accepted |
| 059 | 2027-01-01 | The harness has its own page, and Claude Code stays a replaceable harness | Accepted, completes 051 |
| 058 | 2027-01-01 | The official Docker image holds no Claude Code; it is installed at the first start, at a version the image fixes | Accepted |
| 057 | 2027-01-01 | `okala watch --web --host` lets a published port reach the page in a container | Accepted |
| 056 | 2026-12-31 | The videos of the docs site are in Vercel Blob, not in Git | Accepted |
| 055 | 2027-01-01 | The Docker install runs one container per set of volumes, with the accounts in the image | Accepted, completes 050 |
| 054 | 2026-12-31 | `hermes` leaves the config schema at once, without a notice | Accepted, supersedes 051 in part |
| 053 | 2026-12-31 | VitePress runs on Vite 6.4.6, outside the range it asks for, until a stable VitePress asks for a fixed Vite | Accepted |
| 052 | 2026-12-31 | The history of the jobs stays in files, with a permanent journal; agents keep no memory between jobs | Accepted |
| 051 | 2026-12-31 | Evals come first, then another model behind Claude Code, then another harness; Hermes is dropped | Accepted, supersedes 008 in part |
| 050 | 2026-12-31 | Docker is another way to install okala, not a new architecture | Accepted |
| 049 | 2026-12-31 | After the prototype: Docker install, evals and harnesses, real use, scale; the SaaS is a hypothesis | Accepted |
| 048 | 2026-12-30 | The docs site moves to `okala-sdlc.vercel.app`; the old address redirects to it | Accepted |
| 047 | 2026-12-30 | The docs site shows the current version, and says when it may be ahead of it | Accepted |
| 046 | 2026-12-29 | CI stages each version on npm without a token; a person approves it | Accepted, supersedes 043 in part |
| 045 | 2026-12-29 | The docs site is open to everyone, with the public repository | Accepted, supersedes 027 |
| 044 | 2026-12-28 | In a terminal, `okala install` guides a person to a ready machine, from their own account | Accepted |
| 043 | 2026-12-28 | okala is installed with `npx`, from a package that holds everything; only a package made for npm takes its upgrades there | Accepted, supersedes 040 in part |
| 042 | 2026-12-28 | `okala install` replaces `okala setup-users`, before the first release | Accepted |
| 041 | 2026-12-27 | `/hold cancel` puts a job stopped by the hold alone back on its way to the merge | Accepted |
| 040 | 2026-12-27 | One command upgrades okala: built by the person, installed with sudo by the new version itself | Accepted |
| 039 | 2026-12-27 | A person can choose to start `run`, `watch` and `status` without a password | Accepted, supersedes 026 in part |
| 038 | 2026-12-27 | Merging the release pull request publishes the version; CI tags it, with the notes a person read | Accepted |
| 037 | 2026-12-27 | A job records its format; an okala refuses what it would misread or erase, and goes on with the other jobs | Accepted |
| 036 | 2026-12-27 | The docs guide exists in English and in French; a test compares their structure | Accepted |
| 035 | 2026-12-27 | An installation knows its commit, and only a built clone can upgrade it, never during a run | Accepted |
| 034 | 2026-12-27 | The page formats the files of the agents with its own small Markdown reader | Accepted |
| 033 | 2026-12-27 | The page opens what each agent wrote, read on demand by the agent account | Accepted |
| 032 | 2026-12-27 | `okala watch --web` serves one static page on this machine, behind a token | Accepted |
| 031 | 2026-12-27 | `okala watch` draws one versioned state, computed in the agent account and read from there | Accepted |
| 030 | 2026-12-27 | `okala run` keeps a journal of what it does, for whoever watches | Accepted |
| 029 | 2026-12-27 | `okala run` launches one Claude session per agent, with its own rights; there is no LLM orchestrator | Accepted, supersedes 008, 013 and 026 in part |
| 028 | 2026-12-26 | The spec and the design are committed with the code; a person approves the full text on the issue | Accepted |
| 027 | 2026-12-26 | The docs site moves to Vercel, behind a Vercel login | Superseded by 045 |
| 026 | 2026-12-26 | The run pays for Claude only when an agent is needed | Accepted |
| 025 | 2026-12-26 | `okala init` only writes the working tree; labels are a separate command, run with the factory token | Accepted |
| 024 | 2026-12-26 | Administration goes through root, which acts inside each account with `okala-admin` | Accepted |
| 023 | 2026-12-25 | The agents and the checks each get their own OS user and clone; nothing is shared with the spine | Accepted |
| 022 | 2026-12-10 | Rejecting a job closes okala's PR but leaves the issue open | Accepted |
| 021 | 2026-12-10 | A paused job resumes at the step where it stopped when nothing about the code was judged | Accepted |
| 020 | 2026-12-10 | With a fine-grained token, CI is read from commit statuses and Actions workflow runs | Accepted |
| 019 | 2026-12-10 | git fetch and push use the factory token only, never the OS user's credentials | Accepted |
| 018 | 2026-12-09 | Docs site with VitePress on GitHub Pages, built from `docs/` as is | Accepted |
| 017 | 2026-12-08 | Owners can reject a job at any stage; rejection never needs a routing decision | Accepted |
| 016 | 2026-12-08 | `okala job advance` decides the target from evidence; agents never name the next stage | Accepted |
| 015 | 2026-12-08 | Locks fail fast instead of waiting | Accepted |
| 014 | 2026-12-08 | Checks run with a minimal environment and a process-group timeout | Accepted |
| 013 | 2026-12-08 | Cost is priced with the session's own per-model rates, no price list | Accepted |
| 012 | 2026-12-08 | Docs, changelog and roadmap evolve in the same PR as the code; CI enforces it | Accepted |
| 011 | 2026-12-08 | TypeScript 6.0, not 7.0 | Accepted |
| 010 | 2026-12-08 | MIT license | Accepted |
| 009 | 2026-12-08 | `okala-sandbox` (empty repo) is the end-to-end sandbox; repositories that deploy on merge come later | Accepted |
| 008 | 2026-12-07 | Orchestrator by phase: Claude Code, then Hermes as an option, then `okala serve` | Accepted |
| 007 | 2026-12-07 | Hybrid design: keep a deterministic spine, adopt risk-driven gates, checks gate and approver | Accepted |
| 006 | 2026-12-06 | Merge is automatic unless the user decides otherwise | Accepted |
| 005 | 2026-12-06 | The SaaS uses its own API keys behind an AI gateway, never customers' subscriptions | Accepted |
| 004 | 2026-12-06 | Claude never holds a GitHub token; the spine does, behind a sudo boundary | Accepted |
| 003 | 2026-12-06 | No GitHub Actions runner: everything runs on the user's machine | Superseded in part by 008 |
| 002 | 2026-11-29 | Gates are workflow stages; blocking ones set `needs-human` | Accepted |
| 001 | 2026-11-29 | Labels and commands follow Kubernetes/Prow conventions | Accepted |

---

### 060 · The attacks are replayed when a change can reach them
- **Decision:** on a pull request that changes only `docs/`, `test/docs/`, `vercel.json` or a Markdown file at the root (`INSTALL.md` apart, which ships in the package), the `Token boundary` job passes without replaying the attacks of 023. Every other file runs them, as does every push to `main`.
- **Why:** the job took nearly five minutes, three times the rest of CI, and about one pull request in three changed nothing it reads.
- **How:** the job starts and decides by itself. `main` requires it: a workflow filtered by path would never report, and a skipped job behind another one would pass if that other one failed.
- **Cost:** a list to keep true. A file outside it runs the job, and the push to `main`, before any release, runs it whatever the pull request said.
- **Rejected:** `paths-ignore` on the workflow; a third-party action to read the changed paths (the repository allows GitHub's only).

### 059 · A page for the harness, which stays replaceable
- **Decision:** [harness engineering](harness.md) has one page, with what is in place, what depends on Claude Code and a checklist. It changes in the same pull request as the harness. Claude Code must stay replaceable: a new dependency on it joins the list of that page, and a test in `test/docs/` fails otherwise. A sandbox wraps the process, so that it works with any harness. The order of 051 stands: evals, models, then harnesses. Chosen by the owner on 2027-01-01.
- **Why:** the harness is where okala improves, and its state was spread over the architecture, the security model and the roadmap. A list kept by a test shows what replacing Claude Code would cost.
- **Cost:** one more page in two languages. The test reads words, not behaviour: a new dependency inside a file already listed goes unseen.
- **Rejected:** a folder of pages now (mostly empty; planned in phase 4); the roadmap only (no overview).

### 058 · No Claude Code in the image
- **Decision:** the official image holds no Claude Code. The container installs it at its first start, with Anthropic's installer, as `okala-agent`, at a version the image fixes (`OKALA_CLAUDE_VERSION`); a managed setting stops it from updating itself. The image is published on ghcr.io for `amd64` and `arm64`, and tokens are typed in the container. Chosen by the owner on 2027-01-01.
- **Why:** Anthropic asks for its Commercial Terms to preinstall Claude Code in a product ([source](https://code.claude.com/docs/en/legal-and-compliance)).
- **Cost:** the first start needs the network. Without it, the container still starts and says how to try again.
- **Rejected:** Claude Code in the image (those terms); each project adding it in its own Dockerfile (everyone must build an image before trying okala).

### 057 · `--host` for the page in a container
- **Decision:** `okala watch --web` takes `--host <address>`, with `--port`. The default stays `127.0.0.1`. The link and the host a request must name stay `127.0.0.1`, whatever the address. Asked for by the owner on 2027-01-01.
- **Why:** in a container, a published port arrives at the container's own address, where nothing listened.
- **Limit:** the published port must have the same number on both sides, and the page does not open from another machine: it has no encryption and no login, only a secret link.
- **Rejected:** listening everywhere as soon as okala is in a container (a page must not open itself without being asked); a relay in the image (one more program for one address).

### 056 · Videos out of Git
- **Decision:** the MP4 files are in a public Vercel Blob store, `okala-media`. Each version has its own name (`video/okala-en-v2.mp4`), never overwritten. Captions and preview images stay in `docs/public/video/`.
- **Why:** each new version added about 14 MB to a history of 9.5 MB, for every clone. A new name avoids an old copy in a cache. Captions are text to review, and a browser wants them on the site's own address.
- **Limits:** the free plan of Vercel allows 10 GB of transfer a month, about 1,400 full views; past it, the store is closed for 30 days and the page shows only the preview image. Cloudflare R2 is the way out if that happens. The videos already in the history stay there: rewriting it would break the clones and the tags.

### 055 · One container, with the accounts in the image
- **Decision:** the Docker install runs one container per set of volumes, and commands enter it with `exec`. The image holds the three accounts with fixed ids, and `okala install` runs at each start. Completes 050.
- **Why:** the trial showed it ([report](https://github.com/mikamboo/okala/blob/main/spike/container/REPORT.md)). A lock names a process, which a second container cannot see: both would work on the same job. The homes are volumes, so their owners must be the same in the next image.
- **Engines:** Docker is the reference, the one the documentation will describe. `wslc`, which WSL includes since version 3, is experimental: very recent, handy for development on Windows. Chosen by the owner on 2027-01-01.
- **Cost:** no `docker run okala …` for each command, and no `no-new-privileges`, which stops sudo.
- **Limit:** tried on WSL only, with one real job. macOS is still to try.

### 054 · `hermes` leaves the config
- **Decision:** `orchestrator: hermes` is refused when the config is read. It goes without the notice one version before that a removed key gets. `daemon` stays, for `okala serve`. Supersedes the last point of 051. Chosen by the owner on 2026-12-31.
- **Why:** `okala run` always refused to start with this value, so no project can depend on it. Its message said "not available yet", for something that will not come.
- **Cost:** a config that still names it is now refused by every command, `okala upgrade` included, which says which key to change.

### 053 · A fixed Vite for the docs site
- **Decision:** an override in `pnpm-workspace.yaml` gives VitePress 1.6.4 Vite 6.4.6 instead of Vite 5. It applies to VitePress only: Vitest keeps its own Vite.
- **Why:** Vite 5 has no fixed version for a critical advisory (GHSA-p4f5-76q4-ffq7) and a high one (GHSA-587h-7wmj-h5pm), and the latest stable VitePress asks for `^5.4.14`. The published site is static files, so the risk was for a person who works on the docs.
- **Why not VitePress 2:** it is still an alpha.
- **Cost:** VitePress does not test this pair. `pnpm docs:dev` prints a warning about `/@localSearchIndex`; the search works.
- **Revisit:** when a stable VitePress asks for a fixed Vite, remove the override.

### 052 · History in files, no memory
- **Decision:** the history of the jobs stays in files. Phase 3 adds a permanent journal, one line per session: agent, harness, model, duration, cost, result. No database until runners on several machines need to share the jobs (phase 5); it would then sit behind `JobStore`. Agents keep no memory from one job to the next. Chosen by the owner on 2026-12-31.
- **Why a journal:** `job.json` keeps the stages, the rounds and the total cost, but the detail per agent is only in the last 200 session files, about 25 jobs with 8 agents each. Evals need more.
- **Why no memory:** an instruction hidden in one issue could reach every later job. What deserves to be remembered goes in `CLAUDE.md` or `docs/`, versioned and read by a person.
- **Rejected:** SQLite now (one machine and few jobs do not need it). If searching becomes slow, it can be an index rebuilt from the files, never the source.

### 051 · Evals first, then other models, then other harnesses
- **Decision:** before okala runs on anything but Claude, a reference set of issues measures it: expected outcome written in advance, hidden tests as the judge, several passes per issue. Then the model changes alone (Claude Code with DeepSeek's Anthropic-compatible API), then the harness (OpenCode, with an OpenAI-compatible API). Hermes Agent is dropped. Replaces the phases of 008; its invariant, the spine, stands. Chosen by the owner on 2026-12-31.
- **Why this order:** changing one thing at a time says what made the difference. With another provider, the rights, the `Stop` hook and the output still come from Claude Code.
- **Why not the approver as judge:** the factory would grade itself.
- **Why not Hermes:** the timer already does its scheduling, its memory is refused by 052, and a notification covers the rest.
- **To solve:** the address of the provider belongs to the machine, never to the repository, because it decides where the code and the key go. Claude Code prices a session with its own table, so budgets need the provider's prices. The code of the project goes to that provider: the docs must say so.
- **Rejected for now:** calling an API directly. The 7 agents that write one file need only a small loop, and may get it in phase 5; for the builder it would mean writing a harness.
- **Cost:** each harness must offer what okala takes from Claude Code today (rights per tool, budget, hook, event stream), or okala must do it. The `hermes` value of `orchestrator` stays in the config schema and is still refused at run time; removing it follows the rule for removed keys.

### 050 · Docker, another way to install
- **Decision:** phase 2 puts the whole of okala in one container, with the same three OS users and sudo rules. The current install stays supported. Chosen by the owner on 2026-12-31.
- **Why:** nothing to create on the machine, and macOS becomes possible. The architecture does not change, and okala never talks to Docker, so no account needs the Docker socket, which gives the rights of root.
- **What it does not do:** it protects the machine, not the agents from each other, and it does not filter the network. That is phase 4. This image holds the GitHub token and the agents together, so it is made for one person, not for several customers.
- **To solve:** a schedule without systemd, volumes for the tokens and the jobs, and the page of `okala watch --web`, which listens on `127.0.0.1`, inside the container.
- **Rejected:** one container per agent now (it needs a launcher and a rootless engine first); replacing the current install.
- **Cost:** two ways to install to test and to document. Not tried yet: the first lot is a trial.

### 049 · The phases after the prototype
- **Decision:** the phases become Docker install, evals with models and harnesses, real use and trust, then scale. Each has a goal that can be checked, except scale, which waits for demand. The multi-tenant SaaS leaves the roadmap and becomes a hypothesis. Chosen by the owner on 2026-12-31.
- **Why:** the former phases 2 to 4 had no goal to check, and prepared a SaaS nobody has asked for yet. One person on one machine needs an easy install and a choice of model first.
- **Postponed:** the isolation of the builder and the network allowlist move from phase 2 to phase 4, because a new harness would change part of that work. The GitHub App moves to phase 5: a personal token is enough for one person.
- **Cost:** until phase 4, a hostile builder can still forge a verdict, and an agent can still send out the code and its credentials. okala stays for projects where a bad merge is cheap, or `merge.mode: manual`. An API key costs money when it leaks: use one made for okala, with a spending limit.
- **What keeps a SaaS possible:** API keys from phase 3 (005), and a builder isolated in a container rather than by a fourth OS user.

### 048 · The docs site at okala-sdlc.vercel.app
- **Decision:** the docs site is published at `okala-sdlc.vercel.app` instead of `okala-docs.vercel.app`. "Okala SDLC" names the docs site only, for now: the product, the npm package and the command stay `okala`.
- **Why:** the address says what okala is, a factory for the software development life cycle, and not only that it has docs.
- **Cost:** the old address must stay in the Vercel project and redirect to the new one, because the npm page of 0.3.0 and links already shared point to it. The redirect is a project setting, not code.

### 047 · The docs site shows the current version
- **Decision:** every page of the docs site shows the version of `package.json` in a menu, with links to its notes, to all releases and to the changelog. While **Unreleased** has entries in `CHANGELOG.md`, a notice says that the pages may describe later changes. The site is still published at each merge to `main` (045).
- **Why:** a reader could not tell what the current version is, nor that a page could describe something not released yet. Both are read when the site is built, so a release needs no extra step.
- **Why not a site built from the latest release, with a second one for `main`:** a fix to a page would wait for the next release, or need its own route. Why not an archive of past versions: before 1.0.0, people are expected to follow the latest one.
- **Cost:** the notice does not say which sentences are ahead. The number changes when the release pull request is merged, so the site is ahead of npm until a person approves the version there (046).

### 046 · npm: CI stages, a person approves
- **Decision:** after the GitHub release, a CI job sends the package to npm with `npm stage publish`. It stays invisible to users until a person approves it with two-factor authentication. This replaces the publication by hand of 043, which was only needed for the first version. Asked for by the owner on 2026-12-29.
- **No token:** npm recognises the workflow itself (trusted publishing, allowed to stage only). There is no secret to steal, and the package says which commit and which run made it.
- **Why not publish directly from CI:** okala is installed with `sudo`. Whoever could merge to `main` or change the workflow would then reach every machine at the next `okala upgrade`.
- **A job of its own:** it alone can identify itself to npm, and it runs nothing from the repository or its dependencies. It only sends the file the release job made. `test/scripts/ci.test.ts` keeps it so.
- **Cost:** one more step for each release. The npm in CI is pinned and must be 11.15.0 or later. Only a real release proves the configuration on npmjs.com.

### 045 · Public docs site
- **Decision:** the docs site stays on Vercel and loses its login: anyone can read it. It opens once the repository is public, and is built from that repository.
- **Why:** the reason for the login was the private repository. People must be able to read how okala works, and what it cannot protect them from, before they install it.
- **Cost:** everything under `docs/` is published at each merge to `main`, the roadmap and this log included, so nothing private may be written there. The protection is a project setting, not code: check it with a signed-out request after opening the site.

### 044 · One command from the download to a ready machine
- **Decision:** `okala install`, typed in a terminal without `sudo`, chains the installation, the GitHub token, the labels, Claude Code, the Claude token and a check. It is a guide in the person's account: it runs the existing commands through `sudo`, has no rights of its own, keeps no state and never sees a token. `okala doctor --machine --json` tells it what is already done, so running it again resumes. Chosen by the owner on 2026-12-28.
- **Rejected:** one process started with `sudo` that does everything (a root program would stay open while the person is in a browser, and would launch the installer of Claude Code); a shell script to download (decision 043).
- **The project is left to the person:** its config and its checks decide what okala may merge, so they must be read before they count. `INSTALL.md` covers a coding agent that prepares them in a pull request.
- **The labels do not wait for the project:** okala only read its config for the name of the queue label. Without a config it is `okala`; a config that is there but wrong is still an error.
- **Scripts are not affected:** with `sudo`, or without a terminal, the command installs and asks nothing.
- **Cost:** `sudo` may ask for the password again after a long pause. CI cannot pass the GitHub step without the network: a person tries the whole path once before a release that changes it.

### 043 · One package, installed with npx
- **Decision:** `npx okala install` will be the way to install okala, chosen by the owner on 2026-12-28. The package holds the build and its production dependencies, runs no script when it is installed, and is the same file on the GitHub release and on npm. `okala install`, started without `sudo`, finds a system-wide Node.js and starts itself again with `sudo`.
- **Why npx:** okala needs Node.js anyway, so there is no script to pipe into a shell, no other tool, and npm checks the integrity of the file. Why the dependencies are inside: what was tested is what is installed, and one name is trusted instead of a tree.
- **Never `sudo npx`:** npm would run as root, from a cache and with settings the person can change. Only okala's own install step does.
- **Where upgrades come from:** a clone keeps decision 040. Without one, okala follows npm only if its package was made with `--npm`, which marks its `package.json`. A plain release file stops and says what to download.
- **Why the mark:** nobody owns the name `okala` on npm yet, and npm forbids publishing only to reserve a name. An okala that asked npm today could install, with `sudo`, whatever a stranger published there.
- **npm runs in a folder of its own,** so the `.npmrc` of the project around the person cannot name another registry.
- **Tested** in CI with a real account, `npx`, and a local registry (`test/isolation/npm.sh`).
- **Cost:** the first version on npm is published by hand, once the repository is public ([RELEASING.md](https://github.com/mikamboo/okala/blob/main/RELEASING.md)). Whoever controls that npm account controls the upgrades: it needs two-factor authentication. A fix in a dependency needs a release of okala.

### 042 · `okala install`
- **Decision:** `okala setup-users` becomes `okala install`. The old name still works, but the help no longer lists it. Chosen by the owner on 2026-12-27.
- **Why:** creating the users is one part of what it does. It also installs okala, registers the repository and adds the sudo rules, and people run it again to repair or to add a repository.
- **Why before `v0.1.0`:** `okala upgrade` starts the install command of the new version by its name. After a release with `setup-users`, every later version would have to answer to that name.
- **The old name stays** for an okala installed before `v0.1.0`: its `okala upgrade` asks the new version for `setup-users`. Older entries of this log keep the name they were written with.
- **Next:** one command from the download to `doctor`, in `v0.2.0`.

### 041 · Lifting a hold
- **Decision:** when the approver approves and the hold is the only thing against the merge, the job pauses with the cause `merge-hold` at `approve`, as it already did at `merging`, instead of waiting at G3. `/hold cancel` removes the label and resumes the job where it stopped, in the same round. `/retry` does the same once the label was removed by hand.
- **Why:** a hold says "not now", not "this change is wrong". At G3 only `/revise` restarted a job, so lifting a hold meant a new build round or a merge by hand, although the docs offered `/hold cancel`.
- **What does not change:** `approve` and `merge` check everything again on the commit the gate passed: guards, hold, CI. With another blocker beside the hold (a new dependency, `merge.mode: manual`), the job still waits at G3 and `/hold cancel` only removes the label.
- **Limit:** a job that an older okala stopped at G3 for a hold stays there: merge its PR, or use `/revise`.

### 040 · One command to upgrade
- **Decision:** `okala upgrade`, run without `sudo`, takes the latest release tag of the clone's remote, or the one named with `--to`, also to go back. It shows the notes, asks for a yes, builds in the clone, then lets the new version install itself with `sudo … setup-users`. A failure before the replacement puts the clone back and builds it again. `doctor` warns about a newer release.
- **Why:** the upgrade was six steps by hand, with a branch to create for the way back.
- **Never `sudo okala upgrade`:** a build runs code of the dependencies, which root must not do. `doctor`, which is root, reads the tags as the owner of the clone, without ever asking a question.
- **The new version judges the configs:** before it replaces the old one, it runs as `okala` and reads each config on GitHub. A config it refuses stops the upgrade; one it cannot read (no token, no network) does not.
- **Tested** in CI from one tag to the next, with a real developer account and real builds, and with a version that does not build (`test/isolation/upgrade.sh`).
- **Rejected:** installing the archive of the release instead of building the tag (a private repository needs a token for it, and the archive has no dependencies); an automatic upgrade by the timer (a minor version may ask the person to do something).
- **Cost:** the clone stays necessary, with git and the package registry within reach. The one-command installation will look at this again.

### 039 · Starting okala without a password
- **Decision:** `sudo okala passwordless` writes one sudo rule per command line for the person who calls it: `status`, and for each registered repository `status`, `run`, `watch` and `watch --once`. `run --force`, `chat` and every administration command still ask. It is off by default, lives in its own file, `/etc/sudoers.d/okala-passwordless`, and `--off` removes it. `doctor` fails on a rule okala would not write.
- **Why:** 026 rejected such a rule as one more way in, for a password sudo already remembers. In use, sudo asks again in each terminal and after each pause, and the owner found it heavy. The timer already starts the same runs without a password. Chosen by the owner on 2026-12-27.
- **Supersedes:** in 026, the rejection of a passwordless rule for the developer. The rest stands.
- **Whole command lines, no pattern:** `okala-session` also has `chat`, which holds a shell, and `verify`, which runs a script. A `*` in a sudo rule also matches spaces, so it would let options in. `okala` therefore always names the repository as it is registered.
- **Tested** in CI with a real account and real rules (`test/isolation/`), on sudo-rs, the default of Ubuntu 26.04, and by hand on the original sudo: other options, a shell and environment variables are refused.
- **Cost:** any program in the person's account can start a run and read what `watch` shows. The budgets and the pauses still hold. A repository registered later needs the command again; one person at a time can hold the right.
- **Rejected:** on by default (a right nobody asked for); a rule on `okala-session` with free arguments (the whole agent account); a longer sudo memory (it would cover every sudo command).

### 038 · Publishing a release
- **Decision:** a release is the tag `vX.Y.Z`. `pnpm release:prepare` writes the number and turns **Unreleased** into the section of the version, in a pull request. Once it is merged, and the checks and the token boundary have passed on `main`, CI creates the tag and the GitHub release, with that section as notes, a built archive and its SHA-256. It publishes a version once, and never when `main` already holds later changes. A bad release is followed by a fix, never moved or deleted. Only the latest version gets fixes. Chosen by the owner on 2026-12-27.
- **Why:** one gesture, after reading exactly what users will read. Nothing is published from a person's machine.
- **Rejected:** semantic-release (it does not support `0.x`, publishes without a person, and writes notes from commit messages); release-please (notes from commit messages too, while okala's changelog is written for its users); npm for now (a public package would show the code of a private repository).
- **Cost:** a job in CI with write access to the repository's contents, only on `main`. The tags of a private repository cannot be protected on GitHub's free plan; once the repository is public, turn on immutable releases.

### 037 · Jobs across versions
- **Decision:** `job.json` starts with `format`, a number, and `okala`, the version that wrote it last. A file without them is format 1. An okala reads its own format and the one of the previous minor version; it refuses a newer one, changes nothing and names the version to install. Unknown fields are refused too, so any new field means a new format. A job that cannot be read is skipped with its reason, in `sync`, `queue`, `summary`, `status` and `watch`; the others go on. Its issue still counts as taken.
- **Why:** after a way back, the old version dropped the fields it did not know and erased them at its next write. And one damaged `job.json` stopped every job of the repository. It has to be in `v0.1.0`: the older version is the one that must know how to refuse.
- **Proof:** `test/compat/<version>/` holds a config and a job at every stage, as that version wrote them. They are never edited.
- **Rejected:** keeping unknown fields and writing them back (the old version would move a job without what the new one relies on); a migration step in `setup-users` (nothing to migrate yet, and it would make every way back unsafe).
- **Cost:** adding a field, even a harmless one, takes a new format and the code that reads the previous one.

### 036 · Docs in two languages
- **Decision:** `docs/fr/` holds the French version of every page of the guide, served under `/fr/`. English stays the reference. This log and the studies in `proposals/` stay in English, with a French page that says so. The interactive diagrams take the language of the page.
- **Kept in step by a test:** `test/docs/pages.test.ts` compares the pages, the sections and their ids, the commands and the number of table rows. French headings carry the English id (`{#…}`), so a link to a section works in both languages.
- **Cost:** every change to the guide is written twice, and the test cannot see a French sentence that is out of date.
- **The presentation video** is a file of the site (`docs/public/video/`, 4.9 MB), not a YouTube embed: it stays behind the same login as the docs (decision 027). Each language shows its own video; the English one does not exist yet.

### 035 · Safe upgrades
- **Decision:** the build records its commit in `dist/build.json`, and every version shown includes it. `setup-users` stops okala's timers, refuses while a program of the installed okala runs or when the clone moved since its build, starts the new version once, then swaps the folders. It records the clone in `/etc/okala/source`, which `doctor` compares with the installed copy.
- **Why:** the version stayed `0.0.1`, and `sudo okala setup-users` reinstalled the old version without a word. A run starts the installed programs again at each step, so replacing them halfway mixes two versions.
- **Tested** in CI with real accounts and a real systemd timer (`test/isolation/`).
- **Finding a run:** from `/proc`, not from the lock files, which belong to `okala-agent`: root would have to write in a folder an agent controls.
- **`sudo okala setup-users` stays**, to repair or to add a repository; it says that it does not upgrade. It does not launch the clone by itself: root would run a folder chosen by a file, without the person naming it.
- **Cost:** `doctor` sees a newer build in the clone, not a newer version on GitHub. That comes with releases ([roadmap](roadmap.md#release-management)).
- **Rejected:** `pnpm add -g github:…`, which pnpm refuses because okala must be built.

### 034 · Markdown on the page
- **Decision:** the page shows the files of the agents formatted: headings, lists, tables, code, quotes, bold and italics. `src/web/markdown.ts` turns the text into plain data, and the page builds its elements from it. **Raw text** shows the file as it is.
- **Why not a library:** the usual ones give HTML, which then needs a second one to clean it, because agents are not trusted. Here no HTML string exists at all, and the page keeps its few files and its strict policy.
- **On purpose:** HTML and comments show as text, so nothing hides in a file. Links and images show their address and are not clickable: an agent must not send you somewhere under the name of okala.
- **Cost:** a subset of Markdown, about 250 lines with tests. What it does not know shows as text.

### 033 · Reading what an agent wrote
- **Decision:** in `okala watch --web`, the result of a step opens the file its agent wrote. The page asks its server, the server asks the reader in the `okala-agent` account with one JSON line on its input, and the text comes back between two states (version 3).
- **Why:** the dashboard first planned for lot 7 did this, and it saves a detour by GitHub to understand a review. On demand, the state stays small, and the journal still holds no file content (decision 030).
- **Limits:** a file can be opened only if the state offers it; the reader follows no link and stops at 1 MB. No new right: the reader belongs to the account that owns the files.
- **Cost:** this is the agent's copy, which it could change after the spine judged it. The page says so, and approvals stay on GitHub.
- **Rejected:** the spine's copies, which would give the spine a new command only for a view; the files inside the state, sent again at each change.

### 032 · A local page, without a framework
- **Decision:** `okala watch --web` starts a small HTTP server in your account, on `127.0.0.1`, and prints its link. The page is static files shipped with okala, and receives each state as a server-sent event. It draws the state of decision 031, which now says at which gate a job waits (version 2).
- **Why:** the server already gets every change from the reader, so it pushes them and the page never polls. Plain TypeScript, checked against the same types as the state, is enough for one screen and adds no dependency.
- **Access:** a random token in the path, a check of the `Host` header, a policy that forbids anything from outside, `GET` only. Any page open in your browser can reach a local port, so the address alone protects nothing.
- **Read only:** no button approves. An approval is a comment by an owner on GitHub, and stays there.
- **Rejected:** opening the browser by itself, which fails or surprises over ssh; WebSocket, which needs a library and brings a way back the page does not need; React or Vue, for one page.

### 031 · One state, drawn by every view
- **Decision:** `okala-session watch`, in the `okala-agent` account, reads the journal, the session files and the lock, and prints a versioned state (`src/core/watch.ts`), one JSON line per change. `okala watch`, in your account, draws it. The terminal is the first view; the local page, and later the SaaS, take the same state.
- **Why:** only `okala-agent` can read the journal, and only your account has your terminal and your browser. Computing the state once, without I/O, keeps the views thin and testable.
- **What your account trusts:** nothing that comes from the agent's side. It validates and cleans the state again, and builds links from the root-owned registry and numbers.
- **Leaving:** you cannot signal a process of `okala-agent`; the reader stops when its input closes, so a closed terminal leaves nothing behind.
- **GitHub:** read once when the view opens, and not at all when a run in progress has just done it.
- **Rejected:** a terminal library such as Ink, which brings React for one screen; polling GitHub, which costs calls and shows little between two runs.

### 030 · A journal of the run, for whoever watches
- **Decision:** `okala run` writes what it does to `activity.jsonl`, as it happens: jobs, steps, tools used, costs. `okala watch`, in a terminal or a local page, will only read it. The page replaces the dashboard of lot 7. Agent sessions print `stream-json`, from which okala keeps the tools used and the final result; a session's cost is still its own total (decision 029).
- **Why:** a session file is written when the session ends, up to an hour later. The journal costs no token and no GitHub call: the run already has everything it writes there. One format serves both views, and later the SaaS.
- **Not trusted, not needed:** the journal belongs to `okala-agent`, so an agent could change it. It informs a person and decides nothing. A run never fails because of it.
- **Text from issues and agents** is cleaned where it enters: no control or invisible characters, 200 characters at most, and never the content of a file.
- **Rejected:** reading Claude Code's transcripts from the disk (an internal format, given up in 029); making `okala run` a server (nothing to see once it ends).

### 029 · One session per agent
- **Decision:** `okala run` itself launches each agent the spine asks for, as its own `claude -p` session, until no job can move. There is no `/okala` skill, no orchestrator model and no subagent. The role prompts live in `agents/`, are copied with okala into the root-owned install and are passed on the command line. Each session gets its own model, tools, write rule and share of the budget. Readers have no shell and can write one file. The builder has a shell, its worktree and one file. A `Stop` hook sends an agent back to work until its file is valid; for the builder, until its work is committed and the base branch's checks pass.
- **Why:** the spine already names the next agent, its model and its file (decision 016), so the orchestrator had nothing left to judge. In code, the loop costs nothing, is tested, and cannot be talked into anything. Separate sessions give what subagents could not: rights per agent, a time limit and an exact cost for each. Chosen by the owner on 2026-12-27.
- **Supersedes:** the orchestrator of 008 (Hermes or `okala serve` can still replace the launcher later); the cost estimate of 013 (a session's own total is the agent's cost); in 026, the single session per run and the rights set by a skill. The rest of 026 stands; the back-off now counts per step of a job, so one stuck job does not slow the others.
- **Budget:** a session can spend at most what the job and the run have left; reviewers share it equally. When less than $0.10 is left, the job pauses with the cause `budget`, and `/retry` resumes it in place once the limit is raised.
- **The hook is not a gate.** It runs in the agent's account and only saves rounds: a red build is fixed in the session that made it. The spine still reads the file and runs the checks elsewhere (decision 023).
- **Limit:** Claude Code's rules stop its own tools, not the programs a shell starts. The builder shares its OS user with the other agents, so a hostile builder could write a reviewer's file or call `okala-job`. The checks gate, the merge guards and your gates do not depend on that user; the verdicts of the reviewers and the approver do. A separate account for the builder must come before okala works on a project that matters.
- **Rejected:** keeping the orchestrator (about $0.46 per run to pass messages); restricting the builder's shell to a list of commands (each project needs its own, and a list that allows running tests allows running anything).

### 028 · What a person approves, and what the merge records
- **Decision:** okala commits `spec.md` and `design.md` on the job branch, under `docs/specs/<job>/`, so they are reviewed and merged with the code. The spine writes that commit from the copies it judged, each time the builder hands over: a version edited by the builder does not last. The two files do not count toward `max_changed_lines` and are never "protected". Everything else in the job folder stays out of the repository. At G1 and G2, okala posts the whole text, folded, with HTML, mentions and link definitions neutralised. The spine writes the merge commit's message: job, risk, builder, reviewers, approver, their models and verdicts, as git trailers. It also gives reviewers the diff of the commit the gate passed. A spec, design or intake file sent back by an owner is archived, so a missing file always means "launch this agent".
- **Why:** the comment only held a summary, and the file sits in a private home: the owner approved a text they could not read. A squash drops the commits, and with them who did what. Specs versioned with the code can be found by the people and agents who change it later. Chosen by the owner on 2026-12-27.
- **Rejected:** keeping them in the job folder only (lighter repository, but a spec that needs no approval would be visible nowhere); letting the builder commit them (it could change what it is judged on).
- **Cost:** one or two more files per job, which describe the change when it was made and may age; a project that publishes `docs/` as a site must exclude `docs/specs/`. A text above 55,000 characters is cut in the comment, which says so. The trailers are a record, not a proof: until the builder has its own OS user, it shares the agents' account and could write a reviewer's file.

### 027 · Private docs site
- **Decision:** the site of 018 is published by Vercel (project `okala-docs`, settings in `vercel.json`) instead of GitHub Pages. Vercel Authentication covers *All Deployments*, production included. The GitHub Pages workflow is removed; the rest of 018 stands.
- **Why:** the repository is now private, so its GitHub Pages site is gone. Vercel's default, *Standard Protection*, leaves the production domain public; *All Deployments* does not, and is available on the free plan.
- **Cost:** the protection is a project setting, not code: check it with a signed-out request after changing the project. Readers need a Vercel account with access to it.

### 026 · The run pays for Claude only when an agent is needed
- **Decision:** `okala run` works inside `okala-agent`, entered with the developer's own sudo rights or by a system timer that starts there. It drives sync, gates and merges itself through the spine, then starts at most one Claude session, if a job waits for an agent. Sessions that move no job are spaced out (10 minutes, doubling up to 6 hours).
- **Why:** a timer fires about 140 times a day and most passes have nothing to judge; an orchestrator session costs about $0.46 even then (decision 008). The back-off covers an exhausted plan, an outage or a stuck job with one rule, without reading Claude's error texts, which change.
- **Session rights:** `dontAsk`, and only the user settings of `okala-agent`. Project settings, hooks and MCP servers are ignored, because `claude -p` runs them without asking and a job branch could change them. What the skill may do is set by okala at that user level (lot 7).
- **Costs are declared by the agent side.** It owns the transcripts, so it could understate a cost. Accepted: the hard cap is `--max-budget-usd` per session, and a manipulated agent gains no right from a wrong figure.
- **Rejected:** a passwordless sudo rule for the developer (one more way in, for a password sudo already remembers); a user timer (stops at logout); `cron` (no overlap control, no log).

### 025 · Preparing a project
- **Decision:** `okala init` runs as the developer and only creates files in the working tree. It never changes a config or a checks script it finds, and owns nothing but a marked section of `CLAUDE.md`. Checks that cannot be recognised give a script that fails. Labels are created by `sudo okala labels`, inside the `okala` account.
- **Why:** the developer's session must not need the factory token, and a config or checks script from a tool must be read by a person before it decides merges. A script that passes by default would turn the checks gate into a rubber stamp.
- **Rejected:** committing or opening the PR from `init` (that is for the agent following `INSTALL.md`, lot 7); editing `.gitignore` (okala keeps nothing in the repository that git should ignore); resetting the colours of existing labels.
- **Cost:** one more command, and labels can only be created once the config is on the base branch.

### 024 · Administration through root
- **Decision:** `setup-users`, `auth` and `doctor` run as root. Root creates the accounts and the root-owned copy of okala, but never opens an okala user's files to read or write a secret: it starts `okala-admin` as that user and exchanges framed messages over a pipe, as in 023. No sudo rule names `okala-admin`. `setup-users` copies okala and its production dependencies as real files, and accepts only a Node.js that root alone can replace. `doctor` replays the forbidden accesses from inside the accounts instead of reading modes.
- **Why:** root following a path inside a home that another user controls can be tricked by a link. And a permission that looks right is not proof: the three holes of 023 all had correct file modes.
- **Rejected:** a rule letting okala users call `okala-admin` (the agent could replace credentials); running a package manager as root (it executes install scripts); using the caller's Node.js under `nvm` (writable by the caller).
- **Cost:** a system-wide Node.js is required, and an upgrade means running `setup-users` again. Linux and WSL only; macOS keeps the manual, one-user setup.

### 023 · Nothing shared across the token boundary
- **Decision:** three OS users once installed. `okala` runs the spine and holds the token, the job store and its own clone. `okala-agent` runs Claude Code in a separate clone. `okala-checks` runs `checks.sh` on a fresh copy of the exact commit, with an empty home, and holds nothing. The spine opens no file of the agents: a small program running as `okala-agent` sends it files and git bundles over a pipe, and every answer is validated as untrusted data. The installed spine (`okala-job`) has no `--config`: the repository comes from the root-owned `/etc/okala/repos.json`, the config from the base branch on GitHub. Completes 004 and 014. Chosen by the owner on 2026-12-25.
- **Why:** 004 did not hold as the code stood. Reproduced with two OS users and a fake token: a test edited by the agent printed the token file, because the checks ran as its owner; `okala job -c <file>` accepted a config written by the agent; and in a shared git repository, rewriting `.git/worktrees/<id>/commondir` ran the agent's command as `okala` at the next `git status`, even with `.git/config` read-only. `test/isolation/` replays them in CI with real users and sudo rules.
- **Rejected:** a container now (it also isolates the network, but brings part of phase 2 forward, and the checks must leave the token's user anyway); a shared folder with group permissions (git trusts too many files inside `.git`).
- **Cost:** a second clone per repository, and commits copied between the two. The checks start with an empty package cache, so dependencies are installed again at each gate. One gate at a time per machine: a finished run kills every process of `okala-checks`. The manual test keeps a single user, with none of these guarantees.

### 022 · Reject leaves the issue open
- **Decision:** rejecting a job (`/reject`, `okala job reject`, intake REJECT) comments on the issue and closes the job's open, unmerged PR. It never closes the issue.
- **Why:** rejecting the job is not rejecting the need. The issue belongs to the people who track it: they may do the work by hand, or close it with the reason they choose. Chosen by the owner on 2026-12-10.
- **Cost:** a rejected job's issue stays open and labeled `okala`; okala does not pick it up again (the job exists), so closing or relabeling it is a manual step.
### 021 · Resume in place
- **Decision:** option C of the [study](proposals/021-resume-in-place.md). `/retry` resumes a paused job at the stage where it stopped, in the same round, when the pause says nothing about the code (an invalid agent file, an empty build, a merge blocked by a hold, CI or GitHub). Otherwise it goes back to build in a new round, as before. The spine records a typed cause with every non-gate pause, and the pause comment says what `/retry` will do. The gate records the commit it passed (`gatedSha`); nothing moves past the gate, merge included, on another HEAD. A job paused before build goes back to that stage, never to build. Rejected: keeping `/retry` as is (a typo cost a round and counted toward `max_rounds`), and a separate `/resume` (two near-synonyms for a decision the evidence already makes, and Prow's `/retry` already means re-running what failed).
- **Why:** in M2, one malformed reviewer file cost a full round. The study also found that an invalid `spec.md` or `design.md` followed by `/retry` skips G1/G2, and that an invalid `intake.md` can only be rejected.
- **Cost:** `/retry`'s outcome depends on the cause, so the comment must say it; `job.json` gains two optional fields. Jobs paused before this change have no recorded cause: `/retry` restarts them like `/revise`, at the stage they paused before build, else in a new build round.

### 020 · Reading CI with a personal token
- **Decision:** `ciState` reads commit statuses and check runs; when the check-runs API answers `403` (it serves GitHub App tokens only, and fine-grained tokens have no "Checks" permission), it reads the commit's GitHub Actions workflow runs instead, with `Actions: Read`. If that fails too, it errors; it never treats unreadable CI as green.
- **Why:** with a fine-grained token, `okala job merge` failed on every private repository. Actions runs are the CI most projects have.
- **Cost:** check runs of third-party apps are invisible until the GitHub App of phase 2; branch protection with required checks covers them.

### 019 · git credentials
- **Decision:** the spine fetches and pushes to `https://github.com/<owner>/<repo>.git` with `OKALA_GITHUB_TOKEN` through its own credential helper, after clearing every configured helper. Hooks are off and prompts disabled during those calls; every other git command runs without the token in its environment. Completes 004.
- **Why:** `git push origin` used whatever the OS user had (ssh key, `gh`, keychain), often a credential far wider than the one-repository token. The token boundary of 004 only holds if the token is the spine's *only* way to GitHub.
- **Cost:** the remote must be reachable over https; `origin` may still be ssh, it only names the repository. The token sits in git's environment during fetch and push, so hooks are disabled there.

### 018 · Docs site
- **Decision:** publish `docs/` with VitePress (a pnpm dev dependency) to GitHub Pages through an Actions workflow on `main`. The Markdown files stay the source and stay readable on GitHub; `docs/README.md` is the home page. Links that leave `docs/` point to github.com.
- **Why:** same toolchain as the code (Node, pnpm), no second language to install; CI builds the site on every PR, so a broken internal link fails before merge.

### 017 · Rejection at any stage
- **Decision:** `/reject` (and a closed issue) ends a job wherever it is: the spine escalates to `needs-human`, then rejects. The state machine no longer requires a routing decision to reject.
- **Why:** an owner must always be able to stop the factory; found by the lot 5 scenarios (a job closed at intake could not be rejected).

### 016 · Evidence decides the move
- **Decision:** `advance` reads the agents' files, the gate result, the guards and GitHub, and picks the next stage itself; an optional `to` is only an assertion. Escalations (G1, G2, G3, blocked builder, max rounds) are moves the spine makes, with a comment saying how to unblock.
- **Why:** the orchestrator is an LLM; letting it name targets invites wrong or manipulated moves. Asking it only "advance" keeps every decision deterministic and testable.

### 015 · Locks fail fast
- **Decision:** a job lock or the `okala.pid` run lock that is held makes the command fail at once (`LockHeld`); a lock whose pid is dead is taken over, a lock whose owner cannot be read is never stolen.
- **Why:** the caller is an LLM orchestrator that retries anyway; waiting would hide deadlocks and burn session time.

### 014 · Checks environment
- **Decision:** `.okala/checks.sh` runs with an allowlisted environment (`PATH`, `HOME`, `USER`, locale, `TMPDIR`, `SHELL`, `TERM`, `CI=true`) and is killed with its whole process group at the timeout.
- **Why:** the checks execute code an agent wrote, inside the spine's OS user, which holds the GitHub token. Nothing secret may be in its environment.
- **Cost:** a project whose checks need a secret must fetch it itself; okala will not pass it through.

### 013 · Cost without a price list
- **Decision:** per-job cost = subagent tokens (from transcripts) × the session's own per-model rate (`costUSD` ÷ weighted tokens from `claude -p` JSON). Tokens are weighted by Anthropic's stable price ratios (output 5×, cache write 1.25× for 5 min or 2× for 1 h, cache read 0.1× input). Checked on the real spike output: the subagents' haiku cost is reproduced exactly. Without per-model data, the session total is spread over all known tokens.
- **Why:** prices change and new models appear; a hardcoded table would drift silently. The session already knows what it cost.
- **Limit:** an estimate. The phase 2 move to OpenTelemetry replaces it.

### 012 · Docs evolve with the code
- **Decision:** a PR that changes behaviour updates `CHANGELOG.md` and the affected docs. Tests in `test/docs/` fail when a config key, command or agent is undocumented; a CI job fails when `src/`, `templates/`, `INSTALL.md` or `labels.yml` change without a changelog entry (waivable with the `skip-changelog` label). `CLAUDE.md` gives the same rule to any agent working on okala, okala itself included.
- **Why:** the factory will increasingly change itself; docs drift silently unless something deterministic catches it.
- **Cost:** a little friction on every PR.

### 011 · TypeScript 6.0
- **Decision:** pin TypeScript 6.0.x.
- **Why:** `typescript-eslint` 8.74 supports TypeScript `<6.1`; TypeScript 7 (native port) is not supported by the linter yet.
- **Revisit:** when `typescript-eslint` supports 7.x.

### 010 · MIT license
- **Why:** maximal reuse, compatible with a future SaaS. Rules out copying GPLv3 code (zazencodes) into okala: ideas only.

### 009 · Sandbox repository
- **Decision:** end-to-end tests run on `okala-sandbox`, a repo with no CI and no deployment.
- **Why:** in a project where merging to `main` deploys to production and runs database migrations, auto-merge needs a release gate first.

### 008 · Orchestrator by phase
- **Decision:** phase 1 uses Claude Code with a `/okala` skill as orchestrator; phase 2 adds Hermes Agent as an alternative; scale uses a dedicated `okala serve` daemon. The spine is the invariant.
- **Why:** don't rebuild what Claude Code already does (loop, background subagents); keep in code only what must be deterministic and safe. Validated by the phase 0 spike.
- **Cost:** an LLM orchestrator costs tokens (≈ $0.46 API-equivalent for a trivial run, mostly context re-reads), hence `--model sonnet` and a short skill.

### 007 · Hybrid design
- **Decision:** adopt from zazencodes software-factory v2 (ideas, not code): intake rating risk and surfaces, routing by script, checks gate before review and before merge, approver APPROVE/ESCALATE, one output file with `## Summary`, cost per job, local dashboard, issue text as quoted data. Keep okala's own: no token for Claude, autonomous trigger.

### 006 · Auto-merge by default
- **Decision:** G3 merges automatically when the approver approves and every deterministic guard passes; `/hold`, `do-not-merge/hold` or `merge.mode: manual` give control back.
- **Guards:** protected paths, new or major dependencies, diff size, max rounds, budget.
- **Limit:** merging is not deploying; projects that deploy on merge need a release gate.

### 005 · SaaS licensing
- **Decision:** a multi-tenant SaaS never runs on customers' Claude subscriptions; it uses its own API keys behind an AI gateway.
- **Why:** Anthropic does not allow third-party products to offer claude.ai login or plan limits without prior approval. The user's own plan stays fine for personal use of Claude Code.

### 004 · Token boundary
- **Decision:** the GitHub token is readable only by the OS user `okala`; Claude runs as `okala-agent` and reaches the spine only through `sudo -u okala okala job …`.
- **Why:** on a free private repo there is no branch protection; the rule "only okala pushes `agent/*` and merges after the gates" must hold by construction. Verified by the spike.

### 003 · Local execution
- **Decision:** no GitHub-hosted or self-hosted Actions runner for the factory; it runs on the user's machine, triggered by a timer.
- **Why:** no Actions minutes, no VM, the token never leaves the machine.

### 002 · Gates as workflow stages
- **Decision:** each gate is a stage; blocking gates label the issue `needs-human` and wait for `/approve` or `/revise`.

### 001 · Prow conventions
- **Decision:** `kind/*`, `priority/*`, `do-not-merge/hold`, `/approve`, `/hold`, `/retry` instead of a home-made vocabulary.
