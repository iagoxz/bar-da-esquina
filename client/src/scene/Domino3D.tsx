// Apresentação 3D do dominó. Só desenha o que o servidor mandou (DominoView) e envia intenções;
// a validade das jogadas é sempre decidida no servidor.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { RoundedBox } from '@react-three/drei';
import * as THREE from 'three';
import { legalPlays, visualSeat, type Side, type TableDef, type TableState, type Tile } from '@bar/shared';
import { tileFaceTex } from './textures';
import { L, W, layoutChain, type Placed } from './dominoLayout';
import { gameAction, type GameView } from '../store';
import { sfx } from '../audio/audio';

const D = 0.018, TOP = 0.771; // tampo da mesa de dominó (assets-src/bar/build_bar.py)
const ivory = new THREE.MeshPhysicalMaterial({ color: '#f5efdf', roughness: 0.3, clearcoat: 0.6 });
const back = new THREE.MeshPhysicalMaterial({ color: '#1d1d22', roughness: 0.35, clearcoat: 0.5 });
const faceMats = new Map<string, THREE.MeshStandardMaterial>();
const faceMat = (a: number, b: number) => {
  const k = `${a}-${b}`;
  if (!faceMats.has(k)) faceMats.set(k, new THREE.MeshStandardMaterial({ map: tileFaceTex(a, b), roughness: 0.35, polygonOffset: true, polygonOffsetFactor: -2 }));
  return faceMats.get(k)!;
};
const facePlane = new THREE.PlaneGeometry(L * 0.96, W * 0.94);

function FlatTile({ p, fresh }: { p: Placed; fresh: boolean }) {
  const ref = useRef<THREE.Group>(null);
  const born = useRef(performance.now());
  useFrame(() => {
    const g = ref.current;
    if (!g) return;
    const t = Math.min(1, (performance.now() - born.current) / 280);
    const e = 1 - Math.pow(1 - t, 3);
    g.position.y = TOP + D / 2 + (fresh ? (1 - e) * 0.12 : 0);
  });
  return (
    <group ref={ref} position={[p.x, TOP + D / 2, p.z]} rotation={[0, p.rot, 0]}>
      <RoundedBox args={[L, D, W]} radius={0.004} smoothness={2} material={ivory} castShadow receiveShadow />
      <mesh geometry={facePlane} material={faceMat(p.a, p.b)} position={[0, D / 2 + 0.0004, 0]} rotation={[-Math.PI / 2, 0, 0]} />
    </group>
  );
}

const up = new THREE.Vector3(0, 1, 0);
/** Quaternion de uma peça em pé, com a face virada para `dir` e levemente inclinada para trás. */
function standingQuat(dir: THREE.Vector3, tilt: number) {
  const x = up.clone();
  const y = dir.clone().normalize();
  const z = new THREE.Vector3().crossVectors(x, y);
  const q = new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
  return q.multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), tilt));
}

