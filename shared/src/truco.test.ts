import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  actTruco,
  autoTruco,
  cardId,
  createTruco,
  fullDeck,
  handWinner,
  manilhaOf,
  nextHandTruco,
  power,
  trucoTurn,
  viewTruco,
  type Card,
  type Rank,
  type Suit,
  type TrucoState,
} from './truco.ts';

const c = (id: string): Card => ({ r: id.slice(0, -1) as Rank, s: id.slice(-1) as Suit });

/** Mesa 1x1 controlada: assento 0 abre, vira dada (padrão 4O → manilha 5). */
function setup(h0: string[], h1: string[], vira = '4O'): TrucoState {
  const s = createTruco({ players: 2, target: 12 }, 1);
  s.hands = [h0.map(c), h1.map(c)];
  s.vira = c(vira);
  s.turn = s.starter = 0;
  return s;
}

test('baralho tem 40 cartas únicas, sem 8, 9 e 10', () => {
  const d = fullDeck();
  assert.equal(d.length, 40);
  assert.equal(new Set(d.map(cardId)).size, 40);
  assert.ok(!d.some((x) => ['8', '9', '10'].includes(x.r)));
});

test('manilha é o rank seguinte ao da vira (cíclico)', () => {
  const pairs: [Rank, Rank][] = [
    ['4', '5'], ['5', '6'], ['6', '7'], ['7', 'Q'], ['Q', 'J'],
    ['J', 'K'], ['K', 'A'], ['A', '2'], ['2', '3'], ['3', '4'],
  ];
  for (const [v, m] of pairs) assert.equal(manilhaOf({ r: v, s: 'O' }), m);
});

test('força: manilhas acima de tudo, desempate por naipe, encoberta é a mais fraca', () => {
  const m: Rank = '5'; // vira 4
  const order = ['4O', '6O', '7O', 'QO', 'JO', 'KO', 'AO', '2O', '3O', '5O', '5E', '5C', '5P'];
  for (let i = 1; i < order.length; i++) assert.ok(power(c(order[i]), m) > power(c(order[i - 1]), m), order[i]);
  assert.equal(power(c('3P'), m), power(c('3O'), m)); // fora da manilha, naipe não desempata
  assert.ok(power(c('5P'), m, true) < power(c('4O'), m));
});

test('recusa ação fora da vez, carta inexistente e encoberta na 1ª vaza', () => {
  const s = setup(['3O', '2O', 'AO'], ['4E', '6E', '7E']);
  assert.match(actTruco(s, 1, { type: 'play', card: '4E' })!, /vez/);
  assert.match(actTruco(s, 0, { type: 'play', card: '4E' })!, /não tem/);
  assert.match(actTruco(s, 0, { type: 'play', card: '3O', hidden: true })!, /2ª vaza/);
  assert.match(actTruco(s, 0, { type: 'accept' })!, /desconhecida/);
  assert.equal(actTruco(s, 0, { type: 'play', card: '3O' }), null);
  assert.equal(actTruco(s, 1, { type: 'play', card: '4E' }), null);
  // 2ª vaza: encoberta liberada e vale como a mais fraca
  assert.equal(actTruco(s, 0, { type: 'play', card: '2O', hidden: true }), null);
  assert.equal(actTruco(s, 1, { type: 'play', card: '6E' }), null);
  assert.deepEqual(s.tricks, [0, 1]);
});

test('truco → correr dá o valor anterior', () => {
  const s = setup(['3O', '2O', 'AO'], ['4E', '6E', '7E']);
  assert.equal(actTruco(s, 0, { type: 'raise' }), null);
  assert.deepEqual(s.pending, { by: 0, value: 3, respondSeat: 1 });
  assert.equal(trucoTurn(s), 1);
  assert.match(actTruco(s, 0, { type: 'play', card: '3O' })!, /vez/);
  assert.equal(actTruco(s, 1, { type: 'run' }), null);
  assert.deepEqual(s.handResult && [s.handResult.winnerTeam, s.handResult.points, s.handResult.reason], [0, 1, 'correu']);
  assert.deepEqual(s.scores, [1, 0]);
});

