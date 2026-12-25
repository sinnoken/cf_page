// When does closing the tab lose something? Only then may the browser ask.
import test from 'node:test';
import assert from 'node:assert/strict';
import { app } from './load.mjs';
const X = app(['S', 'UI', 'TX', 'save', 'SAVED', 'leaveLoses', 'docLoad', 'docEdit', 'opName', 'undo', 'readProject', 'applyProject', 'setLS: v => (localStorage = v)']);
Object.assign(X.UI, { update() {}, edited() {}, notice() {}, mode() {} });
const ok = () => { const m = new Map(); return { get length() { return m.size; }, key: i => [...m.keys()][i] ?? null, getItem: k => m.get(k) ?? null, setItem: (k, v) => void m.set(k, v), m }; },
  full = () => ({ length: 0, key: () => null, getItem: () => null, setItem() { throw Object.assign(new Error('quota'), { name: 'QuotaExceededError' }); } }),
  proj = () => X.readProject({ v: 2, dur: 300, blocks: [{ id: 1, type: 'song', s: 0, e: 100, name: '甲', conf: 1 }, { id: 2, type: 'talk', s: 100, e: 300, name: '', conf: 1 }], parts: [], pn: {} }),
  open = key => { Object.assign(X.S, { busy: false, key, file: key ? { name: 'a.mp4', size: 5 } : null }); X.TX.running = false; X.applyProject(proj()); },
  rename = () => X.docEdit(() => X.opName(0, '乙'));
test('a show whose edits are stored: no question', () => {
  X.setLS(ok()); open('a.mp4|5');
  assert.equal(X.leaveLoses(), false);
  rename();
  assert.equal(X.leaveLoses(), false);
});
test('a running analysis, transcription or model download: ask', () => {
  X.setLS(ok()); open('a.mp4|5');
  X.S.busy = true; assert.equal(X.leaveLoses(), true); X.S.busy = false;
  X.TX.running = true; assert.equal(X.leaveLoses(), true); X.TX.running = false;
  X.TX.lyric = new AbortController(); assert.equal(X.leaveLoses(), true, 'a lyric is being recognised'); X.TX.lyric = null;
  X.TX.fetching = true; assert.equal(X.leaveLoses(), true, 'the model is being downloaded'); X.TX.fetching = false;
  assert.equal(X.leaveLoses(), false);
});
test('edits the browser would not store: ask, until they are stored or another show is opened', () => {
  X.setLS(full()); open('a.mp4|5'); X.SAVED.told = false;
  assert.equal(X.leaveLoses(), false, 'nothing edited yet');
  rename();
  assert.equal(X.leaveLoses(), true);
  X.setLS(ok()); X.undo();
  assert.equal(X.leaveLoses(), false, 'the next save worked');
  X.setLS(full()); rename(); assert.equal(X.leaveLoses(), true);
  open('a.mp4|5');
  assert.equal(X.leaveLoses(), false, 'another show');
});
test('a project file without its video: ask once it is edited', () => {
  const L = ok(); X.setLS(L); open('');
  assert.equal(X.leaveLoses(), false);
  rename();
  assert.equal(X.leaveLoses(), true);
  assert.equal(L.m.size, 0, 'it has no place in the browser');
});
