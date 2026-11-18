#!/usr/bin/env bash
# Trims the three web fonts to the characters the site uses (Latin, Romanian, common punctuation and arrows),
# so less has to download before the first paint. Output is committed in src/assets/fonts/.
# Needs fonttools: python3 -m venv /tmp/fontvenv && /tmp/fontvenv/bin/pip install fonttools brotli
set -euo pipefail
cd "$(dirname "$0")/.."
PYFT=${PYFTSUBSET:-/tmp/fontvenv/bin/pyftsubset}
U="U+0020-007E,U+00A0-00FF,U+0102-0103,U+0218-021B,U+2013-2014,U+2018-201E,U+2022,U+2026,U+2032-2033,U+2039-203A,U+20AC,U+2122,U+2190-2193,U+2212,U+2713,U+2715"
for f in @fontsource-variable/inter/files/inter-latin-wght-normal.woff2 \
         @fontsource-variable/space-grotesk/files/space-grotesk-latin-wght-normal.woff2 \
         @fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-400-normal.woff2; do
  "$PYFT" "node_modules/$f" --unicodes="$U" --flavor=woff2 --layout-features='kern,liga,calt,tnum' --output-file="src/assets/fonts/$(basename "$f")"
done
ls -la src/assets/fonts
