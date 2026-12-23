// Jogadores no mundo: o próprio (controle + câmera) e os remotos (interpolação de snapshots).
import { Component, useEffect, useMemo, useRef, type ReactNode } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import { Billboard, Html } from '@react-three/drei';
import * as THREE from 'three';
import {
  EMOJIS, INTERACT_DIST, RUN_SPEED, TABLES, WALK_SPEED, seatPos, visualSeat, type CharacterId, type TableDef,
} from '@bar/shared';
import { Character, LOOKS, newPose, type Emote, type Look, type Pose } from './Character';
import { nameTag } from './textures';
import { BOXES, CIRCLES, OUTSIDE, ROOM, resolve, rayClear } from './layout';
import { CapsuleCollider, CuboidCollider, CylinderCollider, Physics, RigidBody, type RapierRigidBody } from '@react-three/rapier';
import { leaveTable, local, onGameEvent, sendMove, snapBuffers, useGame } from '../store';
import { setListener, sfx } from '../audio/audio';

// ------------------------------------------------------------ poses de todo mundo (para reações a eventos)
export const poses = new Map<string, Pose>();
export function emote(id: string, e: Emote, ms = 2200) {
  const p = poses.get(id);
  if (p) Object.assign(p, { emote: e, emoteUntil: performance.now() + ms });
}

const GOOD = ['Boa!', 'Valeu!', 'Tá valendo!', 'Olha a jogada!', 'Bora revanche!', '🎉', '🔥', '👏', '🍺'];
const BAD = ['Quase!', 'Essa foi por pouco!', 'Pediu água!', '😤', '😱'];
const emoteFor = (text: string): Emote =>
  GOOD.includes(text) ? (text.length > 3 ? 'wave' : 'cheer') : BAD.includes(text) ? 'sad' : (EMOJIS as readonly string[]).includes(text) ? 'wave' : 'talk';

export function useGameReactions() {
  useEffect(
    () =>
      onGameEvent((e) => {
        const { place } = useGame.getState();
        if (e.type === 'play') return void (e.tableId === (place.tableId ?? place.watching) && sfx('clack'));
        e.winners?.forEach((id) => emote(id, 'cheer', 3500));
        e.losers?.forEach((id) => emote(id, 'sad', 3000));
        const me = useGame.getState().meId;
        if (me && e.winners?.includes(me)) sfx('win');
      }),
    [],
  );
}

// ------------------------------------------------------------ avatar genérico
/** Um modelo que falhe ao carregar esconde só aquele personagem, sem derrubar a cena inteira. */
export class ModelBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(e: unknown) {
    console.warn('Personagem não carregou:', e);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}

// sombra de contato: um disco com gradiente custa uma draw call e nenhuma passada de sombra
const blobGeo = new THREE.CircleGeometry(0.42, 24);
const blobMat = (() => {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, 'rgba(0,0,0,0.55)');
  gr.addColorStop(1, 'rgba(0,0,0,0)');
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  return new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(c), transparent: true, depthWrite: false });
})();
export function Avatar({
  id, look, pose, name, color, bubble,
}: { id?: string; look: Look; pose: Pose; name?: string; color?: string; bubble?: { text: string; at: number } }) {
  useEffect(() => {
    if (!id) return;
    poses.set(id, pose);
    return () => void poses.delete(id);
  }, [id, pose]);
  useEffect(() => {
    if (bubble && Date.now() - bubble.at < 1000) Object.assign(pose, { emote: emoteFor(bubble.text), emoteUntil: performance.now() + 2200 });
  }, [bubble, pose]);
  const tag = useMemo(() => (name ? nameTag(name, color ?? '#ffd24a') : null), [name, color]);
  const showBubble = bubble && Date.now() - bubble.at < 5500;
  const top = 2.05 * look.height;
  return (
    <>
      <mesh geometry={blobGeo} material={blobMat} rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.012, 0]} scale={pose.anim === 'sit' ? 0.8 : 1} renderOrder={-1} />
      <ModelBoundary key={look.height + String((look as { model?: string }).model ?? '')}>
        <Character look={look} pose={pose} />
      </ModelBoundary>
      {tag && !pose.hideHead && (
        <Billboard position={[0, pose.anim === 'sit' ? top - 0.45 : top, 0]}>
          <mesh scale={[0.9, 0.17, 1]}>
            <planeGeometry />
            <meshBasicMaterial map={tag} transparent depthWrite={false} toneMapped={false} />
          </mesh>
        </Billboard>
      )}
      {showBubble && !pose.hideHead && (
        <Html position={[0, (pose.anim === 'sit' ? top - 0.45 : top) + 0.28, 0]} center distanceFactor={7} zIndexRange={[10, 0]} pointerEvents="none">
          <div className="bubble" key={bubble.at}>{bubble.text}</div>
        </Html>
      )}
    </>
  );
}

