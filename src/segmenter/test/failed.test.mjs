// An analysis that fails half way: what the last message says about what is on screen.
import test from 'node:test';
import assert from 'node:assert/strict';
import { app } from './load.mjs';
const X = app(['S', 'UI', 'idb', 'runAnalysis', 'docReset', 'docLoad', 'setClf: f => (loadClf = f)']);
let notes = [];
Object.assign(X.UI, { save() {}, update() {}, edited() {}, notice: m => notes.push(m), progress() {}, steps() {}, done() {}, mode() {}, started() {},
  cfg: () => ({ model: 'yam', dev: 'wasm', hop: 'std', fresh: true, songs: 0, tsp: 0.5, pmin: 20, pmax: 30 }) });
Object.assign(X.idb, { get: async () => null, set: async () => {} });
const tone = new Float32Array(16000 * 600).map((_, i) => 0.3 * Math.sin(i * 0.05) * (i % 16000 < 12000 ? 1 : 0.02)),
  open = () => {
    notes = [];
    X.docReset({ names: true });
    Object.assign(X.S, { busy: false, opening: false, key: 'a.wav|1', file: { name: 'a.wav', size: 1 }, dur: 600, src: { kind: 'pcm', pcm: tone, dur: 600 }, env: new Float32Array(6000).fill(NaN), cur: null, P: null, FM: null, mode: '' });
  },
  // a classifier that dies on its k-th batch
  dies = k => X.setClf(async () => { let n = 0; return { len: 1.935, run: async auds => { if (++n >= k) throw new Error('讀不到這個檔案了'); return auds.map(() => ({ sp: 0, si: 0.2, mu: 0.9, cr: 0, vec: new Float32Array(4).fill(1) })); } }; });
test('a first analysis that fails with segments on screen says they are half done', async () => {
  open(); dies(3);
  await X.runAnalysis();
  assert.equal(X.S.busy, false);
  assert.ok(X.S.blocks.length > 0, 'something was found before it failed');
  assert.equal(notes.at(-1), '分析失敗：讀不到這個檔案了。畫面上是分析到一半的段落，請重新分析');
});
test('one that fails before anything was found says only that it failed', async () => {
  open(); dies(1);
  await X.runAnalysis();
  assert.equal(X.S.blocks.length, 0);
  assert.equal(notes.at(-1), '分析失敗：讀不到這個檔案了');
});
test('a new analysis of a finished show that fails: the show from before is back, and the message says so', async () => {
  open(); dies(1);
  X.docLoad({ blocks: [{ id: 1, type: 'song', s: 0, e: 600, name: '甲', conf: 1 }], parts: [], pn: {} });
  await X.runAnalysis();
  assert.equal(X.S.blocks[0].name, '甲');
  assert.equal(notes.at(-1), '分析失敗：讀不到這個檔案了，原本的結果還在');
});
