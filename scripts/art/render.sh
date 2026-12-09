#!/usr/bin/env bash
# Render the SVG artwork to 2x PNGs with headless Chrome (GitHub shows SVG fine; PNGs are for
# social previews and places that don't render SVG). Usage: scripts/art/render.sh [chrome-binary]
set -euo pipefail
cd "$(dirname "$0")/../.."
CHROME="${1:-${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}}"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

render() { # svg width height png
  printf '<html><body style="margin:0;background:transparent">%s</body></html>' "$(cat "$1")" > "$tmp/page.html"
  for attempt in 1 2 3; do # headless Chrome occasionally aborts on start-up; retry
    "$CHROME" --headless=new --hide-scrollbars --default-background-color=00000000 \
      --force-device-scale-factor=2 --window-size="$2,$3" --screenshot="$4" "file://$tmp/page.html" >/dev/null 2>&1 && return 0
  done
  echo "render failed: $1" >&2; return 1
}

node scripts/art/gen.mjs
# Browsers refuse to show an <img> SVG that is not well-formed XML, so check before rendering.
if command -v xmllint >/dev/null; then
  xmllint --noout assets/*.svg assets/roles/*.svg
else
  echo "warning: xmllint not found, SVGs not validated" >&2
fi
render assets/banner.svg 1280 700 assets/banner.png
render assets/logo.svg 128 128 assets/logo.png
render assets/routing.svg 1200 520 assets/routing.png
for f in assets/roles/*.svg; do render "$f" 200 220 "${f%.svg}.png"; done
echo "rendered PNGs in assets/"
