# Release okala

For the maintainer. Merging the release pull request publishes the version: there is nothing to run afterwards.

## Choose the number

okala is before 1.0.0:

- **a fix** (`0.1.1`): users have nothing to do, and can always go back;
- **a minor version** (`0.2.0`): anything else, above all when users must change something or when the format of the jobs changes.

A number is never used twice, even in another repository that takes the name okala.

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

## Publish on npm

Not before the repository is public. Until then, `"private": true` in `package.json` stops an accidental `npm publish`; the package below does not carry it.

Publish by hand, from an npm account with two-factor authentication, on the clean tag of the release:

```bash
git switch --detach v0.2.0 && git status --short    # must print nothing
corepack pnpm install --frozen-lockfile && corepack pnpm build
node scripts/package.mjs /tmp --npm                 # --npm: this okala then upgrades from npm
npm publish /tmp/okala-0.2.0.tgz
```

Never publish the archive of the GitHub release: it lacks the mark of `--npm`, so `okala upgrade` would stop there. After the first version, CI can prepare the next ones with [trusted publishing](https://docs.npmjs.com/trusted-publishers), which needs a package that exists.
