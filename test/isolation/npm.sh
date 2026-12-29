#!/usr/bin/env bash
# okala without a clone: from a package with npx, then `okala upgrade` from an
# npm registry. Started by run.sh, on a disposable machine only, over whatever
# okala is there. The registry is a local one: nothing comes from the network.
set -euo pipefail

root="$(cd "$(dirname "$0")/../.." && pwd)"
lib=/usr/local/lib/okala
dev=okala-test-dev
port=48731
die() { echo "$1" >&2; exit 1; }
[[ ${OKALA_DISPOSABLE:-} == 1 && $EUID -eq 0 ]] || die "start it through run.sh"

id -u "$dev" >/dev/null 2>&1 || useradd --create-home --shell /bin/bash "$dev"
echo "$dev ALL=(ALL) NOPASSWD: ALL" > /etc/sudoers.d/okala-test-dev
chmod 0440 /etc/sudoers.d/okala-test-dev
as_dev() { sudo -u "$dev" -H env "PATH=$PATH" CI=1 "$@"; }
version() { okala --version | cut -d' ' -f1; }

# Three versions of this very build. The first is a plain file, the others are made for npm.
work="$(mktemp -d)"
home="/home/$dev/packages"
mkdir "$work/okala" "$work/registry"
as_dev mkdir -p "$home"
tar -C "$root" --exclude=./.git -cf - . | tar -C "$work/okala" -xf -
pack() {
  sed -i "s/^  \"version\": .*/  \"version\": \"$1\",/" "$work/okala/package.json"
  sed -i "0,/^## \[Unreleased\]/s//## [Unreleased]\n\n## [$1] - 2026-12-28\n\n- News of $1./" "$work/okala/CHANGELOG.md"
  node "$work/okala/scripts/package.mjs" "$2" "${@:3}" >/dev/null
}
pack 91.0.0 "$home"
pack 91.1.0 "$home" --npm
pack 91.2.0 "$work/registry" --npm
chmod -R go+rX "$home"

cd "$home"
as_dev npx --yes ./okala-91.0.0.tgz install --repo o/r > /tmp/okala-npx.out 2>&1 || die "$(cat /tmp/okala-npx.out)"
[[ "$(version)" == 91.0.0 ]] || die "installed $(okala --version)"
[[ ! -e /etc/okala/source ]] || die "it recorded the package as a clone"
[[ -z "$(find "$lib" \( ! -user root -o -perm /022 \) -print -quit)" ]] || die "others can change what came from the package"
if as_dev okala upgrade 2>/tmp/okala-up.err; then die "an okala from a file went to npm"; fi
grep -qF 'was installed from a file' /tmp/okala-up.err || die "$(cat /tmp/okala-up.err)"
# In front of a person it guides. Without a token it stops to ask for one: Ctrl-C there must end it cleanly.
# session.sh left o/job registered beside o/r. The guide takes every project in turn: one question, then it stops.
tokens=(/home/okala/.config/okala/tokens/o__{r,job})
asked='GitHub token for o/(r|job) \(hidden\)'
rm -f "${tokens[@]}"
: > /tmp/okala-guide.out
code=0
{
  for _ in $(seq 600); do grep -qE "$asked" /tmp/okala-guide.out && break; sleep 0.1; done
  sleep 1; printf '\003'; sleep 5
} | timeout 120 sudo -u "$dev" -H env "PATH=$PATH" CI=1 script -qefc "okala install" /dev/null > /tmp/okala-guide.out || code=$?
guide="$(cat /tmp/okala-guide.out)"
[[ $(grep -oE "$asked" /tmp/okala-guide.out | wc -l) == 1 ]] || die "the guide did not ask for a token exactly once: $guide"
[[ $code == 1 ]] || die "the guide ended with $code: $guide"
[[ $guide == *'1/5 Machine'*'2/5 GitHub'*'okala install'*' again to go on'* ]] || die "the guide did not stop at the token: $guide"
[[ $guide != *'GitHub repository (owner/repo)'* && $guide != *'3/5'* ]] || die "the guide asked too much: $guide"
for token in "${tokens[@]}"; do [[ ! -e $token ]] || die "the guide left $token behind"; done
echo "ok - package: okala install guides a person, and stops when they do"

as_dev npx --yes ./okala-91.1.0.tgz install > /tmp/okala-npx.out 2>&1 || die "$(cat /tmp/okala-npx.out)"
[[ "$(version)" == 91.1.0 ]] || die "installed $(okala --version)"
echo "ok - package: npx installs it for a person without a clone, owned by root"

node "$root/test/isolation/registry.mjs" "$work/registry" "$port" > /tmp/okala-registry.out &
registry=$!
trap 'kill "$registry"' EXIT
for _ in $(seq 50); do grep -q ready /tmp/okala-registry.out && break; sleep 0.1; done
# The registry of the person counts; the one of the project they stand in does not.
echo "registry=http://127.0.0.1:$port/" | as_dev tee "/home/$dev/.npmrc" >/dev/null
echo '{}' > "$home/package.json"
echo 'registry=http://127.0.0.1:1/' > "$home/.npmrc"
as_dev okala upgrade --check | grep -qF 'okala 91.2.0 is available' || die "--check does not see the new version"
echo n | as_dev okala upgrade > /tmp/okala-up.out
[[ "$(version)" == 91.1.0 ]] || die "upgraded without a yes"
# No real GitHub token here, so doctor finds a problem: exit 1, with the version in place.
code=0; echo y | as_dev okala upgrade > /tmp/okala-up.out 2>&1 || code=$?
[[ $code == 1 && "$(version)" == 91.2.0 ]] || die "exit $code, $(okala --version): $(tail -n 40 /tmp/okala-up.out)"
grep -qF 'News of 91.2.0' /tmp/okala-up.out
[[ "$(as_dev okala upgrade)" == *'the latest version'* ]]
[[ -z "$(find /tmp -maxdepth 1 -name 'okala-npm-*' -print -quit)" ]] || die "it left its folder behind"
echo "ok - package: okala upgrade takes the next version from npm, with a yes"
