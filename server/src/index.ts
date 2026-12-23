// Servidor do Bar da Esquina: presença, movimentação, chat e mesas sobre Colyseus (uma sala "bar" com todo mundo).
import type { IncomingMessage, ServerResponse } from 'node:http';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Room, Server, matchMaker, type Client } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import {
  CHARACTERS,
  EMOJIS,
  QUICK_PHRASES,
  RUN_SPEED,
  SPAWN,
  cleanName,
  cleanText,
  type Anim,
  type ChatMsg,
  type CharacterId,
  type PlayerInfo,
  type PlayerSnap,
} from '@bar/shared';
import { Tables, type Seated, type Table } from './tables.ts';

const PORT = Number(process.env.PORT ?? 3001);
const GRACE_MS = 45_000; // tempo para reconectar sem perder o lugar na mesa
const ANIMS: Anim[] = ['idle', 'walk', 'run'];

interface Player extends Seated {
  token: string;
  character: CharacterId;
  socket: Client | null;
  lastMoveAt: number;
  bucket: { tokens: number; at: number };
  lastText: string;
  graceTimer: NodeJS.Timeout | null;
}

const players = new Map<string, Player>();
const byToken = new Map<string, Player>();
const chatHistory: ChatMsg[] = [];
const tableChat = new Map<string, ChatMsg[]>();
let msgId = 0;

// ------------------------------------------------------------ http (serve o build do cliente em produção)
const DIST = fileURLToPath(new URL('../../client/dist/', import.meta.url));
const MIME: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript',
  '.css': 'text/css',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.glb': 'model/gltf-binary',
  '.woff2': 'font/woff2',
};
// em desenvolvimento o Vite serve o cliente; aqui só o build de produção (rotas do Colyseus vêm antes)
async function serveStatic(req: IncomingMessage, res: ServerResponse) {
  const url = new URL(req.url ?? '/', 'http://x');
  if (url.pathname === '/health') return res.end(JSON.stringify({ ok: true, players: players.size }));
  const file = normalize(join(DIST, url.pathname === '/' ? 'index.html' : url.pathname));
  if (!file.startsWith(DIST)) return res.writeHead(403).end();
  try {
    const body = await readFile(file).catch(() => readFile(join(DIST, 'index.html')));
    res.writeHead(200, { 'content-type': MIME[extname(file)] ?? 'text/html; charset=utf-8' }).end(body);
  } catch {
    res.writeHead(404).end('Rode `npm run build` ou use o Vite em desenvolvimento (porta 5173).');
  }
}

/** Envia para todo mundo que já se apresentou (o "bar"), opcionalmente menos um. */
function toAll(type: string, data: unknown, except?: Player) {
  for (const p of players.values()) if (p.socket && p !== except) p.socket.send(type, data);
}
/** Envia para quem está sentado ou assistindo a mesa. */
function toTable(tid: string, type: string, data: unknown) {
  for (const p of players.values()) if (p.socket && (p.tableId === tid || p.watching === tid)) p.socket.send(type, data);
}

const info = (p: Player): PlayerInfo => ({ id: p.id, name: p.name, character: p.character, online: !!p.socket });

// ------------------------------------------------------------ mesas
const tables = new Tables(
  {
    changed: () => toAll('tables', tables.all()),
    sendViews: (t: Table) => {
      const ids = [...t.seats.filter((s): s is string => !!s), ...t.watchers];
      for (const id of ids) {
        const p = players.get(id);
        if (!p?.socket) continue;
        if (!t.game) p.socket.send('game:state', null);
        else {
          const seat = t.gameSeat(id);
          const view = t.game.module.view(t.game.state, seat >= 0 ? seat : null);
          p.socket.send('game:state', { tableId: t.def.id, view: { ...view, order: t.game.order } });
        }
      }
    },
    event: (e) => toAll('game:event', e), // todo o bar reage (NPCs, espectadores)
    place: (s) => place(s as Player),
  },
  (id) => players.get(id),
);

