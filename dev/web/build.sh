#!/bin/bash
# Bundles the real app for the browser into /tmp/mc-web (or $1). One build at a time.
# A failed build leaves the last good one in place and exits with an error.
set -o pipefail
out="${1:-/tmp/mc-web}"
cd "$(dirname "$0")" || exit 1
exec 9>/tmp/mc-web-build.lock; flock 9
export CI=1 EXPO_NO_TELEMETRY=1 EXPO_OFFLINE=1
fresh="$(mktemp -d /tmp/mc-web-build.XXXXXX)"
trap 'rm -rf "$fresh"' EXIT
if timeout 600 ../../node_modules/.bin/expo export --platform web --dev --no-minify \
  --output-dir "$fresh/web" --max-workers 2 >"$fresh/log" 2>&1; then
  rm -rf "$out" && mv "$fresh/web" "$out" && echo "Built $out"
else
  grep -v '^$' "$fresh/log" | head -60
  echo "BUILD FAILED. $out still holds the last good build."
  exit 1
fi
