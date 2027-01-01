#!/usr/bin/env bash
# `okala install` is made to run again: it puts back what the container lost,
# and keeps what the volumes hold. OKALA_REPO is only needed the first time.
set -euo pipefail
node /opt/okala/dist/cli/index.js install ${OKALA_REPO:+--repo "$OKALA_REPO"}
touch /run/okala-ready
exec "$@"
