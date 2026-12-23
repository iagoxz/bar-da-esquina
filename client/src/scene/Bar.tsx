// O bar: arquitetura, fachada, rua, mobília fixa, TV, jukebox e iluminação.
import { Suspense, useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { RoundedBox, Environment, Lightformer } from '@react-three/drei';
import * as THREE from 'three';
import { TABLES } from '@bar/shared';
import {
  azulejoTex, beigeTileBump, beigeTileTex, octFloorBump, octFloorTex, calcadaTex, canvasTex, ceilingTex, crateTex, facadeSignTex, posterTex, priceBoardTex,
} from './textures';
import { M, WallFan } from './props';
import {
  COUNTER, COUNTER_RETURN, FANS, FRIDGE, FRONT_DOOR, JUKEBOX, OUTSIDE, OUT_TABLE, ROOM, SIDE_DOOR, STOOLS, TV,
} from './layout';
import type { Quality } from '../store';
import { BakedBar, BarEnvironment, Sun, useBarManifest } from './BakedBar';
import { ModelBoundary } from './Avatars';
import { pbr } from './pbr';

// ------------------------------------------------------------ eventos ambientes (TV) para NPCs e áudio
export const ambient = new EventTarget();
// ------------------------------------------------------------ paredes
type Face = 0 | 1 | 4 | 5; // índices de material do BoxGeometry: +x, -x, +z, -z
// ------------------------------------------------------------ balcão, prateleiras, geladeira
// ------------------------------------------------------------ TV com futebol fictício (relógio compartilhado por todos)
const WINDOW = 70_000;
function hash(n: number) {
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  n = Math.imul(n ^ (n >>> 16), 0x45d9f3b);
  return (n ^ (n >>> 16)) >>> 0;
}
export function tvMatch(now = Date.now()) {
  const matchLen = WINDOW * 10;
  const start = Math.floor(now / matchLen) * matchLen;
  const score = [0, 0];
  let last: { team: number; at: number; goal: boolean } | null = null;
  for (let w = start; w + 40_000 <= now; w += WINDOW) {
    const h = hash(w / 1000);
    const goal = h % 3 === 0;
    const team = h % 2;
    if (goal) score[team]++;
    last = { team, at: w + 40_000, goal };
  }
  return { score, last, minute: Math.floor(((now - start) / matchLen) * 90) };
}

function TVSet() {
  const { canvas, tex } = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = 320;
    c.height = 180;
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return { canvas: c, tex: t };
  }, []);
  const acc = useRef(0);
  const lastEvent = useRef(0);
  useFrame((_, dt) => {
    acc.current += dt;
    if (acc.current < 0.08) return;
    acc.current = 0;
    const now = Date.now();
    const g = canvas.getContext('2d')!;
    const m = tvMatch(now);
    const since = m.last ? now - m.last.at : 1e9;
    if (m.last && m.last.at !== lastEvent.current && since < 3000) {
      lastEvent.current = m.last.at;
      ambient.dispatchEvent(new CustomEvent(m.last.goal ? 'goal' : 'miss', { detail: m.last }));
    }
    const t = now / 1000;
    // gramado em faixas
    for (let i = 0; i < 8; i++) {
      g.fillStyle = i % 2 ? '#2f8a3a' : '#2a7d34';
      g.fillRect(i * 40, 0, 40, 180);
    }
    g.strokeStyle = 'rgba(255,255,255,0.8)';
    g.lineWidth = 2;
    g.strokeRect(10, 10, 300, 160);
    g.beginPath();
    g.moveTo(160, 10);
    g.lineTo(160, 170);
    g.stroke();
    g.beginPath();
    g.arc(160, 90, 26, 0, 7);
    g.stroke();
    g.strokeRect(10, 55, 34, 70);
    g.strokeRect(276, 55, 34, 70);
    // bola e jogadores perseguindo
    const bx = 160 + Math.sin(t * 0.7) * 120 + Math.sin(t * 2.3) * 20, by = 90 + Math.sin(t * 1.1) * 55;
    for (let i = 0; i < 10; i++) {
      const team = i % 2;
      const px = bx + Math.sin(t * 0.9 + i * 2.1) * (30 + i * 9), py = by + Math.cos(t * 0.8 + i * 1.3) * (20 + i * 6);
      g.fillStyle = team ? '#e67e22' : '#f4f4f4';
      g.beginPath();
      g.arc(px, py, 5, 0, 7);
      g.fill();
    }
    g.fillStyle = '#fff';
    g.beginPath();
    g.arc(bx, by, 3, 0, 7);
    g.fill();
    // placar
    g.fillStyle = 'rgba(10,20,40,0.85)';
    g.fillRect(8, 6, 150, 24);
    g.font = 'bold 15px Nunito, sans-serif';
    g.fillStyle = '#fff';
    g.textAlign = 'left';
    g.fillText(`ECE ${m.score[0]} x ${m.score[1]} UNV  ${m.minute}'`, 14, 23);
    if (since < 5000 && m.last) {
      g.fillStyle = 'rgba(0,0,0,0.55)';
      g.fillRect(0, 60, 320, 60);
      g.font = '40px Bungee, sans-serif';
      g.textAlign = 'center';
      g.fillStyle = m.last.goal ? '#ffd24a' : '#ffffff';
      g.fillText(m.last.goal ? 'GOOOOL!' : 'UUUH! NA TRAVE!', 160, 104);
    }
    tex.needsUpdate = true;
  });
  return (
    <group position={[TV.x, TV.y, TV.z + 0.18]}>
      <RoundedBox smoothness={2} args={[1.32, 0.78, 0.08]} radius={0.02} castShadow>
        <meshStandardMaterial color="#121212" roughness={0.35} />
      </RoundedBox>
      <mesh position={[0, 0, 0.042]}>
        <planeGeometry args={[1.22, 0.69]} />
        <meshStandardMaterial map={tex} emissiveMap={tex} emissive="#ffffff" emissiveIntensity={1.1} toneMapped={false} />
      </mesh>
      <mesh position={[0, 0, -0.12]} material={M.darkMetal}>
        <boxGeometry args={[0.1, 0.1, 0.2]} />
      </mesh>
    </group>
  );
}

