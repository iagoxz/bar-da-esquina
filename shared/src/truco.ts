// Motor de regras do truco paulista. Puro e determinístico: sem I/O, sem relógio, sem DOM.
// O servidor é a única autoridade que chama `actTruco`. Regras em docs/REGRAS-TRUCO.md.

export type Suit = 'O' | 'E' | 'C' | 'P';
export type Rank = '4' | '5' | '6' | '7' | 'Q' | 'J' | 'K' | 'A' | '2' | '3';
export interface Card {
  r: Rank;
  s: Suit;
}
export type Team = 0 | 1;

export type TrucoAction =
  | { type: 'play'; card: string; hidden?: boolean }
  | { type: 'raise' } // pede truco/6/9/12 ou aumenta ao responder
  | { type: 'accept' }
  | { type: 'run' }
  | { type: 'eleven'; play: boolean }; // decisão da mão de onze

export interface TrucoConfig {
  players: 2 | 4;
  target: number;
}

export interface Play {
  seat: number;
  card: Card;
  hidden: boolean;
}

export interface TrucoLastMove {
  seat: number;
  type: TrucoAction['type'];
  card?: string; // ausente em carta encoberta
  hidden?: boolean;
  play?: boolean; // decisão da mão de onze
  value?: number; // valor pedido no aumento
}

export interface TrucoHandResult {
  winnerTeam: Team | null;
  points: number;
  reason: 'vazas' | 'correu' | 'empate' | 'onze';
  hands: Card[][]; // cartas que ficaram na mão de cada assento (encobertas não são reveladas)
}

export interface PendingRaise {
  by: Team;
  value: number;
  respondSeat: number;
}

export interface TrucoState {
  config: TrucoConfig;
  seed: number;
  handNo: number;
  hands: Card[][];
  deck: Card[]; // resto do baralho (nunca enviado)
  vira: Card;
  played: Play[]; // todas as cartas jogadas na mão
  table: Play[]; // vaza atual
  lastTrick: Play[] | null;
  tricks: (Team | null)[]; // null = empate (cangou)
  turn: number; // quem joga carta
  starter: number; // quem abriu a mão (rodízio)
  stake: number;
  lastRaiser: Team | null;
  pending: PendingRaise | null;
  eleven: { team: Team; seat: number } | null;
  noTruco: boolean;
  scores: [number, number];
  phase: 'playing' | 'handOver' | 'matchOver';
  lastMove: TrucoLastMove | null;
  handResult: TrucoHandResult | null;
  matchWinner: Team | null;
}

export type TablePlay = { seat: number } & (Card | { hidden: true });

export interface TrucoView {
  you: number | null;
  team: Team | null;
  players: number;
  hand: Card[] | null;
  handCounts: number[];
  vira: Card;
  manilha: Rank;
  table: TablePlay[];
  lastTrick: TablePlay[] | null;
  tricks: (Team | null)[];
  stake: number;
  pending: PendingRaise | null;
  eleven: { team: Team; seat: number } | null;
  noTruco: boolean;
  turn: number | null;
  scores: [number, number];
  phase: TrucoState['phase'];
  handNo: number;
  lastMove: TrucoLastMove | null;
  handResult: TrucoHandResult | null;
  matchWinner: Team | null;
  target: number;
}

export const RANKS: Rank[] = ['4', '5', '6', '7', 'Q', 'J', 'K', 'A', '2', '3'];
export const SUITS: Suit[] = ['O', 'E', 'C', 'P'];
const STAKES = [1, 3, 6, 9, 12];

export const cardId = (c: Card) => `${c.r}${c.s}`;
export const teamOf = (seat: number): Team => (seat % 2) as Team;

export function fullDeck(): Card[] {
  return RANKS.flatMap((r) => SUITS.map((s) => ({ r, s })));
}

export function manilhaOf(vira: Card): Rank {
  return RANKS[(RANKS.indexOf(vira.r) + 1) % RANKS.length];
}

/** Força da carta: manilhas 10..13 (por naipe), demais 0..9; encoberta -1. */
export function power(c: Card, manilha: Rank, hidden = false): number {
  if (hidden) return -1;
  return c.r === manilha ? 10 + SUITS.indexOf(c.s) : RANKS.indexOf(c.r);
}

