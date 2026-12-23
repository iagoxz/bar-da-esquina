import { test } from 'node:test';
import assert from 'node:assert/strict';
import { actDomino, autoDomino, createDomino, ends, fullSet, legalPlays, nextHand, pips, viewDomino } from './domino.ts';

test('conjunto tem 28 peças únicas e 168 pontos', () => {
  const s = fullSet();
  assert.equal(s.length, 28);
  assert.equal(pips(s), 168);
});

test('distribuição: 7 por jogador, resto no monte, abertura com maior carroça', () => {
  const s = createDomino({ players: 2, target: 50 }, 42);
  assert.equal(s.hands[0].length, 7);
  assert.equal(s.boneyard.length, 14);
  assert.ok(s.mustStart);
  assert.ok(s.hands[s.turn].some((t) => t[0] === s.mustStart![0] && t[1] === s.mustStart![1]));
});

test('rejeita jogadas inválidas', () => {
  const s = createDomino({ players: 4, target: 50 }, 7);
  const other = (s.turn + 1) % 4;
  assert.match(actDomino(s, other, { type: 'draw' })!, /vez/);
  const wrong = s.hands[s.turn].find((t) => t !== s.mustStart);
  if (wrong) assert.match(actDomino(s, s.turn, { type: 'play', tile: wrong, side: 'right' })!, /carroça/);
  assert.match(actDomino(s, s.turn, { type: 'play', tile: [9, 9], side: 'right' })!, /não tem/);
  assert.match(actDomino(s, s.turn, { type: 'pass' })!, /jogada/);
});

test('encaixe orienta a peça e mantém a corrente consistente', () => {
  const s = createDomino({ players: 2, target: 50 }, 1);
  s.hands[s.turn] = [[6, 6], [6, 2], [2, 1], [0, 0], [0, 1], [3, 4], [4, 5]];
  s.mustStart = [6, 6];
  const p = s.turn;
  assert.equal(actDomino(s, p, { type: 'play', tile: [6, 6], side: 'right' }), null);
  const q = s.turn;
  s.hands[q] = [[2, 6], [5, 5]];
  assert.equal(actDomino(s, q, { type: 'play', tile: [2, 6], side: 'left' }), null);
  assert.deepEqual(s.chain, [[2, 6], [6, 6]]);
  assert.deepEqual(ends(s.chain), [2, 6]);
});

test('partidas aleatórias completas terminam sempre com estado consistente', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const players = 2 + (seed % 3);
    const s = createDomino({ players, target: 50 }, seed);
    let guard = 0;
    while (s.phase !== 'matchOver' && guard++ < 5000) {
      if (s.phase === 'handOver') {
        nextHand(s);
        continue;
      }
      const err = actDomino(s, s.turn, autoDomino(s, s.turn));
      assert.equal(err, null);
      for (let i = 1; i < s.chain.length; i++) assert.equal(s.chain[i - 1][1], s.chain[i][0]);
      const total = s.hands.flat().length + s.boneyard.length + s.chain.length;
      assert.equal(total, 28);
    }
    assert.equal(s.phase, 'matchOver');
    assert.ok(s.scores[s.matchWinner!] >= 50);
  }
});

test('visão do jogador esconde mãos alheias', () => {
  const s = createDomino({ players: 3, target: 50 }, 3);
  const v = viewDomino(s, 1);
  assert.equal(v.hand!.length, 7);
  assert.equal(JSON.stringify(v).includes(JSON.stringify(s.hands[0])), false);
  assert.equal(viewDomino(s, null).hand, null);
});

test('legalPlays com mesa vazia respeita a carroça obrigatória', () => {
  assert.equal(legalPlays([[1, 2], [6, 6]], [], [6, 6]).length, 1);
});
