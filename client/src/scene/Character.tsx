// Personagens cartunescos gerados no Blender por assets-src/pipeline/build_cartoon.sh (corpo esculpido em
// volta do esqueleto Rocketbox, animações retargetadas). Cada GLB tem 21 clipes de corpo + 5 de rosto
// (blink, face_happy, face_sad, face_angry, face_surprise), que tocam em camadas independentes.
import { Suspense, useEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import { useAnimations, useGLTF } from '@react-three/drei';
import * as THREE from 'three';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import type { Anim, CharacterId } from '@bar/shared';

export type Emote = 'cheer' | 'sad' | 'talk' | 'wave' | 'wipe' | 'cross' | null;

export interface Pose {
  anim: Anim;
  speed: number; // m/s real: a caminhada acelera/desacelera junto, sem deslizar
  emote: Emote;
  emoteUntil: number;
  hideHead?: boolean;
}

export const newPose = (): Pose => ({ anim: 'idle', speed: 0, emote: null, emoteUntil: 0 });

export interface Look {
  model: string;
  height: number; // usado para posicionar nome e balão
  walk?: 'walk' | 'walk_cool' | 'walk_drunk';
  idle?: 'idle' | 'drink_idle' | 'drunk' | 'look';
}

type Who = CharacterId | 'tonho' | 'juvenal' | 'marlene' | 'kelvinho';
export const LOOKS: Record<Who, Look> = {
  ze: { model: 'ze', height: 0.97 },
  cida: { model: 'cida', height: 0.86 },
  biscoito: { model: 'biscoito', height: 1.06, walk: 'walk_cool' },
  tonho: { model: 'tonho', height: 0.95 },
  juvenal: { model: 'juvenal', height: 0.95, idle: 'drink_idle' },
  marlene: { model: 'marlene', height: 0.9 },
  kelvinho: { model: 'kelvinho', height: 0.95, idle: 'look' },
};

const url = (m: string) => `/models/cartoon/${m}.glb`;
Object.values(LOOKS).forEach((l) => useGLTF.preload(url(l.model), false, true));

// velocidade (m/s) em que cada clipe de locomoção foi capturado: timeScale = velocidade real / esta
const CLIP_SPEED: Record<string, number> = { walk: 1.35, walk_cool: 1.2, walk_drunk: 1.0, run: 3.6 };
const EMOTE_CLIP: Record<Exclude<Emote, null>, string> = {
  cheer: 'cheer', sad: 'sad', talk: 'talk', wave: 'wave', wipe: 'talk_calm', cross: 'angry',
};
// expressão do rosto por reação (camada separada: soma com qualquer clipe de corpo)
const EMOTE_FACE: Partial<Record<Exclude<Emote, null>, string>> = {
  cheer: 'face_happy', wave: 'face_happy', talk: 'face_happy', sad: 'face_sad', cross: 'face_angry',
};

function Model({ look, pose }: { look: Look; pose: Pose }) {
  const { scene, animations } = useGLTF(url(look.model), false, true);
  const root = useMemo(() => {
    const s = cloneSkinned(scene);
    s.traverse((o) => {
      const m = o as THREE.SkinnedMesh;
      if (m.isMesh) {
        m.frustumCulled = false; // a caixa da malha em repouso não acompanha a animação
        m.castShadow = true; // sombra do sol em tempo real (Sun em BakedBar.tsx)
        m.receiveShadow = true; // escurece ao entrar na sombra da fachada, do toldo etc.
      }
    });
    return s;
  }, [scene]);
  const group = useRef<THREE.Group>(null);
  const { actions } = useAnimations(animations, group);
  const current = useRef<string | null>(null);
  const variant = useRef({ until: 0, clip: '' });
  const face = useRef<{ clip: string | null; nextBlink: number }>({ clip: null, nextBlink: performance.now() + 2000 });

  useEffect(() => () => Object.values(actions).forEach((a) => a?.stop()), [actions]);

  useFrame(() => {
    const now = performance.now();
    const emote = pose.emote && now < pose.emoteUntil ? pose.emote : null;
    let clip: string;
    if (pose.anim === 'sit') {
      // sentado à mesa: variações para ninguém ficar duro igual estátua
      if (emote === 'cheer' || emote === 'wave') clip = 'sit_shrug';
      else if (now > variant.current.until) {
        variant.current = { until: now + 6000 + Math.random() * 6000, clip: Math.random() < 0.7 ? 'sit' : 'sit_think' };
        clip = variant.current.clip;
      } else clip = variant.current.clip || 'sit';
    } else if (pose.speed > 3.0) clip = 'run';
    else if (pose.speed > 0.2) clip = look.walk ?? 'walk';
    else clip = emote ? EMOTE_CLIP[emote] : look.idle ?? 'idle';

    const a = actions[clip] ?? actions.idle;
    if (!a) return;
    if (current.current !== clip) {
      const prev = current.current ? actions[current.current] : null;
      a.reset().setEffectiveWeight(1).fadeIn(0.25).play();
      prev?.fadeOut(0.25);
      current.current = clip;
    }
    const base = CLIP_SPEED[clip];
    a.timeScale = base ? THREE.MathUtils.clamp(pose.speed / base, 0.5, 1.8) : 1;

    // rosto: expressão da reação atual + piscar de tempos em tempos
    const f = face.current;
    const want = emote ? EMOTE_FACE[emote] ?? null : null;
    if (want !== f.clip) {
      if (f.clip) actions[f.clip]?.fadeOut(0.2);
      if (want) actions[want]?.reset().setEffectiveWeight(1).fadeIn(0.15).play();
      f.clip = want;
    }
    if (now > f.nextBlink) {
      const b = actions.blink;
      if (b) {
        b.reset().setLoop(THREE.LoopOnce, 1).play();
        b.clampWhenFinished = false;
      }
      f.nextBlink = now + 2500 + Math.random() * 4000;
    }

    // 1ª pessoa: as animações sentadas inclinam o tronco sobre a mesa, então o próprio avatar some por inteiro
    root.visible = !pose.hideHead;
  });

  return (
    <group ref={group}>
      <primitive object={root} />
    </group>
  );
}

const NO_CHARS = new URLSearchParams(location.search).has('nochars'); // diagnóstico de desempenho

export function Character({ look, pose }: { look: Look; pose: Pose; castShadow?: boolean }) {
  if (NO_CHARS) return null;
  return (
    <Suspense fallback={null}>
      <Model look={look} pose={pose} />
    </Suspense>
  );
}