function rng(seed: number) {
  // mulberry32
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function createTruco(config: TrucoConfig, seed: number): TrucoState {
  const s = {
    config,
    seed,
    handNo: 0,
    starter: Math.floor(rng(seed)() * config.players),
    scores: [0, 0],
    phase: 'playing',
    lastMove: null,
    handResult: null,
    matchWinner: null,
  } as unknown as TrucoState;
  dealHand(s);
  return s;
}

function dealHand(s: TrucoState) {
  const r = rng(s.seed + s.handNo * 7919 + 1);
  const deck = fullDeck();
  for (let i = deck.length - 1; i > 0; i--) {
    const j = Math.floor(r() * (i + 1));
    [deck[i], deck[j]] = [deck[j], deck[i]];
  }
  const n = s.config.players;
  s.hands = Array.from({ length: n }, (_, i) => deck.slice(i * 3, i * 3 + 3));
  s.vira = deck[n * 3];
  s.deck = deck.slice(n * 3 + 1);
  s.played = [];
  s.table = [];
  s.lastTrick = null;
  s.tricks = [];
  s.turn = s.starter;
  s.stake = 1;
  s.lastRaiser = null;
  s.pending = null;
  s.eleven = null;
  s.noTruco = false;
  s.lastMove = null;
  s.handResult = null;
  s.phase = 'playing';
  s.handNo++;

  const eleven = s.config.target - 1;
  const at11 = s.scores.map((v) => v === eleven);
  if (at11[0] || at11[1]) s.noTruco = true;
  if (at11[0] !== at11[1]) {
    const team: Team = at11[0] ? 0 : 1;
    // decide o primeiro jogador do time na ordem dos turnos a partir de quem abre
    let seat = s.starter;
    while (teamOf(seat) !== team) seat = (seat + 1) % n;
    s.eleven = { team, seat };
  }
}

/** Assento que deve agir agora (responder aumento, decidir onze ou jogar). */
export function trucoTurn(s: TrucoState): number | null {
  if (s.phase !== 'playing') return null;
  if (s.eleven) return s.eleven.seat;
  if (s.pending) return s.pending.respondSeat;
  return s.turn;
}

const nextStake = (v: number) => STAKES[STAKES.indexOf(v) + 1];

/** Valida e aplica uma ação. Retorna mensagem de erro ou null (e muta o estado). */
export function actTruco(s: TrucoState, seat: number, a: TrucoAction): string | null {
  if (s.phase !== 'playing') return 'A mão não está em andamento.';
  if (trucoTurn(s) !== seat) return 'Não é a sua vez.';
  const n = s.config.players;
  const team = teamOf(seat);

  if (s.eleven) {
    if (a.type !== 'eleven') return 'Decida se joga a mão de onze.';
    s.lastMove = { seat, type: 'eleven', play: !!a.play };
    s.eleven = null;
    if (a.play) s.stake = 3;
    else endHand(s, (1 - team) as Team, 1, 'onze');
    return null;
  }
  if (a.type === 'eleven') return 'Não há mão de onze para decidir.';

  if (s.pending) {
    const p = s.pending;
    if (a.type === 'accept') {
      s.stake = p.value;
      s.lastRaiser = p.by;
      s.pending = null;
      s.lastMove = { seat, type: 'accept', value: p.value };
      return null;
    }
    if (a.type === 'run') {
      s.lastMove = { seat, type: 'run' };
      endHand(s, p.by, s.stake, 'correu');
      return null;
    }
    if (a.type === 'raise') {
      const v = nextStake(p.value);
      if (!v) return 'A aposta já está no máximo (12).';
      s.stake = p.value; // aumentar de volta = aceitar o pedido e pedir mais
      s.lastRaiser = p.by;
      s.pending = { by: team, value: v, respondSeat: (seat + 1) % n };
      s.lastMove = { seat, type: 'raise', value: v };
      return null;
    }
    return 'Responda ao pedido: aceitar, correr ou aumentar.';
  }

  if (a.type === 'raise') {
    if (s.noTruco) return 'Não pode pedir truco nesta mão.';
    const v = nextStake(s.stake);
    if (!v) return 'A aposta já está no máximo (12).';
    if (s.lastRaiser === team) return 'Seu time pediu por último — espere o adversário.';
    s.pending = { by: team, value: v, respondSeat: (seat + 1) % n };
    s.lastMove = { seat, type: 'raise', value: v };
    return null;
  }

  if (a.type === 'play') {
    const hand = s.hands[seat];
    const idx = hand.findIndex((c) => cardId(c) === a.card);
    if (idx < 0) return 'Você não tem essa carta.';
    const hidden = !!a.hidden;
    if (hidden && s.tricks.length === 0) return 'Só pode jogar encoberta a partir da 2ª vaza.';
    const [card] = hand.splice(idx, 1);
    const play = { seat, card, hidden };
    s.played.push(play);
    s.table.push(play);
    s.lastMove = hidden ? { seat, type: 'play', hidden } : { seat, type: 'play', card: a.card };
    if (s.table.length < n) {
      s.turn = (seat + 1) % n;
      return null;
    }
    resolveTrick(s);
    return null;
  }
  return 'Ação desconhecida.';
}

function resolveTrick(s: TrucoState) {
  const m = manilhaOf(s.vira);
  const pw = s.table.map((p) => power(p.card, m, p.hidden));
  const max = Math.max(...pw);
  const top = s.table.filter((_, i) => pw[i] === max);
  const teams = new Set(top.map((p) => teamOf(p.seat)));
  s.tricks.push(teams.size === 1 ? teamOf(top[0].seat) : null);
  // abre a próxima quem jogou primeiro a carta mais forte (vale também no empate)
  s.turn = top[0].seat;
  s.lastTrick = s.table;
  s.table = [];
  const w = handWinner(s.tricks);
  if (w !== undefined) endHand(s, w, w === null ? 0 : s.stake, w === null ? 'empate' : 'vazas');
}

/** undefined = mão continua; null = ninguém pontua (três empates). */
export function handWinner(t: (Team | null)[]): Team | null | undefined {
  for (const team of [0, 1] as Team[]) if (t.filter((x) => x === team).length >= 2) return team;
  if (t.length < 2) return undefined;
  const [a, b, c] = t;
  if (a === null && b !== null) return b; // 1ª cangou: quem ganhar a 2ª leva
  if (a !== null && b === null) return a; // 2ª cangou: leva quem ganhou a 1ª
  if (t.length < 3) return undefined;
  if (c !== null) return c;
  return a ?? null; // 3ª cangou: leva quem ganhou a 1ª; tudo empatado = ninguém
}

function endHand(s: TrucoState, winner: Team | null, points: number, reason: TrucoHandResult['reason']) {
  if (winner !== null) s.scores[winner] += points;
  s.handResult = { winnerTeam: winner, points, reason, hands: s.hands.map((h) => [...h]) };
  s.pending = null;
  s.eleven = null;
  s.starter = (s.starter + 1) % s.config.players;
  const champ = s.scores.findIndex((v) => v >= s.config.target);
  s.phase = champ >= 0 ? 'matchOver' : 'handOver';
  s.matchWinner = champ >= 0 ? (champ as Team) : null;
}

export function nextHandTruco(s: TrucoState) {
  if (s.phase === 'handOver') dealHand(s);
}

/** Jogada automática para timeout: decide onze jogando, aceita aumento,
 *  joga a carta mais fraca que ganha a vaza, senão a mais fraca. */
export function autoTruco(s: TrucoState, seat: number): TrucoAction {
  if (s.eleven?.seat === seat) return { type: 'eleven', play: true };
  if (s.pending?.respondSeat === seat) return { type: 'accept' };
  const m = manilhaOf(s.vira);
  const best = Math.max(-1, ...s.table.map((p) => power(p.card, m, p.hidden)));
  const hand = [...s.hands[seat]].sort((x, y) => power(x, m) - power(y, m));
  const card = hand.find((c) => power(c, m) > best) ?? hand[0];
  return { type: 'play', card: card ? cardId(card) : '' };
}

const showPlay = (p: Play): TablePlay => (p.hidden ? { seat: p.seat, hidden: true } : { seat: p.seat, ...p.card });

export function viewTruco(s: TrucoState, seat: number | null): TrucoView {
  return {
    you: seat,
    team: seat === null ? null : teamOf(seat),
    players: s.config.players,
    hand: seat === null ? null : s.hands[seat].map((c) => ({ ...c })),
    handCounts: s.hands.map((h) => h.length),
    vira: { ...s.vira },
    manilha: manilhaOf(s.vira),
    table: s.table.map(showPlay),
    lastTrick: s.lastTrick && s.lastTrick.map(showPlay),
    tricks: [...s.tricks],
    stake: s.stake,
    pending: s.pending && { ...s.pending },
    eleven: s.eleven && { ...s.eleven },
    noTruco: s.noTruco,
    turn: trucoTurn(s),
    scores: [...s.scores],
    phase: s.phase,
    handNo: s.handNo,
    lastMove: s.lastMove,
    handResult: s.handResult,
    matchWinner: s.matchWinner,
    target: s.config.target,
  };
}
