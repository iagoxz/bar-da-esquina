// O bar: modelado no Blender (assets-src/bar/build_bar.py). Iluminação híbrida:
//  - gravado no lightmap (Cycles): luz das luminárias, céu e todo o rebatido (inclusive o do sol), com sombras macias;
//  - em tempo real: o sol direto (uma única luz com sombra) e reflexos do retrato 360° do bar (env.hdr).
// Cada superfície mantém o material PBR exportado (cor, normal, roughness, metal, AO): o lightmap entra só como
// luz difusa indireta, então relevo, brilho e reflexo reagem ao sol e ao ponto de vista.
import { useEffect, useMemo } from 'react';
import { useLoader, useThree } from '@react-three/fiber';
import { useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import type { Quality } from '../store';

const BASE = '/models/bar/';

export interface Manifest {
  K: number;
  groups: Record<string, string>;
  env: string;
  glb: string;
  sun?: { dir: [number, number, number]; color: [number, number, number]; intensity: number };
}

/** Retrato 360° do interior como luz ambiente (IBL) do que é dinâmico e reflexo de tudo. */
export function BarEnvironment() {
  const hdr = useLoader(HDRLoader, BASE + 'env.hdr');
  const { gl, scene } = useThree();
  useEffect(() => {
    const pm = new THREE.PMREMGenerator(gl);
    const rt = pm.fromEquirectangular(hdr);
    scene.environment = rt.texture;
    scene.environmentIntensity = 1.0;
    pm.dispose();
    return () => {
      scene.environment = null;
      rt.dispose();
    };
  }, [hdr, gl, scene]);
  return null;
}

// O lightmap já traz a luz difusa indireta do lugar certo; a do retrato 360° (capturado num ponto só) duplicaria.
// No cenário estático o env.hdr fica só com o reflexo especular.
const NO_IBL_DIFFUSE = THREE.ShaderChunk.lights_fragment_maps.replace('iblIrradiance += getIBLIrradiance( geometryNormal );', '');
function bakedOnly(m: THREE.MeshStandardMaterial) {
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_maps>', NO_IBL_DIFFUSE);
  };
  m.customProgramCacheKey = () => 'baked-no-ibl-diffuse';
}

// ajustes finos por material (nome vindo do Blender): reflexo e brilho de cada superfície
function tune(m: THREE.MeshStandardMaterial) {
  const n = m.name;
  if (n.startsWith('vidro')) {
    // garrafas cheias: vidro escuro, liso e com reflexo forte
    m.roughness = 0.04;
    m.metalness = 0;
    m.envMapIntensity = 1.6;
  } else if (n.startsWith('piso')) {
    m.envMapIntensity = 0.9; // cerâmica encerada
  } else if (n === 'inox' || n === 'metal' || n === 'poste') {
    m.envMapIntensity = 1.2;
  } else if (n.startsWith('reboco') || n === 'forro' || n.startsWith('fachada') || n.startsWith('casa') || n === 'vizinho') {
    m.envMapIntensity = 0.35; // reboco fosco: quase nada de reflexo
  } else if (n.startsWith('feltro') || n === 'tabela' || n.startsWith('lona')) {
    m.envMapIntensity = 0.2;
  } else {
    m.envMapIntensity = 0.7;
  }
}

