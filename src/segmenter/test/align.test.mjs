// The exact subtitle times: cutting the text, its token ids, putting the answers in order, and handing them to the sentences.
import test from 'node:test';
import assert from 'node:assert/strict';
import { app } from './load.mjs';
const X = app(['S', 'UI', 'FA', 'QW', 'faUnits', 'faEncode', 'faOrder', 'faPads', 'faLines', 'docTimes', 'textUntimed', 'alignPieces', 'subCues', 'mdlFiles', 'qwScript', 'qwFromFolder', 'mdlSize']),
  plain = x => JSON.parse(JSON.stringify(x));
X.UI.save = () => {};
test('each CJK character and each word gets a time, marks do not', () => {
  assert.deepEqual(plain(X.faUnits('大家好，我們是BSTARS！ ありがとう don’t。')), [['大', 0], ['家', 1], ['好', 2], ['我', 4], ['們', 5], ['是', 6], ['BSTARS', 7], ['あ', 15], ['り', 16], ['が', 17], ['と', 18], ['う', 19], ['don', 21], ['t', 25]]);
  assert.deepEqual(plain(X.faUnits('……！')), []);
});
test('pairs are joined in the order of the word list; digits stand alone', () => {
  const voc = { a: 1, b: 2, c: 3, 1: 4, 2: 5, bc: 10, ab: 11, abc: 12 };
  assert.deepEqual(plain(X.faEncode(voc, 'abc')), [12]); // bc (10) first, then a+bc
  assert.deepEqual(plain(X.faEncode(voc, 'ab12')), [11, 4, 5]);
});
test('places of a sound in the text (values of the reference code)', () => {
  assert.deepEqual([10, 100, 636, 2000].map(X.faPads), [2, 13, 83, 260]);
});
test('times that run backwards are spread between their neighbours', () => {
  const r = X.faOrder([1, 2, 9, 3, 4]);
  assert.deepEqual(plain(r.t), [1, 2, 2.5, 3, 4]);
  assert.equal(r.kept, 0.8);
  assert.deepEqual(plain(X.faOrder([])), { t: [], kept: 0 });
});
test('sentences get the time their first character is said; a pause inside splits the groups', () => {
  const texts = ['大家好，', '謝謝。', '！'],
    u = [['大', 0, 1, 1.2], ['家', 1, 1.2, 1.4], ['好', 2, 1.4, 1.6], ['謝', 5, 5, 5.2], ['謝', 6, 6, 6.2]];
  assert.deepEqual(plain(X.faUnits(texts.join('\n'))).map(x => x[1]), u.map(x => x[1]));
  assert.deepEqual(plain(X.faLines(texts, u, 100)), [
    { s: 101, e: 101.6, w: [{ t: '大家好', s: 101, e: 101.6 }] },
    { s: 105, e: 106.2, w: [{ t: '謝', s: 105, e: 105.2 }, { t: '謝', s: 106, e: 106.2 }] },
    { s: 106.2, e: 106.3 }
  ]);
  const c = X.subCues(plain(X.faLines(texts, u, 100)).slice(0, 2).map((l, i) => ({ ...l, t: texts[i] })), 'zh', { fps: 30 });
  assert.equal(c[0].s, 101);
  assert.equal(c[1].s, 105);
});
test('new times go to sentences that are still there; a corrected text stays', () => {
  const a = { s: 1, e: 2, t: '改過', edited: 1 }, gone = { s: 3, e: 4, t: 'x' };
  X.S.text = { ranges: [{ s: 0, e: 5, at: 1 }, { s: 5, e: 9, at: 1 }, { s: 20, e: 30, at: 2 }], lines: [a, { s: 21, e: 22, t: '舊' }] };
  assert.deepEqual(plain(X.textUntimed()).map(r => [r.s, r.e]), [[0, 9], [20, 30]]);
  X.docTimes(0, 9, [[a, { s: 1.5, e: 2.5, w: [] }], [gone, { s: 9, e: 10 }]]);
  assert.deepEqual(plain(X.textUntimed()).map(r => [r.s, r.e]), [[20, 30]]);
  assert.deepEqual(plain(X.S.text.lines.slice(0, 1)), [{ s: 1.5, e: 2.5, t: '改過', edited: 1, w: [] }]);
});
test('the script fetches the extra file only when it is wanted', () => {
  for (const s of ['win', 'mac']) {
    assert.ok(X.qwScript(s, X.mdlFiles(true)).includes(X.FA.file[0] + ' ' + X.FA.file[2] + ' ' + X.FA.file[3]));
    assert.ok(!X.qwScript(s, X.mdlFiles(false)).includes(X.FA.file[0]));
    assert.ok(X.qwScript(s, X.mdlFiles(false)).includes(X.QW.repo + 'vocab.json'));
  }
});
test('a folder without the extra file is refused when only that one is missing', async () => {
  await assert.rejects(X.qwFromFolder(X.QW.files.map(([name, size]) => ({ name, size })), () => {}, new AbortController().signal, true), /沒有字幕對時模型/);
});
test('a sentence is heard with all the sound it may be in', () => {
  const g = (P, L) => plain(X.alignPieces(P, L.map(([s, e], l) => ({ s, e, l })), 60)).map(x => [x.a, x.z, x.own.map(o => o.l)]);
  // cut as when it was transcribed
  assert.deepEqual(g([[0, 10], [10, 20], [25, 30]], [[0, 4], [4, 10], [10, 20], [25, 30]]), [[0, 10, [0, 1]], [10, 20, [2]], [25, 30, [3]]]);
  // cut elsewhere: 8–14 reaches over the cut at 10, and 14–22 over the one at 20 and past its end
  assert.deepEqual(g([[0, 10], [10, 20], [25, 30]], [[0, 8], [8, 14], [14, 22], [25, 30]]), [[0, 22, [0, 1, 2]], [25, 30, [3]]]);
  assert.deepEqual(g([[0, 10]], [[40, 45]]), [[40, 45, [0]]]); // where no piece is
});
