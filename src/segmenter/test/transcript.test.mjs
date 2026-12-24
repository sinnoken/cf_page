// The transcript belongs to the time: what the blocks go through (split, merge, moved edges, undo, a new analysis) must not lose,
// double or misplace a sentence. And shows saved by older versions must come up with exactly what they showed there.
import test from 'node:test';
import assert from 'node:assert/strict';
import { app } from './load.mjs';
const X = app(['S', 'UI', 'docReset', 'docLoad', 'docEdit', 'docPatch', 'docText', 'docLine', 'docBegin', 'docGenerated', 'docDone', 'docStopped', 'undo', 'redo', 'opSplit', 'opMerge', 'opEdge', 'opType', 'opName', 'opParts', 'opConfirm', 'textOf', 'textState', 'allCues', 'srtText', 'project', 'readProject', 'applyProject', 'resegment', 'blocksOut', 'rebase', 'editShift', 'setDecide: f => (decide = f)', 'setPlan: f => (planParts = f)']),
  plain = v => JSON.parse(JSON.stringify(v));
let clock = 0;
Object.assign(X.UI, { save() {}, update() {}, edited() {}, notice() {}, fps: () => 30, soundCues: () => false, cfg: () => ({}) });
const L = (s, e, t, o = {}) => ({ s, e, t, ...o }),
  B = (id, type, s, e, o = {}) => ({ id, type, s, e, name: '', conf: 1, ...o }),
  put = (a, z, ...lines) => X.docText(a, z, { lang: 'zh', at: ++clock, lines }),
  shown = () => plain(X.S.blocks.map(b => X.textOf(b).map(l => l.t).join(' '))),
  all = () => plain(X.S.text.lines.map(l => l.t)),
  states = () => plain(X.S.blocks.map(b => X.textState(b)));
