// Contrato compartilhado entre cliente e servidor: tipos do protocolo, layout do bar,
// personagens e o registro de modalidades. Nada aqui depende de React, Three ou Socket.IO.
import {
  actDomino,
  autoDomino,
  createDomino,
  nextHand,
  viewDomino,
  type DominoAction,
  type DominoConfig,
  type DominoState,
  type DominoView,
} from './domino.ts';

export * from './domino.ts';
export * from './truco.ts';
export * from './sinuca.ts';
import {
  actSinuca, autoSinuca, createSinuca, sinucaTurn, viewSinuca,
  type SinucaAction, type SinucaConfig, type SinucaState, type SinucaView,
} from './sinuca.ts';
import {
  actTruco, autoTruco, createTruco, nextHandTruco, teamOf, trucoTurn, viewTruco,
  type TrucoAction, type TrucoConfig, type TrucoState, type TrucoView,
} from './truco.ts';

// ---------------------------------------------------------------- personagens
export type CharacterId = 'ze' | 'cida' | 'biscoito';

export interface CharacterDef {
  id: CharacterId;
  name: string;
  title: string;
  bio: string;
  catchphrase: string;
  ability: { name: string; game: GameKind; desc: string };
}

export const CHARACTERS: CharacterDef[] = [
  {
    id: 'ze',
    name: 'Seu Zé',
    title: 'O dono do bar',
    bio: 'Abriu o bar em 1987 e nunca tirou o pano de prato do ombro. Sabe o fiado de cada um de cabeça.',
    catchphrase: 'Fiado só amanhã!',
    ability: {
      name: 'Conta Pendurada',
      game: 'truco',
      desc: 'Uma vez por partida, espia uma carta aleatória do adversário da direita.',
    },
  },
  {
    id: 'cida',
    name: 'Dona Cida',
    title: 'A aposentada do dominó',
    bio: 'Joga dominó todo dia às 15h desde a aposentadoria. Conta as peças melhor que calculadora.',
    catchphrase: 'Bateu, meu filho!',
    ability: {
      name: 'Memória de Elefante',
      game: 'domino',
      desc: 'Uma vez por partida, mostra quantas peças de cada número ainda não apareceram.',
    },
  },
  {
    id: 'biscoito',
    name: 'Biscoito',
    title: 'O malandro da sinuca',
    bio: 'Ninguém sabe o nome verdadeiro. Chega de chinelo, sai com a mesa ganha.',
    catchphrase: 'Essa é de tabela!',
    ability: {
      name: 'Mestre da Tabela',
      game: 'sinuca',
      desc: 'Uma vez por partida, mostra a trajetória com uma tabela extra. Ajuda a mirar, não garante.',
    },
  },
];

// ---------------------------------------------------------------- layout do bar
export type GameKind = 'domino' | 'truco' | 'sinuca';

export const GAME_LABEL: Record<GameKind, string> = { domino: 'Dominó', truco: 'Truco', sinuca: 'Sinuca' };

export interface TableDef {
  id: string;
  kind: GameKind;
  label: string;
  x: number;
  z: number;
  seats: number;
}

export const TABLES: TableDef[] = [
  { id: 'dom-1', kind: 'domino', label: 'Dominó 1', x: -6.4, z: -0.6, seats: 4 },
  { id: 'dom-2', kind: 'domino', label: 'Dominó 2', x: -6.4, z: 3.6, seats: 4 },
  { id: 'dom-3', kind: 'domino', label: 'Dominó 3', x: -2.8, z: 1.6, seats: 4 },
  { id: 'tru-1', kind: 'truco', label: 'Truco 1', x: 0.8, z: -1.4, seats: 4 },
  { id: 'tru-2', kind: 'truco', label: 'Truco 2', x: 0.8, z: 4.2, seats: 4 },
  { id: 'sin-1', kind: 'sinuca', label: 'Sinuca 1', x: 5.2, z: -3.4, seats: 2 },
  { id: 'sin-2', kind: 'sinuca', label: 'Sinuca 2', x: 5.2, z: 1.8, seats: 2 },
];

export const SEAT_DIST = 0.95;
/** Posição do assento i (ordem anti-horária vista de cima = ordem dos turnos). */
export function seatPos(t: TableDef, i: number) {
  const a = (i / t.seats) * Math.PI * 2;
  const d = t.kind === 'sinuca' ? 1.9 : SEAT_DIST;
  const x = t.x + Math.sin(a) * d;
  const z = t.z + Math.cos(a) * d;
  return { x, z, rot: Math.atan2(t.x - x, t.z - z) };
}

/** Distância máxima para interagir com uma mesa (validada no servidor). */
export const INTERACT_DIST = 2.6;
export const WALK_SPEED = 2.6;
export const RUN_SPEED = 4.6;
export const SPAWN = { x: 2, z: 8.6 };