/** Sincroniza o cliente com o lugar dele no bar: sala da mesa, estado do jogo e chat da mesa. */
function place(p: Player) {
  if (!p.socket) return;
  const tid = p.tableId ?? p.watching;
  p.socket.send('place', { tableId: p.tableId, seat: p.seat, watching: p.watching });
  const t = tid ? tables.get(tid) : undefined;
  if (t?.game) {
    const seat = t.gameSeat(p.id);
    const view = t.game.module.view(t.game.state, seat >= 0 ? seat : null);
    p.socket.send('game:state', { tableId: t.def.id, view: { ...view, order: t.game.order } });
  } else p.socket.send('game:state', null);
  if (tid) for (const m of tableChat.get(tid) ?? []) p.socket.send('chat', m);
}

// ------------------------------------------------------------ anti-spam
function allowMessage(p: Player, text: string | null): string | null {
  const now = Date.now();
  // token bucket: 5 mensagens, recarrega 1 a cada 1,6 s
  p.bucket.tokens = Math.min(5, p.bucket.tokens + (now - p.bucket.at) / 1600);
  p.bucket.at = now;
  if (p.bucket.tokens < 1) return 'Calma! Espera um pouquinho pra mandar de novo.';
  if (text !== null && text === p.lastText) return 'Mensagem repetida.';
  p.bucket.tokens -= 1;
  if (text !== null) p.lastText = text;
  return null;
}

// ------------------------------------------------------------ conexões
// Cada mensagem com resposta é um `room.request()` no cliente: o valor retornado pelo handler volta para ele.
type Ack = Record<string, unknown>;
const fail = (error: string): Ack => ({ ok: false, error });
const result = <T extends object>(r: string | T): Ack => (typeof r === 'string' ? fail(r) : { ok: true, ...r });

class BarRoom extends Room {
  autoDispose = false; // o bar não fecha quando fica vazio
  maxMessagesPerSecond = 60;

  onCreate() {
    const me = (c: Client) => c.userData as Player | undefined;
    this.onMessage('hello', (socket, h) => hello(socket, h));
    this.onMessage('move', (c, m) => move(me(c), m));
    this.onMessage('chat', (c, m) => (me(c) ? chat(me(c)!, m) : fail('Diga olá primeiro.')));
    this.onMessage('emote', (c, e) => emote(me(c), e));
    this.onMessage('table:sit', (c, s) => {
      if (!me(c)) return fail('Diga olá primeiro.');
      const r = tables.sit(me(c)!, String(s?.tableId), { code: s?.code });
      return result(typeof r === 'number' ? { seat: r } : r);
    });
    this.onMessage('table:watch', (c, s) => (me(c) ? result(tables.watch(me(c)!, String(s?.tableId)) ?? {}) : fail('Diga olá primeiro.')));
    this.onMessage('table:leave', (c) => me(c) && tables.leave(me(c)!));
    this.onMessage('table:ready', (c, r) => me(c) && tables.setReady(me(c)!, !!r?.ready));
    this.onMessage('mm:find', (c, m) => (me(c) ? result(tables.findMatch(me(c)!, m?.kind)) : fail('Diga olá primeiro.')));
    this.onMessage('room:create', (c, m) => (me(c) ? result(tables.createPrivate(me(c)!, m?.kind, m?.config)) : fail('Diga olá primeiro.')));
    this.onMessage('room:join', (c, m) => (me(c) ? result(tables.joinCode(me(c)!, m?.code)) : fail('Diga olá primeiro.')));
    this.onMessage('game:action', (c, a) => (me(c) ? result(tables.act(me(c)!, a?.action) ?? {}) : fail('Diga olá primeiro.')));
  }

