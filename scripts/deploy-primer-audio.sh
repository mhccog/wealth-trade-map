#!/usr/bin/env bash
# Publish the recorded Industries primers (audio-primers/, made by `build-audio.py --primers`) to a free Cloudflare Pages project.
# They are too big for the git repo (37 primers x 2 voices), so they live here instead. Only changed files are uploaded.
#   scripts/deploy-primer-audio.sh            # deploy to https://wealth-trade-map-audio.pages.dev
# First time only: wrangler pages project create wealth-trade-map-audio --production-branch main
# The Cloudflare token is read from /home/box/.secrets/cf_api_token (never printed). Free plan only: no R2, no paid features.
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
export PATH="/home/box/.local/node22/bin:$PATH"
WR="${WRANGLER:-$ROOT/../tools/node_modules/.bin/wrangler}"
[ -x "$WR" ] || WR="npx wrangler"
if [ -z "${CLOUDFLARE_API_TOKEN:-}" ]; then CLOUDFLARE_API_TOKEN="$(tr -d '\r\n' < /home/box/.secrets/cf_api_token)"; export CLOUDFLARE_API_TOKEN; fi
OUT="$(mktemp -d)"; trap 'rm -rf "$OUT"' EXIT
SRC="$ROOT/audio-primers"
[ -f "$SRC/manifest.json" ] || { echo "no $SRC/manifest.json: run build-audio.py --primers first"; exit 1; }
cp "$SRC/manifest.json" "$OUT/"
for v in "$SRC"/*/; do n="$(basename "$v")"; mkdir -p "$OUT/$n"; cp "$v"*.mp3 "$OUT/$n/" 2>/dev/null || true; done
{ printf '/*\n  Access-Control-Allow-Origin: *\n  Access-Control-Expose-Headers: Content-Length, Content-Range, Accept-Ranges\n/manifest.json\n  Cache-Control: no-cache\n'
  for v in "$SRC"/*/; do printf '/%s/*\n  Cache-Control: public, max-age=31536000, immutable\n' "$(basename "$v")"; done; } > "$OUT/_headers"
echo "publishing $(find "$OUT" -name '*.mp3' | wc -l) files, $(du -sh "$OUT" | cut -f1)"
# wrangler wants a writable node_modules/.cache next to where it is installed, so run it from there
[ -x "$WR" ] && cd "$(dirname "$WR")/../.." || cd "$ROOT"
$WR pages deploy "$OUT" --project-name wealth-trade-map-audio --branch main --commit-dirty=true 2>&1 | grep -v -i token | tail -n 6