// ---------------------------------------------------------------- modalidades
/** Contrato que toda modalidade implementa. O servidor só conhece esta interface. */
export interface GameModule<S, A, V, C> {
  kind: GameKind;
  minPlayers: number;
  maxPlayers: number;
  /** quantidades de jogadores aceitas (ex.: truco = 2 ou 4) */
  playerCounts: number[];
  parseConfig(raw: unknown, players: number): C;
  create(config: C, seed: number): S;
  act(state: S, seat: number, action: A): string | null;
  auto(state: S, seat: number): A;
  view(state: S, seat: number | null): V;
  turn(state: S): number | null;
  /** ms até o servidor avançar sozinho (ex.: próxima rodada); null = nada pendente. */
  advanceIn(state: S): number | null;
  advance(state: S): void;
  over(state: S): boolean;
  /** fim de rodada/partida para o bar reagir (texto, assentos vencedores); null enquanto não acabou */
  outcome(state: S, nameOf: (seat: number) => string): { text: string; winners: number[]; match: boolean } | null;
}

export const dominoModule: GameModule<DominoState, DominoAction, DominoView, DominoConfig> = {
  kind: 'domino',
  minPlayers: 2,
  maxPlayers: 4,
  playerCounts: [2, 3, 4],
  parseConfig(raw, players) {
    const r = (raw ?? {}) as Partial<DominoConfig>;
    const target = [50, 100, 150].includes(Number(r.target)) ? Number(r.target) : 50;
    return { players, target };
  },
  create: createDomino,
  act: actDomino,
  auto: autoDomino,
  view: viewDomino,
  turn: (s) => (s.phase === 'playing' ? s.turn : null),
  advanceIn: (s) => (s.phase === 'handOver' ? 6000 : null),
  advance: nextHand,
  over: (s) => s.phase === 'matchOver',
  outcome(s, nameOf) {
    if (s.phase === 'matchOver' && s.matchWinner !== null)
      return { text: `${nameOf(s.matchWinner)} venceu a partida!`, winners: [s.matchWinner], match: true };
    const hr = s.handResult;
    if (s.phase !== 'handOver' || !hr) return null;
    if (hr.winner === null) return { text: 'Mesa fechada, empate!', winners: [], match: false };
    return { text: `${nameOf(hr.winner)} ${hr.reason === 'batida' ? 'bateu' : 'ganhou na fechada'}! +${hr.points}`, winners: [hr.winner], match: false };
  },
};

const teamSeats = (players: number, team: number) => Array.from({ length: players }, (_, i) => i).filter((i) => teamOf(i) === team);
const teamNames = (players: number, team: number, nameOf: (seat: number) => string) =>
  teamSeats(players, team).map(nameOf).join(' e ');

