#!/bin/sh
# Gera todos os avatares: Blender (rig + 21 clipes + texturas) → gltf-transform (meshopt + webp) → client/public/models
set -e
cd "$(dirname "$0")/.."
A=rocketbox/Assets/Animations; B=rocketbox/Assets/Avatars/Adults; OUT=../client/public/models
mkdir -p out "$OUT"
for pair in ze:Male_Adult_14:m biscoito:Male_Adult_01:m cida:Female_Adult_05:f juvenal:Male_Adult_06:m marlene:Female_Party_02:f kelvinho:Male_Adult_09:m tonho:Male_Adult_03:m; do
  n=${pair%%:*}; rest=${pair#*:}; a=${rest%%:*}; g=${rest#*:}
  /Applications/Blender.app/Contents/MacOS/Blender -b -P pipeline/build_avatar.py -- $B/$a/Export/$a.fbx $g $A out/$n.glb 2>&1 | grep -E "^OK|Error" || true
  (cd pipeline && npx gltf-transform optimize ../out/$n.glb ../$OUT/$n.glb --compress meshopt --texture-compress webp --texture-size 1024 --simplify false >/dev/null)
  ls -la $OUT/$n.glb
done
