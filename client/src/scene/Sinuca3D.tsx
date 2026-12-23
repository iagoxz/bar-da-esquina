// Apresentação 3D da sinuca. A física roda SÓ no servidor (shared/src/sinuca.ts): aqui reproduzimos os
// quadros da última tacada (todos veem o mesmo resultado) e capturamos a intenção da próxima tacada.
// Controles (referência de gameplay: segurar e puxar para trás): mover o mouse mira; segurar o botão e
// arrastar para baixo define a força; soltar taca. Efeito pela bolinha do HUD; V alterna a visão de cima.
import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { Line } from '@react-three/drei';
import * as THREE from 'three';
import { create } from 'zustand';
import { BALL_R, FOOT_SPOT, HEAD_SPOT, TABLE_L, TABLE_W, visualSeat, type SinucaView, type TableDef, type TableState } from '@bar/shared';
import { ballTex } from './textures';
import { cam, cameraOverride } from './Avatars';
import { gameAction } from '../store';
import { sfx } from '../audio/audio';

export const BALL_Y = 0.795 + BALL_R;

export const useSinucaUi = create<{ spinX: number; spinY: number; power: number; overview: boolean; replaying: boolean }>(() => ({
  spinX: 0,
  spinY: 0,
  power: 0,
  overview: false,
  replaying: false,
}));

const ballGeo = new THREE.SphereGeometry(BALL_R, 24, 16);
const ballMats = new Map<number, THREE.Material>();
const ballMat = (id: number) => {
  if (!ballMats.has(id)) ballMats.set(id, new THREE.MeshPhysicalMaterial({ map: ballTex(id), roughness: 0.12, clearcoat: 1, clearcoatRoughness: 0.05 }));
  return ballMats.get(id)!;
};

type Pos = Map<number, { x: number; z: number }>;

const shadowGeo = new THREE.CircleGeometry(BALL_R * 1.5, 20);
const shadowMat = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 4, 32, 32, 32);
  gr.addColorStop(0, 'rgba(0,0,0,0.7)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  return new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false });
})();

/** Linha do tempo completa de uma tacada: posições de todas as bolas em cada quadro (o servidor manda só deltas). */
function timeline(shot: NonNullable<SinucaView['lastShot']>) {
  const cur: Pos = new Map(shot.start.map(([id, x, z]) => [id, { x, z }]));
  const frames: { t: number; pos: Pos }[] = [{ t: 0, pos: new Map(cur) }];
  for (const f of shot.frames) {
    for (const [id, x, z] of f.b) cur.set(id, { x, z });
    frames.push({ t: f.t, pos: new Map(cur) });
  }
  const pocketAt = new Map(shot.events.pocketed.map((p) => [p.id, p.t]));
  return { frames, pocketAt, duration: shot.duration };
}

/** Rack parado (mesa sem partida visível para este jogador). */
export function IdleRack({ def }: { def: TableDef }) {
  const spots = useMemo(() => {
    const out: [number, number, number][] = [[0, HEAD_SPOT.x, HEAD_SPOT.z]];
    let id = 1;
    for (let row = 0; row < 5; row++)
      for (let i = 0; i <= row; i++) out.push([id++, FOOT_SPOT.x + (i - row / 2) * BALL_R * 2.02, FOOT_SPOT.z - row * BALL_R * 1.75]);
    return out;
  }, []);
  return (
    <group position={[def.x, BALL_Y, def.z]}>
      {spots.map(([id, x, z]) => (
        <mesh key={id} geometry={ballGeo} material={ballMat(id)} position={[x, 0, z]} rotation={[0.4, id, 0]} castShadow />
      ))}
    </group>
  );
}