export const trucoModule: GameModule<TrucoState, TrucoAction, TrucoView, TrucoConfig> = {
  kind: 'truco',
  minPlayers: 2,
  maxPlayers: 4,
  playerCounts: [2, 4],
  parseConfig(raw, players) {
    const r = (raw ?? {}) as Partial<TrucoConfig>;
    const target = [12, 24].includes(Number(r.target)) ? Number(r.target) : 12;
    return { players: players === 4 ? 4 : 2, target };
  },
  create: createTruco,
  act: actTruco,
  auto: autoTruco,
  view: viewTruco,
  turn: trucoTurn,
  advanceIn: (s) => (s.phase === 'handOver' ? 4500 : null),
  advance: nextHandTruco,
  over: (s) => s.phase === 'matchOver',
  outcome(s, nameOf) {
    const n = s.config.players;
    if (s.phase === 'matchOver' && s.matchWinner !== null)
      return { text: `${teamNames(n, s.matchWinner, nameOf)} ${n === 4 ? 'venceram' : 'venceu'} o truco!`, winners: teamSeats(n, s.matchWinner), match: true };
    const hr = s.handResult;
    if (s.phase !== 'handOver' || !hr) return null;
    if (hr.winnerTeam === null) return { text: 'Cangou! Ninguém pontua.', winners: [], match: false };
    const who = teamNames(n, hr.winnerTeam, nameOf);
    const why = hr.reason === 'correu' ? ' (o outro lado correu)' : hr.reason === 'onze' ? ' (correram na mão de onze)' : '';
    return { text: `${who} +${hr.points}${why}`, winners: teamSeats(n, hr.winnerTeam), match: false };
  },
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const sinucaModule: GameModule<SinucaState, SinucaAction, SinucaView, SinucaConfig> = {
  kind: 'sinuca',
  minPlayers: 2,
  maxPlayers: 2,
  playerCounts: [2],
  parseConfig(raw) {
    const races = Math.floor(Number((raw as { races?: number } | null)?.races) || 1);
    return { players: 2, races: Math.max(1, Math.min(9, races)) };
  },
  create: createSinuca,
  act: actSinuca,
  auto: autoSinuca,
  view: viewSinuca,
  turn: sinucaTurn,
  advanceIn: () => null,
  advance: () => {},
  over: (s) => s.phase === 'matchOver',
  outcome(s, nameOf) {
    if (s.phase !== 'matchOver' || s.matchWinner === null) return null;
    return { text: `${nameOf(s.matchWinner)} venceu na sinuca!`, winners: [s.matchWinner], match: true };
  },
};

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export const GAMES: Partial<Record<GameKind, GameModule<any, any, any, any>>> = { domino: dominoModule, truco: trucoModule, sinuca: sinucaModule };

// ---------------------------------------------------------------- protocolo
export type Anim = 'idle' | 'walk' | 'run' | 'sit';

export interface PlayerInfo {
  id: string;
  name: string;
  character: CharacterId;
  online: boolean;
}

/** x, z, rot, anim — enviado compacto a 15 Hz. */
export type PlayerSnap = [id: string, x: number, z: number, rot: number, anim: Anim];

export interface RoomConfig {
  players: number;
  target?: number;
  races?: number; // sinuca: partidas para vencer
  spectators: boolean;
}

export type TableStatus = 'livre' | 'aguardando' | 'jogando';

export interface TableState {
  id: string;
  status: TableStatus;
  seats: (string | null)[];
  ready: boolean[];
  capacity: number; // assentos utilizáveis nesta sala
  isPrivate: boolean;
  spectators: boolean;
  watchers: number;
  hostId: string | null;
  config: RoomConfig | null;
  turnDeadline: number | null; // epoch ms
}

export type ChatChannel = 'bar' | 'table';
export interface ChatMsg {
  id: number;
  channel: ChatChannel;
  tableId?: string;
  from: string;
  name: string;
  character: CharacterId;
  text: string;
  at: number;
}

export const QUICK_PHRASES = [
  'Boa!',
  'Quase!',
  'Essa foi por pouco!',
  'Pediu água!',
  'Valeu!',
  'Bora revanche!',
  'Tá valendo!',
  'Olha a jogada!',
] as const;
export const EMOJIS = ['🍺', '😂', '😱', '👏', '🔥', '😤', '🙏', '🎉'] as const;

export type Ack<T = object> = ({ ok: true } & T) | { ok: false; error: string };

export interface Welcome {
  you: PlayerInfo;
  players: PlayerInfo[];
  tables: TableState[];
  chat: ChatMsg[];
  snaps: PlayerSnap[];
}

export interface GameEvent {
  tableId: string;
  type: 'start' | 'play' | 'handOver' | 'matchOver' | 'aborted';
  by?: string;
  text: string;
  winners?: string[];
  losers?: string[];
}

export interface ClientToServer {
  hello(p: { token: string; name: string; character: CharacterId }, ack: (r: Ack<Welcome>) => void): void;
  move(s: { x: number; z: number; rot: number; anim: Anim }): void;
  chat(p: { channel: ChatChannel; text: string }, ack: (r: Ack) => void): void;
  emote(p: { text: string }): void;
  'table:sit'(p: { tableId: string; code?: string }, ack: (r: Ack<{ seat: number }>) => void): void;
  'table:watch'(p: { tableId: string }, ack: (r: Ack) => void): void;
  'table:leave'(): void;
  'table:ready'(p: { ready: boolean }): void;
  'mm:find'(p: { kind: GameKind }, ack: (r: Ack<{ tableId: string; seat: number }>) => void): void;
  'room:create'(
    p: { kind: GameKind; config: RoomConfig },
    ack: (r: Ack<{ tableId: string; seat: number; code: string }>) => void,
  ): void;
  'room:join'(p: { code: string }, ack: (r: Ack<{ tableId: string; seat: number }>) => void): void;
  'game:action'(p: { action: unknown }, ack: (r: Ack) => void): void;
}

export interface ServerToClient {
  snaps(s: PlayerSnap[]): void;
  'player:join'(p: PlayerInfo): void;
  'player:leave'(id: string): void;
  tables(t: TableState[]): void;
  chat(m: ChatMsg): void;
  emote(p: { id: string; text: string }): void;
  'game:state'(p: { tableId: string; view: unknown } | null): void;
  'game:event'(e: GameEvent): void;
  /** Servidor moveu o jogador (sentou/levantou/reconectou). */
  place(p: { tableId: string | null; seat: number | null; watching: string | null }): void;
}

// ---------------------------------------------------------------- utilidades de validação
export function cleanText(raw: unknown, max: number): string {
  if (typeof raw !== 'string') return '';
  // remove caracteres de controle e espaços repetidos; React escapa HTML na renderização
  return raw
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

export function cleanName(raw: unknown): string {
  return cleanText(raw, 16).replace(/[^\p{L}\p{N} ._-]/gu, '');
}

/** Em salas com 2 jogadores numa mesa de 4, eles sentam frente a frente. */
export function visualSeat(t: TableDef, capacity: number, seat: number) {
  return t.seats === 4 && capacity === 2 ? seat * 2 : seat;
}