export const CHAR_COLOR: Record<CharacterId, string> = { ze: '#ffd24a', cida: '#ff8fb1', biscoito: '#ff9a3c' };

// ------------------------------------------------------------ remotos
function RemoteAvatar({ id }: { id: string }) {
  const info = useGame((s) => s.players[id]);
  const bubble = useGame((s) => s.bubbles[id]);
  const ref = useRef<THREE.Group>(null);
  const pose = useMemo(newPose, []);
  const prev = useRef<{ x: number; z: number } | null>(null);
  useFrame((_, dt) => {
    const buf = snapBuffers.get(id);
    const g = ref.current;
    if (!buf?.length || !g) return;
    // renderiza 120 ms no passado e interpola entre os dois snapshots que cercam esse instante
    const rt = performance.now() - 120;
    let a = buf[0], b = buf[buf.length - 1];
    for (let i = buf.length - 1; i > 0; i--)
      if (buf[i - 1].t <= rt) {
        a = buf[i - 1];
        b = buf[i];
        break;
      }
    const k = b.t === a.t ? 1 : Math.max(0, Math.min(1, (rt - a.t) / (b.t - a.t)));
    const x = a.x + (b.x - a.x) * k, z = a.z + (b.z - a.z) * k;
    let dr = b.rot - a.rot;
    dr = Math.atan2(Math.sin(dr), Math.cos(dr));
    g.position.set(x, 0, z);
    g.rotation.y = a.rot + dr * k;
    const p = prev.current;
    const sp = p && dt > 0 ? Math.hypot(x - p.x, z - p.z) / dt : 0;
    pose.speed += (sp - pose.speed) * Math.min(1, dt * 8);
    pose.anim = b.anim;
    prev.current = { x, z };
  });
  if (!info) return null;
  return (
    <group ref={ref}>
      <Avatar id={id} look={LOOKS[info.character]} pose={pose} name={info.name} color={CHAR_COLOR[info.character]} bubble={bubble} />
    </group>
  );
}

export function RemotePlayers() {
  const ids = useGame((s) => Object.keys(s.players).filter((id) => id !== s.meId).join(','));
  return (
    <>
      {ids
        .split(',')
        .filter(Boolean)
        .map((id) => (
          <RemoteAvatar key={id} id={id} />
        ))}
    </>
  );
}

// ------------------------------------------------------------ entrada
const keys = new Set<string>();
const typing = () => {
  const el = document.activeElement;
  return el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement;
};
if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e) => !typing() && keys.add(e.code));
  window.addEventListener('keyup', (e) => keys.delete(e.code));
  window.addEventListener('blur', () => keys.clear());
}

const tmpV = new THREE.Vector3();
export const cam = { yaw: 0, pitch: 0.24, dist: 3.0, fov: 50 };
/** Uma modalidade pode assumir a câmera sentada (ex.: sinuca mira atrás da branca). */
export const cameraOverride = { active: false, pos: new THREE.Vector3(), target: new THREE.Vector3() };

