// Teste ponta a ponta: sobe o servidor real, conecta dois clientes Colyseus,
// cria sala privada, entra pelo código, conversa no chat e joga uma partida inteira de dominó.
import { spawn } from 'node:child_process';
import assert from 'node:assert/strict';
import { legalPlays, type DominoView } from '@bar/shared';
import { connectBar, type BarConn } from './net.ts';

const PORT = 3999;
const srv = spawn(process.execPath, ['--import', 'tsx', 'src/index.ts'], {
  env: { ...process.env, PORT: String(PORT), ADVANCE_MS: '30' },
  stdio: ['ignore', 'pipe', 'inherit'],
});
await new Promise((r) => srv.stdout!.once('data', r));

type C = BarConn & { view?: DominoView & { order: string[] }; chats: string[] };
const call = <T>(s: C, ev: string, arg?: unknown) => s.call<T>(ev, arg);

async function client(name: string, token: string): Promise<C> {
  const s = Object.assign(await connectBar(PORT), { chats: [] as string[] }) as C;
  s.on('game:state', (g) => (s.view = (g?.view as C['view']) ?? undefined));
  s.on('chat', (m) => s.chats.push(`${m.name}: ${m.text}`));
  for (const ev of ['tables', 'snaps', 'player:join', 'player:leave', 'place', 'game:event', 'emote']) s.on(ev, () => {});
  const w = await call<any>(s, 'hello', { token, name, character: 'cida' });
  assert.ok(w.ok, w.error);
  return s;
}
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

try {
  const a = await client('Ana', 'token-ana-0000000000');
  const b = await client('Beto', 'token-beto-000000000');

  // chat do bar em tempo real
  assert.ok((await call<any>(a, 'chat', { channel: 'bar', text: 'Desce uma gelada!' })).ok);
  await wait(100);
  assert.ok(b.chats.includes('Ana: Desce uma gelada!'));
  // anti-spam: mesma mensagem repetida é recusada
  assert.equal((await call<any>(a, 'chat', { channel: 'bar', text: 'Desce uma gelada!' })).ok, false);

  // sala privada com código real
  const room = await call<any>(a, 'room:create', { kind: 'domino', config: { players: 2, target: 50, spectators: true } });
  assert.ok(room.ok, room.error);
  assert.match(room.code, /^[A-Z0-9]{5}$/);
  assert.equal((await call<any>(b, 'room:join', { code: 'ZZZZZ' })).ok, false);
  const joined = await call<any>(b, 'room:join', { code: room.code.toLowerCase() });
  assert.ok(joined.ok, joined.error);
  assert.equal(joined.tableId, room.tableId);

  // sala privada de truco aceita só 2 ou 4 jogadores (3 vira o padrão: 2)
  const tr = await call<any>(b, 'room:create', { kind: 'truco', config: { players: 3, spectators: true } });
  assert.ok(tr.ok, tr.error);
  b.emit('table:leave');
  await wait(50);
  const again = await call<any>(b, 'room:join', { code: room.code });
  assert.ok(again.ok, again.error);

  a.emit('table:ready', { ready: true });
  b.emit('table:ready', { ready: true });
  await wait(150);
  assert.ok(a.view && b.view, 'partida deveria ter começado');
  assert.equal(a.view.hand!.length, 7);
  // nenhum cliente recebe a mão do outro
  assert.notDeepEqual(a.view.hand, b.view.hand);
  assert.equal((b.view as any).hands, undefined);

  // jogada fora da vez é recusada pelo servidor
  const notTurn = a.view.turn === a.view.you ? b : a;
  assert.equal((await call<any>(notTurn, 'game:action', { action: { type: 'draw' } })).ok, false);

  let moves = 0;
  while (a.view!.phase !== 'matchOver' && moves < 2000) {
    const v: NonNullable<C['view']> = a.view!;
    if (v.phase !== 'playing') { await wait(40); continue; }
    const c: C = v.turn === v.you ? a : b;
    const cv = c.view!;
    const legal = legalPlays(cv.hand!, cv.chain, cv.mustStart);
    const action = legal.length ? { type: 'play', ...legal[0] } : cv.boneyard ? { type: 'draw' } : { type: 'pass' };
    const r: any = await call<any>(c, 'game:action', { action });
    assert.ok(r.ok, r.error);
    moves++;
    await wait(5);
  }
  assert.equal(a.view!.phase, 'matchOver');
  assert.ok(Math.max(...a.view!.scores) >= 50);
  console.log(`✔ e2e: partida completa em ${moves} ações, placar ${a.view!.scores.join(' x ')}`);

  // ---------------- truco 1x1 de ponta a ponta
  a.emit('table:leave');
  b.emit('table:leave');
  await wait(100);
  const tr2 = await call<any>(a, 'room:create', { kind: 'truco', config: { players: 2, target: 12, spectators: true } });
  assert.ok(tr2.ok, tr2.error);
  assert.ok((await call<any>(b, 'room:join', { code: tr2.code })).ok);
  a.emit('table:ready', { ready: true });
  b.emit('table:ready', { ready: true });
  await wait(150);
  const tv = (c: C) => c.view as any;
  assert.equal(tv(a).hand.length, 3);
  assert.equal(JSON.stringify(tv(a)).includes(JSON.stringify(tv(b).hand[0])) && tv(a).vira !== tv(b).hand[0], false);
  let tmoves = 0, raised = false;
  while (tv(a).phase !== 'matchOver' && tmoves < 3000) {
    const v = tv(a);
    if (v.phase !== 'playing' || v.turn === null) { await wait(40); continue; }
    const c: C = v.turn === tv(a).you ? a : b;
    const cv = tv(c);
    let action: any;
    if (cv.eleven) action = { type: 'eleven', play: true };
    else if (cv.pending) action = { type: 'accept' };
    else if (!raised && !cv.noTruco && cv.stake === 1) { action = { type: 'raise' }; raised = true; }
    else action = { type: 'play', card: `${cv.hand[0].r}${cv.hand[0].s}` };
    const r: any = await call<any>(c, 'game:action', { action });
    if (!r.ok && action.type === 'raise') continue; // pedido pode não caber agora (ex.: time que acabou de pedir)
    assert.ok(r.ok, `${action.type}: ${r.error}`);
    if (action.type === 'play') raised = false;
    tmoves++;
    await wait(5);
  }
  assert.equal(tv(a).phase, 'matchOver');
  console.log(`✔ e2e: truco completo em ${tmoves} ações, placar ${tv(a).scores.join(' x ')}`);
  await a.close();
  await b.close();
} finally {
  srv.kill();
}
