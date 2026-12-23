// Estado do cliente (Zustand) + conexão Colyseus (sala única "bar"). O servidor é a autoridade;
// aqui só guardamos o que ele mandou e expomos ações que viram mensagens para ele.
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { Client, type Room } from '@colyseus/sdk';
import type {
  Ack,
  Anim,
  CharacterId,
  ChatChannel,
  ChatMsg,
  DominoView,
  GameEvent,
  GameKind,
  PlayerInfo,
  RoomConfig,
  TableState,
} from '@bar/shared';

export type Quality = 'baixa' | 'media' | 'alta';
export type Modal = null | 'find' | 'create' | 'code' | 'chars' | 'settings' | 'players';
export type GameView = DominoView & { order: string[] };

interface Prefs {
  name: string;
  character: CharacterId;
  quality: Quality;
  music: number;
  sfx: number;
  sensitivity: number;
  muted: string[];
  seenHelp: boolean;
}

interface State extends Prefs {
  token: string;
  screen: 'menu' | 'bar';
  conn: 'offline' | 'connecting' | 'online' | 'reconnecting';
  meId: string | null;
  players: Record<string, PlayerInfo>;
  tables: Record<string, TableState>;
  chat: ChatMsg[];
  chatTab: ChatChannel;
  unread: Record<ChatChannel, number>;
  place: { tableId: string | null; seat: number | null; watching: string | null };
  game: { tableId: string; view: GameView } | null;
  nearTable: string | null;
  bubbles: Record<string, { text: string; at: number }>;
  toasts: { id: number; text: string; kind: 'info' | 'error' | 'win' }[];
  mm: { state: 'idle' | 'searching' | 'error'; kind?: GameKind; msg?: string };
  lastCode: string | null;
  modal: Modal;
  set: (p: Partial<State>) => void;
}

const randomToken = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
// um token por aba (sessionStorage): duas abas = dois jogadores; recarregar a aba = reconectar no mesmo lugar
const tabToken = sessionStorage.getItem('bar-token') ?? randomToken();
sessionStorage.setItem('bar-token', tabToken);

export const useGame = create<State>()(
  persist(
    (set) => ({
      token: tabToken,
      name: '',
      character: 'ze',
      quality: 'media',
      music: 0.5,
      sfx: 0.8,
      sensitivity: 1,
      muted: [],
      seenHelp: false,
      screen: 'menu',
      conn: 'offline',
      meId: null,
      players: {},
      tables: {},
      chat: [],
      chatTab: 'bar',
      unread: { bar: 0, table: 0 },
      place: { tableId: null, seat: null, watching: null },
      game: null,
      nearTable: null,
      bubbles: {},
      toasts: [],
      mm: { state: 'idle' },
      lastCode: null,
      modal: null,
      set: (p) => set(p),
    }),
    {
      name: 'bar-da-esquina',
      partialize: (s): Prefs => ({
        name: s.name,
        character: s.character,
        quality: s.quality,
        music: s.music,
        sfx: s.sfx,
        sensitivity: s.sensitivity,
        muted: s.muted,
        seenHelp: s.seenHelp,
      }),
    },
  ),
);

const G = () => useGame.getState();

// ------------------------------------------------------------ buffers de movimento (fora do React)
export interface Snap { t: number; x: number; z: number; rot: number; anim: Anim }
export const snapBuffers = new Map<string, Snap[]>();
/** Posição local autoritativa do próprio jogador (a cena lê/escreve sem re-render). */
export const local = { x: 2, z: 8.6, rot: Math.PI, anim: 'idle' as Anim, teleported: true, resync: false };

/** Eventos efêmeros para a cena (NPCs, sons) sem passar pelo React. */
type Listener = (e: GameEvent) => void;
const listeners = new Set<Listener>();
export const onGameEvent = (l: Listener) => (listeners.add(l), () => void listeners.delete(l));

