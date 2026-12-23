#!/bin/sh
# Converte os glTF do Poly Haven (CC0) em GLB otimizado para web: malha meshopt + texturas WebP 512px.
# Uso: sh assets-src/props/build_props.sh   (rodar da raiz do projeto)
set -e
SRC=assets-src/props/polyhaven
OUT=client/public/models/props
mkdir -p "$OUT"
for dir in "$SRC"/*/; do
  id=$(basename "$dir")
  npx gltf-transform optimize "$dir/$id.gltf" "$OUT/$id.glb" \
    --compress meshopt --texture-compress webp --texture-size 512 --simplify-ratio 0.5 --simplify-error 0.002 > /dev/null
  echo "$id $(du -k "$OUT/$id.glb" | cut -f1)KB"
done
# objetos modelados por script no Blender (assets-src/props/build_br_props.py)
for f in assets-src/props/out/*.glb; do
  id=$(basename "$f" .glb)
  npx gltf-transform optimize "$f" "$OUT/$id.glb" --compress meshopt --texture-compress webp --texture-size 512 > /dev/null
  echo "$id $(du -k "$OUT/$id.glb" | cut -f1)KB"
done
