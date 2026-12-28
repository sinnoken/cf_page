// Jobs that take time (transcription, reading audio, lyrics) and what happens around them: cancelling, asking again, another show, a failing model.
// The model is a stand-in; everything else is the app's own code.
import test from 'node:test';
import assert from 'node:assert/strict';
import { app } from './load.mjs';
const X = app(['S', 'UI', 'PERF', 'TX', 'docReset', 'docLoad', 'docEdit', 'docPatch', 'undo', 'opName', 'textState', 'textOf', 'transcribe', 'cancelText', 'lyricSnippet', 'readProject', 'applyProject', 'pMap', 'readPCM', 'QWQ: () => QWQ', 'setModel: (q, run) => { QWQ = q; qwRun = run; }', 'setHave: f => (getQwen = f)', 'stopJob', 'gpuLost: () => (gpuLostAt = performance.now() + 1)']),
  plain = v => JSON.parse(JSON.stringify(v));
let notes = [], runs = 0;
Object.assign(X.UI, { save() {}, update() {}, edited() {}, notice: m => notes.push(m), progress() {}, done() {}, mode() {}, started() {}, lyric: m => notes.push('lyric ' + m), fps: () => 30, soundCues: () => false });
const speech = new Float32Array(16000 * 120).map((_, i) => (Math.floor(i / 8000) % 3 ? 0.2 : 0.001) * (((i * 7919) % 1000) / 500 - 1));
let released = 0;
// at(k): called before the k-th model run
const start = (at = () => {}) => {
  notes = []; runs = 0; released = 0;
  X.S.busy = X.S.opening = false;
  X.S.dur = 120;
  X.S.src = { kind: 'pcm', pcm: speech, dur: 120 };
  X.docLoad({ blocks: [1, 2, 3, 4].map(i => ({ id: i, type: 'talk', s: (i - 1) * 30, e: i * 30, name: '', conf: 1 })), parts: [], pn: {} });
  const s = { release: async () => released++ };
  X.setModel({ ep: 'test', pc: { language_names: { Chinese: 'zh' } }, loadSec: 0, enc: s, init: s, step: s }, async (Q, x, lang, sig) => {
    await at(++runs);
    sig.throwIfAborted();
    return { text: `第${runs}句。`, finish: 'eos', lang: 'zh', maxNew: 9 };
  });
};
const states = () => plain(X.S.blocks.map(b => X.textState(b)));
test('a batch transcribes every block', async () => {
  start(); await X.transcribe([1, 2, 3, 4]);
  assert.deepEqual(states(), ['ok', 'ok', 'ok', 'ok']);
  assert.equal(X.TX.running, false);
});
test('a batch says how long it will still take: at this computer\'s own pace, else half the length of the talk', async () => {
  const said = [], own = X.UI.progress; X.UI.progress = (f, t) => said.push(t);
  try {
    X.PERF.lyr.length = 0; start(); await X.transcribe([1, 2]); // 30 s each
    assert.match(said[0], /^轉錄 MC 1 \/ 2：0:00–0:30，約還要 2\d 秒$/); assert.match(said.at(-1), /約還要 0 秒$/);
    X.PERF.lyr.splice(0, 99, { kind: 'mc', dev: 'test', audioSec: 100, inferSec: 1000 }, { kind: 'mc', dev: 'webgpu', audioSec: 100, inferSec: 1 }, { kind: 'mc', dev: 'test', audioSec: 50, err: 'x' });
    said.length = 0; start(); await X.transcribe([1, 2]);
    assert.match(said[0], /約還要 (9\.\d|8\.\d) 分鐘$/); // 10 s of work for each second
  } finally { X.UI.progress = own; X.PERF.lyr.length = 0; }
});
test('cancelling stops the batch, and the next request works', async () => {
  start(k => { if (k === 2) X.cancelText(); }); await X.transcribe([1, 2, 3, 4]);
  assert.ok(states().filter(s => s === 'none').length >= 3);
  const n = runs; await X.transcribe([1, 2, 3, 4]);
  assert.ok(runs > n); assert.deepEqual(states(), ['ok', 'ok', 'ok', 'ok']); assert.deepEqual(notes, []);
});
test('a block asked for right after cancelling is transcribed', async () => {
  start(k => { if (k === 1) { X.cancelText(); X.transcribe([3]); } }); await X.transcribe([1, 2]);
  assert.deepEqual(states(), ['none', 'none', 'ok', 'none']);
});
test('another show opened meanwhile gets none of the text', async () => {
  start(k => { if (k === 1) X.docLoad({ blocks: [{ id: 1, type: 'talk', s: 0, e: 50, name: 'B', conf: 1 }, { id: 2, type: 'talk', s: 50, e: 90, name: '', conf: 1 }], parts: [], pn: {} }); });
  await X.transcribe([1]);
  assert.deepEqual(states(), ['none', 'none']); assert.deepEqual(notes, []);
});
test('a failing model stops the batch once, frees its sessions and is loaded again next time', async () => {
  start(k => { if (k === 1) throw Object.assign(new Error('device lost'), { gpu: true }); }); await X.transcribe([1, 2, 3, 4]);
  assert.equal(runs, 1); assert.equal(released, 3); assert.equal(X.QWQ(), null);
  assert.equal(notes.length, 1); assert.match(notes[0], /device lost/);
});
test('the GPU went away meanwhile: said in plain words, for a batch and for a lyric', async () => {
  const dies = k => { if (k === 1) { X.gpuLost(); throw Object.assign(new Error('failed to call OrtRun(). ERROR_CODE: 1'), { gpu: true }); } };
  start(dies); await X.transcribe([1, 2]);
  assert.equal(notes.length, 1); assert.match(notes[0], /^轉錄失敗，已停止（再按一次會重新載入模型並繼續）：GPU 中斷了/); assert.doesNotMatch(notes[0], /OrtRun/);
  start(dies); assert.equal(await X.lyricSnippet(X.S.blocks[0], 0, 30), false);
  assert.match(notes.at(-1), /^lyric 辨識失敗：GPU 中斷了/); assert.equal(X.QWQ(), null);
});
test('lyrics and the batch take turns; a cancelled lyric run leaves the lyric alone', async () => {
  start(async k => { if (k === 1) assert.equal(await X.lyricSnippet(X.S.blocks[3], 90, 120), undefined); }); await X.transcribe([1]);
  assert.match(notes.join(), /轉錄中/); assert.deepEqual(states(), ['ok', 'none', 'none', 'none']);
  start(k => { if (k === 1) X.cancelText(); });
  assert.equal(await X.lyricSnippet(X.S.blocks[0], 0, 30), false); assert.equal(X.S.blocks[0].lyric, undefined);
  assert.equal(await X.lyricSnippet(X.S.blocks[0], 0, 30), true); assert.ok(X.S.blocks[0].lyric);
});
test('an aborted read stops, others go on', async () => {
  start(); const ac = new AbortController(); X.stopJob(ac);
  await assert.rejects(X.readPCM(X.S.src, 0, 5, () => {}, { sig: ac.signal }), /已取消/);
  let n = 0; await X.readPCM(X.S.src, 0, 5, x => (n += x.length)); assert.equal(n, 80000);
  const ac2 = new AbortController(), seen = [];
  await assert.rejects(X.pMap([1, 2, 3, 4, 5, 6], async v => { seen.push(v); if (v === 2) X.stopJob(ac2); }, 1, ac2.signal), /已取消/);
  assert.deepEqual(seen, [1, 2]);
});
test('projects: small flaws are repaired, only what cannot be a show is refused', () => {
  const b = (o = {}) => ({ id: 1, type: 'song', s: 0, e: 50, name: 'x', conf: 1, ...o });
  for (const p of [null, {}, { blocks: 'x' }, { blocks: [] }, { blocks: [b({ type: 'toString' })] }, { blocks: [b({ s: '0' })] }]) assert.throws(() => X.readProject(p));
  const p = X.readProject({ blocks: [b({ s: 40, e: 90, id: undefined, name: null, conf: null }), b(), b({ s: 90, e: 90 })], parts: [40, null, 'x'], pn: { '40.0': 5, 1: 'a' }, cur: { n: 5 }, fps: 'x' });
  assert.deepEqual(plain(p.blocks.map(x => [x.s, x.e, x.name, x.conf])), [[0, 40, 'x', 1], [40, 90, '', 1]]);
  assert.deepEqual([p.dur, plain(p.parts), plain(p.pn), p.cur, p.fps], [90, [40], { 1: 'a' }, null, 0]);
  X.applyProject(p);
  assert.equal(new Set(X.S.blocks.map(x => x.id)).size, 2);
  assert.ok(X.S.blocks.every(x => Number.isInteger(x.id)));
});