// ------------------------------------------------------------ conexão
// em dev o Vite (5173) serve a página e o servidor do jogo roda em outra porta; em produção é a mesma origem
const ENDPOINT = import.meta.env.DEV
  ? `${location.protocol}//${location.hostname}:${import.meta.env.VITE_SERVER_PORT ?? 3001}`
  : location.origin;
let room: Room | null = null;
let leaving = false; // saída voluntária (voltar ao menu): não tenta reconectar
let toastId = 0;
const online = () => !!room?.connection.isOpen;

export function toast(text: string, kind: 'info' | 'error' | 'win' = 'info') {
  const id = ++toastId;
  G().set({ toasts: [...G().toasts.slice(-3), { id, text, kind }] });
  setTimeout(() => G().set({ toasts: G().toasts.filter((t) => t.id !== id) }), kind === 'error' ? 4000 : 5000);
}

/** Mensagem com resposta: o handler do servidor retorna o Ack. */
async function call<T extends object>(ev: string, arg?: unknown): Promise<Ack<T>> {
  if (!online()) return { ok: false, error: 'Sem conexão com o bar.' };
  try {
    return (await room!.request(ev, arg ?? {}, { timeout: 8000 })) as Ack<T>;
  } catch {
    return { ok: false, error: online() ? 'O servidor demorou a responder.' : 'Sem conexão com o bar.' };
  }
}
const send = (ev: string, arg?: unknown) => online() && room!.send(ev, arg ?? {});

async function hello(): Promise<boolean> {
  const s = G();
  const r = await call<import('@bar/shared').Welcome>('hello', { token: s.token, name: s.name, character: s.character });
  if (!r.ok) {
    // queda no meio da apresentação: a reconexão tenta de novo
    if (!online()) return false;
    toast(r.error, 'error');
    leaveBar();
    return false;
  }
  snapBuffers.clear();
  for (const [id, x, z, rot, anim] of r.snaps) {
    snapBuffers.set(id, [{ t: performance.now(), x, z, rot, anim }]);
    if (id === r.you.id) Object.assign(local, { x, z, rot, teleported: true });
  }
  useGame.setState({
    conn: 'online',
    meId: r.you.id,
    // o servidor reenvia "place"/"game:state" logo depois se ainda houver mesa; senão estamos de pé
    place: { tableId: null, seat: null, watching: null },
    game: null,
    players: Object.fromEntries(r.players.map((p) => [p.id, p])),
    tables: Object.fromEntries(r.tables.map((t) => [t.id, t])),
    chat: r.chat,
  });
  return true;
}

function bind(r: Room) {
  r.reconnection.enabled = false; // a identidade é o token: numa queda entramos de novo e o servidor devolve o lugar
  r.onMessage('snaps', (list: import('@bar/shared').PlayerSnap[]) => {
    const now = performance.now();
    for (const [id, x, z, rot, anim] of list) {
      const b = snapBuffers.get(id) ?? [];
      b.push({ t: now, x, z, rot, anim });
      if (b.length > 20) b.shift();
      snapBuffers.set(id, b);
    }
  });
  r.onMessage('player:join', (p: PlayerInfo) => {
    G().set({ players: { ...G().players, [p.id]: p } });
  });
  r.onMessage('player:leave', (id: string) => {
    const { [id]: _, ...rest } = G().players;
    snapBuffers.delete(id);
    G().set({ players: rest });
  });
  r.onMessage('tables', (list: TableState[]) => G().set({ tables: Object.fromEntries(list.map((t) => [t.id, t])) }));
  r.onMessage('chat', (m: ChatMsg) => {
    const s = G();
    if (s.muted.includes(m.from) || s.chat.some((c) => c.id === m.id)) return;
    const unread = { ...s.unread };
    if (m.from !== s.meId) unread[m.channel]++;
    s.set({ chat: [...s.chat.slice(-120), m], unread, bubbles: { ...s.bubbles, [m.from]: { text: m.text, at: Date.now() } } });
  });
  r.onMessage('emote', ({ id, text }: { id: string; text: string }) => {
    if (G().muted.includes(id)) return;
    G().set({ bubbles: { ...G().bubbles, [id]: { text, at: Date.now() } } });
  });
  r.onMessage('place', (p: State['place']) => {
    const s = G();
    if (!p.tableId && !p.watching) s.set({ chat: s.chat.filter((m) => m.channel === 'bar') });
    s.set({ place: p, chatTab: p.tableId || p.watching ? 'table' : 'bar', game: p.tableId || p.watching ? s.game : null });
    local.resync = true; // o servidor reposicionou o jogador (sentou/levantou)
  });
  r.onMessage('game:state', (g: State['game']) => G().set({ game: g ?? null }));
  r.onMessage('game:event', (e: GameEvent) => {
    listeners.forEach((l) => l(e));
    const s = G();
    const mine = e.tableId === (s.place.tableId ?? s.place.watching);
    if (e.type !== 'play' && (mine || e.type === 'start')) toast(e.text, e.type === 'matchOver' ? 'win' : 'info');
  });
  r.onLeave(() => {
    if (room !== r || leaving) return;
    // queda de rede ou servidor reiniciado por atualização de código: entra de novo até conseguir
    G().set({ conn: 'reconnecting' });
    room = null;
    void (async () => {
      while (!leaving && !room) {
        await new Promise((ok) => setTimeout(ok, 1000));
        if (leaving) return;
        if (await join()) await hello();
      }
    })();
  });
}