const start = () => {
  X.S.busy = false; X.S.dur = 200;
  X.docLoad({ v: 2, blocks: [B(1, 'song', 0, 100, { name: '甲' }), B(2, 'talk', 100, 160), B(3, 'song', 160, 200)], parts: [], pn: {} });
  put(100, 160, L(100, 110, '一'), L(115, 125, '二'), L(128, 140, '三'), L(145, 158, '四'));
};
const gen = (...a) => a.map(([type, s, e]) => ({ id: X.S.nid++, type, s, e, name: '', conf: 0.5 }));
test('split and merge neither double nor lose a sentence', () => {
  start(); X.docEdit(() => X.opSplit(1, 130));
  assert.deepEqual(shown(), ['', '一 二', '三 四', '']); // 三 has its middle at 134
  assert.equal(X.allCues().length, 4);
  X.docEdit(() => X.opMerge(1));
  assert.deepEqual(shown(), ['', '一 二 三 四', '']);
  assert.ok(X.allCues().every((c, i, a) => c.e > c.s && (!i || c.s >= a[i - 1].e)));
});
test('undo and redo leave transcripts, corrections and lyrics alone', () => {
  start(); X.docEdit(() => X.opName(0, '乙')); X.docEdit(() => X.opSplit(1, 130));
  put(130, 160, L(131, 150, '新三四')); X.docLine(X.S.text.lines[0], '一改'); X.docPatch(1, { lyric: 'la', lyricAt: 1 });
  X.undo(); X.undo();
  assert.deepEqual(shown(), ['', '一改 二 新三四', '']); assert.equal(X.S.blocks[0].name, '甲'); assert.equal(X.S.blocks[0].lyric, 'la');
  X.redo(); X.redo(); assert.deepEqual(shown(), ['', '一改 二', '新三四', '']);
});
test('a second transcription keeps the corrected sentences and does not write them twice', () => {
  start(); X.docLine(X.S.text.lines[1], '二改');
  put(100, 160, L(101, 111, '壹'), L(114, 126, '貳'), L(128, 158, '參'));
  assert.deepEqual(all(), ['壹', '二改', '參']);
  assert.deepEqual(states(), ['none', 'ok', 'none']);
});
test('a sentence corrected while its block is transcribed again: the correction wins over the new version', () => {
  start(); const l = X.S.text.lines[0]; put(100, 160, L(100, 111, '新一'), L(115, 126, '新二')); X.docLine(l, '一改');
  assert.deepEqual(all(), ['一改', '新二']);
});
test('a long new sentence is not lost because of a short corrected one inside it', () => {
  start(); X.S.text.lines[1].edited = 1; put(100, 160, L(100, 140, '很長的一句'), L(117, 124, '重複')); assert.deepEqual(all().sort(), ['很長的一句', '二'].sort());
  const c = X.allCues(); assert.ok(c.length >= 2 && c.every((q, i) => q.e > q.s && (!i || q.s >= c[i - 1].e)), JSON.stringify(c));
});
test('undoing a merge takes the lyric back that came with it; one recognised later stays', () => {
  X.S.dur = 200; X.docLoad({ v: 2, blocks: [B(1, 'song', 0, 100, { name: 'A' }), B(2, 'song', 100, 200, { name: 'B', lyric: 'b', lyricAt: 5 })] });
  X.docEdit(() => X.opMerge(0)); assert.equal(X.S.blocks[0].lyric, 'b'); X.undo(); assert.deepEqual(plain(X.S.blocks.map(b => b.lyric || '')), ['', 'b']);
  X.docEdit(() => X.opName(0, 'C')); X.docPatch(1, { lyric: 'a', lyricAt: 9 }); X.undo(); assert.deepEqual(plain(X.S.blocks.map(b => b.lyric || '')), ['a', 'b']);
});
test('two songs that were one block for a while get their own names back', () => {
  X.S.dur = 200; X.docLoad({ v: 2, blocks: [B(1, 'song', 0, 90, { name: 'A', lyric: 'a' }), B(2, 'song', 90, 200, { name: 'B' })] }); X.docBegin(); X.S.busy = true;
  X.docGenerated(gen(['song', 0, 200]), { parts: () => [] }); X.docGenerated(gen(['song', 0, 90], ['song', 90, 200]), { parts: () => [] }); X.S.busy = false; X.docDone(null);
  assert.deepEqual(plain(X.S.blocks.map(b => [b.name, b.lyric || ''])), [['A', 'a'], ['B', '']]);
});
test('state of a block: whole, partly, not at all', () => {
  start(); X.docEdit(() => X.opEdge(2, 170)); assert.equal(states()[1], 'stale');
  X.undo(); X.docEdit(() => X.opEdge(1, 90)); assert.equal(states()[1], 'stale');
  X.undo(); X.docEdit(() => X.opEdge(2, 159.5)); assert.deepEqual(states(), ['none', 'ok', 'none']); // half a second left over in the next block is nothing
  put(120, 130); assert.deepEqual(plain(X.S.text.ranges.map(r => [r.s, r.e])), [[100, 120], [120, 130], [130, 160]]);
});
test('saving and loading gives the same show; the file still reads as the old form', () => {
  start(); put(150, 180, L(161, 170, '在歌裡')); X.docEdit(() => X.opSplit(1, 130));
  const before = plain({ b: X.S.blocks, t: X.S.text }), file = plain(X.project());
  assert.equal(file.v, 2); assert.deepEqual(file.blocks[1].text.lines.map(l => l.t), ['一', '二']); assert.deepEqual([file.blocks[1].text.s, file.blocks[1].text.e, file.blocks[1].text.lang], [100, 130, 'zh']);
  X.applyProject(X.readProject(file));
  const cov = t => t.ranges.reduce((s, r) => s + r.e - r.s, 0), after = plain({ b: X.S.blocks, t: X.S.text });
  assert.deepEqual(after.b, before.b); assert.deepEqual(after.t.lines, before.t.lines); assert.equal(cov(after.t), cov(before.t));
});
/* ----- a new analysis, a new cut ----- */
const ids = () => assert.equal(new Set(plain(X.S.blocks.map(b => b.id))).size, X.S.blocks.length);
test('analysing again keeps names, lyrics, check marks and the transcript; one undo goes back', () => {
  start(); X.docPatch(1, { lyric: 'la' }); X.docEdit(() => X.opConfirm(2)); X.docEdit(() => X.opName(2, '丙')); const old = plain(X.S.blocks);
  const before = X.docBegin(); X.S.busy = true;
  assert.equal(X.S.blocks.length, 0);
  for (const g of [[['song', 0, 60]], [['song', 0, 98], ['talk', 98, 130]], [['song', 0, 98], ['talk', 98, 160], ['song', 160, 200]]]) { X.docGenerated(gen(...g), { refix: true, parts: () => [] }); ids(); if (g.length === 2) X.docEdit(() => X.opName(1, '開場')); }
  X.S.busy = false; X.docDone(before);
  assert.deepEqual(plain(X.S.blocks.map(b => [b.name, b.lyric || '', !!b.rev])), [['甲', 'la', false], ['開場', '', false], ['丙', '', true]]);
  assert.deepEqual(shown(), ['', '一 二 三 四', '']);
  assert.equal(X.S.undo.length, 1); X.undo(); assert.deepEqual(plain(X.S.blocks), old);
});
test('ids stay unique when a block found by the old show and one on screen want the same', () => {
  X.S.dur = 100; X.docLoad({ v: 2, blocks: [B(1, 'song', 0, 30, { name: 'X' }), B(2, 'song', 30, 100, { name: 'Y' })] }); X.docBegin(); X.S.busy = true;
  X.docGenerated(gen(['song', 0, 45]), { parts: () => [] }); ids();
  X.docGenerated(gen(['song', 0, 12], ['song', 12, 40], ['song', 40, 100]), { parts: () => [] }); ids();
  X.S.busy = false; X.docDone(null);
});
test('a cancelled analysis puts the show before it back; what was edited meanwhile is a redo away', () => {
  start(); const old = plain(X.S.blocks), before = X.docBegin(); X.S.busy = true;
  X.docGenerated(gen(['song', 0, 50]), { parts: () => [] }); X.docEdit(() => X.opName(0, '半'));
  X.S.busy = false; X.docStopped(before);
  assert.deepEqual(plain(X.S.blocks), old); assert.deepEqual([X.S.undo.length, X.S.redo.length, X.S.fix, X.S.base.length], [0, 1, null, 0]);
  X.redo(); assert.equal(X.S.blocks[0].name, '半');
  start(); const b2 = X.docBegin(); X.docGenerated(gen(['song', 0, 50]), { parts: () => [] }); X.docStopped(b2); assert.equal(X.S.redo.length, 0);
});
test('part points set by hand survive a new analysis', () => {
  start(); X.docEdit(() => X.opParts([100])); X.docBegin(); X.S.busy = true; X.docGenerated(gen(['song', 0, 200]), { parts: () => [50] }); X.S.busy = false; X.docDone(null);
  assert.deepEqual(plain(X.S.parts), [100]);
});
test('cutting again is one edit: names that fit stay, the transcript stays, undo works; a set list names the songs in order', () => {
  start(); X.setDecide(() => gen(['song', 0, 50], ['song', 50, 100], ['talk', 100, 160], ['song', 160, 200])); X.setPlan(() => [100]);
  const n = X.S.undo.length; X.resegment('x');
  assert.deepEqual([X.S.blocks.length, X.S.undo.length, plain(X.S.parts)], [4, n + 1, [100]]); assert.deepEqual(shown(), ['', '', '一 二 三 四', '']); assert.ok(X.S.blocks.some(b => b.name === '甲'));
  X.undo(); assert.equal(X.S.blocks.length, 3); X.resegment('x', ['A', 'B', 'C']); assert.deepEqual(plain(X.S.blocks.map(b => b.name)), ['A', 'B', '', 'C']);
});
/* ----- files from versions up to 2026-12-24b, with the shapes their split, merge and edge moves left behind ----- */
const v1 = (...blocks) => { X.S.dur = 200; X.applyProject(X.readProject(plain({ v: 1, dur: 200, blocks, parts: [], pn: {} }))); };
const T = (s, e, lines, o = {}) => ({ s, e, lang: 'zh', at: 1, lines, ...o });
const four = () => [L(100, 110, '一'), L(115, 125, '二'), L(128, 140, '三'), L(145, 158, '四')];
test('old file: a plain transcript', () => {
  v1(B(1, 'song', 0, 100), B(2, 'talk', 100, 160, { text: T(100, 160, four()) }), B(3, 'song', 160, 200));
  assert.deepEqual(shown(), ['', '一 二 三 四', '']); assert.deepEqual(states(), ['none', 'ok', 'none']); assert.ok(X.S.blocks.every(b => !b.text));
});
test('old file: split (both halves hold copies of the whole range), one copy corrected', () => {
  const l = four(); l[2] = L(128, 140, '三改', { edited: 1 });
  v1(B(1, 'talk', 100, 130, { text: T(100, 160, four()) }), B(2, 'talk', 130, 160, { text: T(100, 160, l.slice(2)) }));
  assert.deepEqual(shown(), ['一 二', '三改 四']); assert.deepEqual(states(), ['ok', 'ok']);
});
test('old file: split and merged again (sentences stored twice)', () => {
  v1(B(2, 'talk', 100, 160, { text: T(100, 160, [...four(), ...four().slice(2)]) }));
  assert.deepEqual(shown(), ['一 二 三 四']);
});
test('old file: only the second of two merged blocks had text (an empty range without a language)', () => {
  v1(B(2, 'talk', 100, 160, { text: { s: 130, e: 130, lines: four().slice(2) } }));
  assert.deepEqual(shown(), ['三 四']); assert.deepEqual(states(), ['stale']); assert.equal(X.allCues().length, 2);
});
test('old file: the edge moved, the neighbour transcribed again: the hidden old tail stays away', () => {
  v1(B(1, 'talk', 100, 130, { text: T(100, 160, four()) }), B(2, 'talk', 130, 160, { text: T(130, 160, [L(131, 143, '新三'), L(145, 158, '新四')], { at: 2 }) }));
  assert.deepEqual(shown(), ['一 二', '新三 新四']);
});
test('old file: a sentence shown although its middle is just outside its block stays visible', () => {
  v1(B(1, 'song', 0, 101), B(2, 'talk', 101, 160, { text: T(100, 160, [L(99.6, 102.2, '一'), ...four().slice(1)]) }));
  assert.deepEqual(shown(), ['', '一 二 三 四']);
});
/* ----- files whose sound does not start at 0:00 ----- */
test('where the sound starts: empty edits before it, less what the first real edit skips; the encoder delay is ignored', () => {
  const t = (...e) => X.editShift({ edts: { elst: { entries: e.map(([segment_duration, media_time]) => ({ segment_duration, media_time })) } } }, 1000, 48000);
  assert.deepEqual([t([1978, -1], [60000, 0]), t([500, -1], [500, -1], [9, 960]), t([60000, 1024]), t([60000, 96000]), X.editShift({}, 1000, 48000)], [1.978, 0.98, 0, -2, 0]);
});
test('a show moves to the time base of the open file, everything with it', () => {
  start(); X.docEdit(() => X.opParts([100])); X.S.pn = { '100.0': '下半場' };
  const p = X.rebase(X.readProject(plain(X.project())), { dur: 202, shift: 2 });
  X.applyProject(p);
  assert.deepEqual(plain(X.S.blocks.map(b => [b.s, b.e])), [[0, 102], [102, 162], [162, 202]]);
  assert.deepEqual([plain(X.S.parts), plain(X.S.pn), X.S.shift, X.S.cur], [[102], { '102.0': '下半場' }, 2, null]);
  assert.deepEqual(shown(), ['', '一 二 三 四', '']); assert.equal(X.S.text.lines[0].s, 102); assert.deepEqual(states(), ['none', 'ok', 'none']);
  assert.equal(plain(X.project()).shift, 2);
  const same = X.readProject(plain(X.project())); assert.equal(X.rebase(same, { dur: 202, shift: 2 }), same);
});
