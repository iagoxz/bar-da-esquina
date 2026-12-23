// Exporta a planta do bar (fonte única: client/src/scene/layout.ts + shared) para o Blender.
// Uso: npx tsx assets-src/bar/export_layout.ts
import { writeFileSync } from 'node:fs';
import { PHYS, POCKETS, TABLES, TABLE_L, TABLE_W, seatPos } from '../../shared/src/index.ts';
import * as L from '../../client/src/scene/layout.ts';

const out = {
  ROOM: L.ROOM, FRONT_DOOR: L.FRONT_DOOR, SIDE_DOOR: L.SIDE_DOOR, OUTSIDE: L.OUTSIDE,
  COUNTER: L.COUNTER, COUNTER_RETURN: L.COUNTER_RETURN, FRIDGE: L.FRIDGE, JUKEBOX: L.JUKEBOX, TV: L.TV,
  STOOLS: L.STOOLS, OUT_TABLE: L.OUT_TABLE, FANS: L.FANS,
  TABLES: TABLES.map((t) => ({ ...t, seatsPos: Array.from({ length: t.seats }, (_, i) => seatPos(t, i)) })),
  POOL: { W: TABLE_W, L: TABLE_L, POCKETS, cornerMouth: PHYS.cornerMouth, sideMouth: PHYS.sideMouth },
};
writeFileSync(new URL('./layout.json', import.meta.url), JSON.stringify(out, null, 2));
console.log('layout.json ok', Object.keys(out).length, 'chaves');
