import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  BALL_R,
  TABLE_L,
  TABLE_W,
  actSinuca,
  autoSinuca,
  createSinuca,
  simulateShot,
  sinucaTurn,
  viewSinuca,
  type Ball,
  type SinucaState,
} from './sinuca.ts';

function assertClean(balls: Ball[]) {
  const on = balls.filter((b) => !b.pocketed);
  for (const b of on) {
    assert.ok(Math.abs(b.x) <= TABLE_W / 2 + 1e-9 && Math.abs(b.z) <= TABLE_L / 2 + 1e-9, `bola ${b.id} fora da mesa`);
  }
  for (let i = 0; i < on.length; i++)
    for (let j = i + 1; j < on.length; j++) {
      const d = Math.hypot(on[i].x - on[j].x, on[i].z - on[j].z);
      assert.ok(d >= 2 * BALL_R - 1e-6, `bolas ${on[i].id} e ${on[j].id} sobrepostas (${d})`);
    }
}

/** Mesa só com as bolas dadas (o resto encaçapado), fora da saída. */
function setup(s: SinucaState, pos: Record<number, [number, number]>) {
  for (const b of s.balls) {
    const p = pos[b.id];
    b.pocketed = !p;
    if (p) [b.x, b.z] = p;
  }
  s.isBreak = false;
}

test('disposição inicial: 16 bolas sem sobreposição, 8 no centro do triângulo', () => {
  const s = createSinuca({ players: 2 }, 5);
  assert.equal(s.balls.length, 16);
  assertClean(s.balls);
  assert.deepEqual(
    s.balls.map((b) => b.id),
    [...Array(16).keys()],
  );
  const eight = s.balls[8];
  assert.ok(Math.abs(eight.x) < 1e-9);
  assert.deepEqual([s.balls[0].x, s.balls[0].z], [0, 0.6]);
  assert.ok(s.isBreak && sinucaTurn(s) === s.breaker);
});

test('determinismo: mesma tacada a partir de cópias dá quadros idênticos', () => {
  const a = createSinuca({ players: 2 }, 11);
  const b = structuredClone(a);
  const shot = { type: 'shoot' as const, angle: 0.02 + Math.PI, power: 0.9, spinX: 0.3, spinY: -0.4 };
  assert.equal(actSinuca(a, a.turn, shot), null);
  assert.equal(actSinuca(b, b.turn, shot), null);
  assert.deepEqual(a.lastShot, b.lastShot);
  assert.deepEqual(a.balls, b.balls);
  assert.ok(a.lastShot!.frames.length > 10);
});

test('energia nunca aumenta e todas as bolas param', () => {
  const s = createSinuca({ players: 2 }, 3);
  let prev = Infinity;
  const sim = simulateShot(s.balls, { angle: Math.PI, power: 1, spinX: 0.5, spinY: 0 }, (_t, vx, vz) => {
    const e = vx.reduce((n, v, i) => n + v * v + vz[i] * vz[i], 0);
    assert.ok(e <= prev + 1e-12, `energia subiu: ${prev} -> ${e}`);
    prev = e;
  });
  assert.equal(prev, 0);
  assert.ok(sim.duration < 20);
  assert.ok(sim.events.firstHit !== null && sim.events.cushions > 0);
  assertClean(s.balls);
});

test('tacada reta numa bola alinhada com a caçapa encaçapa e mantém a vez', () => {
  const s = createSinuca({ players: 2 }, 1);
  setup(s, { 0: [0, 0], 3: [0.3, 0], 12: [0, 0.8] });
  const p = s.turn;
  assert.equal(actSinuca(s, p, { type: 'shoot', angle: Math.PI / 2, power: 0.5 }), null);
  const ev = s.lastShot!.events;
  assert.equal(ev.firstHit, 3);
  assert.deepEqual(
    ev.pocketed.map((x) => [x.id, x.pocket]),
    [[3, 3]],
  );
  assert.equal(s.lastShot!.foul, null);
  assert.equal(s.turn, p);
  assert.deepEqual(s.groups[p], 'solids');
  assert.match(s.lastShot!.result, /lisas/);
});

test('branca encaçapada: falta e bola na mão do adversário', () => {
  const s = createSinuca({ players: 2 }, 2);
  setup(s, { 0: [0.3, 0], 5: [0, -0.5], 13: [-0.2, 0.5] });
  const p = s.turn;
  assert.equal(actSinuca(s, p, { type: 'shoot', angle: Math.PI / 2, power: 0.4 }), null);
  assert.equal(s.lastShot!.events.cuePocketed, true);
  assert.equal(s.lastShot!.result, 'Falta: branca na caçapa');
  assert.equal(s.turn, 1 - p);
  assert.equal(s.ballInHand, true);
  assert.equal(s.balls[0].pocketed, false);
  // a branca some dos quadros depois de cair
  const tIn = s.lastShot!.events.pocketed[0].t;
  for (const f of s.lastShot!.frames) if (f.t > tIn + 1e-9) assert.ok(!f.b.some((x) => x[0] === 0));
});

