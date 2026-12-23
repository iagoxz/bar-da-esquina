// Apresentação 3D do truco. Só desenha a TrucoView que o servidor mandou e envia intenções;
// regras e validação vivem em shared/src/truco.ts (servidor).
import { useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { create } from 'zustand';
import { visualSeat, type Card, type TableDef, type TableState, type TrucoView } from '@bar/shared';
import { cardBackTex, cardFaceTex } from './textures';
import { gameAction } from '../store';
import { sfx } from '../audio/audio';

/** Estado só de interface: a próxima carta vai encoberta? */
export const useTrucoUi = create<{ hidden: boolean }>(() => ({ hidden: false }));

const CW = 0.1, CH = 0.14, TOP = 0.732; // tampo da mesa de plástico (assets-src/props/build_br_props.py)
const cardGeo = new THREE.PlaneGeometry(CW, CH);
const mats = new Map<string, THREE.MeshStandardMaterial>();
function mat(key: string, tex: THREE.Texture) {
  if (!mats.has(key)) mats.set(key, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.55, alphaTest: 0.5, side: THREE.DoubleSide }));
  return mats.get(key)!;
}
const faceMat = (c: Card) => mat(`${c.r}${c.s}`, cardFaceTex(c.r, c.s));
const backMat = () => mat('back', cardBackTex());

/** Carta deitada na mesa, com o topo apontando para longe de quem jogou. */
function FlatCard({ x, z, yaw, card, y = TOP + 0.002, fresh = false }: { x: number; z: number; yaw: number; card: Card | null; y?: number; fresh?: boolean }) {
  const ref = useRef<THREE.Group>(null);
  const born = useRef(performance.now());
  useFrame(() => {
    if (!ref.current || !fresh) return;
    const t = Math.min(1, (performance.now() - born.current) / 260);
    ref.current.position.y = y + (1 - t * (2 - t)) * 0.1;
  });
  return (
    <group ref={ref} position={[x, y, z]} rotation={[-Math.PI / 2, 0, yaw]}>
      <mesh geometry={cardGeo} material={card ? faceMat(card) : backMat()} receiveShadow />
    </group>
  );
}

/** Carta em pé na mão, virada para o dono e aberta em leque. */
function HeldCard({ pos, normal, fan, card, onPick, playable }: { pos: THREE.Vector3; normal: THREE.Vector3; fan: number; card: Card | null; onPick?: () => void; playable?: boolean }) {
  const ref = useRef<THREE.Group>(null);
  const [hover, setHover] = useState(false);
  const quat = useMemo(() => {
    const o = new THREE.Object3D();
    o.position.copy(pos);
    o.lookAt(pos.clone().add(normal));
    o.rotateZ(fan);
    return o.quaternion.clone();
  }, [pos, normal, fan]);
  useFrame((_, dt) => {
    if (!ref.current) return;
    const lift = playable ? (hover ? 0.035 : 0.012) : 0;
    const target = pos.clone().addScaledVector(normal, hover && playable ? 0.02 : 0).add(new THREE.Vector3(0, lift, 0));
    ref.current.position.lerp(target, Math.min(1, dt * 14));
  });
  return (
    <group
      ref={ref}
      position={pos}
      quaternion={quat}
      onPointerOver={onPick ? (e) => (e.stopPropagation(), setHover(true), (document.body.style.cursor = playable ? 'pointer' : 'not-allowed')) : undefined}
      onPointerOut={onPick ? () => (setHover(false), (document.body.style.cursor = '')) : undefined}
      onClick={onPick ? (e) => (e.stopPropagation(), onPick()) : undefined}
    >
      <mesh geometry={cardGeo} material={card ? faceMat(card) : backMat()} castShadow />
    </group>
  );
}

export function Truco3D({ def, table, view }: { def: TableDef; table: TableState; view: TrucoView & { order: string[] } }) {
  const hidden = useTrucoUi((s) => s.hidden);
  const seatInfo = (gs: number) => {
    const id = view.order[gs];
    const tSeat = table.seats.indexOf(id);
    const vis = visualSeat(def, table.capacity, tSeat < 0 ? gs : tSeat);
    const a = (vis / def.seats) * Math.PI * 2;
    return { a, dir: new THREE.Vector3(Math.sin(a), 0, Math.cos(a)), tangent: new THREE.Vector3(Math.cos(a), 0, -Math.sin(a)) };
  };
  const canPlay = view.phase === 'playing' && view.turn === view.you && !view.pending && !view.eleven && view.you !== null;
  const play = async (c: Card) => {
    if (!canPlay) return sfx('nope');
    const canHide = view.tricks.length > 0;
    const ok = await gameAction({ type: 'play', card: `${c.r}${c.s}`, hidden: hidden && canHide });
    if (ok) useTrucoUi.setState({ hidden: false });
  };

  const shown = view.table.length ? view.table : view.lastTrick ?? [];
  const showingLast = !view.table.length && !!view.lastTrick;
  const reveal = view.phase !== 'playing' && view.handResult;

  return (
    <group position={[def.x, 0, def.z]}>
      {/* monte + vira no meio da mesa */}
      {Array.from({ length: 5 }, (_, i) => (
        <FlatCard key={`d${i}`} x={-0.06} z={0} yaw={0.3} card={null} y={TOP + 0.001 + i * 0.0015} />
      ))}
      <FlatCard x={0.06} z={0.0} yaw={Math.PI / 2 + 0.15} card={view.vira} y={TOP + 0.003} />

      {/* cartas da vaza atual (ou a última, por um instante) */}
      {shown.map((p, i) => {
        const s = seatInfo(view.order.findIndex((_, gs) => gs === p.seat));
        const pos = s.dir.clone().multiplyScalar(0.17).addScaledVector(s.tangent, (i % 2 ? 1 : -1) * 0.015);
        const card = 'hidden' in p ? null : (p as Card);
        return <FlatCard key={`${view.handNo}-${p.seat}-${i}-${showingLast}`} x={pos.x} z={pos.z} yaw={-s.a + ((i * 37) % 11) * 0.02} card={card} y={TOP + 0.004 + i * 0.001} fresh={!showingLast} />;
      })}

      {/* mãos */}
      {view.order.map((_, gs) => {
        const s = seatInfo(gs);
        const mine = gs === view.you;
        const count = mine ? view.hand?.length ?? 0 : view.handCounts[gs];
        const cards: (Card | null)[] = reveal
          ? view.handResult!.hands[gs] ?? []
          : mine
            ? view.hand ?? []
            : Array.from({ length: count }, () => null);
        const normal = s.dir.clone().multiplyScalar(mine ? 0.75 : 0.9).add(new THREE.Vector3(0, mine ? 0.65 : 0.45, 0)).normalize();
        return cards.map((c, i) => {
          const off = (i - (cards.length - 1) / 2);
          const base = s.dir.clone().multiplyScalar(mine ? 0.3 : 0.36).addScaledVector(s.tangent, -off * (mine ? 0.075 : 0.05));
          base.y = TOP + (mine ? 0.12 : 0.1) - Math.abs(off) * 0.008;
          return (
            <HeldCard
              key={`${gs}-${i}-${c ? c.r + c.s : 'x'}`}
              pos={base}
              normal={normal}
              fan={-off * 0.12}
              card={c}
              onPick={mine && c ? () => play(c) : undefined}
              playable={mine && canPlay}
            />
          );
        });
      })}
    </group>
  );
}
