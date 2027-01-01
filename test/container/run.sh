#!/usr/bin/env bash
# The official image, without any token: builds it from a clean clone, starts it
# with docker/compose.yaml and checks it. Needs Docker, git, and port 48080 free.
#   bash test/container/run.sh
#   OKALA_VERSION=0.4.0 bash test/container/run.sh   the tag the image gets
# Removes the containers and volumes of the Compose project okala-test, and what
# it built or started under that name. The image under test stays.
set -euo pipefail
cd "$(dirname "$0")/../.."

export OKALA_VERSION="${OKALA_VERSION:-test}"
export OKALA_REPO=okala-test/project
image="ghcr.io/mikamboo/okala:$OKALA_VERSION"
port=48080 # the one docker/compose.yaml publishes

if (exec 3<>"/dev/tcp/127.0.0.1/$port") 2>/dev/null; then
  echo "Port $port is taken: stop what listens there (an okala container, okala watch --web), then run this again." >&2
  exit 1
fi

failed=0
ok() { echo "ok   - $1"; }
no() { echo "FAIL - $1"; failed=1; }
check() { local name="$1"; shift; if "$@" >"$context/out" 2>&1; then ok "$name"; else no "$name"; tail -n 10 "$context/out"; fi; }
has() { grep -qF -- "$1" <<<"$2"; }

# --env-file: a .env of the person, next to compose.yaml, has no say here.
compose() { docker compose --env-file /dev/null --project-name okala-test --file docker/compose.yaml "$@"; }
in_box() { compose exec -T okala "$@"; }
as_agent() { in_box sudo -H -u okala-agent "$@"; }

context="$(mktemp -d)"
clean() {
  docker rm --force okala-test-offline okala-test-version okala-test-tools >/dev/null 2>&1 || true
  compose down --volumes --remove-orphans >/dev/null 2>&1 || true
  docker rmi okala-test-tools >/dev/null 2>&1 || true
  rm -rf "$context"
}
trap clean EXIT
clean
context="$(mktemp -d)"

# A clean clone: no node_modules, no .env, and the commit the build records.
git clone -q --no-hardlinks . "$context/okala"
docker build --tag "$image" --file "$context/okala/docker/Dockerfile" "$context/okala"

found="$(docker run --rm --entrypoint find "$image" /usr/local /opt /home -name claude)" || found="find failed"
[[ -z $found ]] && ok "image: holds no Claude Code" || no "image: holds $found"

if ! compose up --detach --wait --wait-timeout 600; then
  no "up: the container did not become ready"
  compose logs --no-color | tail -n 30
  exit 1
fi
ok "up: the container is ready"

report="$(in_box okala doctor --machine || true)"
for line in 'user okala' 'user okala-agent' 'user okala-checks' 'okala in /usr/local/lib/okala' 'sudo rules' 'secrets, seen by okala-agent' \
  'secrets, seen by okala-checks' 'sudo for okala-agent' 'sudo for okala-checks' 'spine, called by okala-agent' 'tools of okala-checks' 'Claude Code'; do
  if has "✓ $line:" "$report"; then ok "doctor: $line"; else no "doctor: $line"; grep -F "$line" <<<"$report" || true; fi
done

claude=/home/okala-agent/.local/bin/claude
wanted="$(in_box printenv OKALA_CLAUDE_VERSION || true)"
said="$(as_agent "$claude" --version || true)"
[[ -n $wanted && ${said%% *} == "$wanted" ]] && ok "Claude Code: at $wanted" || no "Claude Code: wanted '$wanted', found '$said'"
owners="$(in_box bash -c 'stat -c %U "$1" "$(readlink -f "$1")"' -- "$claude" | sort -u || true)"
[[ $owners == okala-agent ]] && ok "Claude Code: belongs to okala-agent" || no "Claude Code: belongs to '$owners'"
said="$(as_agent timeout 60 "$claude" doctor </dev/null 2>&1 || true)"
has DISABLE_AUTOUPDATER "$said" && ok "Claude Code: updates are disabled by DISABLE_AUTOUPDATER" || { no "Claude Code: claude doctor does not name DISABLE_AUTOUPDATER"; echo "$said" | tail -n 30; }

if said="$(in_box okala upgrade 2>&1)"; then no "upgrade: did not fail"
elif has 'docker compose pull' "$said"; then ok "upgrade: refuses, and says docker compose pull"
else no "upgrade: $said"; fi

