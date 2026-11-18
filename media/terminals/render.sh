#!/usr/bin/env bash
# Records terminal tapes against the lab (media/lab/up.sh) and writes, per tape:
#   public/media/terminals/<name>.{mp4,webm,jpg}   video + poster (last frame)
#   media/terminals/out/<name>.final.txt            final screen, used as the transcript
# Usage: media/terminals/render.sh [name ...]   (no names = every tape)
set -euo pipefail
cd "$(dirname "$0")/../.."
mkdir -p public/media/terminals media/terminals/out
names=("$@")
[ ${#names[@]} -eq 0 ] && names=($(ls media/terminals/*.tape | xargs -n1 basename | sed 's/\.tape$//' | grep -v '^_'))
for name in "${names[@]}"; do
  echo "== $name"
  # VHS occasionally loses its connection to the headless terminal: retry a couple of times.
  for attempt in 1 2 3; do vhs "media/terminals/$name.tape" >/dev/null && break; [ $attempt -eq 3 ] && exit 1; sleep 3; done
  ffmpeg -loglevel error -y -sseof -0.3 -i "public/media/terminals/$name.mp4" -frames:v 1 -q:v 4 "public/media/terminals/$name.jpg"
  python3 - "$name" <<'PY'
import pathlib, re, sys
name = sys.argv[1]
raw = pathlib.Path(f'media/terminals/out/{name}.txt').read_text()
frames = [f for f in re.split(r'\n─{20,}\n', raw) if f.strip()]
last = '\n'.join(l.rstrip() for l in frames[-1].splitlines())
last = re.sub(r'\n+\$\s*$', '', last.strip('\n'))
pathlib.Path(f'media/terminals/out/{name}.final.txt').write_text(last + '\n')
PY
done
