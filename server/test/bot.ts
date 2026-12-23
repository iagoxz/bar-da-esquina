// Jogador de teste para jogar sozinho: entra numa sala privada pelo código e joga quando for a vez dele
// (dominó, truco ou sinuca). Uso: npm run bot -w server -- CODIGO [Nome]   (PORT=3001 por padrão)
import { connectBar, type BarConn } from './net.ts';
const [code, name = 'Beto'] = process.argv.slice(2);
const token = 'bot-token-' + name.padEnd(12, 'x');
let first = true;
// reconecta sozinho quando o servidor reinicia (o token devolve a cadeira)
async function start(): Promise<void> {
  const s = await connectBar(process.env.PORT ?? 3001).catch(() => null);
  if (!s) return void setTimeout(start, 1000);
  s.room.onLeave(() => setTimeout(start, 1000));
  play(s);
  console.log('hello', (await s.call('hello', { token, name, character: 'biscoito' })).ok);
  if (!first) return;
  first = false;
  console.log('join', await s.call('room:join', { code }));
  s.emit('table:ready', { ready: true });
}
function play(s: BarConn) {
  for (const ev of ['tables', 'snaps', 'player:join', 'player:leave', 'place', 'game:event', 'emote', 'chat']) s.on(ev, () => {});
  let busy = false;
  s.on('game:state', async (g: any) => {
    const v = g?.view;
    if (!v || busy || v.phase !== 'playing' || v.turn !== v.you) return;
    busy = true;
    await new Promise((r) => setTimeout(r, 2500));
    let action: any;
    if (v.ballInHand !== undefined) action = v.ballInHand ? { type: 'place', x: 0, z: 0.6 } : { type: 'shoot', angle: Math.PI + (Math.random() - 0.5) * 0.3, power: 0.7 };
    else if (v.eleven) action = { type: 'eleven', play: true };
    else if (v.pending) action = { type: 'accept' };
    else if (v.chain) {
      // dominó: primeira peça que encaixa, senão compra/passa
      const e = v.chain.length ? [v.chain[0][0], v.chain[v.chain.length - 1][1]] : null;
      const t = v.hand.find((t: number[]) => !e || t.includes(e[0]) || t.includes(e[1]));
      action = t ? { type: 'play', tile: t, side: !e || t.includes(e[0]) ? 'left' : 'right' } : v.boneyard ? { type: 'draw' } : { type: 'pass' };
    } else action = { type: 'play', card: `${v.hand[0].r}${v.hand[0].s}` };
    console.log('acao', action.type, (await s.call('game:action', { action })).ok);
    busy = false;
  });
}
await start();
