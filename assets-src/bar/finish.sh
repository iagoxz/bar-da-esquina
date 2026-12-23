#!/bin/sh
# Pós-processa a saída do build_bar.py para a web (rodar da raiz do projeto, depois do Blender):
#  - malha: meshopt (o `optimize` padrão apagaria a 2ª UV dos lightmaps por "não usada")
#  - lightmaps: PNG → JPEG q90 (a luz é suave; ~15x menor sem perda visível)
set -e
D=client/public/models/bar
npx gltf-transform dedup "$D/bar.glb" /tmp/bar_dedup.glb > /dev/null
npx gltf-transform meshopt /tmp/bar_dedup.glb "$D/bar.glb" > /dev/null
for f in "$D"/lm_*.png; do
  sips -s format jpeg -s formatOptions 90 "$f" --out "${f%.png}.jpg" > /dev/null && rm "$f"
done
python3 - "$D/bar.json" <<'PY'
import json, sys
p = sys.argv[1]; m = json.load(open(p))
m['groups'] = {g: f.replace('.png', '.jpg') for g, f in m['groups'].items()}
json.dump(m, open(p, 'w'), indent=2)
PY
ls -la "$D"