export function BakedBar({ manifest }: { manifest: Manifest }) {
  const { scene } = useGLTF(BASE + manifest.glb);
  const groups = Object.keys(manifest.groups);
  const lightmaps = useLoader(THREE.TextureLoader, groups.map((g) => BASE + manifest.groups[g]));
  const gl = useThree((s) => s.gl);

  const root = useMemo(() => {
    const aniso = Math.min(8, gl.capabilities.getMaxAnisotropy());
    const lmByGroup = new Map<string, THREE.Texture>();
    groups.forEach((g, i) => {
      const t = lightmaps[i];
      t.flipY = false; // mesma convenção das UVs exportadas pelo glTF
      t.colorSpace = THREE.SRGBColorSpace; // o Blender gravou irradiância/K em sRGB (mais precisão nas sombras)
      t.channel = 1; // segunda UV (TEXCOORD_1 = "lightmap" no Blender)
      t.needsUpdate = true;
      lmByGroup.set(g, t);
    });
    const cache = new Map<string, THREE.Material>();
    scene.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const group = (m.userData.lm ?? m.parent?.userData.lm) as string | undefined;
      const lm = group ? lmByGroup.get(group) : undefined;
      // piso (plano de uma face) e emissores não projetam sombra; paredes, teto e móveis sim
      m.castShadow = !!lm && group !== 'piso';
      m.receiveShadow = !!lm;
      const swap = (src: THREE.Material) => {
        const std = src as THREE.MeshStandardMaterial;
        for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap'] as const) {
          const t = std[k];
          if (t) t.anisotropy = aniso;
        }
        const glass = (std as THREE.MeshPhysicalMaterial).transmission > 0 || /glass/i.test(std.name) || std.name === 'vidro';
        if (!lm && !glass) {
          // emissores (lâmpadas, geladeira, janelas acesas): brilho próprio, sem lightmap
          std.toneMapped = false;
          return std;
        }
        const key = `${std.uuid}|${group}`;
        if (!cache.has(key)) {
          // vidro com transmissão obriga o three a renderizar a cena de novo a cada quadro: vira vidro transparente
          // simples (só reflexo do env.hdr), sem lightmap
          if (glass) {
            const g = new THREE.MeshStandardMaterial({
              name: std.name, color: '#eef3f5', roughness: 0.04, transparent: true, opacity: 0.22, depthWrite: false, envMapIntensity: 1.4,
              map: std.map ?? null, normalMap: std.normalMap ?? null,
            });
            cache.set(key, g);
            return g;
          }
          const mat = std.clone();
          mat.lightMap = lm!;
          mat.lightMapIntensity = manifest.K * Math.PI;
          tune(mat);
          bakedOnly(mat);
          cache.set(key, mat);
        }
        return cache.get(key)!;
      };
      m.material = Array.isArray(m.material) ? m.material.map(swap) : swap(m.material);
    });
    return scene;
  }, [scene, lightmaps, manifest.K, gl]); // eslint-disable-line react-hooks/exhaustive-deps

  return <primitive object={root} />;
}

/** Carrega o manifesto gerado pelo Blender; sem ele (projeto sem o bake), não renderiza nada. */
export function useBarManifest() {
  return useLoader(THREE.FileLoader, BASE + 'bar.json', (l) => l.setResponseType('json')) as unknown as Manifest;
}

const DEFAULT_SUN: NonNullable<Manifest['sun']> = { dir: [0.36, 0.47, 0.81], color: [1, 0.74, 0.5], intensity: 5 };

/**
 * O sol de fim de tarde em tempo real: a mesma direção, cor e força do sol do Blender (que ficou fora do lightmap).
 * É a única luz com sombra da cena: fachada, porta, móveis e personagens projetam sombra nítida e coerente.
 */
export function Sun({ manifest, quality }: { manifest: Manifest; quality: Quality }) {
  const sun = manifest.sun ?? DEFAULT_SUN;
  const { light, target } = useMemo(() => {
    const target = new THREE.Object3D();
    target.position.set(1.5, 0, 2.5); // centro do que recebe sombra: salão + calçada
    const light = new THREE.DirectionalLight();
    light.color.setRGB(sun.color[0], sun.color[1], sun.color[2], THREE.LinearSRGBColorSpace);
    // um pouco abaixo do Blender: no AgX o facho no piso creme estourava para branco
    light.intensity = sun.intensity * 0.7;
    const d = new THREE.Vector3(...sun.dir).normalize();
    light.position.copy(target.position).addScaledVector(d, 40);
    light.target = target;
    return { light, target };
  }, [sun.color, sun.dir, sun.intensity]);

  useEffect(() => {
    const shadows = quality !== 'baixa';
    light.castShadow = shadows;
    const size = quality === 'alta' ? 4096 : 2048;
    light.shadow.mapSize.set(size, size);
    const cam = light.shadow.camera;
    // caixa ortográfica ajustada ao bar (18 x 14 m), à calçada e aos sobrados do outro lado da rua, que fazem sombra na fachada
    cam.left = -15;
    cam.right = 15;
    cam.top = 13;
    cam.bottom = -13;
    cam.near = 5;
    cam.far = 75;
    cam.updateProjectionMatrix();
    light.shadow.bias = -0.0004;
    light.shadow.normalBias = 0.025;
    light.shadow.radius = 3; // penumbra suave do PCF
    light.shadow.map?.dispose();
    light.shadow.map = null;
  }, [light, quality]);

  return (
    <>
      <primitive object={light} />
      <primitive object={target} />
    </>
  );
}
