// Motor de regras do dominó. Puro e determinístico: sem I/O, sem relógio, sem DOM.
// O servidor é a única autoridade que chama `act`; o cliente usa só `legalPlays` para destacar peças.
// Variante documentada em docs/REGRAS-DOMINO.md.

export type Tile = readonly [number, number];
export type Side = 'left' | 'right';

export type DominoAction =
  | { type: 'play'; tile: Tile; side: Side }
  | { type: 'draw' }
  | { type: 'pass' };

export interface DominoConfig {
  players: number; // 2..4
  target: number; // pontos para vencer a partida
}

export interface HandResult {
  winner: number | null; // null = empate no fechamento
  reason: 'batida' | 'fechada';
  points: number;
  pips: number[]; // pontos na mão de cada um ao fim
  hands: Tile[][]; // mãos reveladas ao fim da rodada
}

export interface LastMove {
  seat: number;
  type: DominoAction['type'];
  tile?: Tile;
  side?: Side;
}

export interface DominoState {
  config: DominoConfig;
  hands: Tile[][];
  boneyard: Tile[];
  chain: Tile[]; // orientada: chain[i][1] === chain[i+1][0]
  anchor: number; // índice da peça de abertura na corrente (para o layout visual)
  turn: number;
  scores: number[];
  phase: 'playing' | 'handOver' | 'matchOver';
  handNo: number;
  starter: number;
  mustStart: Tile | null; // 1ª rodada: quem tem a maior carroça abre com ela
  passes: number;
  lastMove: LastMove | null;
  handResult: HandResult | null;
  matchWinner: number | null;
  seed: number;
}

export interface DominoView {
  you: number | null;
  hand: Tile[] | null;
  anchor: number;
  handCounts: number[];
  boneyard: number;
  chain: Tile[];
  turn: number;
  scores: number[];
  phase: DominoState['phase'];
  handNo: number;
  mustStart: Tile | null;
  lastMove: LastMove | null;
  handResult: HandResult | null;
  matchWinner: number | null;
  target: number;
}

export const HAND_SIZE = 7;

export function fullSet(): Tile[] {
  const s: Tile[] = [];
  for (let a = 0; a <= 6; a++) for (let b = a; b <= 6; b++) s.push([a, b]);
  return s;
}

const sameTile = (x: Tile, y: Tile) =>
  (x[0] === y[0] && x[1] === y[1]) || (x[0] === y[1] && x[1] === y[0]);
export const pips = (h: readonly Tile[]) => h.reduce((n, t) => n + t[0] + t[1], 0);

