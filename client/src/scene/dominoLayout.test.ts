import { test } from 'node:test';
import assert from 'node:assert/strict';
import { L, W, layoutChain } from './dominoLayout.ts';

const rect = (p: { x: number; z: number; rot: number }) => {
  const horiz = Math.abs(Math.cos(p.rot)) > 0.5;
  const hx = (horiz ? L : W) / 2, hz = (horiz ? W : L) / 2;
  return { x0: p.x - hx, x1: p.x + hx, z0: p.z - hz, z1: p.z + hz };
};

test('corrente de até 28 peças não sobrepõe e cabe na mesa', () => {
  for (let n = 1; n <= 28; n++)
    for (let anchor = 0; anchor < n; anchor++) {
      const chain = Array.from({ length: n }, () => [1, 2] as const);
      const { tiles, ends } = layoutChain(chain, anchor);
      const all = [...tiles, ends!.left, ends!.right].map(rect);
      for (let i = 0; i < all.length; i++) {
        const a = all[i];
        assert.ok(Math.max(Math.abs(a.x0), Math.abs(a.x1), Math.abs(a.z0), Math.abs(a.z1)) < 0.4, `invade a zona das mãos n=${n}`);
        for (let j = i + 1; j < all.length; j++) {
          const b = all[j];
          const ov = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0.002 && Math.min(a.z1, b.z1) - Math.max(a.z0, b.z0) > 0.002;
          assert.ok(!ov, `sobreposição n=${n} anchor=${anchor} entre ${i} e ${j}`);
        }
      }
    }
});