async function join(): Promise<boolean> {
  try {
    const r = await new Client(ENDPOINT).joinOrCreate('bar');
    if (leaving) return void r.leave(), false;
    room = r;
    bind(r);
    return true;
  } catch {
    return false;
  }
}

export async function connect(): Promise<boolean> {
  if (online()) return true;
  leaving = false;
  G().set({ conn: 'connecting' });
  // o servidor pode estar reiniciando (atualização de código): tenta por até 10 s
  const until = Date.now() + 10_000;
  while (!(await join())) {
    if (leaving) return false;
    if (Date.now() > until) {
      toast('Não consegui chegar no bar. O servidor está rodando?', 'error');
      G().set({ conn: 'offline' });
      return false;
    }
    await new Promise((ok) => setTimeout(ok, 800));
  }
  return hello();
}

export function leaveBar() {
  leaving = true;
  void room?.leave();
  room = null;
  useGame.setState({ screen: 'menu', conn: 'offline', place: { tableId: null, seat: null, watching: null }, game: null, chat: [], players: {} });
}

// ------------------------------------------------------------ ações
let lastSent = 0;
export function sendMove() {
  const now = performance.now();
  if (!online() || now - lastSent < 66) return;
  lastSent = now;
  send('move', { x: local.x, z: local.z, rot: local.rot, anim: local.anim });
}

export async function sendChat(text: string) {
  const r = await call('chat', { channel: G().chatTab, text });
  if (!r.ok) toast(r.error, 'error');
  return r.ok;
}
export const sendEmote = (text: string) => send('emote', { text });

const errorToast = (r: Ack) => (!r.ok && toast(r.error, 'error'), r.ok);

export const sit = async (tableId: string, code?: string) => errorToast(await call('table:sit', { tableId, code }));
export const watch = async (tableId: string) => errorToast(await call('table:watch', { tableId }));
export const leaveTable = () => send('table:leave');
export const setReady = (ready: boolean) => send('table:ready', { ready });
export const gameAction = async (action: unknown) => errorToast(await call('game:action', { action }));

export async function findMatch(kind: GameKind) {
  G().set({ mm: { state: 'searching', kind } });
  const r = await call<{ tableId: string }>('mm:find', { kind });
  G().set({ mm: r.ok ? { state: 'idle' } : { state: 'error', kind, msg: r.error } });
  return r.ok;
}

export async function createRoom(kind: GameKind, config: RoomConfig) {
  const r = await call<{ code: string }>('room:create', { kind, config });
  if (r.ok) G().set({ lastCode: r.code });
  return errorToast(r);
}

export async function joinCode(code: string) {
  const r = await call('room:join', { code });
  if (r.ok) G().set({ lastCode: code.toUpperCase() });
  return errorToast(r);
}