function rng(seed: number) {
  // mulberry32
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function ends(chain: readonly Tile[]): [number, number] | null {
  return chain.length ? [chain[0][0], chain[chain.length - 1][1]] : null;
}

/** Todas as jogadas válidas para uma mão contra a mesa atual. */
export function legalPlays(
  hand: readonly Tile[],
  chain: readonly Tile[],
  mustStart: Tile | null = null,
): { tile: Tile; side: Side }[] {
  const e = ends(chain);
  if (!e) {
    const opts = mustStart ? hand.filter((t) => sameTile(t, mustStart)) : hand;
    return opts.map((tile) => ({ tile, side: 'right' as Side }));
  }
  const out: { tile: Tile; side: Side }[] = [];
  for (const tile of hand) {
    if (tile.includes(e[0])) out.push({ tile, side: 'left' });
    if (tile.includes(e[1])) out.push({ tile, side: 'right' });
  }
  return out;
}

export function createDomino(config: DominoConfig, seed: number): DominoState {
  const s: DominoState = {
    config,
    hands: [],
    boneyard: [],
    chain: [],
    anchor: 0,
    turn: 0,
    scores: Array(config.players).fill(0),
    phase: 'playing',
    handNo: 0,
    starter: 0,
    mustStart: null,
    passes: 0,
    lastMove: null,
    handResult: null,
    matchWinner: null,
    seed,
  };
  dealHand(s);
  return s;
}

function dealHand(s: DominoState) {
  const r = rng(s.seed + s.handNo * 7919);
  const deck = fullSet();
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  const n = s.config.players;
  s.hands = Array.from({ length: n }, (_, i) => deck.slice(i * HAND_SIZE, (i + 1) * HAND_SIZE));
  s.boneyard = deck.slice(n * HAND_SIZE);
  s.chain = [];
  s.anchor = 0;
  s.passes = 0;
  s.lastMove = null;
  s.handResult = null;
  s.phase = 'playing';
  s.handNo++;

  if (s.handNo === 1) {
    // Abre quem tiver a maior carroça; sem carroças, a peça mais pesada.
    let best: { seat: number; tile: Tile; score: number } | null = null;
    s.hands.forEach((h, seat) =>
      h.forEach((t) => {
        const score = (t[0] === t[1] ? 100 : 0) + t[0] + t[1];
        if (!best || score > best.score) best = { seat, tile: t, score };
      }),
    );
    s.starter = best!.seat;
    s.mustStart = best!.tile;
  } else {
    s.mustStart = null;
  }
  s.turn = s.starter;
}

export function canAct(s: DominoState, seat: number) {
  return s.phase === 'playing' && s.turn === seat;
}

/** Valida e aplica uma ação. Retorna mensagem de erro ou null (e muta o estado). */
export function actDomino(s: DominoState, seat: number, a: DominoAction): string | null {
  if (s.phase !== 'playing') return 'A rodada não está em andamento.';
  if (s.turn !== seat) return 'Não é a sua vez.';
  const hand = s.hands[seat];
  const legal = legalPlays(hand, s.chain, s.mustStart);

  if (a.type === 'play') {
    if (!Array.isArray(a.tile) || a.tile.length !== 2) return 'Peça inválida.';
    const idx = hand.findIndex((t) => sameTile(t, a.tile));
    if (idx < 0) return 'Você não tem essa peça.';
    const t = hand[idx];
    const e = ends(s.chain);
    if (!e && s.mustStart && !sameTile(t, s.mustStart))
      return `A rodada abre com a carroça ${s.mustStart[0]}|${s.mustStart[1]}.`;
    if (e && !t.includes(a.side === 'left' ? e[0] : e[1])) return 'Essa peça não encaixa nessa ponta.';
    hand.splice(idx, 1);
    if (!e) s.chain.push(t);
    else if (a.side === 'left') {
      s.chain.unshift(t[1] === e[0] ? t : [t[1], t[0]]);
      s.anchor++;
    }
    else s.chain.push(t[0] === e[1] ? t : [t[1], t[0]]);
    s.mustStart = null;
    s.passes = 0;
    s.lastMove = { seat, type: 'play', tile: t, side: a.side };
    if (hand.length === 0) return endHand(s, seat, 'batida'), null;
    s.turn = (seat + 1) % s.config.players;
    return null;
  }

  if (a.type === 'draw') {
    if (legal.length) return 'Você tem jogada — não pode comprar.';
    if (!s.boneyard.length) return 'O monte acabou — passe a vez.';
    hand.push(s.boneyard.pop()!);
    s.lastMove = { seat, type: 'draw' };
    return null;
  }

  if (a.type === 'pass') {
    if (legal.length) return 'Você tem jogada — não pode passar.';
    if (s.boneyard.length) return 'Ainda há peças no monte — compre.';
    s.passes++;
    s.lastMove = { seat, type: 'pass' };
    if (s.passes >= s.config.players) return endHand(s, null, 'fechada'), null;
    s.turn = (seat + 1) % s.config.players;
    return null;
  }
  return 'Ação desconhecida.';
}

function endHand(s: DominoState, winner: number | null, reason: HandResult['reason']) {
  const p = s.hands.map(pips);
  if (reason === 'fechada') {
    const min = Math.min(...p);
    const lowest = p.flatMap((v, i) => (v === min ? [i] : []));
    winner = lowest.length === 1 ? lowest[0] : null;
  }
  const points = winner === null ? 0 : p.reduce((n, v, i) => (i === winner ? n : n + v), 0);
  if (winner !== null) s.scores[winner] += points;
  s.handResult = { winner, reason, points, pips: p, hands: s.hands.map((h) => [...h]) };
  if (winner !== null) s.starter = winner;
  else s.starter = (s.starter + 1) % s.config.players;
  const champ = s.scores.findIndex((v) => v >= s.config.target);
  s.phase = champ >= 0 ? 'matchOver' : 'handOver';
  s.matchWinner = champ >= 0 ? champ : null;
}

export function nextHand(s: DominoState) {
  if (s.phase === 'handOver') dealHand(s);
}

/** Jogada automática usada quando o tempo do turno estoura (ou por bots no futuro). */
export function autoDomino(s: DominoState, seat: number): DominoAction {
  const legal = legalPlays(s.hands[seat], s.chain, s.mustStart);
  if (legal.length) return { type: 'play', ...legal[0] };
  return s.boneyard.length ? { type: 'draw' } : { type: 'pass' };
}

export function viewDomino(s: DominoState, seat: number | null): DominoView {
  return {
    you: seat,
    hand: seat === null ? null : [...s.hands[seat]],
    anchor: s.anchor,
    handCounts: s.hands.map((h) => h.length),
    boneyard: s.boneyard.length,
    chain: [...s.chain],
    turn: s.turn,
    scores: [...s.scores],
    phase: s.phase,
    handNo: s.handNo,
    mustStart: s.mustStart,
    lastMove: s.lastMove,
    handResult: s.handResult,
    matchWinner: s.matchWinner,
    target: s.config.target,
  };
}
