// Planta do bar em metros. Usada pela arte (Bar.tsx) e pela colisão (mesma fonte = nada desalinhado).
import { TABLES } from '@bar/shared';

export const ROOM = { minX: -9, maxX: 9, minZ: -7, maxZ: 7, h: 3.4 };
export const FRONT_DOOR = { minX: -1.2, maxX: 5.2 }; // porta de enrolar em z = 7
export const SIDE_DOOR = { minZ: 2.4, maxZ: 6.2 }; // porta lateral em x = 9
export const OUTSIDE = { maxX: 12.6, maxZ: 11.6 };

export const COUNTER = { minX: -8.9, maxX: -3.2, minZ: -5.0, maxZ: -4.3, h: 1.08 };
export const COUNTER_RETURN = { minX: -3.9, maxX: -3.2, minZ: -7, maxZ: -4.3, h: 1.08 };
export const FRIDGE = { minX: -2.7, maxX: -0.5, minZ: -7, maxZ: -6.25, h: 2.0 };
export const JUKEBOX = { x: 2.7, z: -6.55 };
export const TV = { x: 0.9, y: 2.45, z: -6.82 };
export const STOOLS = [-8.0, -6.8, -5.6, -4.4].map((x) => ({ x, z: -3.85 }));
export const OUT_TABLE = { x: -4.6, z: 9.3 };
export const FANS = [
  { x: -8.86, z: 1.5, rotY: Math.PI / 2 },
  { x: 8.86, z: -2.2, rotY: -Math.PI / 2 },
];

export interface Box { minX: number; maxX: number; minZ: number; maxZ: number; h: number; y0?: number }
export interface Circle { x: number; z: number; r: number }

const T = 0.2; // espessura da parede
const wall = (minX: number, maxX: number, minZ: number, maxZ: number): Box => ({ minX, maxX, minZ, maxZ, h: ROOM.h });

export const BOXES: Box[] = [
  wall(ROOM.minX - T, ROOM.maxX + T, ROOM.minZ - T, ROOM.minZ), // fundo
  wall(ROOM.minX - T, ROOM.minX, ROOM.minZ, OUTSIDE.maxZ), // esquerda (continua como muro do vizinho)
  wall(ROOM.minX, FRONT_DOOR.minX, ROOM.maxZ, ROOM.maxZ + T), // frente esq.
  wall(FRONT_DOOR.maxX, ROOM.maxX + T, ROOM.maxZ, ROOM.maxZ + T), // frente dir.
  wall(ROOM.maxX, ROOM.maxX + T, ROOM.minZ, SIDE_DOOR.minZ), // lateral
  wall(ROOM.maxX, ROOM.maxX + T, SIDE_DOOR.maxZ, ROOM.maxZ), // lateral
  wall(ROOM.maxX + T, OUTSIDE.maxX, ROOM.minZ - T, ROOM.minZ), // muro do vizinho no fundo
  COUNTER,
  COUNTER_RETURN,
  FRIDGE,
  { minX: JUKEBOX.x - 0.45, maxX: JUKEBOX.x + 0.45, minZ: -7, maxZ: -6.2, h: 1.6 },
  { minX: 6.6, maxX: 8.9, minZ: -6.9, maxZ: -6.0, h: 1.4 }, // engradados
  ...TABLES.filter((t) => t.kind === 'sinuca').map((t) => ({ minX: t.x - 0.72, maxX: t.x + 0.72, minZ: t.z - 1.28, maxZ: t.z + 1.28, h: 0.85 })),
];

/** Só para a câmera (o jogador passa por baixo): toldo e vergas sobre as portas. */
export const CAMERA_BOXES: Box[] = [
  { minX: FRONT_DOOR.minX - 0.4, maxX: FRONT_DOOR.maxX + 0.4, minZ: ROOM.maxZ, maxZ: ROOM.maxZ + 1.45, y0: 2.3, h: 3.05 },
  { minX: FRONT_DOOR.minX, maxX: FRONT_DOOR.maxX, minZ: ROOM.maxZ - 0.05, maxZ: ROOM.maxZ + 0.6, y0: 2.45, h: ROOM.h + 1 },
  { minX: ROOM.maxX - 0.05, maxX: ROOM.maxX + 0.6, minZ: SIDE_DOOR.minZ, maxZ: SIDE_DOOR.maxZ, y0: 2.45, h: ROOM.h + 1 },
  // luminárias penduradas (descem até ~2 m): a câmera desvia em vez de atravessar
  ...TABLES.map((t) =>
    t.kind === 'sinuca'
      ? { minX: t.x - 0.3, maxX: t.x + 0.3, minZ: t.z - 0.95, maxZ: t.z + 0.95, y0: 1.95, h: ROOM.h }
      : { minX: t.x - 0.32, maxX: t.x + 0.32, minZ: t.z - 0.32, maxZ: t.z + 0.32, y0: 1.95, h: ROOM.h },
  ),
];