// ------------------------------------------------------------ jogador local
export function LocalPlayer({ active }: { active: boolean }) {
  const meId = useGame((s) => s.meId);
  // identidade vem do servidor (na reconexão ela prevalece sobre as preferências locais)
  const character = useGame((s) => (s.meId && s.players[s.meId]?.character) || s.character);
  const name = useGame((s) => (s.meId && s.players[s.meId]?.name) || s.name);
  const bubble = useGame((s) => (s.meId ? s.bubbles[s.meId] : undefined));
  const place = useGame((s) => s.place);
  const tables = useGame((s) => s.tables);
  const ref = useRef<THREE.Group>(null);
  const body = useRef<RapierRigidBody>(null);
  const anchor = useRef<THREE.Group>(null);
  // posição só no nascimento: o Rapier reposiciona o corpo sempre que esta prop muda (re-render = teleporte pra trás);
  // depois disso quem move é a física, e reposicionamentos usam local.teleported
  const spawn = useMemo(() => [local.x, 0.9, local.z] as [number, number, number], []);
  const pose = useMemo(newPose, []);
  const { camera, gl } = useThree();
  const st = useRef({ vx: 0, vz: 0, arm: cam.dist, camPos: new THREE.Vector3(2, 3, 13), camTarget: new THREE.Vector3(2, 1.4, 8), blend: 0, mode: 'walk' }).current;

  // mouse: pointer lock para olhar em volta andando; arrastar com botão direito também funciona
  useEffect(() => {
    const el = gl.domElement;
    let dragging = false;
    const sens = () => 0.0026 * useGame.getState().sensitivity;
    const down = (e: PointerEvent) => {
      if (!active) return;
      const seated = !!(useGame.getState().place.tableId || useGame.getState().place.watching);
      if (e.button === 2) dragging = true;
      else if (e.button === 0 && !seated && !document.pointerLockElement) el.requestPointerLock?.()?.catch?.(() => {});
    };
    const move = (e: PointerEvent) => {
      if (document.pointerLockElement === el || dragging) {
        cam.yaw -= e.movementX * sens();
        cam.pitch = Math.max(-0.25, Math.min(1.2, cam.pitch + e.movementY * sens()));
      }
    };
    const upH = () => (dragging = false);
    const wheel = (e: WheelEvent) => {
      if (useGame.getState().place.tableId) cam.fov = Math.max(28, Math.min(55, cam.fov + e.deltaY * 0.02));
      else cam.dist = Math.max(1.6, Math.min(6, cam.dist + e.deltaY * 0.003));
    };
    const ctx = (e: Event) => e.preventDefault();
    el.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', upH);
    el.addEventListener('wheel', wheel, { passive: true });
    el.addEventListener('contextmenu', ctx);
    return () => {
      el.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', upH);
      el.removeEventListener('wheel', wheel);
      el.removeEventListener('contextmenu', ctx);
    };
  }, [gl, active]);

  // ao sentar, solta o mouse para poder clicar nas peças; ao levantar, reposiciona atrás da cadeira
  const prevPlace = useRef(place);
  useEffect(() => {
    const was = prevPlace.current;
    prevPlace.current = place;
    if (place.tableId || place.watching) {
      document.exitPointerLock?.();
      cam.fov = 44;
      if (place.tableId) sfx('sit');
    }
    if (was.tableId && !place.tableId && was.seat !== null) {
      const def = TABLES.find((t) => t.id === was.tableId)!;
      const cap = useGame.getState().tables[def.id]?.capacity ?? def.seats;
      const sp = seatPos(def, visualSeat(def, cap, was.seat));
      const [x, z] = resolve(sp.x - Math.sin(sp.rot) * 0.7, sp.z - Math.cos(sp.rot) * 0.7, 0.3);
      Object.assign(local, { x, z, rot: sp.rot + Math.PI, teleported: true });
      cam.yaw = sp.rot + Math.PI;
    }
    st.blend = 0;
  }, [place, st]);

  useFrame((state, dtRaw) => {
    const dt = Math.min(dtRaw, 0.05);
    const g = ref.current;
    const s = useGame.getState();
    const seatedDef = place.tableId ? TABLES.find((t) => t.id === place.tableId) : undefined;
    const watchDef = place.watching ? TABLES.find((t) => t.id === place.watching) : undefined;
    st.blend = Math.min(1, st.blend + dt * 0.9);

    const desiredPos = new THREE.Vector3();
    const desiredTarget = new THREE.Vector3();

    if (seatedDef || watchDef) {
      st.vx = st.vz = 0;
      body.current?.setLinvel({ x: 0, y: 0, z: 0 }, true);
    }
    if (seatedDef && place.seat !== null) {
      // ---------------- sentado: câmera "de quem está na mesa"
      const cap = tables[seatedDef.id]?.capacity ?? seatedDef.seats;
      const sp = seatPos(seatedDef, visualSeat(seatedDef, cap, place.seat));
      local.x = sp.x;
      local.z = sp.z;
      local.rot = sp.rot;
      const standing = seatedDef.kind === 'sinuca'; // na sinuca se joga em pé
      local.anim = standing ? 'idle' : 'sit';
      pose.anim = local.anim;
      pose.speed = 0;
      pose.hideHead = !standing && st.blend > 0.55;
      if (cameraOverride.active) {
        desiredPos.copy(cameraOverride.pos);
        desiredTarget.copy(cameraOverride.target);
      } else seatCamera(seatedDef, sp, state.clock.elapsedTime, state.pointer, desiredPos, desiredTarget);
    } else if (watchDef) {
      // ---------------- assistindo: órbita lenta, andar sai do modo
      pose.hideHead = false;
      if (['KeyW', 'KeyA', 'KeyS', 'KeyD'].some((k) => keys.has(k))) leaveTable();
      const a = state.clock.elapsedTime * 0.12 + Math.atan2(local.x - watchDef.x, local.z - watchDef.z);
      const r = watchDef.kind === 'sinuca' ? 2.8 : 1.9;
      desiredPos.set(watchDef.x + Math.sin(a) * r, 2.3, watchDef.z + Math.cos(a) * r);
      desiredTarget.set(watchDef.x, 0.75, watchDef.z);
      pose.anim = 'idle';
      pose.speed = 0;
    } else {
      // ---------------- andando em terceira pessoa
      pose.hideHead = false;
      const free = active && !typing();
      const f = free ? (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0) : 0;
      const r = free ? (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0) - (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) : 0;
      const run = keys.has('ShiftLeft') || keys.has('ShiftRight');
      // velocidade comandada (não impulsos): o Rapier integra em passo fixo e resolve as colisões,
      // então quadros longos não fazem o corpo recuar nem saltar
      const len = Math.hypot(f, r) || 1;
      const speed = run ? RUN_SPEED : WALK_SPEED;
      const fx = -Math.sin(cam.yaw), fz = -Math.cos(cam.yaw);
      const tx = ((fx * f - fz * r) / len) * speed;
      const tz = ((fz * f + fx * r) / len) * speed;
      const k = 1 - Math.exp(-dt * (f || r ? 12 : 16)); // aceleração/frenagem rápidas e independentes do FPS
      st.vx += (tx - st.vx) * k;
      st.vz += (tz - st.vz) * k;
      const rb = body.current;
      let realSpeed = 0, vx = 0, vz = 0;
      if (rb) {
        if (local.teleported) {
          rb.setTranslation({ x: local.x, y: 0.8, z: local.z }, true);
          st.vx = st.vz = 0;
          local.teleported = false;
        }
        rb.setLinvel({ x: st.vx, y: Math.min(0, rb.linvel().y), z: st.vz }, true);
        const v = rb.linvel();
        const p = anchor.current ? anchor.current.getWorldPosition(tmpV) : rb.translation();
        local.x = p.x;
        local.z = p.z;
        vx = v.x;
        vz = v.z;
        realSpeed = Math.hypot(vx, vz);
      }
      if (realSpeed > 0.2) {
        const want = Math.atan2(vx, vz);
        let d = want - local.rot;
        d = Math.atan2(Math.sin(d), Math.cos(d));
        local.rot = Math.atan2(Math.sin(local.rot + d * Math.min(1, dt * 10)), Math.cos(local.rot + d * Math.min(1, dt * 10)));
      }
      pose.speed = realSpeed;
      pose.anim = realSpeed > 3 ? 'run' : realSpeed > 0.15 ? 'walk' : 'idle';
      local.anim = pose.anim;

      // câmera em "braço de mola" com colisão contra paredes
      const target = new THREE.Vector3(local.x, 1.45, local.z);
      const dir = new THREE.Vector3(Math.sin(cam.yaw) * Math.cos(cam.pitch), Math.sin(cam.pitch), Math.cos(cam.yaw) * Math.cos(cam.pitch));
      const free3 = rayClear(target.x, target.y, target.z, dir.x, dir.y, dir.z, cam.dist);
      // braço de mola: encolhe rápido (sem atravessar nada) e volta devagar, sem vai-e-vem perto das luminárias
      if (!Number.isFinite(st.arm)) st.arm = cam.dist; // estado antigo preservado pelo HMR
      st.arm += (free3 - st.arm) * Math.min(1, dt * (free3 < st.arm ? 14 : 2.5));
      desiredPos.copy(target).addScaledVector(dir, st.arm);
      desiredTarget.copy(target).add(new THREE.Vector3(0, 0.05, 0));
      cam.fov += (50 - cam.fov) * Math.min(1, dt * 3);

      // mesa mais próxima para interação
      let near: TableDef | null = null, best = INTERACT_DIST;
      for (const t of TABLES) {
        const d = Math.hypot(t.x - local.x, t.z - local.z) - (t.kind === 'sinuca' ? 0.9 : 0);
        if (d < best) (best = d), (near = t);
      }
      const nearId = (near as TableDef | null)?.id ?? null;
      if (s.nearTable !== nearId) s.set({ nearTable: nearId });
      sendMove();
    }
    if ((seatedDef || watchDef) && s.nearTable) s.set({ nearTable: null });

    // suavização: transições lentas entre modos, seguimento firme ao andar
    const k = st.blend < 1 ? 2.2 + st.blend * 4 : seatedDef || watchDef ? 6 : 14;
    st.camPos.lerp(desiredPos, 1 - Math.exp(-dt * k));
    st.camTarget.lerp(desiredTarget, 1 - Math.exp(-dt * (k + 2)));
    if (active) {
      camera.position.copy(st.camPos);
      camera.lookAt(st.camTarget);
      const pc = camera as THREE.PerspectiveCamera;
      if (Math.abs(pc.fov - cam.fov) > 0.05) {
        pc.fov += (cam.fov - pc.fov) * Math.min(1, dt * 6);
        pc.updateProjectionMatrix();
      }
      const fwd = new THREE.Vector3();
      camera.getWorldDirection(fwd);
      setListener(camera.position.x, camera.position.y, camera.position.z, fwd.x, fwd.y, fwd.z);
    }

    if (g) {
      g.position.set(local.x, 0, local.z);
      g.rotation.y = local.rot;
    }
  });

  if (!meId) return null;
  return (
    <>
      {/* passo fixo + interpolação do Rapier: estável mesmo com quedas de FPS */}
      <Physics>
        <BarColliders />
        {/* corpo físico invisível: o avatar visual só copia x/z e gira pela velocidade */}
        <RigidBody ref={body} colliders={false} position={spawn} lockRotations linearDamping={0} ccd>
          <CapsuleCollider args={[0.45, 0.3]} friction={0} />
          {/* âncora interpolada: posição suave em qualquer taxa de quadros */}
          <group ref={anchor} />
        </RigidBody>
      </Physics>
      <group ref={ref}>
        <Avatar id={meId} look={LOOKS[character]} pose={pose} name={name} color={CHAR_COLOR[character]} bubble={bubble} />
      </group>
    </>
  );
}