  onLeave(socket: Client) {
    const p = socket.userData as Player | undefined;
    if (!p || p.socket !== socket) return;
    p.socket = null;
    toAll('player:leave', p.id);
    p.graceTimer = setTimeout(() => {
      tables.leave(p);
      players.delete(p.id);
      byToken.delete(p.token);
    }, GRACE_MS);
  }
}

function hello(socket: Client, h: { token?: unknown; name?: unknown; character?: unknown }): Ack {
  const name = cleanName(h?.name);
  const character = (CHARACTERS.some((c) => c.id === h?.character) ? h.character : 'ze') as CharacterId;
  const token = typeof h?.token === 'string' && h.token.length >= 16 ? h.token.slice(0, 64) : '';
  if (name.length < 2) return fail('Nome precisa ter de 2 a 16 letras.');
  if (!token) return fail('Sessão inválida.');

  let p = byToken.get(token);
  if (p) {
    // reconexão: devolve o lugar na mesa
    if (p.graceTimer) clearTimeout(p.graceTimer);
    p.graceTimer = null;
    // reconexão: mantém nome e personagem da sessão (outra aba pode ter mudado as preferências locais)
    if (p.socket && p.socket !== socket) {
      p.socket.userData = undefined; // a conexão antiga não derruba mais ninguém
      p.socket.leave();
    }
    p.socket = socket;
  } else {
    p = {
      id: randomUUID().slice(0, 8),
      token,
      name,
      character,
      x: SPAWN.x + (Math.random() - 0.5) * 2,
      z: SPAWN.z + (Math.random() - 0.5),
      rot: Math.PI,
      anim: 'idle',
      tableId: null,
      seat: null,
      watching: null,
      socket,
      lastMoveAt: Date.now(),
      bucket: { tokens: 5, at: Date.now() },
      lastText: '',
      graceTimer: null,
    };
    players.set(p.id, p);
    byToken.set(token, p);
  }
  socket.userData = p;
  toAll('player:join', info(p), p);
  if (p.tableId || p.watching) setTimeout(() => p.socket === socket && place(p), 0); // depois da resposta
  return {
    ok: true,
    you: info(p),
    players: [...players.values()].filter((o) => o.socket).map(info),
    tables: tables.all(),
    chat: chatHistory,
    snaps: snaps(),
  };
}

function move(p: Player | undefined, m: { x?: unknown; z?: unknown; rot?: unknown; anim?: Anim }) {
  if (!p || p.tableId) return; // sentado: posição é do servidor
  const x = Number(m?.x), z = Number(m?.z), rot = Number(m?.rot);
  if (![x, z, rot].every(Number.isFinite)) return;
  const now = Date.now();
  const dt = Math.min(1, (now - p.lastMoveAt) / 1000);
  p.lastMoveAt = now;
  // velocidade máxima com folga para jitter de rede; teleporte é ignorado
  const max = RUN_SPEED * dt * 1.6 + 0.35;
  const d = Math.hypot(x - p.x, z - p.z);
  const k = d > max ? max / d : 1;
  p.x = clamp(p.x + (x - p.x) * k, -8.7, 12.5);
  p.z = clamp(p.z + (z - p.z) * k, -6.7, 11.5);
  p.rot = rot;
  p.anim = m.anim && ANIMS.includes(m.anim) ? m.anim : 'idle';
  if (p.watching && Math.hypot(p.x - tables.get(p.watching)!.def.x, p.z - tables.get(p.watching)!.def.z) > 6)
    tables.leave(p);
}

function chat(p: Player, c: { channel?: unknown; text?: unknown }): Ack {
  const text = cleanText(c?.text, 200);
  if (!text) return fail('Mensagem vazia.');
  const err = allowMessage(p, text);
  if (err) return fail(err);
  const tableId = p.tableId ?? p.watching ?? undefined;
  const channel = c?.channel === 'table' && tableId ? 'table' : 'bar';
  const msg: ChatMsg = { id: ++msgId, channel, tableId, from: p.id, name: p.name, character: p.character, text, at: Date.now() };
  if (channel === 'bar') {
    chatHistory.push(msg);
    if (chatHistory.length > 50) chatHistory.shift();
    toAll('chat', msg);
  } else {
    const h = tableChat.get(tableId!) ?? [];
    h.push(msg);
    if (h.length > 30) h.shift();
    tableChat.set(tableId!, h);
    toTable(tableId!, 'chat', msg);
  }
  return { ok: true };
}

