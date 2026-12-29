#!/usr/bin/env bash
# `okala upgrade` from one release tag to the next, as a developer with sudo.
# Started by run.sh, on a disposable machine only. The remote is a local
# repository; the builds are real, so this needs the npm registry.
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
lib=/usr/local/lib/okala
dev=okala-test-dev
die() { echo "$1" >&2; exit 1; }
[[ ${OKALA_DISPOSABLE:-} == 1 && $EUID -eq 0 ]] || die "start it through run.sh"
if id -u "$dev" >/dev/null 2>&1; then die "user $dev already exists: not a disposable machine"; fi

useradd --create-home --shell /bin/bash "$dev"
echo "$dev ALL=(ALL) NOPASSWD: ALL" > /etc/sudoers.d/okala-test-dev
chmod 0440 /etc/sudoers.d/okala-test-dev
as_dev() { sudo -u "$dev" -H env "PATH=$PATH" CI=1 "$@"; }
version() { okala --version | cut -d' ' -f1; }

# Three releases of this very code: a first one, a good one, and one that does not build.
work="$(mktemp -d)"
git -c safe.directory='*' -C "$root" archive HEAD | tar -x -C "$work"
in_work() { git -C "$work" -c user.name=t -c user.email=t@t "$@"; }
release() {
  sed -i "s/^  \"version\": .*/  \"version\": \"$1\",/" "$work/package.json"
  sed -i "0,/^## \[Unreleased\]/s//## [Unreleased]\n\n## [$1] - 2026-12-27\n\n- News of $1./" "$work/CHANGELOG.md"
  in_work add -A
  in_work commit -qm "$1"
  in_work tag "v$1"
}
in_work init -q -b main
release 90.1.0
release 90.2.0
echo 'export const broken: number = "text";' > "$work/src/broken.ts"
release 90.3.0
git clone -q --bare "$work" /srv/okala-releases.git
chown -R "$dev" /srv/okala-releases.git
as_dev git -C /srv/okala-releases.git tag -d v90.3.0 >/dev/null

clone="/home/$dev/okala"
cd /
as_dev git clone -q /srv/okala-releases.git "$clone"
as_dev git -C "$clone" switch -q --detach v90.1.0
as_dev bash -c "cd '$clone' && corepack pnpm install --frozen-lockfile && corepack pnpm build" >/tmp/okala-build.out 2>&1 || die "$(tail -n 30 /tmp/okala-build.out)"
as_dev sudo node "$clone/dist/cli/index.js" install
[[ "$(version)" == 90.1.0 ]] || die "installed $(okala --version)"

if okala upgrade 2>/tmp/okala-up.err; then die "upgrade ran as root"; fi
grep -qF 'without sudo' /tmp/okala-up.err
as_dev okala upgrade --check | grep -qF 'okala 90.2.0 is available' || die "--check does not see the new release"
okala doctor --no-checks > /tmp/okala-doctor.out || true
grep -qF '! okala release: 90.2.0 is available' /tmp/okala-doctor.out || die "$(cat /tmp/okala-doctor.out)"

echo n | as_dev okala upgrade > /tmp/okala-up.out
[[ "$(version)" == 90.1.0 ]] || die "upgraded without a yes"
# No real GitHub token here, so doctor finds a problem: exit 1, with the version in place.
code=0; echo y | as_dev okala upgrade > /tmp/okala-up.out 2>&1 || code=$?
[[ $code == 1 && "$(version)" == 90.2.0 ]] || die "exit $code, $(okala --version): $(tail -n 40 /tmp/okala-up.out)"
grep -qF 'News of 90.2.0' /tmp/okala-up.out
if grep -qF 'News of 90.1.0' /tmp/okala-up.out; then die "it shows the notes of the installed version"; fi
[[ -z "$(find "$lib" \( ! -user root -o -perm /022 \) -print -quit)" ]] || die "the new version can be changed by others"
[[ "$(as_dev okala upgrade)" == *'the latest version'* ]]
echo "ok - upgrade: from one tag to the next, with a yes, built by the developer and owned by root"

as_dev git -C /srv/okala-releases.git tag v90.3.0 main
code=0; echo y | as_dev okala upgrade > /tmp/okala-up.out 2>&1 || code=$?
[[ $code == 2 && "$(version)" == 90.2.0 ]] || die "exit $code, $(okala --version): $(tail -n 40 /tmp/okala-up.out)"
[[ "$(as_dev git -C "$clone" describe --tags)" == v90.2.0 ]] || die "the clone was left on the broken version"
as_dev node "$clone/dist/cli/index.js" --version | grep -q '^90\.2\.0' || die "the clone was not built again"
echo "ok - upgrade: a version that does not build changes nothing"
