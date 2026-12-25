// The browser's storage for saved shows (localStorage, about 5 MB) when it is full.
import test from 'node:test';
import assert from 'node:assert/strict';
import { app } from './load.mjs';
const X = app(['S', 'UI', 'save', 'SAVED', 'docLoad', 'readProject', 'makeRoom', 'curvesBack', 'setLS: v => (localStorage = v)', 'setP: f => (ensureP = f)']);
// like the browser's: counts characters of keys and values, refuses what goes over the limit
const storage = limit => {
  const m = new Map(),
    used = () => [...m].reduce((s, [k, v]) => s + k.length + v.length, 0);
  return {
    get length() { return m.size; },
    key: i => [...m.keys()][i] ?? null,
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem(k, v) {
      const was = m.get(k);
      m.set(k, String(v));
      if (used() <= limit) return;
      was === undefined ? m.delete(k) : m.set(k, was);
      throw Object.assign(new Error('Setting the value exceeded the quota.'), { name: 'QuotaExceededError' });
    },
    removeItem: k => m.delete(k),
    m
  };
};
const curves = n => Object.fromEntries(['sp', 'si', 'mu', 'cr', 'db', 'ton', 'nov'].map(f => [f, new Float32Array(n).fill(0.5)])),
  show = (i, n = 600) => {
    Object.assign(X.S, { busy: false, file: { name: `show${i}.mp4`, size: 1000 + i }, key: `show${i}.mp4|${1000 + i}`, dur: n, cur: { n, ...curves(n) }, env: null, mode: 'yam' });
    X.docLoad({ blocks: [{ id: 1, type: 'song', s: 0, e: n / 2, name: '歌 ' + i, conf: 1 }, { id: 2, type: 'talk', s: n / 2, e: n, name: '', conf: 1, text: { s: n / 2, e: n, lang: 'zh', lines: [{ s: n / 2 + 1, e: n / 2 + 3, t: '第 ' + i + ' 場說的話' }], r: [{ s: n / 2, e: n }] } }], parts: [], pn: {} });
  },
  stored = (L, i) => JSON.parse(L.getItem(`seg:show${i}.mp4|${1000 + i}`));
let notes = [];
Object.assign(X.UI, { update() {}, notice: m => notes.push(m) });

test('when the storage is full, the oldest shows give up their curves and the new show is saved', async () => {
  show(1);
  const big = storage(1e9);
  X.setLS(big);
  X.save();
  const L = storage([...big.m.values()][0].length * 3.5); // room for three shows
  X.setLS(L);
  L.setItem('seg:cfg', '{"cMode":"full"}');
  L.setItem('seg:gt:show1.mp4|1001', '0:00 歌');
  X.SAVED.told = false;
  for (let i = 1; i <= 8; i++) {
    show(i);
    X.save();
    await new Promise(r => setTimeout(r, 2)); // `saved` is a time: later shows are newer
    assert.equal(stored(L, i).blocks[0].name, '歌 ' + i, `show ${i} is saved`);
    assert.ok(stored(L, i).cur, `show ${i} has its curves`);
  }
  assert.ok(!X.SAVED.told, 'no warning: everything was saved');
  // nothing of the user's is gone from the old ones, and they still load
  for (let i = 1; i <= 8; i++) {
    const p = X.readProject(stored(L, i));
    assert.equal(p.blocks[0].name, '歌 ' + i);
    assert.equal(p.blocks[1].text.lines[0].t, '第 ' + i + ' 場說的話');
  }
  assert.equal(stored(L, 1).cur, null);
  assert.equal(L.getItem('seg:cfg'), '{"cMode":"full"}');
  assert.equal(L.getItem('seg:gt:show1.mp4|1001'), '0:00 歌');
});
test('the oldest is dropped first, the open show never', () => {
  const L = storage(1e9);
  X.setLS(L);
  for (const [i, at] of [[1, '2026-03-01T00:00:00.000Z'], [2, '2026-01-01T00:00:00.000Z'], [3, '2026-02-01T00:00:00.000Z']])
    L.setItem(`seg:show${i}.mp4|${1000 + i}`, JSON.stringify({ v: 2, blocks: [{}], cur: { n: 1 }, saved: at }));
  assert.equal(X.makeRoom('seg:show2.mp4|1002'), true);
  assert.deepEqual([1, 2, 3].map(i => !!stored(L, i).cur), [true, true, false]);
  assert.equal(X.makeRoom('seg:show2.mp4|1002'), true);
  assert.equal(X.makeRoom('seg:show2.mp4|1002'), false);
  assert.deepEqual([1, 2, 3].map(i => !!stored(L, i).cur), [false, true, false]);
});
test('with nothing left to drop the user is told, once', () => {
  show(1);
  const L = storage(200);
  X.setLS(L);
  X.SAVED.told = false;
  X.save();
  X.save();
  assert.equal(X.SAVED.told, true);
  assert.equal(L.length, 0);
});
test('with nothing left to drop the older shows are not read again at every edit; when there is room again it saves', () => {
  show(1);
  const L = storage(200);
  X.setLS(L);
  L.setItem('seg:old.mp4|5', '{}');
  let reads = 0;
  const get = L.getItem;
  L.getItem = k => (reads++, get(k));
  X.SAVED.full = false;
  X.save();
  const n = reads;
  assert.ok(n > 0);
  X.save();
  X.save();
  assert.equal(reads, n);
  const M = storage(1e9);
  X.setLS(M);
  X.save();
  assert.equal(stored(M, 1).blocks[0].name, '歌 1');
  assert.deepEqual([X.SAVED.full, X.SAVED.lost], [false, false]);
});
test('a storage that refuses everything is not searched for room', () => {
  show(1);
  let reads = 0;
  X.SAVED.full = false;
  X.setLS({ get length() { reads++; return 0; }, key: () => null, getItem: () => null, setItem() { throw Object.assign(new Error('The operation is insecure.'), { name: 'SecurityError' }); } });
  X.SAVED.told = false;
  X.save();
  assert.equal(X.SAVED.told, true);
  assert.equal(reads, 0);
});
test('a show without curves gets them back from its stored analysis', async () => {
  show(1);
  X.S.cur = null;
  const P = [0, 1, 2, 3].map(i => ({ t: i * 150 + 1, s: i * 150, sp: 0, si: 0, mu: 1, cr: 0, db: -20, flat: 0.1, chroma: new Float32Array(12).fill(1) }));
  X.setP(async () => P);
  await X.curvesBack();
  assert.equal(X.S.cur?.n, 600);
  // no stored analysis: it stays without, and nothing breaks
  X.S.cur = null;
  X.setP(async () => null);
  await X.curvesBack();
  assert.equal(X.S.cur, null);
});