function Jukebox() {
  const glow = useRef<THREE.MeshStandardMaterial>(null);
  useFrame(({ clock }) => {
    if (glow.current) glow.current.emissiveIntensity = 1.6 + Math.sin(clock.elapsedTime * 4) * 0.6;
  });
  return (
    <group position={[JUKEBOX.x, 0, JUKEBOX.z + 0.1]}>
      <RoundedBox smoothness={2} args={[0.85, 1.25, 0.6]} radius={0.06} position={[0, 0.63, 0]} material={pbr('dark_wood', 1, 1, { roughness: 0.85 })} castShadow receiveShadow />
      <mesh position={[0, 1.25, 0]} rotation={[Math.PI / 2, 0, 0]} material={pbr('dark_wood', 1, 1, { roughness: 0.85 })} castShadow>
        <cylinderGeometry args={[0.425, 0.425, 0.6, 24, 1, false, -Math.PI / 2, Math.PI]} />
      </mesh>
      <mesh position={[0, 1.25, 0.305]}>
        <circleGeometry args={[0.36, 24, 0, Math.PI]} />
        <meshStandardMaterial ref={glow} color="#ffb347" emissive="#ff7a1a" emissiveIntensity={1.8} toneMapped={false} />
      </mesh>
      <mesh position={[0, 0.95, 0.305]}>
        <planeGeometry args={[0.62, 0.3]} />
        <meshStandardMaterial color="#f6eedc" emissive="#fff2c8" emissiveIntensity={0.6} />
      </mesh>
      {[-0.3, 0.3].map((x) => (
        <mesh key={x} position={[x, 0.75, 0.305]}>
          <planeGeometry args={[0.06, 1.0]} />
          <meshStandardMaterial color="#ff3d7f" emissive="#ff3d7f" emissiveIntensity={2.5} toneMapped={false} />
        </mesh>
      ))}
      <mesh position={[0, 0.42, 0.305]}>
        <circleGeometry args={[0.2, 24]} />
        <meshStandardMaterial color="#3b2a1a" roughness={1} />
      </mesh>
    </group>
  );
}

// ------------------------------------------------------------ decoração
function Posters() {
  const list: [Parameters<typeof posterTex>[0], [number, number, number], number, number][] = [
    ['forro', [-8.975, 2.1, -2.2], Math.PI / 2, 0.03],
    ['domino', [-8.975, 2.1, 5.2], Math.PI / 2, -0.04],
    ['time', [4.4, 2.15, -6.975], 0, 0.02],
    ['karaoke', [8.975, 2.1, 0.6], -Math.PI / 2, -0.03],
    ['fiado', [-3.4, 1.85, -6.975], 0, 0.05],
  ];
  return (
    <>
      {list.map(([k, p, ry, rz]) => (
        <mesh key={k} position={p} rotation={[0, ry, rz]} receiveShadow>
          <planeGeometry args={k === 'fiado' ? [0.42, 0.6] : [0.7, 0.98]} />
          <meshStandardMaterial map={posterTex(k)} roughness={0.9} />
        </mesh>
      ))}
    </>
  );
}

function Sky() {
  const mat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {},
        vertexShader: 'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
        fragmentShader: `varying vec3 vP;
          void main(){
            float h = vP.y;
            vec3 low = vec3(1.0, 0.62, 0.36);
            vec3 mid = vec3(0.86, 0.45, 0.52);
            vec3 high = vec3(0.17, 0.2, 0.42);
            vec3 c = mix(low, mid, smoothstep(0.0, 0.18, h));
            c = mix(c, high, smoothstep(0.18, 0.6, h));
            gl_FragColor = vec4(c, 1.0);
          }`,
      }),
    [],
  );
  return (
    <mesh material={mat} scale={120}>
      <sphereGeometry args={[1, 24, 16]} />
    </mesh>
  );
}

// ------------------------------------------------------------ iluminação
// ------------------------------------------------------------ cena
export function Bar({ quality }: { quality: Quality }) {
  const manifest = useBarManifest();
  return (
    <group>
      <Sky />
      <BarEnvironment />
      {/* sol direto em tempo real (única luz com sombra); luminárias, céu e rebatido vêm do lightmap e do env.hdr */}
      <Sun manifest={manifest} quality={quality} />
      {/* se o cenário pré-iluminado falhar ao carregar, o resto do jogo continua de pé */}
      <ModelBoundary>
        <BakedBar manifest={manifest} />
      </ModelBoundary>
      <TVSet />
      <Jukebox />
      <Posters />
      <mesh position={[-6.5, 2.85, ROOM.minZ + 0.02]}>
        <planeGeometry args={[1.6, 1.0]} />
        <meshStandardMaterial map={priceBoardTex()} roughness={0.85} />
      </mesh>
      {FANS.map((f, i) => (
        <group key={i} position={[f.x, 2.6, f.z]} rotation={[0, f.rotY, 0]}>
          <WallFan />
        </group>
      ))}
    </group>
  );
}
