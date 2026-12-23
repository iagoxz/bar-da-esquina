// Materiais PBR a partir das texturas fotográficas do Poly Haven (CC0) em client/public/textures.
// Um material por combinação (id, repetição, cor): compartilhado, então StaticMerge consegue fundir.
import * as THREE from 'three';

const loader = new THREE.TextureLoader();
const texCache = new Map<string, THREE.Texture>();
const matCache = new Map<string, THREE.MeshStandardMaterial>();

function tex(file: string, srgb: boolean, rx: number, ry: number) {
  const k = `${file}|${rx}|${ry}`;
  let t = texCache.get(k);
  if (!t) {
    t = loader.load(`/textures/${file}.jpg`);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.repeat.set(rx, ry);
    t.anisotropy = 8;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    texCache.set(k, t);
  }
  return t;
}

// Poly Haven (snake_case) e ambientCG (PascalCase), todos CC0
// (baixados por assets-src/bar/fetch_textures.py)
export type PbrId =
  | 'patterned_terracotta_tiling' | 'painted_plaster_wall' | 'dark_wood' | 'painted_metal_shutter' | 'asphalt_02' | 'plastered_wall_04'
  | 'white_plaster_rough_02' | 'wood_table_worn'
  | 'Fabric006' | 'Fabric034' | 'Fabric080' | 'Metal050B' | 'PaintedMetal004' | 'PaintedMetal012' | 'Plastic010' | 'Tiles049' | 'Tiles110';

// quais conjuntos trazem mapa de metal e de oclusão (os demais usam o valor escalar)
const HAS_METAL = new Set<PbrId>(['Metal050B', 'PaintedMetal004']);
const HAS_AO = new Set<PbrId>(['painted_plaster_wall', 'white_plaster_rough_02', 'wood_table_worn']);

export function pbr(id: PbrId, rx = 1, ry = 1, opts: { color?: string; roughness?: number; normalScale?: number; metalness?: number } = {}) {
  const r = (n: number) => Math.round(n * 100) / 100;
  rx = r(rx);
  ry = r(ry);
  const k = `${id}|${rx}|${ry}|${JSON.stringify(opts)}`;
  let m = matCache.get(k);
  if (!m) {
    const ns = opts.normalScale ?? 1;
    m = new THREE.MeshStandardMaterial({
      map: tex(`${id}_diff`, true, rx, ry),
      normalMap: tex(`${id}_nor`, false, rx, ry),
      normalScale: new THREE.Vector2(ns, ns),
      roughnessMap: tex(`${id}_rough`, false, rx, ry),
      roughness: opts.roughness ?? 1,
      metalnessMap: HAS_METAL.has(id) ? tex(`${id}_metal`, false, rx, ry) : null,
      metalness: opts.metalness ?? (HAS_METAL.has(id) ? 1 : 0),
      aoMap: HAS_AO.has(id) ? tex(`${id}_ao`, false, rx, ry) : null,
      color: opts.color ?? '#ffffff',
    });
    matCache.set(k, m);
  }
  return m;
}