/** Colisores estáticos do bar: mesma planta (layout.ts) da arte e da câmera. */
function BarColliders() {
  const W = 0.5; // meia-espessura das cercas invisíveis da calçada
  return (
    <RigidBody type="fixed" colliders={false}>
      <CuboidCollider args={[30, 0.5, 30]} position={[0, -0.5, 0]} />
      {BOXES.map((b, i) => (
        <CuboidCollider key={i} args={[(b.maxX - b.minX) / 2, 1.5, (b.maxZ - b.minZ) / 2]} position={[(b.minX + b.maxX) / 2, 1.5, (b.minZ + b.maxZ) / 2]} />
      ))}
      {CIRCLES.map((c, i) => (
        <CylinderCollider key={'c' + i} args={[1.5, c.r]} position={[c.x, 1.5, c.z]} />
      ))}
      <CuboidCollider args={[W, 3, 15]} position={[OUTSIDE.maxX + W, 3, 0]} />
      <CuboidCollider args={[15, 3, W]} position={[0, 3, OUTSIDE.maxZ + W]} />
      <CuboidCollider args={[W, 3, 15]} position={[ROOM.minX - W, 3, 0]} />
      <CuboidCollider args={[15, 3, W]} position={[0, 3, ROOM.minZ - W]} />
    </RigidBody>
  );
}

/** Câmera sentado: atrás da própria cabeça, acima do ombro, olhando o centro da mesa; respiração sutil e olhar com o mouse. */
function seatCamera(def: TableDef, sp: { x: number; z: number; rot: number }, t: number, pointer: THREE.Vector2, pos: THREE.Vector3, target: THREE.Vector3) {
  // olhos à frente do peito: o avatar (cabeça oculta) não tapa a mesa
  const back = def.kind === 'sinuca' ? 0.6 : -0.1;
  const h = def.kind === 'sinuca' ? 1.75 : 1.3;
  const bx = -Math.sin(sp.rot), bz = -Math.cos(sp.rot);
  pos.set(sp.x + bx * back, h + Math.sin(t * 1.6) * 0.006, sp.z + bz * back);
  const side = { x: Math.cos(sp.rot), z: -Math.sin(sp.rot) };
  const lookX = pointer.x * 0.28, lookY = pointer.y * 0.18;
  // mira um pouco além do centro: enquadra as peças e o rosto de quem está à frente
  target.set(def.x - bx * 0.12 + side.x * lookX, 0.78 + lookY, def.z - bz * 0.12 + side.z * lookX);
}
