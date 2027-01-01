# The official okala image: Debian, Node.js, okala and its three accounts.
# No Claude Code: the entrypoint installs it at the first start (decision 058).
# The digest is the one of the index of all architectures.
FROM node:22-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e AS machine
# procps and tini: okala stops process trees, and something must collect them.
# curl: for the installer of Claude Code.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl git procps sudo tini \
 && rm -rf /var/lib/apt/lists/*

FROM machine AS build
WORKDIR /src
# Downloads first, so that a change in the sources keeps them. `install` also builds (`prepare`).
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
RUN corepack enable && pnpm fetch
COPY . .
RUN pnpm install --frozen-lockfile --prefer-offline

FROM build AS package
RUN mkdir /out && node scripts/package.mjs /out --docker

FROM machine AS okala
LABEL org.opencontainers.image.source="https://github.com/mikamboo/okala" \
      org.opencontainers.image.licenses="MIT" \
      org.opencontainers.image.description="okala, an agentic SDLC factory: from a GitHub issue to a merged pull request."
# The Claude Code the entrypoint installs; a person can set another one.
ENV OKALA_CLAUDE_VERSION=2.1.351
# Fixed ids: the homes are volumes, and must keep their owner in the next image.
RUN for user in okala:10001 okala-agent:10002 okala-checks:10003; do \
      useradd --uid "${user#*:}" --user-group --create-home --shell /bin/bash "${user%:*}" && chmod 700 "/home/${user%:*}" || exit 1; \
    done
COPY --from=package /out/ /tmp/out/
RUN mkdir /opt/okala && tar -xzf /tmp/out/okala-*.tgz -C /opt/okala --strip-components=1 --no-same-owner && rm -r /tmp/out
RUN mkdir -m 755 /etc/claude-code
COPY --chmod=644 docker/managed-settings.json /etc/claude-code/managed-settings.json
COPY docker/entrypoint.sh /usr/local/sbin/okala-entrypoint
HEALTHCHECK --interval=30s --start-period=600s --start-interval=2s CMD test -e /run/okala-ready
ENTRYPOINT ["/usr/bin/tini", "--", "bash", "/usr/local/sbin/okala-entrypoint"]
CMD ["sleep", "infinity"]
