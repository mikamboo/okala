#!/usr/bin/env bash
# Prints the version this commit must publish, or nothing. Run in a clone, on main.
# A version is published once: when it has a section in CHANGELOG.md and no tag yet.
set -euo pipefail

version="$(node -p 'require("./package.json").version')"
if ! grep -qF "## [$version] - " CHANGELOG.md; then
  echo "$version has no section in CHANGELOG.md: nothing to publish." >&2
  exit 0
fi

status=0
git ls-remote --exit-code --tags origin "refs/tags/v$version" >/dev/null || status=$?
case "$status" in
  0) echo "v$version is published already." >&2; exit 0 ;;
  2) ;; # no such tag
  *) echo "cannot read the tags of origin (git exit $status)" >&2; exit 1 ;;
esac

# main moved on before v$version came out: its tag would hold changes its notes do not name.
if awk '/^## \[/ { open = ($0 ~ /^## \[Unreleased\]/) } open && /^[-*] / { found = 1 } END { exit !found }' CHANGELOG.md; then
  echo "::warning::v$version is not published, and main already holds later changes. Prepare the next version instead (RELEASING.md)." >&2
  exit 0
fi
echo "$version"
