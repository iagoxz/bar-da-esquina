// Motor da sinuca (bola 8). Puro e determinístico: sem I/O, sem relógio, sem DOM.
// A física roda SÓ no servidor; o cliente apenas reproduz `lastShot.frames`.
// Regras e modelo físico documentados em docs/REGRAS-SINUCA.md.

// ---------------------------------------------------------------- mesa (metros, origem no centro)
export const TABLE_W = 1.08; // largura da área de jogo: x ∈ [-0.54, 0.54]
export const TABLE_L = 2.18; // comprimento: z ∈ [-1.09, 1.09]
export const BALL_R = 0.028;
const HW = TABLE_W / 2;
const HL = TABLE_L / 2;
/** Caçapas: centro e raio de captura (o centro da bola entrando no raio = caiu). */
export const POCKETS: readonly { x: number; z: number; r: number }[] = [
  { x: -HW, z: -HL, r: 0.05 },
  { x: HW, z: -HL, r: 0.05 },
  { x: -HW, z: 0, r: 0.045 },
  { x: HW, z: 0, r: 0.045 },
  { x: -HW, z: HL, r: 0.05 },
  { x: HW, z: HL, r: 0.05 },
];
export const HEAD_SPOT = { x: 0, z: 0.6 }; // cabeceira: branca na saída
export const FOOT_SPOT = { x: 0, z: -0.6 }; // ápice do triângulo

/** Parâmetros físicos (calibração em um lugar só). */
export const PHYS = {
  tick: 1 / 120, // passo base; subdividido para nenhuma bola andar mais que R/2 por subpasso
  fps: 30, // amostragem dos quadros de replay
  maxSpeed: 7, // m/s com power = 1 (saída forte de verdade)
  rollDecel: 0.32, // m/s²: pano rápido; uma tacada média atravessa a mesa e volta
  stopSpeed: 0.005, // m/s: abaixo disso a bola para
  ballE: 0.95, // restituição bola-bola
  cushionE: 0.8, // restituição da tabela
  spinXAngle: 0.25, // rad somados ao ângulo de saída da 1ª tabela da branca com spinX = ±1
  spinYFactor: 0.5, // follow/draw: fração da velocidade de impacto devolvida na direção original
  cornerMouth: 0.07, // abertura (sem tabela) junto às caçapas de canto, medida a partir do canto
  sideMouth: 0.05, // meia-abertura das caçapas do meio
  maxTime: 20, // s
};

// ---------------------------------------------------------------- tipos
export type Group = 'solids' | 'stripes';

export interface Ball {
  id: number; // 0 = branca, 1–7 lisas, 8 preta, 9–15 listradas
  x: number;
  z: number;
  pocketed: boolean;
}

export interface Shot {
  angle: number;
  power: number;
  spinX: number;
  spinY: number;
}

export type FrameBall = [id: number, x: number, z: number];
export interface ShotFrame {
  t: number;
  b: FrameBall[];
}

export interface ShotEvents {
  firstHit: number | null; // primeira bola tocada pela branca
  pocketed: { id: number; t: number; pocket: number }[]; // pocket = índice em POCKETS
  cuePocketed: boolean;
  cushions: number; // toques em tabela (todas as bolas)
  railAfterHit: boolean; // alguma bola tocou tabela depois do primeiro contato
}

export interface ShotSim {
  start: FrameBall[]; // posições de todas as bolas em jogo antes da tacada
  frames: ShotFrame[]; // 30 Hz; só bolas que se moveram desde o quadro anterior
  duration: number;
  events: ShotEvents;
}

export type SinucaAction =
  | { type: 'shoot'; angle: number; power: number; spinX?: number; spinY?: number }
  | { type: 'place'; x: number; z: number }; // só com bola na mão

export interface SinucaConfig {
  players: 2;
  races?: number; // partidas a vencer (corrida até N); padrão 1
}

export interface SinucaLastShot extends ShotSim {
  seat: number;
  shotNo: number;
  rackNo: number;
  shot: Shot;
  foul: string | null;
  result: string; // texto curto, ex.: "Falta: branca na caçapa"
}

