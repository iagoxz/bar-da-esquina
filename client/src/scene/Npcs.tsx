// Gente do bar que não é jogador: dão vida ao lugar mesmo vazio e reagem à TV e às partidas.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { Avatar } from './Avatars';
import { LOOKS, newPose, type Emote, type Look } from './Character';
import { ambient } from './Bar';
import { OUT_TABLE, STOOLS, TV } from './layout';
import { local, onGameEvent } from '../store';
import { crowdSwell } from '../audio/audio';

type Say = (text: string, emote?: Emote) => void;
const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

function useNpc(look: Look, initial: Emote = null) {
  const pose = useMemo(() => {
    const p = newPose();
    p.emote = initial;
    p.emoteUntil = initial ? Infinity : 0;
    return p;
  }, [initial]);
  const [bubble, setBubble] = useState<{ text: string; at: number }>();
  const say: Say = (text, e) => {
    setBubble({ text, at: Date.now() });
    if (e) Object.assign(pose, { emote: e, emoteUntil: performance.now() + 2600 });
    setTimeout(() => initial && Object.assign(pose, { emote: initial, emoteUntil: Infinity }), 2700);
  };
  return { pose, bubble, say, look };
}

const TABLE_TALK = [
  'Esse juiz tá comprado!', 'Desce mais uma, Tonho!', 'No meu tempo a cerveja era 1 real…', 'Vou ali e já volto.',
  'Tá vendo aquele ali? Joga dominó que nem gente grande.', 'Bora pedir um torresmo?', 'Faz um fiado aí, só hoje!',
  'Semana que vem eu paro de beber.', 'Isso aqui é melhor que terapia.', 'Quem pagar a próxima é meu amigo.',
];
const TABLE_REACT = ['Bateu! Que isso!', 'Ih, ganhou fácil!', 'Essa mesa tá pegando fogo!', 'Joga muito!', 'Olha a jogada!'];

