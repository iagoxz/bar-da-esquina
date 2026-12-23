// Canvas principal: cena do bar, jogadores, NPCs, mesas, câmera do menu e pós-processamento por qualidade.
import { Suspense, useEffect, useMemo, useState } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { PerformanceMonitor } from '@react-three/drei';
import { EffectComposer, Bloom, BrightnessContrast, HueSaturation, N8AO, SMAA, Vignette } from '@react-three/postprocessing';
import * as THREE from 'three';
import { CHARACTERS } from '@bar/shared';
import { Bar } from './Bar';
import { GameTables } from './GameTables';
import { Npcs } from './Npcs';
import { Avatar, LocalPlayer, RemotePlayers, useGameReactions } from './Avatars';
import { LOOKS, newPose } from './Character';
import { useGame } from '../store';
import { DEBUG, Perf } from './Perf';

function MenuCamera() {
  const character = useGame((s) => s.character);
  const idx = CHARACTERS.findIndex((c) => c.id === character);
  useFrame(({ camera, clock }, dt) => {
    const t = clock.elapsedTime;
    const fx = 0.9 + idx * 1.2;
    const want = new THREE.Vector3(fx * 0.4 + 1.3 + Math.sin(t * 0.15) * 0.4, 1.75, 14.4);
    camera.position.lerp(want, 1 - Math.exp(-dt * 2));
    camera.lookAt(fx * 0.25 + 1.6, 1.25, 8.5);
  });
  return null;
}

/** Os três personagens posando na calçada como "vitrine" do menu. */
function Lineup() {
  const character = useGame((s) => s.character);
  const poses = useMemo(() => CHARACTERS.map(() => newPose()), []);
  useFrame(() => {
    CHARACTERS.forEach((c, i) => {
      const p = poses[i];
      if (c.id === character && performance.now() > p.emoteUntil) Object.assign(p, { emote: 'wave', emoteUntil: performance.now() + 1600 });
      if (c.id !== character && p.emote === 'wave') p.emoteUntil = 0;
    });
  });
  return (
    <>
      {CHARACTERS.map((c, i) => (
        <group key={c.id} position={[0.9 + i * 1.2, 0, 9.9]} rotation={[0, -0.1 + i * 0.1, 0]}>
          <Avatar look={LOOKS[c.id]} pose={poses[i]} />
        </group>
      ))}
    </>
  );
}

function Reactions() {
  useGameReactions();
  return null;
}

export function World() {
  const quality = useGame((s) => s.quality);
  const screen = useGame((s) => s.screen);
  // resolução interna: no máximo nunca fica abaixo de Full HD (1080 linhas) nem da densidade nativa da tela;
  // só "média"/"baixa" deixam o monitor de desempenho reduzir quando o FPS cai
  const native = window.devicePixelRatio || 1;
  const fullHd = Math.max(1, 1080 / window.innerHeight);
  const maxDpr = quality === 'alta' ? Math.min(2, Math.max(fullHd, native)) : quality === 'media' ? Math.min(1.5, Math.max(1, native)) : 1;
  const minDpr = quality === 'alta' ? maxDpr : quality === 'media' ? 1 : 0.75;
  const [dpr, setDpr] = useState(maxDpr);
  useEffect(() => setDpr(maxDpr), [maxDpr]);
  return (
    <Canvas
      // PCF: desde o three r182 já é macio (PCFSoftShadowMap foi aposentado). Uma única luz com sombra: o sol.
      shadows={quality === 'baixa' ? false : 'percentage'}
      dpr={dpr}
      camera={{ fov: 50, near: 0.05, far: 200, position: [2, 1.6, 13] }}
      gl={{ antialias: quality !== 'baixa', powerPreference: 'high-performance' }}
      onCreated={({ gl }) => {
        // AgX: segura o sol e as lâmpadas sem estourar o piso e sem a cor "queimada" do ACES em tons quentes
        gl.toneMapping = THREE.AgXToneMapping;
        gl.toneMappingExposure = 0.8;
      }}
    >
      <fog attach="fog" args={['#e7b48a', 26, 80]} />
      {/* se o FPS cair, reduz a resolução interna antes que o jogador sinta */}
      <PerformanceMonitor onDecline={() => setDpr((d) => Math.max(minDpr, d - 0.25))} onIncline={() => setDpr((d) => Math.min(maxDpr, d + 0.25))} />
      {DEBUG && <Perf />}
      <Suspense fallback={null}>
        <Bar quality={quality} />
        <GameTables />
        <Npcs />
        {screen === 'menu' ? (
          <>
            <Lineup />
            <MenuCamera />
          </>
        ) : (
          <>
            <LocalPlayer active />
            <RemotePlayers />
            <Reactions />
          </>
        )}
      </Suspense>
      {/* AO em tela: contato de personagens, cadeiras e objetos dinâmicos com o chão (o estático já vem no bake);
          gradação leve por cima. Baixa fica sem pós-processamento. */}
      {quality !== 'baixa' && (
        <EffectComposer multisampling={0} enableNormalPass={false}>
          <N8AO aoRadius={0.5} distanceFalloff={0.6} intensity={quality === 'alta' ? 2.2 : 1.8} quality={quality === 'alta' ? 'medium' : 'performance'} halfRes={quality !== 'alta'} color="#1a0e06" />
          <SMAA />
          {quality === 'alta' ? <Bloom luminanceThreshold={1.0} intensity={0.45} mipmapBlur /> : <></>}
          <HueSaturation saturation={0.06} />
          <BrightnessContrast contrast={0.04} />
          <Vignette offset={0.3} darkness={0.35} />
        </EffectComposer>
      )}
    </Canvas>
  );
}
