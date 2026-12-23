// Layout da corrente de dominó sobre a mesa (puro, testável em Node).
import type { Tile } from '@bar/shared';

export const L = 0.11, W = 0.055, GAP = 0.003, B = 0.37;

export interface Placed { x: number; z: number; rot: number; a: number; b: number }

/** Andarilho que coloca peças em linha e dobra 90° ao chegar na borda (corrente em "cobrinha"). */
class Walker {
  row = 0;
  constructor(public x: number, public z: number, public dir: number, public zs: number) {}
  clone() {
    const w = new Walker(this.x, this.z, this.dir, this.zs);
    w.row = this.row;
    return w;
  }
  place(): { x: number; z: number; rot: number } {
    if (Math.abs(this.x + this.dir * (L + GAP)) > B) {
      // peça de canto, em pé no sentido z
      const cx = this.x + this.dir * (GAP + W / 2);
      const cz = this.z + this.zs * (L / 2 - W / 2);
      const rot = -this.zs * (Math.PI / 2);
      this.z += this.zs * (W + GAP);
      this.x = cx - this.dir * (W / 2);
      this.dir = -this.dir;
      this.row++;
      return { x: cx, z: cz, rot };
    }
    const cx = this.x + this.dir * (GAP + L / 2);
    this.x += this.dir * (GAP + L);
    return { x: cx, z: this.z, rot: this.dir > 0 ? 0 : Math.PI };
  }
}

export function layoutChain(chain: readonly Tile[], anchor: number) {
  const tiles: Placed[] = [];
  if (!chain.length) return { tiles, ends: null };
  const A = chain[anchor];
  tiles[anchor] = { x: 0, z: 0, rot: 0, a: A[0], b: A[1] };
  const right = new Walker(L / 2, 0, 1, 1);
  for (let i = anchor + 1; i < chain.length; i++) tiles[i] = { ...right.place(), a: chain[i][0], b: chain[i][1] };
  const left = new Walker(-L / 2, 0, -1, -1);
  for (let i = anchor - 1; i >= 0; i--) tiles[i] = { ...left.place(), a: chain[i][1], b: chain[i][0] };
  return { tiles, ends: { left: left.clone().place(), right: right.clone().place() } };
}

