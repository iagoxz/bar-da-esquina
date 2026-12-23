#!/bin/sh
# Gera os 7 personagens cartunescos (corpo + roupas + rosto + 21 clipes + 5 expressões) e otimiza para o jogo.
set -e
cd "$(dirname "$0")/.."
OUT=../client/public/models/cartoon
mkdir -p out/cartoon "$OUT"
for c in ze cida biscoito tonho juvenal marlene kelvinho; do
  /Applications/Blender.app/Contents/MacOS/Blender -b -P pipeline/cartoon.py -- $c rocketbox/Assets/Animations out/cartoon/$c.glb 2>&1 | grep -E "^OK|SEM|Error|Traceback" || true
  (cd pipeline && npx gltf-transform optimize ../out/cartoon/$c.glb ../$OUT/$c.glb --compress meshopt --texture-compress webp --texture-size 512 --simplify false >/dev/null)
  ls -la $OUT/$c.glb
done