export const CIRCLES: Circle[] = [
  ...TABLES.filter((t) => t.kind !== 'sinuca').map((t) => ({ x: t.x, z: t.z, r: 0.62 })),
  ...STOOLS.map((s) => ({ ...s, r: 0.34 })), // banquinho + quem senta nele (o Juvenal fica num deles)
  { ...OUT_TABLE, r: 0.9 },
  { x: 11.8, z: 11.2, r: 0.15 }, // poste
  { x: 11.7, z: 9.4, r: 0.35 }, // orelhão
  { x: -0.7, z: 6.6, r: 0.25 }, // vasos
  { x: 8.55, z: 6.6, r: 0.25 },
];

export const BOUNDS = { minX: ROOM.minX + 0.3, maxX: OUTSIDE.maxX - 0.3, minZ: ROOM.minZ + 0.3, maxZ: OUTSIDE.maxZ - 0.3 };

/** Empurra um círculo (jogador) para fora dos colisores. */
export function resolve(x: number, z: number, r: number): [number, number] {
  for (let iter = 0; iter < 3; iter++) {
    for (const b of BOXES) {
      const cx = Math.max(b.minX, Math.min(x, b.maxX));
      const cz = Math.max(b.minZ, Math.min(z, b.maxZ));
      const dx = x - cx, dz = z - cz, d2 = dx * dx + dz * dz;
      if (d2 < r * r) {
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2), push = r - d;
          x += (dx / d) * push;
          z += (dz / d) * push;
        } else {
          // centro dentro da caixa: sai pelo lado mais próximo
          const opts = [x - b.minX + r, b.maxX - x + r, z - b.minZ + r, b.maxZ - z + r];
          const m = Math.min(...opts);
          if (m === opts[0]) x = b.minX - r;
          else if (m === opts[1]) x = b.maxX + r;
          else if (m === opts[2]) z = b.minZ - r;
          else z = b.maxZ + r;
        }
      }
    }
    for (const c of CIRCLES) {
      const dx = x - c.x, dz = z - c.z, d = Math.hypot(dx, dz), min = r + c.r;
      if (d < min && d > 1e-6) {
        x = c.x + (dx / d) * min;
        z = c.z + (dz / d) * min;
      }
    }
  }
  return [Math.max(BOUNDS.minX, Math.min(BOUNDS.maxX, x)), Math.max(BOUNDS.minZ, Math.min(BOUNDS.maxZ, z))];
}

/** Distância livre ao longo de um raio 3D (para a câmera não atravessar paredes). */
export function rayClear(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number) {
  let best = max;
  for (const b of [...BOXES, ...CAMERA_BOXES]) {
    // slab test com y de b.y0 (padrão 0) a b.h
    let t0 = 0, t1 = best;
    const axes: [number, number, number, number][] = [
      [ox, dx, b.minX, b.maxX],
      [oy, dy, b.y0 ?? 0, b.h],
      [oz, dz, b.minZ, b.maxZ],
    ];
    let hit = true;
    for (const [o, d, lo, hi] of axes) {
      if (Math.abs(d) < 1e-9) {
        if (o < lo || o > hi) { hit = false; break; }
        continue;
      }
      let a = (lo - o) / d, c = (hi - o) / d;
      if (a > c) [a, c] = [c, a];
      t0 = Math.max(t0, a);
      t1 = Math.min(t1, c);
      if (t0 > t1) { hit = false; break; }
    }
    if (hit && t0 < best) best = t0;
  }
  // teto interno
  if (dy > 0 && ox > ROOM.minX && ox < ROOM.maxX && oz > ROOM.minZ && oz < ROOM.maxZ) best = Math.min(best, (ROOM.h - 0.15 - oy) / dy);
  // nunca cola na cabeça do personagem: abaixo de ~0,7 m a câmera fica mais atrapalhando do que ajudando
  return Math.max(0.7, best - 0.2);
}