export function Sinuca3D({ def, table, view }: { def: TableDef; table: TableState; view: SinucaView & { order: string[] } }) {
  const meshes = useRef(new Map<number, THREE.Mesh>());
  const replay = useRef<{ shotNo: number; t0: number; tl: ReturnType<typeof timeline> } | null>(null);
  const seen = useRef(view.lastShot?.shotNo ?? -1); // quem entra no meio da partida não vê a tacada antiga de novo
  const touching = useRef(new Set<string>());
  const pocketedHeard = useRef(new Set<string>());
  const shadows = useRef(new Map<number, THREE.Mesh>());
  const last = useRef(new Map<number, { x: number; z: number }>());
  const aim = useRef({ angle: Math.PI, dragging: false, startY: 0, power: 0, firing: 0 });
  const [hand, setHand] = useState<{ x: number; z: number } | null>(null);
  const cue = useRef<THREE.Group>(null);
  const aimLine = useRef<{ from: THREE.Vector3; to: THREE.Vector3; obj?: [THREE.Vector3, THREE.Vector3] } | null>(null);
  const [, force] = useState(0);
  const targetId = useRef<number | null>(null);
  const outline = useRef<THREE.Mesh>(null);
  const myTurn = view.phase === 'playing' && view.you !== null && view.turn === view.you;

  // nova tacada chegou: o replay começa já neste render, a partir das posições de antes
  // (sem um quadro mostrando o resultado final antes da animação)
  const s0 = view.lastShot;
  if (s0 && s0.shotNo !== seen.current) {
    seen.current = s0.shotNo;
    replay.current = { shotNo: s0.shotNo, t0: performance.now(), tl: timeline(s0) };
    touching.current.clear();
    queueMicrotask(() => useSinucaUi.setState({ replaying: true }));
    sfx('cue');
  }

  // a câmera sentada é nossa enquanto estiver na mesa
  useEffect(() => () => void (cameraOverride.active = false), []);

  // posição autoritativa (fora do replay)
  const finalPos = useMemo(() => new Map(view.balls.filter((b) => !b.pocketed).map((b) => [b.id, { x: b.x, z: b.z }])), [view.balls]);
  const cueBall = finalPos.get(0);

  const firstHit = (from: { x: number; z: number }, dx: number, dz: number) => {
    let best = Infinity;
    let hitId: number | null = null;
    for (const [id, p] of finalPos) {
      if (id === 0) continue;
      const ox = p.x - from.x, oz = p.z - from.z;
      const tca = ox * dx + oz * dz;
      if (tca < 0) continue;
      const d2 = ox * ox + oz * oz - tca * tca, r = BALL_R * 2;
      if (d2 > r * r) continue;
      const t = tca - Math.sqrt(r * r - d2);
      if (t < best) (best = t), (hitId = id);
    }
    const hx = TABLE_W / 2 - BALL_R, hz = TABLE_L / 2 - BALL_R;
    const tw = Math.min(dx > 0 ? (hx - from.x) / dx : dx < 0 ? (-hx - from.x) / dx : Infinity, dz > 0 ? (hz - from.z) / dz : dz < 0 ? (-hz - from.z) / dz : Infinity);
    if (tw < best) return { t: tw, id: null };
    return { t: best, id: hitId };
  };

  useFrame((state, dt) => {
    const now = performance.now();
    const ui = useSinucaUi.getState();
    // ---------------- bolas: replay ou posição final
    let pos: Pos = finalPos;
    const hidden = new Set<number>();
    const r = replay.current;
    if (r) {
      const t = (now - r.t0) / 1000;
      const fr = r.tl.frames;
      if (t >= r.tl.duration + 0.15) {
        replay.current = null;
        useSinucaUi.setState({ replaying: false });
      } else {
        let i = fr.length - 2;
        while (i > 0 && fr[i].t > t) i--;
        const a = fr[Math.max(0, i)], b = fr[Math.min(fr.length - 1, i + 1)];
        const k = b.t === a.t ? 1 : THREE.MathUtils.clamp((t - a.t) / (b.t - a.t), 0, 1);
        pos = new Map();
        for (const [id, pa] of a.pos) {
          const pb = b.pos.get(id) ?? pa;
          pos.set(id, { x: pa.x + (pb.x - pa.x) * k, z: pa.z + (pb.z - pa.z) * k });
          const pt = r.tl.pocketAt.get(id);
          if (pt !== undefined && t > pt + 0.05) hidden.add(id);
        }
      }
    }
    for (let id = 0; id < 16; id++) {
      const m = meshes.current.get(id);
      if (!m) continue;
      const p = id === 0 && hand ? hand : pos.get(id);
      m.visible = !!p && !hidden.has(id);
      if (!p) continue;
      const prev = last.current.get(id);
      if (prev) {
        // rola de verdade: gira em torno do eixo perpendicular ao deslocamento (teleporte não gira)
        const dx = p.x - prev.x, dz = p.z - prev.z, d = Math.hypot(dx, dz);
        if (d > 1e-6 && d < 0.15) m.rotateOnWorldAxis(new THREE.Vector3(dz / d, 0, -dx / d), d / BALL_R);
      }
      last.current.set(id, { x: p.x, z: p.z });
      m.position.set(p.x, 0, p.z);
      const sh = shadows.current.get(id);
      if (sh) {
        sh.visible = m.visible;
        sh.position.set(p.x + 0.006, -BALL_R + 0.0015, p.z + 0.004);
      }
    }
    // sons do replay: batida entre bolas (quando passam a se tocar) e bola caindo na caçapa
    if (r) {
      const t = (now - r.t0) / 1000;
      const ids = [...pos.keys()].filter((id) => !hidden.has(id));
      for (let i = 0; i < ids.length; i++)
        for (let j = i + 1; j < ids.length; j++) {
          const a = pos.get(ids[i])!, b = pos.get(ids[j])!;
          const key = `${ids[i]}-${ids[j]}`;
          const near = Math.hypot(a.x - b.x, a.z - b.z) < BALL_R * 2 + 0.004;
          if (near && !touching.current.has(key)) sfx('ball');
          if (near) touching.current.add(key);
          else touching.current.delete(key);
        }
      for (const [id, pt] of r.tl.pocketAt) {
        const key = `${r.shotNo}-${id}`;
        if (t > pt && !pocketedHeard.current.has(key)) {
          pocketedHeard.current.add(key);
          sfx('pocket');
        }
      }
    }

    // ---------------- mira e taco
    const aiming = myTurn && !replay.current && !view.ballInHand && !!cueBall;
    const a = aim.current;
    if (aiming && a.firing === 0) {
      const dx = Math.sin(a.angle), dz = Math.cos(a.angle);
      const hit = firstHit(cueBall!, dx, dz);
      const to = new THREE.Vector3(cueBall!.x + dx * hit.t, 0.001, cueBall!.z + dz * hit.t);
      let obj: [THREE.Vector3, THREE.Vector3] | undefined;
      targetId.current = hit.id;
      if (hit.id !== null) {
        const ob = finalPos.get(hit.id)!;
        const nx = ob.x - to.x, nz = ob.z - to.z, nl = Math.hypot(nx, nz) || 1;
        obj = [new THREE.Vector3(ob.x, 0.001, ob.z), new THREE.Vector3(ob.x + (nx / nl) * 0.25, 0.001, ob.z + (nz / nl) * 0.25)];
      }
      aimLine.current = { from: new THREE.Vector3(cueBall!.x, 0.001, cueBall!.z), to, obj };
    } else {
      aimLine.current = null;
      targetId.current = null;
    }
    const tgt = targetId.current !== null ? pos.get(targetId.current) : null;
    if (outline.current) {
      outline.current.visible = !!tgt;
      if (tgt) outline.current.position.set(tgt.x, 0, tgt.z);
    }

    if (cue.current) {
      cue.current.visible = aiming || a.firing > 0;
      if (cueBall && cue.current.visible) {
        let gap = BALL_R + 0.02 + a.power * 0.28;
        if (a.firing > 0) {
          const k = Math.min(1, (now - a.firing) / 90);
          gap = THREE.MathUtils.lerp(gap, BALL_R, k);
        }
        cue.current.position.set(cueBall.x - Math.sin(a.angle) * gap, 0.01, cueBall.z - Math.cos(a.angle) * gap);
        cue.current.rotation.set(0, a.angle, 0);
      }
    }

    // ---------------- câmera: atrás da branca ao mirar; de cima no resto
    const tbl = new THREE.Vector3(def.x, 0, def.z);
    if (aiming && !ui.overview && cueBall) {
      // baixa e perto, atrás da branca: as bolas ficam grandes e a mira é de quem está debruçado na mesa
      const dx = Math.sin(a.angle), dz = Math.cos(a.angle);
      cameraOverride.pos.set(def.x + cueBall.x - dx * 0.5, BALL_Y + 0.19, def.z + cueBall.z - dz * 0.5);
      cameraOverride.target.set(def.x + cueBall.x + dx * 0.9, BALL_Y - 0.05, def.z + cueBall.z + dz * 0.9);
      cam.fov = 60;
    } else {
      const mySeat = view.you !== null ? table.seats.indexOf(view.order[view.you]) : 0;
      const side = visualSeat(def, table.capacity, Math.max(0, mySeat)) === 0 ? 1 : -1;
      // de lado e de cima (fora da luminária), vendo a mesa inteira e as caçapas
      cameraOverride.pos.copy(tbl).add(new THREE.Vector3(side * 1.45, 1.95, side * 0.9));
      cameraOverride.target.copy(tbl).add(new THREE.Vector3(0, 0.7, 0));
      cam.fov = 50;
    }
    cameraOverride.active = true;
    void state;
    void dt;
  });

  // ---------------- entrada
  const onMove = (e: ThreeEvent<PointerEvent>) => {
    const lx = e.point.x - def.x, lz = e.point.z - def.z;
    if (myTurn && view.ballInHand && !replay.current) {
      setHand({ x: THREE.MathUtils.clamp(lx, -TABLE_W / 2 + BALL_R, TABLE_W / 2 - BALL_R), z: THREE.MathUtils.clamp(lz, -TABLE_L / 2 + BALL_R, TABLE_L / 2 - BALL_R) });
      return;
    }
    if (!cueBall || aim.current.dragging) return;
    const dx = lx - cueBall.x, dz = lz - cueBall.z;
    if (Math.hypot(dx, dz) > 0.02) aim.current.angle = Math.atan2(dx, dz);
  };
  const onDown = (e: ThreeEvent<PointerEvent>) => {
    if (!myTurn || replay.current) return;
    e.stopPropagation();
    if (view.ballInHand) {
      if (hand) void gameAction({ type: 'place', x: hand.x, z: hand.z }).then(() => setHand(null));
      return;
    }
    Object.assign(aim.current, { dragging: true, startY: e.nativeEvent.clientY, power: 0 });
  };
  useEffect(() => {
    const move = (e: PointerEvent) => {
      const a = aim.current;
      if (!a.dragging) return;
      a.power = THREE.MathUtils.clamp((e.clientY - a.startY) / 240, 0, 1);
      useSinucaUi.setState({ power: a.power });
    };
    const up = () => {
      const a = aim.current;
      if (!a.dragging) return;
      a.dragging = false;
      if (a.power < 0.03) return useSinucaUi.setState({ power: 0 });
      a.firing = performance.now();
      const { spinX, spinY } = useSinucaUi.getState();
      const shot = { type: 'shoot', angle: a.angle, power: a.power, spinX, spinY };
      setTimeout(async () => {
        await gameAction(shot);
        Object.assign(aim.current, { firing: 0, power: 0 });
        useSinucaUi.setState({ power: 0, spinX: 0, spinY: 0 });
      }, 90);
    };
    const key = (e: KeyboardEvent) => {
      if (document.activeElement instanceof HTMLInputElement) return;
      if (e.code === 'KeyV') useSinucaUi.setState((s) => ({ overview: !s.overview }));
      // mira fina pelo teclado
      if (e.code === 'KeyQ') aim.current.angle += 0.004;
      if (e.code === 'KeyE') aim.current.angle -= 0.004;
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('keydown', key);
    return () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('keydown', key);
    };
  }, []);
  useEffect(() => {
    const id = setInterval(() => force((n) => n + 1), 100); // atualiza a linha de mira (Line é declarativa)
    return () => clearInterval(id);
  }, []);

  const al = aimLine.current;
  return (
    <group position={[def.x, BALL_Y, def.z]}>
      {Array.from({ length: 16 }, (_, id) => (
        <group key={id}>
          <mesh ref={(m) => void (m ? meshes.current.set(id, m) : meshes.current.delete(id))} geometry={ballGeo} material={ballMat(id)} />
          {/* sombra de contato: a sombra do cenário é estática, então cada bola leva a sua */}
          <mesh ref={(m) => void (m ? shadows.current.set(id, m) : shadows.current.delete(id))} geometry={shadowGeo} material={shadowMat} rotation={[-Math.PI / 2, 0, 0]} renderOrder={1} />
        </group>
      ))}
      {/* contorno amarelo na bola alvo (casca de trás maior) */}
      <mesh ref={outline} geometry={ballGeo} scale={1.16} visible={false}>
        <meshBasicMaterial color="#ffd24a" side={THREE.BackSide} />
      </mesh>
      {/* superfície invisível para apontar e arrastar */}
      <mesh position={[0, 0, 0]} rotation={[-Math.PI / 2, 0, 0]} onPointerMove={onMove} onPointerDown={onDown} visible={false}>
        <planeGeometry args={[TABLE_W + 0.6, TABLE_L + 0.6]} />
      </mesh>
      {al && (
        <>
          <Line points={[al.from, al.to]} color="#8fd3ff" lineWidth={2.5} dashed dashSize={0.035} gapSize={0.03} transparent opacity={0.9} />
          {/* bola fantasma: onde a branca vai estar no impacto */}
          <mesh position={[al.to.x, 0, al.to.z]} geometry={ballGeo}>
            <meshStandardMaterial color="#ffffff" transparent opacity={0.28} depthWrite={false} />
          </mesh>
          {al.obj && <Line points={al.obj} color="#ffd24a" lineWidth={2.5} transparent opacity={0.9} />}
        </>
      )}
      {/* taco: a ponta fica junto da branca e recua com a força */}
      <group ref={cue}>
        {/* cabo mais alto que a ponta (o taco desce até a branca) */}
        <mesh position={[0, 0.045, -0.73]} rotation={[Math.PI / 2 + 0.06, 0, 0]} castShadow>
          <cylinderGeometry args={[0.0065, 0.014, 1.45, 10]} />
          <meshStandardMaterial color="#d8b27a" roughness={0.45} />
        </mesh>
        <mesh position={[0, 0.002, -0.02]} rotation={[Math.PI / 2 + 0.06, 0, 0]}>
          <cylinderGeometry args={[0.0066, 0.0066, 0.02, 10]} />
          <meshStandardMaterial color="#3a6fb0" roughness={0.8} />
        </mesh>
      </group>
    </group>
  );
}