function HandTile({
  tile, pos, quat, legal, selected, onPick,
}: { tile: Tile; pos: THREE.Vector3; quat: THREE.Quaternion; legal: boolean; selected: boolean; onPick: () => void }) {
  const ref = useRef<THREE.Group>(null);
  const [hover, setHover] = useState(false);
  useFrame((_, dt) => {
    const g = ref.current;
    if (!g) return;
    const lift = selected ? 0.04 : legal ? (hover ? 0.028 : 0.014) : 0;
    g.position.lerp(new THREE.Vector3(pos.x, pos.y + lift, pos.z), Math.min(1, dt * 14));
  });
  return (
    <group
      ref={ref}
      position={pos}
      quaternion={quat}
      onPointerOver={(e) => (e.stopPropagation(), setHover(true), (document.body.style.cursor = legal ? 'pointer' : 'not-allowed'))}
      onPointerOut={() => (setHover(false), (document.body.style.cursor = ''))}
      onClick={(e) => (e.stopPropagation(), onPick())}
    >
      <RoundedBox args={[L, D, W]} radius={0.004} smoothness={2} material={ivory} castShadow />
      <mesh geometry={facePlane} position={[0, D / 2 + 0.0004, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <meshStandardMaterial
          map={tileFaceTex(tile[0], tile[1])}
          emissiveMap={tileFaceTex(tile[0], tile[1])}
          roughness={0.35}
          color={legal ? '#ffffff' : '#a39b8e'}
          emissive={selected ? '#ffc94a' : '#ffffff'}
          emissiveIntensity={selected ? 0.5 : legal ? (hover ? 0.4 : 0.22) : 0.05}
        />
      </mesh>
    </group>
  );
}

function HiddenTile({ pos, quat }: { pos: THREE.Vector3; quat: THREE.Quaternion }) {
  return (
    <group position={pos} quaternion={quat}>
      <RoundedBox args={[L, D, W]} radius={0.004} smoothness={2} material={ivory} castShadow />
      <mesh geometry={facePlane} material={back} position={[0, D / 2 + 0.0004, 0]} rotation={[-Math.PI / 2, 0, 0]} />
    </group>
  );
}

function Ghost({ p, onPick }: { p: { x: number; z: number; rot: number }; onPick: () => void }) {
  const ref = useRef<THREE.MeshStandardMaterial>(null);
  useFrame(({ clock }) => ref.current && (ref.current.opacity = 0.35 + Math.sin(clock.elapsedTime * 6) * 0.2));
  return (
    <mesh
      position={[p.x, TOP + 0.004, p.z]}
      rotation={[-Math.PI / 2, 0, -p.rot]}
      onClick={(e) => (e.stopPropagation(), onPick())}
      onPointerOver={() => (document.body.style.cursor = 'pointer')}
      onPointerOut={() => (document.body.style.cursor = '')}
    >
      <planeGeometry args={[L * 1.1, W * 1.25]} />
      <meshStandardMaterial ref={ref} color="#ffcc33" emissive="#ffaa00" emissiveIntensity={1.2} transparent opacity={0.5} depthWrite={false} />
    </mesh>
  );
}

export function Domino3D({ def, table, view }: { def: TableDef; table: TableState; view: GameView }) {
  const [selected, setSelected] = useState<Tile | null>(null);
  const { tiles, ends } = useMemo(() => layoutChain(view.chain, view.anchor), [view.chain, view.anchor]);
  const lastLen = useRef(view.chain.length);
  const fresh = view.chain.length > lastLen.current;
  useEffect(() => void (lastLen.current = view.chain.length), [view.chain.length]);
  const myTurn = view.phase === 'playing' && view.turn === view.you;
  const legal = useMemo(() => (myTurn && view.hand ? legalPlays(view.hand, view.chain, view.mustStart) : []), [myTurn, view.hand, view.chain, view.mustStart]);
  const same = (a: Tile, b: Tile) => a[0] === b[0] && a[1] === b[1];

  const play = async (tile: Tile, side: Side) => {
    setSelected(null);
    await gameAction({ type: 'play', tile, side });
  };
  const pick = (tile: Tile) => {
    const opts = legal.filter((l) => same(l.tile, tile));
    if (!opts.length) return sfx('nope');
    const sides = [...new Set(opts.map((o) => o.side))];
    if (!view.chain.length || sides.length === 1) return play(tile, sides[0]);
    // mesma ponta nos dois lados: tanto faz
    if (ends && view.chain[0][0] === view.chain[view.chain.length - 1][1]) return play(tile, 'right');
    setSelected(selected && same(selected, tile) ? null : tile);
  };

  // mãos em pé diante de cada jogador
  const hands = view.order.map((id, gs) => {
    const tSeat = table.seats.indexOf(id);
    const vis = visualSeat(def, table.capacity, tSeat < 0 ? gs : tSeat);
    const a = (vis / def.seats) * Math.PI * 2;
    const dir = new THREE.Vector3(Math.sin(a), 0, Math.cos(a));
    const tangent = new THREE.Vector3(Math.cos(a), 0, -Math.sin(a));
    const mine = gs === view.you;
    const count = mine ? view.hand!.length : view.handCounts[gs];
    const spacing = Math.min(mine ? 0.072 : 0.062, (mine ? 0.62 : 0.5) / Math.max(1, count));
    const quat = standingQuat(mine ? dir : dir, mine ? -0.35 : 0.1);
    return { gs, mine, count, spacing, dir, tangent, quat };
  });

  const showResult = view.phase !== 'playing' && view.handResult;

  return (
    <group position={[def.x, 0, def.z]}>
      {tiles.map((p, i) => (
        <FlatTile key={`${i - view.anchor}-${p.a}-${p.b}`} p={p} fresh={fresh && (i === 0 || i === tiles.length - 1)} />
      ))}
      {selected && ends && (
        <>
          {legal.some((l) => same(l.tile, selected) && l.side === 'left') && <Ghost p={ends.left} onPick={() => play(selected, 'left')} />}
          {legal.some((l) => same(l.tile, selected) && l.side === 'right') && <Ghost p={ends.right} onPick={() => play(selected, 'right')} />}
        </>
      )}
      {hands.map((h) =>
        Array.from({ length: h.count }, (_, i) => {
          const off = (i - (h.count - 1) / 2) * h.spacing;
          const pos = h.dir.clone().multiplyScalar(h.mine ? 0.42 : 0.48).addScaledVector(h.tangent, -off);
          pos.y = TOP + L / 2;
          if (showResult) {
            // fim da rodada: todos deitam as peças com a face para cima
            const t = view.handResult!.hands[h.gs]?.[i];
            if (!t) return null;
            const r = Math.atan2(-h.tangent.z, h.tangent.x);
            return <FlatTile key={`${h.gs}-${i}`} p={{ x: pos.x, z: pos.z, rot: r, a: t[0], b: t[1] }} fresh={false} />;
          }
          if (h.mine) {
            const tile = view.hand![i];
            return (
              <HandTile
                key={`${tile[0]}-${tile[1]}`}
                tile={tile}
                pos={pos}
                quat={h.quat}
                legal={legal.some((l) => same(l.tile, tile))}
                selected={!!selected && same(selected, tile)}
                onPick={() => pick(tile)}
              />
            );
          }
          return <HiddenTile key={`${h.gs}-${i}`} pos={pos} quat={h.quat} />;
        }),
      )}
      {/* monte */}
      {Array.from({ length: view.boneyard }, (_, i) => (
        <group key={`b${i}`} position={[0.4 + (i % 2) * 0.06, TOP + D / 2 + Math.floor(i / 2) * D, -0.4]} rotation={[Math.PI, (i % 3) * 0.05, 0]}>
          <RoundedBox args={[L, D, W]} radius={0.004} smoothness={2} material={ivory} castShadow />
        </group>
      ))}
    </group>
  );
}