export function Npcs() {
  const tonho = useNpc(LOOKS.tonho, 'wipe');
  const juvenal = useNpc(LOOKS.juvenal);
  const marlene = useNpc(LOOKS.marlene, 'talk');
  const kelvinho = useNpc(LOOKS.kelvinho);
  const tonhoRef = useRef<THREE.Group>(null);

  // TV: gol e quase-gol para todos ao mesmo tempo
  useEffect(() => {
    const goal = () => {
      crowdSwell(true);
      juvenal.say(pick(['GOOOOL! É DO ESQUINA!', 'GOL! Eu falei! Eu falei!', 'GOLAÇO!']), 'cheer');
      setTimeout(() => tonho.say('Calma, Juvenal, o copo!', 'talk'), 1500);
      setTimeout(() => kelvinho.say('Golaço!', 'cheer'), 700);
    };
    const miss = () => {
      crowdSwell(false);
      juvenal.say(pick(['Na trave!! Não acredito!', 'Pediu água, pediu água…', 'Até eu fazia esse!']), 'sad');
    };
    ambient.addEventListener('goal', goal);
    ambient.addEventListener('miss', miss);
    return () => {
      ambient.removeEventListener('goal', goal);
      ambient.removeEventListener('miss', miss);
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // jogadas de verdade no bar geram comentários
  useEffect(
    () =>
      onGameEvent((e) => {
        if (e.type === 'handOver' || e.type === 'matchOver') pick([marlene, kelvinho, tonho]).say(pick(TABLE_REACT), 'cheer');
        if (e.type === 'start') tonho.say('Mesa armada! Boa sorte, pessoal!', 'wave');
      }),
    [], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // conversa de calçada
  useEffect(() => {
    let alt = 0;
    const id = setInterval(() => {
      alt++;
      (alt % 2 ? marlene : kelvinho).say(pick(TABLE_TALK), 'talk');
      if (Math.random() < 0.25) setTimeout(() => (alt % 2 ? kelvinho : marlene).say(pick(['Kkkkkk', 'Verdade!', 'Para, né!', 'Aham…']), 'cheer'), 1800);
    }, 7000);
    return () => clearInterval(id);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Tonho anda atrás do balcão, para e limpa; cumprimenta quem chega perto
  const walk = useRef({ x: -6, target: -6, wait: 2, greeted: 0 }).current;
  useFrame((_, dt) => {
    const g = tonhoRef.current;
    if (!g) return;
    walk.wait -= dt;
    if (walk.wait < 0 && Math.abs(walk.target - walk.x) < 0.05) {
      walk.target = -8.2 + Math.random() * 3.8;
      walk.wait = 3 + Math.random() * 5;
    }
    const d = walk.target - walk.x;
    const step = Math.sign(d) * Math.min(Math.abs(d), dt * 1.2);
    walk.x += step;
    tonho.pose.speed = Math.abs(step) / dt;
    tonho.pose.anim = Math.abs(d) > 0.05 ? 'walk' : 'idle';
    g.position.set(walk.x, 0, -5.7);
    const want = Math.abs(d) > 0.05 ? (d > 0 ? Math.PI / 2 : -Math.PI / 2) : 0;
    g.rotation.y += (want - g.rotation.y) * Math.min(1, dt * 6);
    if (Math.hypot(local.x - walk.x, local.z + 4) < 2 && performance.now() - walk.greeted > 40000) {
      walk.greeted = performance.now();
      tonho.say(pick(['Fala, chefia! O que vai ser?', 'Opa! Geladinha tá saindo!', 'Chegou o craque!']), 'wave');
    }
  });

  const stool = STOOLS[3];
  const juvenalRot = Math.atan2(TV.x - stool.x, TV.z - stool.z);
  juvenal.pose.anim = 'sit';
  marlene.pose.anim = 'sit';
  kelvinho.pose.anim = 'sit';
  const seat = (i: number) => {
    const a = (i / 3) * Math.PI * 2 + 0.4;
    return { x: OUT_TABLE.x + Math.sin(a) * 0.62, z: OUT_TABLE.z + Math.cos(a) * 0.62, rot: a + Math.PI };
  };
  const s0 = seat(0), s1 = seat(1);
  return (
    <>
      <group ref={tonhoRef}>
        <Avatar look={tonho.look} pose={tonho.pose} name="Seu Tonho" color="#7ed6a5" bubble={tonho.bubble} />
      </group>
      <group position={[stool.x, 0.33, stool.z]} rotation={[0, juvenalRot, 0]}>
        <Avatar look={juvenal.look} pose={juvenal.pose} name="Juvenal" color="#7ed6a5" bubble={juvenal.bubble} />
      </group>
      <group position={[s0.x, 0, s0.z]} rotation={[0, s0.rot, 0]}>
        <Avatar look={marlene.look} pose={marlene.pose} name="Marlene" color="#7ed6a5" bubble={marlene.bubble} />
      </group>
      <group position={[s1.x, 0, s1.z]} rotation={[0, s1.rot, 0]}>
        <Avatar look={kelvinho.look} pose={kelvinho.pose} name="Kelvinho" color="#7ed6a5" bubble={kelvinho.bubble} />
      </group>
      <Dog />
    </>
  );
}

/** Vira-lata caramelo dormindo na calçada. Levanta a cabeça e abana o rabo quando alguém chega perto. */
function Dog() {
  const head = useRef<THREE.Group>(null);
  const tail = useRef<THREE.Group>(null);
  const fur = useMemo(() => new THREE.MeshStandardMaterial({ color: '#c98a3c', roughness: 0.95 }), []);
  const light = useMemo(() => new THREE.MeshStandardMaterial({ color: '#efd2a4', roughness: 0.95 }), []);
  const dark = useMemo(() => new THREE.MeshStandardMaterial({ color: '#2a1a10', roughness: 0.5 }), []);
  const pos = { x: 6.4, z: 8.1 };
  useFrame(({ clock }, dt) => {
    const near = Math.hypot(local.x - pos.x, local.z - pos.z) < 2.2;
    const t = clock.elapsedTime;
    if (tail.current) tail.current.rotation.y = Math.sin(t * (near ? 14 : 1.5)) * (near ? 0.7 : 0.1);
    if (head.current) {
      const want = near ? -0.5 : 0.15 + Math.sin(t * 0.8) * 0.02;
      head.current.rotation.x += (want - head.current.rotation.x) * Math.min(1, dt * 4);
    }
  });
  return (
    <group position={[pos.x, 0, pos.z]} rotation={[0, 0.6, 0]} scale={1.1}>
      <mesh material={fur} position={[0, 0.13, 0]} scale={[0.17, 0.12, 0.32]} castShadow>
        <sphereGeometry args={[1, 16, 12]} />
      </mesh>
      <mesh material={light} position={[0, 0.09, 0.05]} scale={[0.13, 0.07, 0.22]}>
        <sphereGeometry args={[1, 12, 10]} />
      </mesh>
      {[[-0.1, 0.25], [0.1, 0.25], [-0.1, -0.22], [0.1, -0.22]].map(([x, z], i) => (
        <mesh key={i} material={fur} position={[x, 0.04, z + 0.06]} rotation={[Math.PI / 2, 0, 0]} scale={[1, 1, 1]}>
          <capsuleGeometry args={[0.035, 0.12, 4, 8]} />
        </mesh>
      ))}
      <group ref={head} position={[0, 0.17, 0.32]}>
        <mesh material={fur} scale={[0.11, 0.1, 0.12]} castShadow>
          <sphereGeometry args={[1, 16, 12]} />
        </mesh>
        <mesh material={light} position={[0, -0.02, 0.1]} scale={[0.06, 0.05, 0.08]}>
          <sphereGeometry args={[1, 12, 10]} />
        </mesh>
        <mesh material={dark} position={[0, 0.0, 0.17]} scale={0.02}>
          <sphereGeometry args={[1, 8, 6]} />
        </mesh>
        {[1, -1].map((s) => (
          <mesh key={s} material={fur} position={[s * 0.08, 0.07, -0.02]} rotation={[0.3, 0, s * 0.5]} scale={[0.03, 0.07, 0.04]}>
            <sphereGeometry args={[1, 8, 6]} />
          </mesh>
        ))}
        {[1, -1].map((s) => (
          <mesh key={s} material={dark} position={[s * 0.045, 0.03, 0.1]} scale={[0.014, 0.006, 0.01]}>
            <sphereGeometry args={[1, 8, 6]} />
          </mesh>
        ))}
      </group>
      <group ref={tail} position={[0, 0.17, -0.3]}>
        <mesh material={fur} position={[0, 0.05, -0.08]} rotation={[-0.9, 0, 0]}>
          <capsuleGeometry args={[0.02, 0.14, 4, 8]} />
        </mesh>
      </group>
    </group>
  );
}
