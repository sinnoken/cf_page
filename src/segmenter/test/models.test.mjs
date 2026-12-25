// The classifier's model file: fetched once, and an analysis that had to do without it says so at the end.
import test from 'node:test';
import assert from 'node:assert/strict';
import { app } from './load.mjs';
const X = app(['S', 'UI', 'idb', 'runAnalysis', 'modelBytes', 'docReset', 'setEmb: f => (embBytes = f)', 'setClf: f => (loadClf = f)']);
let notes = [];
Object.assign(X.UI, { save() {}, update() {}, edited() {}, notice: (m, long) => notes.push([m, !!long]), progress() {}, steps() {}, done() {}, mode() {}, started() {},
  cfg: () => ({ model: 'yam', dev: 'wasm', hop: 'std', fresh: false, songs: 0, tsp: 0.5, pmin: 20, pmax: 30 }) });
Object.assign(X.idb, { get: async () => null, set: async () => {} });

test('a model file is fetched once and kept; a failed fetch is tried again', async () => {
  let n = 0, fail = true;
  X.setEmb(async id => { n++; if (fail) throw new Error('Failed to fetch'); return new Uint8Array([n]); });
  await assert.rejects(X.modelBytes('eatModel'), /Failed to fetch/);
  fail = false;
  const a = await X.modelBytes('eatModel'), b = await X.modelBytes('eatModel');
  assert.equal(a, b);
  assert.equal(n, 2);
  fail = true; // the network is gone: the model is still here
  assert.equal(await X.modelBytes('eatModel'), a);
  await X.modelBytes('yamModel').then(() => assert.fail('another file is another fetch'), () => {});
});

const tone = new Float32Array(16000 * 90).map((_, i) => 0.3 * Math.sin(i * 0.05) * (i % 16000 < 12000 ? 1 : 0.02)),
  open = () => {
    notes = [];
    X.docReset({ names: true });
    Object.assign(X.S, { busy: false, opening: false, key: 'a.wav|1', file: { name: 'a.wav', size: 1 }, dur: 90, src: { kind: 'pcm', pcm: tone, dur: 90 }, env: new Float32Array(900).fill(NaN), cur: null, P: null, FM: null, mode: '' });
  };
test('without the model the analysis still ends, and its last message says what it is', async () => {
  open();
  X.setClf(async () => { throw new Error('Failed to fetch'); });
  await X.runAnalysis();
  assert.equal(X.S.busy, false);
  assert.equal(X.S.mode, 'basic');
  assert.ok(X.S.blocks.length > 0);
  const [last, long] = notes.at(-1);
  assert.match(last, /^分析完成/);
  assert.match(last, /YAMNet 沒有載入（連不上網路或檔案下載失敗），這是簡易模式的結果/);
  assert.equal(long, true);
});
test('with the model the last message is the usual one', async () => {
  open();
  X.setClf(async () => ({ len: 1.935, run: async auds => auds.map(() => ({ sp: 0, si: 0.2, mu: 0.9, cr: 0, vec: new Float32Array(4).fill(1) })) }));
  await X.runAnalysis();
  assert.equal(X.S.mode, 'yam');
  assert.equal(notes.length, 1);
  assert.match(notes[0][0], /^分析完成：\d+ 首歌、\d+ 個分段（抽樣 \d+ 處）$/);
});