test('cadeia 3→6→9→12, recusa 12→15 e mesmo time não pede duas vezes', () => {
  const s = setup(['3O', '2O', 'AO'], ['4E', '6E', '7E']);
  assert.equal(actTruco(s, 0, { type: 'raise' }), null); // 3
  assert.equal(actTruco(s, 1, { type: 'raise' }), null); // 6
  assert.equal(s.pending!.respondSeat, 0);
  assert.equal(actTruco(s, 0, { type: 'raise' }), null); // 9
  assert.equal(actTruco(s, 1, { type: 'raise' }), null); // 12
  assert.equal(s.pending!.value, 12);
  assert.match(actTruco(s, 0, { type: 'raise' })!, /máximo/);
  assert.equal(actTruco(s, 0, { type: 'accept' }), null);
  assert.equal(s.stake, 12);
  assert.match(actTruco(s, 0, { type: 'raise' })!, /máximo/);

  const t = setup(['3O', '2O', 'AO'], ['4E', '6E', '7E']);
  actTruco(t, 0, { type: 'raise' });
  actTruco(t, 1, { type: 'accept' });
  assert.equal(t.stake, 3);
  assert.match(actTruco(t, 0, { type: 'raise' })!, /pediu por último/);
  actTruco(t, 0, { type: 'play', card: '3O' });
  assert.equal(actTruco(t, 1, { type: 'raise' }), null); // adversário pode pedir 6
  // aumentou de volta e o outro correu: ganha o valor anterior (6)
  const u = setup(['3O', '2O', 'AO'], ['4E', '6E', '7E']);
  actTruco(u, 0, { type: 'raise' });
  actTruco(u, 1, { type: 'raise' });
  actTruco(u, 0, { type: 'raise' }); // 9
  actTruco(u, 1, { type: 'run' });
  assert.deepEqual(u.scores, [6, 0]);
});

test('regras de empate (cangou)', () => {
  assert.equal(handWinner([null, 1]), 1); // 1ª empata: quem ganha a 2ª
  assert.equal(handWinner([0, null]), 0); // 2ª empata: quem ganhou a 1ª
  assert.equal(handWinner([null, null, null]), null); // tudo empatado
  assert.equal(handWinner([null, null]), undefined);
  assert.equal(handWinner([0, 1, null]), 0);
  assert.equal(handWinner([0, 1]), undefined);

  // jogado: 1ª cangou (3O × 3E), 2ª ganha o assento 1
  const s = setup(['3O', '4O', '6O'], ['3E', 'KE', '7E']);
  actTruco(s, 0, { type: 'play', card: '3O' });
  actTruco(s, 1, { type: 'play', card: '3E' });
  assert.equal(s.turn, 0); // abre quem jogou primeiro a carta mais forte
  actTruco(s, 0, { type: 'play', card: '4O' });
  actTruco(s, 1, { type: 'play', card: 'KE' });
  assert.equal(s.phase, 'handOver');
  assert.deepEqual([s.handResult!.winnerTeam, s.handResult!.reason, s.scores], [1, 'vazas', [0, 1]]);

  // três empates: ninguém pontua
  const t = setup(['3O', 'KO', '6O'], ['3E', 'KE', '6E']);
  for (const [a, b] of [['3O', '3E'], ['KO', 'KE'], ['6O', '6E']]) {
    actTruco(t, t.turn, { type: 'play', card: t.turn === 0 ? a : b });
    actTruco(t, t.turn, { type: 'play', card: t.turn === 0 ? a : b });
  }
  assert.deepEqual([t.handResult!.winnerTeam, t.handResult!.reason, t.scores], [null, 'empate', [0, 0]]);
});