test('place: recusa posição inválida e aceita ponto livre', () => {
  const s = createSinuca({ players: 2 }, 4);
  const p = s.turn;
  assert.match(actSinuca(s, p, { type: 'place', x: 0, z: 0 })!, /bola na mão/);
  s.ballInHand = true;
  assert.match(actSinuca(s, p, { type: 'place', x: 1, z: 0 })!, /Fora/);
  assert.match(actSinuca(s, p, { type: 'place', x: NaN, z: 0 })!, /inválida/);
  assert.match(actSinuca(s, p, { type: 'place', x: s.balls[8].x, z: s.balls[8].z + 0.01 })!, /bola aí/);
  assert.match(actSinuca(s, p, { type: 'place', x: 0.5, z: 1.05 })!, /caçapa/);
  assert.equal(actSinuca(s, p, { type: 'place', x: 0.1, z: 0.3 }), null);
  assert.deepEqual([s.balls[0].x, s.balls[0].z, s.ballInHand], [0.1, 0.3, false]);
});

test('tacada fora da vez ou com números inválidos é recusada', () => {
  const s = createSinuca({ players: 2 }, 6);
  const other = 1 - s.turn;
  assert.match(actSinuca(s, other, { type: 'shoot', angle: 0, power: 0.5 })!, /vez/);
  assert.match(actSinuca(s, s.turn, { type: 'shoot', angle: Infinity, power: 0.5 })!, /Ângulo/);
  assert.match(actSinuca(s, s.turn, { type: 'shoot', angle: 0, power: 1.5 })!, /Força/);
  assert.match(actSinuca(s, s.turn, { type: 'shoot', angle: 0, power: NaN })!, /Força/);
  assert.match(actSinuca(s, s.turn, { type: 'shoot', angle: 0, power: 0.5, spinY: 2 })!, /Efeito/);
  assert.match(actSinuca(s, s.turn, { type: 'jump' } as never)!, /desconhecida/);
  assert.equal(s.shotNo, 0);
});

test('8 com o grupo limpo vence; 8 antes da hora perde', () => {
  const win = createSinuca({ players: 2 }, 7);
  setup(win, { 0: [0, 0], 8: [0.3, 0], 10: [0, 0.8] });
  const p = win.turn;
  win.groups = p === 0 ? ['solids', 'stripes'] : ['stripes', 'solids'];
  assert.equal(actSinuca(win, p, { type: 'shoot', angle: Math.PI / 2, power: 0.5 }), null);
  assert.equal(win.phase, 'matchOver');
  assert.equal(win.matchWinner, p);
  assert.match(actSinuca(win, p, { type: 'shoot', angle: 0, power: 0.5 })!, /acabou/);

  const lose = createSinuca({ players: 2 }, 7);
  setup(lose, { 0: [0, 0], 8: [0.3, 0], 2: [0, 0.8] });
  const q = lose.turn;
  assert.equal(actSinuca(lose, q, { type: 'shoot', angle: Math.PI / 2, power: 0.5 }), null);
  assert.equal(lose.matchWinner, 1 - q);
});

test('melhor de N: nova partida com saída alternada', () => {
  const s = createSinuca({ players: 2, races: 2 }, 8);
  const b = s.breaker;
  setup(s, { 0: [0, 0], 8: [0.3, 0] });
  assert.equal(actSinuca(s, s.turn, { type: 'shoot', angle: Math.PI / 2, power: 0.5 }), null);
  assert.equal(s.phase, 'playing');
  assert.equal(s.rackNo, 2);
  assert.equal(s.breaker, 1 - b);
  assert.equal(s.turn, 1 - b);
  assert.equal(s.balls.filter((x) => x.pocketed).length, 0);
  assert.equal(viewSinuca(s, null).wins.reduce((a, c) => a + c), 1);
});

test('100 partidas com autoSinuca + ruído terminam com mesa consistente', () => {
  let r = 12345;
  const rand = () => ((r = (Math.imul(r, 1103515245) + 12345) | 0) >>> 0) / 4294967296;
  let total = 0;
  for (let seed = 1; seed <= 100; seed++) {
    const s = createSinuca({ players: 2 }, seed);
    let shots = 0;
    while (s.phase !== 'matchOver') {
      const seat = sinucaTurn(s)!;
      const a = autoSinuca(s, seat);
      if (a.type === 'shoot') {
        a.angle += (rand() - 0.5) * 0.06;
        a.power = Math.min(1, Math.max(0.1, a.power + (rand() - 0.5) * 0.6));
        a.spinX = rand() * 2 - 1;
        a.spinY = rand() * 2 - 1;
        shots++;
      }
      assert.equal(actSinuca(s, seat, a), null);
      assertClean(s.balls);
      assert.ok(shots <= 400, `partida ${seed} não terminou`);
    }
    total += shots;
    assert.ok(s.matchWinner === 0 || s.matchWinner === 1);
  }
  assert.ok(total / 100 < 200);
});