export interface SinucaState {
  config: { players: 2; races: number };
  seed: number;
  phase: 'playing' | 'matchOver';
  balls: Ball[];
  groups: (Group | null)[];
  turn: number;
  ballInHand: boolean;
  isBreak: boolean; // próxima tacada é a saída
  breaker: number;
  shotNo: number;
  rackNo: number;
  wins: number[];
  lastShot: SinucaLastShot | null;
  lastMove: { seat: number; type: SinucaAction['type'] } | null;
  matchWinner: number | null;
  handResult: null; // reservado
}

export interface SinucaView {
  you: number | null;
  phase: SinucaState['phase'];
  balls: Ball[];
  groups: (Group | null)[];
  turn: number;
  ballInHand: boolean;
  isBreak: boolean;
  shotNo: number;
  rackNo: number;
  wins: number[];
  races: number;
  lastShot: SinucaLastShot | null;
  lastMove: SinucaState['lastMove'];
  matchWinner: number | null;
  handResult: null;
}

// ---------------------------------------------------------------- utilidades
export const groupOf = (id: number): Group | null => (id >= 1 && id <= 7 ? 'solids' : id >= 9 ? 'stripes' : null);
const fin = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const r4 = (v: number) => Math.round(v * 1e4) / 1e4;

function rng(seed: number) {
  // mulberry32 (mesmo do dominó)
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const XL = HW - BALL_R; // limite do centro da bola junto à tabela
const ZL = HL - BALL_R;
const inMouthX = (z: number) => Math.abs(z) > HL - PHYS.cornerMouth || Math.abs(z) < PHYS.sideMouth; // tabela lateral ausente
const inMouthZ = (x: number) => Math.abs(x) > HW - PHYS.cornerMouth; // tabela de fundo ausente

function nearestPocket(x: number, z: number) {
  let best = 0;
  let bd = Infinity;
  POCKETS.forEach((p, k) => {
    const d = (p.x - x) ** 2 + (p.z - z) ** 2;
    if (d < bd) (bd = d), (best = k);
  });
  return best;
}

function clampOnTable(b: Ball) {
  const xl = inMouthX(b.z) ? HW : XL;
  const zl = inMouthZ(b.x) ? HL : ZL;
  b.x = Math.max(-xl, Math.min(xl, b.x));
  b.z = Math.max(-zl, Math.min(zl, b.z));
}

/** Motivo pelo qual a branca não pode ficar em (x, z), ou null se o ponto está livre. */
export function placeError(balls: readonly Ball[], x: number, z: number): string | null {
  if (!fin(x) || !fin(z)) return 'Posição inválida.';
  if (Math.abs(x) > XL || Math.abs(z) > ZL) return 'Fora da mesa.';
  if (POCKETS.some((p) => (p.x - x) ** 2 + (p.z - z) ** 2 < (p.r + BALL_R) ** 2)) return 'Muito perto da caçapa.';
  if (balls.some((b) => b.id !== 0 && !b.pocketed && (b.x - x) ** 2 + (b.z - z) ** 2 < (2 * BALL_R) ** 2))
    return 'Já tem uma bola aí.';
  return null;
}

/** Ponto livre mais perto de (x, z), procurando em espiral (determinístico). */
export function freeSpot(balls: readonly Ball[], x: number, z: number) {
  for (let r = 0; r < 2.5; r += 0.02)
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      const px = x + Math.sin(a) * r;
      const pz = z + Math.cos(a) * r;
      if (!placeError(balls, px, pz)) return { x: px, z: pz };
      if (r === 0) break;
    }
  return { x, z }; // inalcançável com no máximo 16 bolas
}

// ---------------------------------------------------------------- física
/**
 * Simula uma tacada inteira a partir da branca (id 0). Muta `balls` (posição final e `pocketed`).
 * `onTick` recebe as velocidades a cada passo base (usado nos testes de energia).
 */