test('mão de onze: decide jogar (vale 3, sem truco) ou correr (+1 adversário)', () => {
  const s = createTruco({ players: 4, target: 12 }, 5);
  s.scores = [11, 4];
  s.phase = 'handOver';
  nextHandTruco(s);
  assert.equal(s.eleven!.team, 0);
  const d = s.eleven!.seat;
  assert.equal(d % 2, 0);
  assert.equal(trucoTurn(s), d);
  assert.match(actTruco(s, d, { type: 'raise' })!, /onze/);
  assert.equal(actTruco(s, d, { type: 'eleven', play: true }), null);
  assert.equal(s.stake, 3);
  assert.match(actTruco(s, s.turn, { type: 'raise' })!, /Não pode pedir truco/);

  const t = createTruco({ players: 2, target: 12 }, 5);
  t.scores = [3, 11];
  t.phase = 'handOver';
  nextHandTruco(t);
  assert.equal(actTruco(t, 1, { type: 'eleven', play: false }), null);
  assert.deepEqual([t.scores, t.handResult!.reason], [[4, 11], 'onze']);

  // mão de ferro: ambos com 11, vale 1 e sem truco
  const u = createTruco({ players: 2, target: 12 }, 5);
  u.scores = [11, 11];
  u.phase = 'handOver';
  nextHandTruco(u);
  assert.equal(u.eleven, null);
  assert.equal(u.stake, 1);
  assert.match(actTruco(u, u.turn, { type: 'raise' })!, /Não pode pedir truco/);
});

test('visão não vaza cartas alheias nem o baralho', () => {
  for (const seed of [1, 2, 3, 4, 5]) {
    const s = createTruco({ players: 4, target: 12 }, seed);
    const json = JSON.stringify(viewTruco(s, 0));
    const secret = [...s.hands.slice(1).flat(), ...s.deck].map((x) => JSON.stringify(x));
    for (const x of secret) assert.ok(!json.includes(x), `vazou ${x}`);
    assert.equal(viewTruco(s, null).hand, null);
  }
  // encoberta aparece sem r/s
  const s = setup(['3O', '2O', 'AO'], ['4E', '6E', '7E']);
  actTruco(s, 0, { type: 'play', card: '3O' });
  actTruco(s, 1, { type: 'play', card: '4E' });
  actTruco(s, 0, { type: 'play', card: '2O', hidden: true });
  const v = viewTruco(s, 1);
  assert.deepEqual(v.table, [{ seat: 0, hidden: true }]);
  assert.ok(!JSON.stringify(v).includes('"2"'));
});

test('300 partidas aleatórias terminam com invariantes', () => {
  let x = 12345;
  const rand = () => ((x = (Math.imul(x, 1103515245) + 12345) >>> 0) / 4294967296);
  for (let g = 0; g < 300; g++) {
    const players = g % 2 ? 4 : 2;
    const s = createTruco({ players, target: 12 }, g * 31 + 7);
    let steps = 0;
    while (s.phase !== 'matchOver') {
      assert.ok(++steps < 5000, 'partida não terminou');
      if (s.phase === 'handOver') {
        nextHandTruco(s);
        continue;
      }
      const all = [...s.hands.flat(), ...s.played.map((p) => p.card), ...s.deck, s.vira].map(cardId);
      assert.equal(new Set(all).size, 40);
      const seat = trucoTurn(s)!;
      const r = rand();
      let a = autoTruco(s, seat);
      if (s.pending) a = r < 0.3 ? { type: 'run' } : r < 0.5 ? { type: 'raise' } : a;
      else if (s.eleven) a = { type: 'eleven', play: r < 0.6 };
      else if (r < 0.15) a = { type: 'raise' };
      if (actTruco(s, seat, a)) assert.equal(actTruco(s, seat, autoTruco(s, seat)), null);
    }
    assert.ok(s.scores[s.matchWinner!] >= 12);
    assert.equal(trucoTurn(s), null);
  }
});
