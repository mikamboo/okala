#!/usr/bin/env bash
# The whole of okala in one container, without any token: what works, what does not.
#   bash spike/container/trial.sh            with wslc when it is there, else docker
#   ENGINE=docker bash spike/container/trial.sh
#   bash spike/container/trial.sh attacks    test/isolation/run.sh in a container (minutes)
# Removes the containers and volumes it created, named okala-trial-*.
set -euo pipefail
cd "$(dirname "$0")/../.."

wslc="/mnt/c/Program Files/WSL/wslc.exe"
engine="${ENGINE:-$([[ -x $wslc ]] && echo wslc || echo docker)}"
# From the Windows programs: line ends, and the console's own characters.
# A limit on each call: a Windows program does not stop with this script.
box() {
  local limit=60; [[ $1 == build || $1 == run ]] && limit=600
  if [[ $engine == wslc ]]; then timeout -k 5 "$limit" "$wslc" "$@" 2>&1 | tr -d '\0\r'; else timeout -k 5 "$limit" docker "$@" 2>&1; fi
}
# Not `exec -d`: wslc 3.0.5 waits for the end of the command.
behind() { box exec "$1" bash -c 'setsid "$@" >/tmp/behind.out 2>&1 </dev/null &' -- "${@:2}" >/dev/null; }
failed=0
ok() { echo "ok   - $1"; }
no() { echo "FAIL - $1"; failed=1; }
check() { local name="$1"; shift; if "$@" >"$context/out" 2>&1; then ok "$name"; else no "$name"; tail -n 5 "$context/out"; fi; }
has() { grep -qF -- "$1" <<<"$2"; }

context="$(mktemp -d)"
clean() {
  rm -rf "$context"
  box rm -f okala-trial-a okala-trial-b >/dev/null || true
  box volume rm okala-trial-spine okala-trial-agent okala-trial-etc >/dev/null || true
}
trap clean EXIT

build() {
  # A clean clone: no node_modules, no .env, and the commit the build records.
  git clone -q --no-hardlinks . "$context/okala"
  local path="$context/okala"
  [[ $engine == wslc ]] && path="$(wslpath -w "$path")"
  local file="$path/spike/container/Dockerfile"
  [[ $engine == wslc ]] && file="$path\\spike\\container\\Dockerfile"
  box build --target "$1" -t "okala-trial:$1" -f "$file" "$path" > "$context/build.log" || { tail -n 30 "$context/build.log"; exit 1; }
}

if [[ ${1:-} == attacks ]]; then
  build attacks
  box run --rm --name okala-trial-attacks okala-trial:attacks
  exit
fi

port="${PORT:-48080}"
repo="${OKALA_REPO:-mikamboo/okala-sandbox}"
started=$SECONDS
build okala
echo "$engine: image built in $((SECONDS - started)) s"

start() { # name, more options
  local name="$1"; shift
  box run -d --name "$name" -v okala-trial-spine:/home/okala -v okala-trial-agent:/home/okala-agent -v okala-trial-etc:/etc/okala "$@" okala-trial:okala >/dev/null
  for _ in $(seq 60); do box exec "$name" test -e /run/okala-ready >/dev/null && return; sleep 0.5; done
  box logs "$name"; return 1
}
in_a() { box exec okala-trial-a "$@"; }

started=$SECONDS
start okala-trial-a -e "OKALA_REPO=$repo" -p "127.0.0.1:$port:$port"
echo "container ready in $((SECONDS - started)) s"

report="$(in_a okala doctor --machine || true)"
for line in 'user okala' 'user okala-agent' 'user okala-checks' 'okala in /usr/local/lib/okala' 'sudo rules' 'secrets, seen by okala-agent' \
  'secrets, seen by okala-checks' 'sudo for okala-agent' 'sudo for okala-checks' 'spine, called by okala-agent' 'tools of okala-checks' 'Claude Code'; do
  if has "✓ $line:" "$report"; then ok "doctor: $line"; else no "doctor: $line"; grep -F "$line" <<<"$report" || true; fi
done

# What the next container must find again.
in_a bash -c 'echo sk-ant-oat01-FAKE | okala auth claude' >/dev/null
in_a sudo -u okala -H bash -c 'umask 077; mkdir -p ~/.okala/kept; echo job > ~/.okala/kept/job.json' >/dev/null

# Two containers on the same volumes: does the second one see a lock of the first?
hold='import("/usr/local/lib/okala/dist/io/job-store.js").then(async (s) => { await s.acquireLock("/home/okala/.okala/okala.pid"); setTimeout(() => {}, 30000); })'
look='import("/usr/local/lib/okala/dist/io/job-store.js").then(async (s) => { console.log("locked:", await s.isLocked("/home/okala/.okala/okala.pid")); })'
behind okala-trial-a sudo -u okala -H node -e "$hold"
start okala-trial-b
sleep 1
[[ "$(box exec -u okala okala-trial-a node -e "$look")" == "locked: true" ]] && ok "lock: seen in the same container" || no "lock: seen in the same container"
[[ "$(box exec -u okala okala-trial-b node -e "$look")" == "locked: true" ]] && ok "lock: seen by a second container" || no "lock: a second container on the same volumes does not see it"
box rm -f okala-trial-b >/dev/null

said="$(in_a okala schedule || true)"
has 'systemd' "$said" && ok "schedule: refuses, and says systemd is missing" || no "schedule: $said"

# The page of `okala watch --web`. Without a GitHub token it has nothing to show, but
# its server answers: 404 to a link without the secret part is an answer.
behind okala-trial-a okala watch --web --port "$port"
get='fetch(process.argv[1], { signal: AbortSignal.timeout(4000) }).then((r) => { console.log("answers", r.status); }, (e) => { console.log("no answer:", String(e.cause ?? e)); })'
page="http://127.0.0.1:$port/"
for _ in $(seq 10); do said="$(in_a node -e "$get" "$page")"; has 'answers 404' "$said" && break; sleep 0.5; done
has 'answers 404' "$said" && ok "page: answers inside the container" || no "page: inside the container, $said"
said="$(node -e "$get" "$page")"
has 'answers 404' "$said" && ok "page: answers on the host" || no "page: on the host, $said"
# The same with a relay from the container's own address: is the listening address all that is missing?
relay='const net = require("net"); const at = Object.values(require("os").networkInterfaces()).flat().find((i) => i.family === "IPv4" && !i.internal).address; const port = Number(process.argv[1]); net.createServer((a) => { const b = net.connect(port, "127.0.0.1"); a.pipe(b).pipe(a); a.on("error", () => b.destroy()); b.on("error", () => a.destroy()); }).listen(port, at)'
behind okala-trial-a node -e "$relay" "$port"
sleep 1
said="$(node -e "$get" "$page")"
has 'answers 404' "$said" && ok "page: answers on the host, through a relay" || no "page: on the host through a relay, $said"

# Another container, as after an upgrade of the image.
box rm -f okala-trial-a >/dev/null
start okala-trial-a
check "new container: same repository, without OKALA_REPO" in_a grep -q "${repo#*/}" /etc/okala/repos.json
check "new container: the job store is kept, and still okala's" in_a sudo -u okala cat /home/okala/.okala/kept/job.json
[[ "$(in_a stat -c '%U %a' /home/okala-agent/.config/okala/claude-token)" == "okala-agent 600" ]] && ok "new container: the token is kept, and still private" || no "new container: the token is kept, and still private"

exit "$failed"