function emote(p: Player | undefined, e: { text?: unknown }) {
  const text = String(e?.text ?? '');
  if (!p || !([...QUICK_PHRASES, ...EMOJIS] as string[]).includes(text)) return;
  if (allowMessage(p, null /* frases prontas podem repetir */)) return;
  toAll('emote', { id: p.id, text });
}


const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));
const r2 = (n: number) => Math.round(n * 100) / 100;
function snaps(): PlayerSnap[] {
  return [...players.values()].filter((p) => p.socket).map((p) => [p.id, r2(p.x), r2(p.z), r2(p.rot), p.anim as Anim]);
}

setInterval(() => toAll('snaps', snaps()), 1000 / 15);

// ------------------------------------------------------------ desenvolvimento: estado sobrevive ao `tsx watch`
// A cada segundo o estado do bar vai para um arquivo; ao reiniciar (por mudança de código) ele volta e os
// navegadores, que reconectam sozinhos com o mesmo token, retomam a cadeira, a mão e a partida.
// Em produção (npm start) nada disso roda: o estado vive só na memória.
const DEV = process.env.NODE_ENV !== 'production' && !process.env.ADVANCE_MS; // testes automáticos começam limpos
const STATE_FILE = fileURLToPath(new URL(`../.dev-state-${PORT}.json`, import.meta.url));
function saveState() {
  const data = {
    at: Date.now(),
    msgId,
    chat: chatHistory,
    players: [...players.values()].map(({ socket: _s, graceTimer: _g, ...p }) => p),
    tables: tables.snapshot(),
  };
  writeFileSync(STATE_FILE, JSON.stringify(data));
}
function loadState() {
  if (!existsSync(STATE_FILE)) return;
  try {
    const d = JSON.parse(readFileSync(STATE_FILE, 'utf8'));
    if (Date.now() - d.at > 10 * 60_000) return; // estado velho demais: começa limpo
    msgId = d.msgId ?? 0;
    chatHistory.push(...(d.chat ?? []));
    for (const saved of d.players ?? []) {
      const p: Player = { ...saved, socket: null, graceTimer: null, bucket: { tokens: 5, at: Date.now() } };
      players.set(p.id, p);
      byToken.set(p.token, p);
      // quem não voltar no prazo perde o lugar, como numa desconexão normal
      p.graceTimer = setTimeout(() => {
        tables.leave(p);
        players.delete(p.id);
        byToken.delete(p.token);
      }, GRACE_MS);
    }
    tables.restore(d.tables ?? []);
    console.log(`♻️  estado restaurado: ${players.size} jogadores, ${d.tables.filter((t: { game: unknown }) => t.game).length} partidas`);
  } catch (e) {
    console.warn('estado de desenvolvimento ignorado:', e);
  }
}
if (DEV) {
  loadState();
  setInterval(saveState, 1000);
  for (const sig of ['SIGINT', 'SIGTERM'] as const)
    process.on(sig, () => {
      saveState();
      process.exit(0);
    });
}

const server = new Server({
  transport: new WebSocketTransport(),
  greet: false,
  express: (app) => app.use((req: IncomingMessage, res: ServerResponse) => void serveStatic(req, res)),
});
server.define('bar', BarRoom);
await server.listen(PORT);
await matchMaker.createRoom('bar', {}); // a sala única existe desde o início
console.log(`🍺 Bar da Esquina aberto em http://localhost:${PORT}`);