# The page of `okala watch --web`, asked from the host without the secret part of
# its link: 404 is an answer. Without curl or Node.js, so that Docker is enough.
compose exec -d okala okala watch --web --port "$port" --host 0.0.0.0
answer() {
  exec 3<>"/dev/tcp/127.0.0.1/$port" || return 1
  printf 'GET / HTTP/1.1\r\nHost: 127.0.0.1:%s\r\nConnection: close\r\n\r\n' "$port" >&3
  timeout 4 head -n 1 <&3
}
said=""
for _ in $(seq 20); do said="$(answer 2>/dev/null || true)"; has ' 404 ' "$said" && break; sleep 0.5; done
has ' 404 ' "$said" && ok "page: answers 404 on the host" || no "page: on the host, '$said'"

# What a restart and a new container must find again.
in_box bash -c 'echo sk-ant-oat01-FAKE | okala auth claude' >/dev/null || no "auth claude: the fake token was not saved"
in_box sudo -u okala -H bash -c 'umask 077; mkdir -p ~/.okala/kept; echo job > ~/.okala/kept/job.json' || no "job: the fake job was not written"
# A second repository: OKALA_REPO alone would bring back the first one.
in_box okala install --repo okala-test/second >/dev/null || no "install: a second repository was not added"
repos="$(in_box cat /etc/okala/repos.json || true)"
downloads() { compose logs --no-color okala | grep -c 'downloading it from Anthropic' || true; }

kept() { # when, downloads expected in the logs of this container
  [[ -n $repos && "$(in_box cat /etc/okala/repos.json || true)" == "$repos" ]] && ok "$1: same repositories" || no "$1: the repositories changed"
  check "$1: the fake job is kept, and still okala's" in_box sudo -u okala cat /home/okala/.okala/kept/job.json
  local token; token="$(in_box stat -c '%U %a' /home/okala-agent/.config/okala/claude-token || true)"
  [[ $token == "okala-agent 600" ]] && ok "$1: the fake token is kept, and still private" || no "$1: the token is '$token'"
  [[ "$(downloads)" == "$2" ]] && ok "$1: Claude Code was not downloaded again" || no "$1: $(downloads) downloads in the logs, expected $2"
}

[[ "$(downloads)" == 1 ]] && ok "first start: one download of Claude Code" || no "first start: $(downloads) downloads in the logs"
compose restart >/dev/null 2>&1 || no "restart: failed"
check "restart: ready again" compose up --detach --wait --wait-timeout 600
kept restart 1
check "new container: ready" compose up --detach --force-recreate --wait --wait-timeout 600
kept "new container" 0

ready() { # container name
  for _ in $(seq 240); do docker exec "$1" test -e /run/okala-ready 2>/dev/null && return; sleep 0.5; done
  docker logs "$1" 2>&1 | tail -n 20
  return 1
}

docker run --detach --name okala-test-offline --network none --env "OKALA_REPO=$OKALA_REPO" "$image" >/dev/null
check "no network, no volume: ready" ready okala-test-offline
said="$(docker logs okala-test-offline 2>&1)"
has 'was not installed' "$said" && ok "no network: says Claude Code was not installed" || no "no network: the logs do not say it"

# A word such as stable never matches what claude --version prints.
docker run --detach --name okala-test-version --network none --env "OKALA_REPO=$OKALA_REPO" --env OKALA_CLAUDE_VERSION=stable "$image" >/dev/null
check "version 'stable': ready" ready okala-test-version
said="$(docker logs okala-test-version 2>&1)"
has 'must be a version number' "$said" && ! has 'downloading it from' "$said" && ok "version 'stable': refused, nothing downloaded" || no "version 'stable': not refused"

# A project's own tools: one script, which the checks must be able to run.
mkdir "$context/tools"
printf '#!/bin/sh\necho "a tool of the project"\n' > "$context/tools/okala-test-tool"
chmod 755 "$context/tools/okala-test-tool"
printf 'FROM %s\nCOPY okala-test-tool /usr/local/bin/\n' "$image" > "$context/tools/Dockerfile"
check "extended image: builds" docker build --tag okala-test-tools "$context/tools"
docker run --detach --name okala-test-tools --network none --env "OKALA_REPO=$OKALA_REPO" okala-test-tools >/dev/null || true
check "extended image: starts" ready okala-test-tools
check "extended image: okala-checks runs the tool" docker exec okala-test-tools sudo -H -u okala-checks okala-test-tool

git init -q "$context/project"
git -C "$context/project" remote add origin https://github.com/okala-test/project.git
check "init: works from the image, as the calling user" docker run --rm --user "$(id -u):$(id -g)" --volume "$context/project:/project" --workdir /project \
  --entrypoint node "$image" /opt/okala/dist/cli/index.js init
[[ -O $context/project/.okala/config.yml ]] && ok "init: the files are the caller's" || no "init: no .okala/config.yml of the caller"

exit "$failed"
