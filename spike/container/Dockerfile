# Phase 2, lot 1: a trial, not the official image (that is lot 2).
#   target "attacks": test/isolation/run.sh, on a machine without okala
#   target "okala":   the whole of okala, with its three OS users
FROM node:22-bookworm-slim AS machine
# procps and tini: okala stops process trees, and something must collect them.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates git procps sudo tini \
 && rm -rf /var/lib/apt/lists/*

FROM machine AS build
WORKDIR /src
# Downloads first, so that a change in the sources keeps them. `install` also builds (`prepare`).
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN corepack enable && pnpm fetch
COPY . .
RUN pnpm install --frozen-lockfile --prefer-offline

FROM build AS attacks
RUN apt-get update && apt-get install -y --no-install-recommends bsdutils curl
ENV OKALA_DISPOSABLE=1
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["bash", "test/isolation/run.sh"]

FROM build AS package
RUN mkdir /out && node scripts/package.mjs /out

FROM machine AS okala
# okala finds Claude Code in /usr/local/bin; pinned, and older than 14 days.
RUN npm install --global --no-fund --no-audit @anthropic-ai/claude-code@2.1.351 && claude --version
# Fixed ids: the homes are volumes, and must keep their owner in the next image.
RUN for user in okala:10001 okala-agent:10002 okala-checks:10003; do \
      useradd --uid "${user#*:}" --user-group --create-home --shell /bin/bash "${user%:*}" && chmod 700 "/home/${user%:*}" || exit 1; \
    done
COPY --from=package /out/ /tmp/out/
RUN mkdir /opt/okala && tar -xzf /tmp/out/okala-*.tgz -C /opt/okala --strip-components=1 --no-same-owner && rm -r /tmp/out
COPY spike/container/entrypoint.sh /usr/local/sbin/okala-entrypoint
ENTRYPOINT ["/usr/bin/tini", "--", "bash", "/usr/local/sbin/okala-entrypoint"]
CMD ["sleep", "infinity"]