export function simulateShot(
  balls: Ball[],
  shot: Shot,
  onTick?: (t: number, vx: readonly number[], vz: readonly number[]) => void,
): ShotSim {
  const n = balls.length;
  const vx: number[] = Array(n).fill(0);
  const vz: number[] = Array(n).fill(0);
  const ci = balls.findIndex((b) => b.id === 0);
  const dx0 = Math.sin(shot.angle);
  const dz0 = Math.cos(shot.angle);
  const v0 = shot.power * PHYS.maxSpeed;
  vx[ci] = dx0 * v0;
  vz[ci] = dz0 * v0;

  const ev: ShotEvents = { firstHit: null, pocketed: [], cuePocketed: false, cushions: 0, railAfterHit: false };
  let cueRail = false;
  const start: FrameBall[] = balls.filter((b) => !b.pocketed).map((b) => [b.id, r4(b.x), r4(b.z)]);
  const last = new Map(start.map((f) => [f[0], f]));
  const frames: ShotFrame[] = [];
  const emit = (t: number) => {
    const b: FrameBall[] = [];
    for (const ball of balls) {
      if (ball.pocketed) continue;
      const f: FrameBall = [ball.id, r4(ball.x), r4(ball.z)];
      const l = last.get(ball.id);
      if (!l || l[1] !== f[1] || l[2] !== f[2]) b.push(f), last.set(ball.id, f);
    }
    if (b.length) frames.push({ t: r4(t), b });
  };

  const pocket = (i: number, k: number, t: number) => {
    const b = balls[i];
    b.pocketed = true;
    b.x = POCKETS[k].x;
    b.z = POCKETS[k].z;
    vx[i] = vz[i] = 0;
    ev.pocketed.push({ id: b.id, t: r4(t), pocket: k });
    if (b.id === 0) ev.cuePocketed = true;
  };

  const cushion = (i: number) => {
    ev.cushions++;
    if (ev.firstHit !== null) ev.railAfterHit = true;
    if (i !== ci || cueRail) return false;
    cueRail = true;
    return true; // primeira tabela da branca: aplicar efeito lateral
  };

  const english = (i: number, normalX: boolean, sign: number) => {
    // gira a velocidade de saída por spinX·spinXAngle (mesma convenção de `angle`), se continuar saindo da tabela
    const d = shot.spinX * PHYS.spinXAngle;
    if (!d) return;
    const c = Math.cos(d);
    const s = Math.sin(d);
    const nx = vx[i] * c + vz[i] * s;
    const nz = vz[i] * c - vx[i] * s;
    if ((normalX ? nx : nz) * sign < 0) (vx[i] = nx), (vz[i] = nz);
  };

  const rails = (i: number, t: number) => {
    const b = balls[i];
    for (let k = 0; k < POCKETS.length; k++) {
      const p = POCKETS[k];
      if ((b.x - p.x) ** 2 + (b.z - p.z) ** 2 < p.r * p.r) return pocket(i, k, t);
    }
    const ax = Math.abs(b.x);
    const az = Math.abs(b.z);
    if (ax > XL) {
      const sx = Math.sign(b.x);
      if (inMouthX(b.z)) {
        if (ax > HW) return pocket(i, nearestPocket(b.x, b.z), t); // passou da boca: cai
      } else {
        b.x = sx * XL;
        if (vx[i] * sx > 0) {
          vx[i] = -vx[i] * PHYS.cushionE;
          if (cushion(i)) english(i, true, sx);
        }
      }
    }
    if (az > ZL) {
      const sz = Math.sign(b.z);
      if (inMouthZ(b.x)) {
        if (az > HL) return pocket(i, nearestPocket(b.x, b.z), t);
      } else {
        b.z = sz * ZL;
        if (vz[i] * sz > 0) {
          vz[i] = -vz[i] * PHYS.cushionE;
          if (cushion(i)) english(i, false, sz);
        }
      }
    }
  };

  const D2 = (2 * BALL_R) ** 2;
  const step = (dt: number, t: number) => {
    for (let i = 0; i < n; i++) {
      if (balls[i].pocketed || (vx[i] === 0 && vz[i] === 0)) continue;
      balls[i].x += vx[i] * dt;
      balls[i].z += vz[i] * dt;
      const sp = Math.sqrt(vx[i] * vx[i] + vz[i] * vz[i]);
      const ns = sp - PHYS.rollDecel * dt;
      if (ns <= PHYS.stopSpeed) vx[i] = vz[i] = 0;
      else (vx[i] *= ns / sp), (vz[i] *= ns / sp);
      rails(i, t);
    }
    for (let i = 0; i < n; i++) {
      const a = balls[i];
      if (a.pocketed) continue;
      for (let j = i + 1; j < n; j++) {
        const b = balls[j];
        if (b.pocketed || (vx[i] === 0 && vz[i] === 0 && vx[j] === 0 && vz[j] === 0)) continue;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const d2 = dx * dx + dz * dz;
        if (d2 >= D2 || d2 === 0) continue;
        const d = Math.sqrt(d2);
        const nx = dx / d;
        const nz = dz / d;
        const ov = (2 * BALL_R - d) / 2;
        a.x -= nx * ov;
        a.z -= nz * ov;
        b.x += nx * ov;
        b.z += nz * ov;
        const vrel = (vx[i] - vx[j]) * nx + (vz[i] - vz[j]) * nz;
        if (vrel <= 0) continue;
        const first = ev.firstHit === null && (i === ci || j === ci);
        const hitSpeed = first ? Math.sqrt(vx[ci] ** 2 + vz[ci] ** 2) : 0;
        if (first) ev.firstHit = (i === ci ? b : a).id;
        const jm = ((1 + PHYS.ballE) / 2) * vrel;
        vx[i] -= jm * nx;
        vz[i] -= jm * nz;
        vx[j] += jm * nx;
        vz[j] += jm * nz;
        if (first && shot.spinY) {
          // follow (+) / draw (−): a rotação guardada na branca vira velocidade na direção original
          const k = shot.spinY * PHYS.spinYFactor * hitSpeed;
          vx[ci] += dx0 * k;
          vz[ci] += dz0 * k;
        }
      }
    }
  };

  const tpf = Math.round(1 / (PHYS.tick * PHYS.fps));
  const maxTicks = Math.round(PHYS.maxTime / PHYS.tick);
  let tick = 0;
  for (;;) {
    let maxV = 0;
    for (let i = 0; i < n; i++) if (!balls[i].pocketed) maxV = Math.max(maxV, Math.sqrt(vx[i] ** 2 + vz[i] ** 2));
    if (maxV === 0) break;
    if (tick >= maxTicks) {
      vx.fill(0);
      vz.fill(0);
      break;
    }
    const steps = Math.max(1, Math.ceil((maxV * PHYS.tick) / (BALL_R / 2)));
    const dt = PHYS.tick / steps;
    for (let s = 1; s <= steps; s++) step(dt, (tick + s / steps) * PHYS.tick);
    tick++;
    onTick?.(tick * PHYS.tick, vx, vz);
    if (tick % tpf === 0) emit(tick * PHYS.tick);
  }

  // acomoda micro-sobreposições restantes para o estado final ficar limpo
  for (let it = 0; it < 30; it++) {
    let moved = false;
    for (let i = 0; i < n; i++)
      for (let j = i + 1; j < n; j++) {
        const a = balls[i];
        const b = balls[j];
        if (a.pocketed || b.pocketed) continue;
        const dx = b.x - a.x;
        const dz = b.z - a.z;
        const d = Math.sqrt(dx * dx + dz * dz);
        if (d >= 2 * BALL_R - 1e-9) continue;
        const nx = d ? dx / d : 1;
        const nz = d ? dz / d : 0;
        const ov = (2 * BALL_R - d) / 2 + 1e-7;
        a.x -= nx * ov;
        a.z -= nz * ov;
        b.x += nx * ov;
        b.z += nz * ov;
        clampOnTable(a);
        clampOnTable(b);
        moved = true;
      }
    if (!moved) break;
  }
  const duration = tick * PHYS.tick;
  emit(duration);
  return { start, frames, duration: r4(duration), events: ev };
}

