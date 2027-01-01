# Release okala

For the maintainer. Merging the release pull request publishes the version on GitHub, and its [Docker image](#the-docker-image) on ghcr.io. You then approve it on npm.

## Choose the number

okala is before 1.0.0:

- **a fix** (`0.1.1`): users have nothing to do, and can always go back;
- **a minor version** (`0.2.0`): anything else, above all when users must change something or when the format of the jobs changes.

A number is never used twice, even in another repository that takes the name okala.

## Remove a config key

okala refuses a key it does not know, so removing one stops the projects that still use it. Do it over two minor versions:

1. **Announce it:** the key still works, okala warns when a config uses it, and the notes say what replaces it. The first removal has to add that warning: it does not exist yet.
2. **Remove it** in the next minor version, and say so under `### What to do`.

The same goes for a value of a key, unless okala already refused to run with it.

## Prepare it

1. For a minor version, add `test/compat/<version>/`: copy the folder of the previous version, then bring its config and its jobs to what the new version writes. Remove the folders older than the previous minor version, with the code that read them.
2. On a branch:

   ```bash
   corepack pnpm release:prepare 0.2.0
   ```

   It changes `package.json` and turns **Unreleased** into the section of the version in `CHANGELOG.md`.
3. Edit that section for people who use okala: merge the lines that tell one story, and drop what they cannot see. If they must do something, start with `### What to do`. If the format of the jobs changed, say there that going back is only safe before the first run.
4. Open a pull request named `Release 0.2.0`, and read the section once more: it becomes the notes of the release.

## Merge it

On `main`, CI runs every check again, then creates the tag, the [GitHub release](https://github.com/mikamboo/okala/releases), a built archive `okala-0.2.0.tgz` (with its dependencies, so that `npx ./okala-0.2.0.tgz install` works) and its `SHA256SUMS`.

| What happens | What to do |
|---|---|
| A check fails on `main` | Nothing was published. If the failure was a passing one, run the failed jobs again on GitHub. Otherwise fix it; if the fix adds a line to the changelog, prepare the next number. |
| `v… is not published, and main already holds later changes` | Prepare the next version: its section can say that the previous number was never published. |
| A published version is broken | Never move or delete its tag. Release a fix, and say in the notes of the broken version which one replaces it. |

## Approve it on npm

Once the GitHub release is out, the job **Stage on npm** sends the package to npm. Nobody can install it yet: it waits for a person with two-factor authentication (decision 046). Do not leave it waiting: the docs site already shows this version as the latest (decision 047).

1. On [npmjs.com](https://www.npmjs.com/package/okala), open **Staged Packages** and look at the version. Or, in a terminal, with npm 11.15.0 or later:

   ```bash
   npm stage list okala
   npm stage download <stage-id>       # to read what will be published
   npm stage approve <stage-id>
   ```
2. Check it: `npm view okala version`, then `npx okala@latest --version` from another folder.

Approve only a version you released yourself. If one waits that you did not release, reject it and look for what sent it. A version published on npm can never be used again, even once removed.

### Set it up, once

On npmjs.com, in the settings of the package, under **Trusted publishing**, add GitHub Actions: `mikamboo`, `okala`, workflow `ci.yml`, no environment. Allow `npm stage publish` only, not `npm publish`. No token is stored anywhere.

**Do it just before a release:** a new configuration expires if nothing is published with it within 2 days. npm does not check it when you save it, so a mistake only shows in the job.

### When the job fails

The GitHub release is out already, and stays valid. Fix the configuration on npmjs.com, then run the failed job again on GitHub: it sends the same file. If that is not possible, publish by hand from the clean tag:

```bash
git switch --detach v0.2.0 && git status --short    # must print nothing
corepack pnpm install --frozen-lockfile && corepack pnpm build
node scripts/package.mjs /tmp --npm                 # --npm: this okala then upgrades from npm
npm publish /tmp/okala-0.2.0.tgz
```

Never publish the archive of the GitHub release: it lacks the mark of `--npm`, so `okala upgrade` would stop there. `"private": true` in `package.json` stops an accidental `npm publish` from the repository; the package does not carry it.

## The Docker image

Once the GitHub release is out, CI publishes `ghcr.io/mikamboo/okala`, with no approval to give: merging the release pull request was it.

1. **Publish the image**, once for `amd64` and once for `arm64`, each on a machine of that architecture: builds the image, tests it with `test/container/run.sh`, and pushes the one it tested as `0.4.0-amd64` or `0.4.0-arm64`.
2. **Tag the image:** makes `0.4.0` from the two, then points `latest` at it. A version tag that exists is left as it is.

Check it: `docker buildx imagetools inspect ghcr.io/mikamboo/okala:0.4.0` shows `linux/amd64` and `linux/arm64`.

### When a job of the image fails

The GitHub release and the npm package do not depend on it. Run the failed jobs again on GitHub. Do it before the next version is out: run later, they would move `latest` back to the older one. If the failure is not a passing one, fix it and release the next number.

### Make the package public, once

After the first publication only. On GitHub, in the settings of the package `okala`, change its visibility to public. Then check that it is, without being logged in:

```bash
docker logout ghcr.io && docker pull ghcr.io/mikamboo/okala:latest
```

### Take a newer Claude Code

The image fixes its version: `ENV OKALA_CLAUDE_VERSION` in `docker/Dockerfile`. Take a version at least 14 days old (`npm view @anthropic-ai/claude-code time` gives the dates), then run `test/container/run.sh`, which needs Docker. It ships with the next release: add its line to the changelog.
