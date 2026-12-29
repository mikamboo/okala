# GitHub token (`OKALA_GITHUB_TOKEN`)

`OKALA_GITHUB_TOKEN` is the factory's GitHub credential. Only the spine (`okala job …`) reads it, and it is the spine's only way to reach GitHub: the REST and GraphQL API calls *and* every git fetch and push. Claude and its agents never see it ([decision 004](decisions.md)).

Status: **available**. The spine reads the variable today. On an [installed okala](os-users.md), `sudo okala auth github` checks it and stores it for the OS user `okala`; the variable is for driving the spine by hand.

## What reads it

| Component | Use |
|---|---|
| `okala job …` (`src/cli/job.ts`) | Reads the variable once, refuses to start if it is missing or not a single word, and hands it to the two adapters below. |
| GitHub adapter (`src/github/octokit.ts`) | Issues, comments, labels, pull requests, the `okala/checks` commit status, CI state (commit statuses and GitHub Actions runs), the pinned squash merge. |
| git (`src/io/git.ts`) | `fetch` and `push` to `https://github.com/<owner>/<repo>.git`, authenticated with this token only. |

Nothing else gets it. Every git child process runs with `OKALA_GITHUB_TOKEN` removed from its environment, and the checks script runs with no token at all ([security model](security.md)).

## Permissions

Use a **fine-grained personal access token**, never a classic one, limited to **one repository** (*Repository access → Only select repositories*).

| Repository permission | Access | Why |
|---|---|---|
| Contents | Read and write | git fetch and push of `agent/*` branches; the squash merge |
| Issues | Read and write | read issues and comments, post comments, add, remove and create labels |
| Pull requests | Read and write | open draft PRs, mark them ready for review, merge |
| Commit statuses | Read and write | set `okala/checks`, read the combined status before merging |
| Actions | Read | read the GitHub Actions runs of the commit before merging (see below) |
| Metadata | Read | mandatory, granted automatically |

Grant nothing else. In particular:

- **Workflows**: not needed. okala refuses to merge changes to workflows on its own (protected paths), so it never needs to push them.
- **Checks**: fine-grained tokens don't offer it. The check-runs API serves GitHub App tokens only.
- **Actions: Read and write**, **Administration**, **Secrets**, account permissions: never.

Expiration: 7 days for a test, 90 days at most for a long-lived factory. Rotate before it expires.

If the repository belongs to an organization, an owner may have to approve the token before it works (*Settings → Personal access tokens → Pending requests*).

## Create it

1. Open [github.com/settings/personal-access-tokens/new](https://github.com/settings/personal-access-tokens/new).
2. Name it after the repository and the machine (`okala your-project wsl`), so you know what to revoke.
3. Pick the resource owner, *Only select repositories*, and the repository.
4. Set the permissions above and an expiration date, then generate it and copy it once.

## Set it

On your machine, for one terminal session, without leaving the token in your shell history:

```bash
read -rs OKALA_GITHUB_TOKEN && export OKALA_GITHUB_TOKEN   # paste the token, then Enter
okala job queue                                              # fails fast if the token is missing
```

Never pass it on the command line (`OKALA_GITHUB_TOKEN=ghp_… okala …` lands in your history), never put it in the repository, in `.okala/`, in a remote URL or in `.git/config`.

For real runs, the token belongs to the OS user `okala` only. After [`okala install`](os-users.md):

```bash
sudo okala auth github                       # hidden prompt; --repo <owner>/<repo> if several are registered
```

It accepts fine-grained tokens only, checks that GitHub knows the token and that it can read everything in the table above, then writes `~okala/.config/okala/tokens/<owner>__<repo>` with mode `600`. A refused token is never written. Run it again to rotate. **Write access cannot be checked without writing**: if you granted *Read* only, the first push says so.

**Not a GitHub Actions secret.** okala runs on your machine, not in Actions ([decision 003](decisions.md)); no workflow reads this token. Don't add it to the repository's secrets: it would only widen who can use it.

## How git uses it

The spine never relies on the git credentials of the OS user it runs as (ssh keys, `gh auth`, a keychain, a credential store). For every fetch and push it:

- targets the canonical `https://github.com/<owner>/<repo>.git`, whatever URL `origin` has (ssh, or credentials embedded in the URL), so no ssh key is ever used;
- clears every credential helper from the system, global and repository config (`-c credential.helper=`), then adds its own, which answers with `x-access-token` and the token read from the child's environment; the token is never on a command line, in a URL or in a file;
- disables repository hooks (`core.hooksPath=/dev/null`) while the token is in the environment;
- turns off interactive prompts (`GIT_TERMINAL_PROMPT=0`), so a refused token is an error, not a password prompt.

The result: a push or fetch can only do what the fine-grained token allows, on the one repository it is scoped to.

## How okala reads CI

Before merging, the spine needs every CI result on the commit it will merge. It reads two sources:

- **commit statuses** (`Commit statuses: Read`), which include `okala/checks` and older CI integrations;
- **check runs**, through the check-runs API. GitHub serves that API to GitHub App tokens only, so a fine-grained token gets `403`. The spine then reads the commit's **GitHub Actions workflow runs** instead (`Actions: Read`).

Limit: on that path, check runs posted by third-party GitHub Apps (not Actions, not commit statuses) are invisible to okala. If you rely on one, make it a required check in branch protection, so GitHub itself refuses the merge while it is red. The GitHub App planned for phase 2 reads every check run.

If the token can read neither, `okala job merge` stops with an error naming the missing permission instead of merging blind.

## Security caveats

- **The token acts as you.** Comments, PRs and merges appear under your account. "Only okala merges, after the gates" holds by design, not by GitHub identity. A GitHub App (`okala[bot]`, short-lived tokens, its own identity) replaces the token in phase 2.
- **Scope limits the damage, not the risk.** Anyone who reads the token can write to that repository until it expires. Keep the expiration short and the repository list to one.
- **If it leaks**, revoke it at once (*Settings → Developer settings → Fine-grained tokens → Delete*), then create a new one. Check the repository's recent pushes, merges and labels.
- **Branch protection** on the base branch, where your plan allows it, is the backstop: require the `okala/checks` status and forbid force pushes.

## Troubleshooting

| Message | Cause |
|---|---|
| `OKALA_GITHUB_TOKEN is not set` | The variable is missing or empty in this shell. |
| `OKALA_GITHUB_TOKEN is malformed` | It contains a space or a line break: paste it again. |
| `git push … failed: … 403` or `Write access to repository not granted` | Contents is not *Read and write*, the token targets another repository, or an organization has not approved it. |
| `Resource not accessible by personal access token` | A permission in the table above is missing. |
| `the token can read neither check runs nor workflow runs` | `Actions: Read` is missing. |
| `the token cannot read: …` (`okala auth github`) | The named permissions are missing. Add them in GitHub's token settings, then run it again. |
| `this is not a fine-grained personal access token` | You pasted a classic token (`ghp_…`). |
| `Bad credentials`, or `GitHub does not accept this token` | The token expired or was revoked. |