// ---------------------------------------------------------------- regras
function rack(s: SinucaState) {
  s.rackNo++;
  const r = rng(s.seed + s.rackNo * 7919);
  const shuffle = <T>(a: T[]) => {
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(r() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  };
  const D = 2 * BALL_R + 0.0002; // folga de 0,2 mm entre bolas do triângulo
  const slots: { x: number; z: number }[] = [];
  for (let row = 0; row < 5; row++)
    for (let i = 0; i <= row; i++)
      slots.push({ x: (i - row / 2) * D, z: FOOT_SPOT.z - (row * D * Math.sqrt(3)) / 2 });
  const solids = shuffle([2, 3, 4, 5, 6, 7]);
  const stripes = shuffle([9, 10, 11, 12, 13, 14, 15]);
  const solidLeft = r() < 0.5;
  const c10 = (solidLeft ? solids : stripes).pop()!;
  const c14 = (solidLeft ? stripes : solids).pop()!;
  const rest = shuffle([...solids, ...stripes]);
  const order = [1]; // ápice: 1; centro (slot 4): 8; cantos do fundo: uma de cada grupo
  for (let k = 1; k < 15; k++) order.push(k === 4 ? 8 : k === 10 ? c10 : k === 14 ? c14 : rest.pop()!);
  s.balls = [{ id: 0, x: HEAD_SPOT.x, z: HEAD_SPOT.z, pocketed: false }];
  order.forEach((id, k) => s.balls.push({ id, x: slots[k].x, z: slots[k].z, pocketed: false }));
  s.balls.sort((a, b) => a.id - b.id);
  s.groups = [null, null];
  s.turn = s.breaker;
  s.ballInHand = false;
  s.isBreak = true;
}

export function createSinuca(config: SinucaConfig, seed: number): SinucaState {
  const races = Math.max(1, Math.min(9, Math.floor(Number(config.races) || 1)));
  const s: SinucaState = {
    config: { players: 2, races },
    seed,
    phase: 'playing',
    balls: [],
    groups: [null, null],
    turn: 0,
    ballInHand: false,
    isBreak: true,
    breaker: rng(seed)() < 0.5 ? 0 : 1,
    shotNo: 0,
    rackNo: 0,
    wins: [0, 0],
    lastShot: null,
    lastMove: null,
    matchWinner: null,
    handResult: null,
  };
  rack(s);
  return s;
}

/** Bolas que o jogador ainda precisa encaçapar antes da 8 (mesa aberta = todas menos a 8). */
function ownLeft(s: SinucaState, seat: number) {
  const g = s.groups[seat];
  return s.balls.filter((b) => !b.pocketed && b.id !== 0 && b.id !== 8 && (g === null || groupOf(b.id) === g));
}

/** Bolas que o jogador pode acertar primeiro nesta tacada. */
export function legalTargets(s: SinucaState, seat: number): Ball[] {
  const own = ownLeft(s, seat);
  return own.length ? own : s.balls.filter((b) => b.id === 8 && !b.pocketed);
}

const GROUP_NAME: Record<Group, string> = { solids: 'lisas', stripes: 'listradas' };

/** Valida e aplica uma ação. Retorna mensagem de erro ou null (e muta o estado). */
export function actSinuca(s: SinucaState, seat: number, a: SinucaAction): string | null {
  if (s.phase !== 'playing') return 'A partida acabou.';
  if (s.turn !== seat) return 'Não é a sua vez.';
  if (!a || typeof a !== 'object') return 'Ação inválida.';
  const cue = s.balls.find((b) => b.id === 0)!;

  if (a.type === 'place') {
    if (!s.ballInHand) return 'Você não está com a bola na mão.';
    const err = placeError(s.balls, a.x, a.z);
    if (err) return err;
    cue.x = a.x;
    cue.z = a.z;
    cue.pocketed = false;
    s.ballInHand = false;
    s.lastMove = { seat, type: 'place' };
    return null;
  }
  if (a.type !== 'shoot') return 'Ação desconhecida.';

  const spinX = a.spinX ?? 0;
  const spinY = a.spinY ?? 0;
  if (!fin(a.angle)) return 'Ângulo inválido.';
  if (!fin(a.power) || a.power < 0 || a.power > 1) return 'Força deve estar entre 0 e 1.';
  if (!fin(spinX) || !fin(spinY) || Math.abs(spinX) > 1 || Math.abs(spinY) > 1) return 'Efeito deve estar entre -1 e 1.';
  const shot: Shot = { angle: a.angle, power: a.power, spinX, spinY };

  const opp = 1 - seat;
  const breakShot = s.isBreak;
  const legalFirst = legalTargets(s, seat).map((b) => b.id);
  const clearedBefore = ownLeft(s, seat).length === 0;
  s.ballInHand = false;
  s.isBreak = false;
  s.shotNo++;
  const sim = simulateShot(s.balls, shot);
  const ev = sim.events;
  const pots = ev.pocketed.map((p) => p.id).filter((id) => id !== 0);
  const objPots = pots.filter((id) => id !== 8);

  let foul: string | null = null;
  if (ev.cuePocketed) foul = 'branca na caçapa';
  else if (ev.firstHit === null) foul = 'a branca não tocou nenhuma bola';
  else if (!legalFirst.includes(ev.firstHit))
    foul = ev.firstHit === 8 ? 'tocou na 8 antes da hora' : 'tocou primeiro na bola do adversário';
  else if (!ev.railAfterHit && pots.length === 0) foul = 'nenhuma bola tocou a tabela';

  const parts: string[] = [];
  if (foul) parts.push(`Falta: ${foul}`);
  else if (objPots.length) parts.push(`Encaçapou ${objPots.join(', ')}`);

  let rackWinner: number | null = null;
  if (pots.includes(8)) {
    const win = !foul && clearedBefore;
    rackWinner = win ? seat : opp;
    parts.push(win ? 'Matou a 8 — vitória!' : foul ? 'Falta com a 8 — derrota' : '8 antes da hora — derrota');
  } else {
    if (!foul && !breakShot && s.groups[seat] === null && objPots.length) {
      const kinds = [...new Set(objPots.map(groupOf))] as Group[];
      if (kinds.length === 1) {
        s.groups[seat] = kinds[0];
        s.groups[opp] = kinds[0] === 'solids' ? 'stripes' : 'solids';
        parts.push(`Ficou com as ${GROUP_NAME[kinds[0]]}`);
      }
    }
    const g = s.groups[seat];
    const keep = !foul && objPots.some((id) => g === null || groupOf(id) === g);
    if (foul) {
      s.turn = opp;
      s.ballInHand = true;
      if (cue.pocketed) Object.assign(cue, freeSpot(s.balls, HEAD_SPOT.x, HEAD_SPOT.z), { pocketed: false });
    } else if (!keep) {
      s.turn = opp;
      if (!objPots.length) parts.push('Nada caiu');
    } else parts.push('joga de novo');
  }

  s.lastShot = { ...sim, seat, shotNo: s.shotNo, rackNo: s.rackNo, shot, foul, result: parts.join(' · ') };
  s.lastMove = { seat, type: 'shoot' };
  if (rackWinner !== null) {
    s.wins[rackWinner]++;
    if (s.wins[rackWinner] >= s.config.races) {
      s.phase = 'matchOver';
      s.matchWinner = rackWinner;
    } else {
      s.breaker = 1 - s.breaker; // saída alterna entre as partidas
      rack(s);
    }
  }
  return null;
}

/**
 * Jogada automática (tempo estourado): com bola na mão, devolve a branca à cabeceira;
 * senão mira (bola fantasma) na bola válida mais próxima, rumo à caçapa de corte mais fino, com força 0,5.
 */
export function autoSinuca(s: SinucaState, seat: number): SinucaAction {
  if (s.ballInHand) {
    const p = freeSpot(s.balls, HEAD_SPOT.x, HEAD_SPOT.z);
    return { type: 'place', x: p.x, z: p.z };
  }
  const cue = s.balls.find((b) => b.id === 0)!;
  const dist = (b: Ball) => (b.x - cue.x) ** 2 + (b.z - cue.z) ** 2;
  const target = legalTargets(s, seat).sort((a, b) => dist(a) - dist(b))[0];
  if (!target) return { type: 'shoot', angle: 0, power: 0.5 };
  let aim = { x: target.x - cue.x, z: target.z - cue.z };
  let bestCos = 0.2; // cortes mais finos que ~78° não valem: mira no centro da bola
  for (const p of POCKETS) {
    const ux = p.x - target.x;
    const uz = p.z - target.z;
    const ul = Math.hypot(ux, uz);
    const gx = target.x - (ux / ul) * 2 * BALL_R - cue.x;
    const gz = target.z - (uz / ul) * 2 * BALL_R - cue.z;
    const cos = (gx * ux + gz * uz) / (Math.hypot(gx, gz) * ul);
    if (cos > bestCos) (bestCos = cos), (aim = { x: gx, z: gz });
  }
  return { type: 'shoot', angle: Math.atan2(aim.x, aim.z), power: 0.5 };
}

export function viewSinuca(s: SinucaState, seat: number | null): SinucaView {
  return {
    you: seat,
    phase: s.phase,
    balls: s.balls.map((b) => ({ ...b })),
    groups: [...s.groups],
    turn: s.turn,
    ballInHand: s.ballInHand,
    isBreak: s.isBreak,
    shotNo: s.shotNo,
    rackNo: s.rackNo,
    wins: [...s.wins],
    races: s.config.races,
    lastShot: s.lastShot, // imutável depois de criado
    lastMove: s.lastMove,
    matchWinner: s.matchWinner,
    handResult: s.handResult,
  };
}

export function sinucaTurn(s: SinucaState): number | null {
  return s.phase === 'playing' ? s.turn : null;
}
