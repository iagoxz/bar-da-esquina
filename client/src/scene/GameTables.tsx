// Mesas de jogo: mobília por modalidade, cadeiras nos assentos e placa com status visível de longe.
import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { Billboard } from '@react-three/drei';
import { GAMES, GAME_LABEL, TABLES, seatPos, type TableDef, type TableState } from '@bar/shared';
import { Suspense } from 'react';
import { tablePlate } from './textures';
import { Domino3D } from './Domino3D';
import { Truco3D } from './Truco3D';
import { IdleRack, Sinuca3D } from './Sinuca3D';
import { useGame } from '../store';
import { pbr } from './pbr';

function statusOf(def: TableDef, t?: TableState): [string, string] {
  if (!GAMES[def.kind]) return ['EM BREVE', '#8a8173'];
  if (!t || t.status === 'livre') return ['LIVRE', '#2e9d5b'];
  const n = t.seats.filter(Boolean).length;
  if (t.status === 'jogando') return [`JOGANDO • ${t.watchers} 👀`, '#c0392b'];
  return [t.isPrivate ? `PRIVADA ${n}/${t.capacity}` : `AGUARDANDO ${n}/${t.capacity}`, '#e0a019'];
}

function Plate({ def }: { def: TableDef }) {
  const t = useGame((s) => s.tables[def.id]);
  const mine = useGame((s) => s.place.tableId === def.id);
  const [label, color] = statusOf(def, t);
  const plate = useMemo(() => tablePlate(def.label, label, color), [def.label, label, color]);
  const ref = useRef<THREE.Group>(null);
  // de perto a placa só atrapalha: some quando a câmera chega a menos de ~2,3 m
  useFrame(({ camera }) => {
    const g = ref.current;
    if (g) g.visible = camera.position.distanceTo(g.position) > 2.3;
  });
  if (mine) return null;
  return (
    <Billboard ref={ref} position={[def.x, def.kind === 'sinuca' ? 2.45 : 1.85, def.z]}>
      <mesh scale={[0.95, 0.37, 1]}>
        <planeGeometry />
        <meshBasicMaterial map={plate} transparent toneMapped={false} />
      </mesh>
    </Billboard>
  );
}

// toalha xadrez de boteco (ambientCG Fabric080) em losango sobre as mesas de truco; o tampo fica a 0,732 m (Truco3D)
const clothMat = pbr('Fabric080', 2.5, 2.5, { normalScale: 0.6 });
clothMat.polygonOffset = true;
clothMat.polygonOffsetFactor = -1;
function TableCloths() {
  return (
    <>
      {TABLES.filter((d) => d.kind === 'truco').map((d) => (
        <mesh key={d.id} material={clothMat} position={[d.x, 0.7323, d.z]} rotation={[-Math.PI / 2, 0, Math.PI / 4 + 0.08]} receiveShadow>
          <planeGeometry args={[0.8, 0.8]} />
        </mesh>
      ))}
    </>
  );
}

export function GameTables() {
  const game = useGame((s) => s.game);
  const table = useGame((s) => (s.game ? s.tables[s.game.tableId] : undefined));
  const def = game && TABLES.find((t) => t.id === game.tableId);
  return (
    <>
      <TableCloths />
      {TABLES.map((d) => (
        <Plate key={d.id} def={d} />
      ))}
      {TABLES.filter((d) => d.kind === 'sinuca' && d.id !== game?.tableId).map((d) => (
        <IdleRack key={d.id} def={d} />
      ))}
      {game && def && table && def.kind === 'domino' && <Domino3D def={def} table={table} view={game.view as never} />}
      {game && def && table && def.kind === 'truco' && <Truco3D def={def} table={table} view={game.view as never} />}
      {game && def && table && def.kind === 'sinuca' && <Sinuca3D def={def} table={table} view={game.view as never} />}
    </>
  );
}

export const tableTitle = (def: TableDef) => `${def.label} · ${GAME_LABEL[def.kind]}`;
