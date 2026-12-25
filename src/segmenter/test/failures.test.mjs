// When a file, a model or an analysis fails: what the user is told, and what is on screen afterwards.
import test from 'node:test';
import assert from 'node:assert/strict';
import { app } from './load.mjs';
const X = app(['S', 'UI', 'idb', 'rb', 'openFile', 'runAnalysis', 'modelBytes', 'docReset', 'docLoad', 'docEdit', 'opName', 'opType', 'opSplit', 'setEmb: f => (embBytes = f)', 'setClf: f => (loadClf = f)', 'setToast: f => (toast = f)']);
let notes = [], // [message, stays longer]
  songs = 0;
const said = () => notes.map(n => n[0]);
Object.assign(X.UI, { save() {}, update() {}, edited() {}, notice: (m, long) => notes.push([m, !!long]), progress() {}, steps() {}, done() {}, mode() {}, started() {},
  cfg: () => ({ model: 'yam', dev: 'wasm', hop: 'std', fresh: true, songs, tsp: 0.5, pmin: 20, pmax: 30 }) });
Object.assign(X.idb, { get: async () => null, set: async () => {} });
const sound = sec => new Float32Array(16000 * sec).map((_, i) => 0.3 * Math.sin(i * 0.05) * (i % 16000 < 12000 ? 1 : 0.02)),
  long = sound(600),
  open = (pcm = long) => {
    notes = [];
    songs = 0;
    const dur = pcm.length / 16000;
    X.docReset({ names: true });
    Object.assign(X.S, { busy: false, opening: false, key: 'a.wav|1', file: { name: 'a.wav', size: 1 }, dur, src: { kind: 'pcm', pcm, dur }, env: new Float32Array(dur * 10).fill(NaN), cur: null, P: null, FM: null, mode: '' });
  },
  hears = { sp: 0, si: 0.2, mu: 0.9, cr: 0 },
  // a classifier that hears music everywhere; at(k) is called before its k-th batch
  clf = (at = () => {}) => X.setClf(async () => { let n = 0; return { len: 1.935, run: async auds => { await at(++n); return auds.map(() => ({ ...hears, vec: new Float32Array(4).fill(1) })); } }; }),
  dies = k => clf(n => { if (n >= k) throw new Error('讀不到這個檔案了'); });

/* ---------- the file ---------- */
const dom = (name, message) => Object.assign(new Error(message), { name }),
  gone = dom('NotReadableError', 'The requested file could not be read, typically due to permission problems that have occurred after a reference to a file was acquired.'),
  file = (err, name = 'show.mp4') => ({ name, size: 1e6, slice: () => ({ arrayBuffer: () => Promise.reject(err) }), arrayBuffer: () => Promise.reject(err) });
test('a read the browser refuses says what happened and what to do, in the user\'s language', async () => {
  for (const e of [gone, dom('NotFoundError', 'A requested file or directory could not be found at the time an operation was processed.')])
    await assert.rejects(X.rb(file(e), 0, 16), /^Error: 讀不到這個檔案了.*請重新開啟這個檔案$/);
});
test('other errors pass unchanged', async () => {
  const e = new RangeError('Array buffer allocation failed');
  await assert.rejects(X.rb(file(e), 0, 16), x => x === e);
});
test('opening such a file: one message, nothing left half open', async () => {
  const told = [];
  X.setToast(m => told.push(m));
  await X.openFile(file(gone));
  assert.equal(told.length, 1);
  assert.match(told[0], /^讀不到這個檔案了/);
  assert.equal(X.S.opening, false);
  assert.equal(X.S.file, null);
});

/* ---------- the model ---------- */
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

test('without the model the analysis still ends, and its last message says what it is', async () => {
  open(sound(90));
  X.setClf(async () => { throw new Error('Failed to fetch'); });
  await X.runAnalysis();
  assert.equal(X.S.busy, false);
  assert.equal(X.S.mode, 'basic');
  assert.ok(X.S.blocks.length > 0);
  const [last, stays] = notes.at(-1);
  assert.match(last, /^分析完成/);
  assert.match(last, /YAMNet 沒有載入（連不上網路或檔案下載失敗），這是簡易模式的結果/);
  assert.equal(stays, true);
});
test('with the model the last message is the usual one', async () => {
  open(sound(90));
  clf();
  await X.runAnalysis();
  assert.equal(X.S.mode, 'yam');
  assert.equal(notes.length, 1);
  assert.match(notes[0][0], /^分析完成：\d+ 首歌、\d+ 個分段（抽樣 \d+ 處）$/);
});

/* ---------- the analysis ---------- */
test('a first analysis that fails with segments on screen says they are half done', async () => {
  open(); dies(3);
  await X.runAnalysis();
  assert.equal(X.S.busy, false);
  assert.ok(X.S.blocks.length > 0, 'something was found before it failed');
  assert.equal(said().at(-1), '分析失敗：讀不到這個檔案了。畫面上是分析到一半的段落，請重新分析');
});
test('one that fails before anything was found says only that it failed', async () => {
  open(); dies(1);
  await X.runAnalysis();
  assert.equal(X.S.blocks.length, 0);
  assert.equal(said().at(-1), '分析失敗：讀不到這個檔案了');
});
test('a new analysis of a finished show that fails: the show from before is back, and the message says so', async () => {
  open(); dies(1);
  X.docLoad({ blocks: [{ id: 1, type: 'song', s: 0, e: 600, name: '甲', conf: 1 }], parts: [], pn: {} });
  await X.runAnalysis();
  assert.equal(X.S.blocks[0].name, '甲');
  assert.equal(said().at(-1), '分析失敗：讀不到這個檔案了，原本的結果還在');
});
test('the number of songs asked for was not reached: the last message says so', async () => {
  open(); clf(); songs = 9;
  await X.runAnalysis();
  assert.match(said().at(-1), /^分析完成：(\d) 首歌.*。切不出指定的 9 首，這是最接近的結果$/);
  assert.equal(notes.at(-1)[1], true, 'it stays long enough to be read');
  open(); clf(); songs = 1;
  await X.runAnalysis();
  assert.match(said().at(-1), /^分析完成：1 首歌、1 個分段（抽樣 \d+ 處）$/);
});
test('edited while it ran: the number was not used, and the last message says that', async () => {
  open(); songs = 1;
  let done = false;
  clf(() => { if (X.S.blocks.length && !done) { done = true; X.docEdit(() => X.opSplit(0, 100)); X.docEdit(() => X.opType(0, 'talk')); } });
  await X.runAnalysis();
  assert.ok(done);
  assert.match(said().at(-1), /。你在分析中手動編輯過，所以沒有套用「歌曲數」，需要的話可到設定按「重算」$/);
  assert.equal(X.S.blocks[0].type, 'talk');
});
