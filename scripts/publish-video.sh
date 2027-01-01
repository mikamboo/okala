#!/usr/bin/env bash
# Publishes one version of the presentation videos (decision 056), then points the docs at it.
# Usage: scripts/publish-video.sh <render-dir> <version>
#   <render-dir> holds okala-{fr,en}-v<version>.mp4 and okala-horizontal{,-en}.vtt
#   BLOB_READ_WRITE_TOKEN is read from the environment, or asked for.
set -euo pipefail

die() { echo "error: $*" >&2; exit 1; }

[ $# -eq 2 ] && [[ $2 =~ ^[0-9]+$ ]] || die "usage: scripts/publish-video.sh <render-dir> <version>"
dir=$(cd "$1" && pwd) || die "no such folder: $1"
version=$2
docs="$(cd "$(dirname "$0")/.." && pwd)/docs"
for tool in pnpm curl ffprobe; do command -v "$tool" >/dev/null || die "missing tool: $tool"; done

declare -A page=([en]="$docs/README.md" [fr]="$docs/fr/README.md")
declare -A captions=([en]="$dir/okala-horizontal-en.vtt" [fr]="$dir/okala-horizontal.vtt")

# Check everything before the first upload.
for lang in fr en; do
  [ -f "$dir/okala-$lang-v$version.mp4" ] || die "missing file: $dir/okala-$lang-v$version.mp4"
  [ -f "${captions[$lang]}" ] || die "missing file: ${captions[$lang]}"
  grep -q "public\.blob\.vercel-storage\.com/video/okala-$lang-v" "${page[$lang]}" || die "no video address in ${page[$lang]}"
done
base=$(grep -o 'https://[a-z0-9]*\.public\.blob\.vercel-storage\.com' "${page[en]}" | head -n 1)

if [ -z "${BLOB_READ_WRITE_TOKEN:-}" ]; then
  read -rsp "BLOB_READ_WRITE_TOKEN: " BLOB_READ_WRITE_TOKEN && echo
  [ -n "$BLOB_READ_WRITE_TOKEN" ] || die "empty token"
fi
export BLOB_READ_WRITE_TOKEN

# "206 <type> <total size>" when the file is online and seekable.
probe() {
  curl -sS -r 0-1 -o /dev/null -D - "$1" | tr -d '\r' | awk '
    /^HTTP/ { code = $2 }
    tolower($1) == "content-type:" { type = $2 }
    tolower($1) == "content-range:" { split($0, part, "/"); size = part[2] }
    END { print code, type, size }'
}

# A new upload can answer 404 for a while: ask again for a little over two minutes before giving up.
wait_online() { # <url> <expected probe>
  local got="" delay
  for delay in 0 5 10 20 40 60; do
    [ "$delay" -eq 0 ] || echo "not online yet, new check in ${delay}s"
    sleep "$delay"
    got=$(probe "$1") || got="no answer"
    [ "$got" != "$2" ] || return 0
  done
  echo "error: ${1##*/}: expected '$2', got '$got'" >&2
  return 1
}

for lang in fr en; do
  name="okala-$lang-v$version.mp4"
  expected="206 video/mp4 $(wc -c <"$dir/$name" | tr -d ' ')"
  # A version is never overwritten: the same file already online is kept, another one stops here.
  if [ "$(probe "$base/video/$name")" = "$expected" ]; then
    echo "$name: already online"
    continue
  fi
  pnpm dlx vercel@69.5.1 blob put "$dir/$name" --pathname "video/$name" --access public
  wait_online "$base/video/$name" "$expected"
  echo "$name: online and seekable"
done

for lang in fr en; do
  seconds=$(ffprobe -v error -show_entries format=duration -of csv=p=0 "$dir/okala-$lang-v$version.mp4")
  total=${seconds%.*}
  length="$((total / 60)) minute $(printf '%02d' $((total % 60)))"
  sed -i -E \
    -e "s|(/video/okala-$lang-v)[0-9]+\.mp4|\1$version.mp4|" \
    -e "s|(aria-label=\"[^\"]*)[0-9]+ minute [0-9]+\"|\1$length\"|" \
    "${page[$lang]}"
  cp "${captions[$lang]}" "$docs/public/video/okala-$lang.vtt"
done

echo "done: check the diff, then run 'pnpm test'"
