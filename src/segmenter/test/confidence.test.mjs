// How sure a song change is, shown as a percentage in the list and the CSV: never more than 100 %.
import test from 'node:test';
import assert from 'node:assert/strict';
import { app } from './load.mjs';
const X = app(['decide', 'PRM0', 'setPRM: v => (PRM = v)']);
test('with 「很小聲對換歌的加分」 above 1, a change at a quiet spot is still at most 100 % sure', () => {
  const n = 900,
    c = { n, sp: new Float32Array(n), si: new Float32Array(n).fill(0.6), mu: new Float32Array(n).fill(0.9), cr: new Float32Array(n), db: new Float32Array(n).fill(-18), nov: new Float32Array(n).fill(0.01) };
  c.db.fill(-45, 448, 452); // four quiet seconds in the middle of fifteen minutes of music
  X.setPRM({ ...X.PRM0, dipW: 1.5, gapMerge: 15 });
  let id = 1;
  const B = X.decide(c, { songs: 2 }, { env: null, dur: n, nextId: () => id++ });
  X.setPRM({ ...X.PRM0 });
  assert.equal(B.filter(b => b.type === 'song').length, 2, JSON.stringify(B));
  for (const b of B) assert.ok(b.conf >= 0 && b.conf <= 1, `confidence ${b.conf} at ${b.s}`);
});
