#!/usr/bin/env bash
# Fails when a pull request changes behaviour without a CHANGELOG.md entry.
# Usage: scripts/check-changelog.sh <base-ref>
set -euo pipefail

base="${1:?usage: check-changelog.sh <base-ref>}"
changed="$(git diff --name-only "$base"...HEAD)"

if ! grep -Eq '^(src/|agents/|templates/|INSTALL\.md$|labels\.yml$)' <<<"$changed"; then
  echo "No behaviour change detected; changelog not required."
  exit 0
fi
if grep -qx 'CHANGELOG.md' <<<"$changed"; then
  echo "CHANGELOG.md updated."
  exit 0
fi
echo "This PR changes src/, agents/, templates/, INSTALL.md or labels.yml but not CHANGELOG.md." >&2
echo "Add a line under '## [Unreleased]', or label the PR 'skip-changelog' for internal-only changes." >&2
exit 1
