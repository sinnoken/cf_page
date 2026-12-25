// The keyboard: which key does what, on what, and when it is left to the browser or to the control that has the focus.
import test from 'node:test';
import assert from 'node:assert/strict';
import { app } from './load.mjs';
const NAMES = 'mergeBack mergeFwd splitHere okNext stepEdge nudgeEdge setEdge seek select gotoUnc hearEdge togglePart followNext setType undo redo renderAll'.split(' ');
const X = app(['S', 'KEYS', 'onKey', 'TYPES', 'letters: on => (keysOn = on)', `stub: log => { ${NAMES.map(n => `${n} = (...a) => log('${n}', ...a);`).join(' ')} vid.currentTime = 33; vid.paused = true; vid.play = () => (log('play'), Promise.resolve()); vid.pause = () => log('pause'); }`]);
let did = [];
X.stub((...a) => did.push(a.join(' ')));
// six blocks of ten seconds; sel, edge: the selected block and the junction being checked
const at = (sel, edge) => {
  X.S.blocks = [0, 1, 2, 3, 4, 5].map(i => ({ id: i + 1, type: i % 2 ? 'talk' : 'song', s: i * 10, e: i * 10 + 10 }));
  X.S.sel = sel; X.S.edge = edge;
};
// on: what has the focus ('' the page)
const press = (key, o = {}, on = '') => {
  did = [];
  let kept = false;
  X.onKey({ key, target: { isContentEditable: on === 'sentence', closest: s => (on && s.split(',').includes(on) ? {} : null) }, preventDefault: () => (kept = true), ...o });
  return did.join('; ') + (kept ? ' !' : ''); // ! : the browser does nothing with it
};
test('while a junction is being checked the keys act on it', () => {
  at(4, 2);
  const want = { ' ': 'play !', ArrowLeft: 'nudgeEdge 2 -0.5 !', ArrowRight: 'nudgeEdge 2 0.5 !', ArrowUp: 'stepEdge -1 !', ArrowDown: 'stepEdge 1 !', Enter: 'okNext !',
    q: 'mergeBack', Q: 'mergeBack', e: 'mergeFwd', Delete: 'mergeBack', Backspace: 'mergeBack', s: 'splitHere', b: 'togglePart 2', i: 'setEdge 2 33', o: 'setEdge 5 33', p: 'hearEdge 2', n: 'gotoUnc 1', f: 'followNext',
    1: 'setType 2 song', 2: 'setType 2 talk', 3: 'setType 2 crowd', 4: 'setType 2 quiet' };
  for (const [k, w] of Object.entries(want)) assert.equal(press(k), w, k);
  assert.equal(press('ArrowRight', { altKey: true }), 'nudgeEdge 2 0.1 !');
  assert.equal(press('ArrowLeft', { shiftKey: true }), 'nudgeEdge 2 -2 !');
  assert.equal(press('N', { shiftKey: true }), 'gotoUnc -1');
  assert.equal(press('Escape'), 'renderAll'); assert.equal(X.S.edge, -1);
});
test('without one they act on the selected block, and the arrows move the play head', () => {
  at(3, -1);
  const want = { ArrowLeft: 'seek 28 !', ArrowRight: 'seek 38 !', b: 'togglePart 3', i: 'setEdge 3 33', o: 'setEdge 4 33', p: '', Delete: 'mergeBack', 3: 'setType 3 crowd' };
  for (const [k, w] of Object.entries(want)) assert.equal(press(k), w, k);
  assert.equal(press('ArrowRight', { shiftKey: true }), 'seek 63 !');
  at(5, -1); assert.equal(press('o'), '', 'the last block has no junction after it'); assert.equal(press(']'), 'select 5 true');
  at(0, -1); for (const k of ['b', 'i', 'Delete', 'Backspace']) assert.equal(press(k), '', k + ' on the first block'); assert.equal(press('['), 'select 0 true');
  at(3, 2); assert.equal(press('['), 'select 2 true'); assert.equal(X.S.edge, -1);
  at(-1, -1); for (const k of ['1', 'b', 'i', 'o', 'Delete']) assert.equal(press(k), '', k + ' with nothing selected');
});
test('held down: moving and stepping go on, everything else happens once', () => {
  at(4, 2);
  const again = Object.keys(X.KEYS).filter(k => press(k, { repeat: true }).replace(' !', '') !== '');
  assert.deepEqual(again.sort(), ['ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowUp', '[', ']']);
  assert.equal(press(' ', { repeat: true }), ' !', 'or the page scrolls');
});
test('undo and redo; every other Ctrl or Cmd key is the browser\'s', () => {
  at(4, 2);
  for (const c of [{ ctrlKey: true }, { metaKey: true }]) {
    assert.equal(press('z', c), 'undo !'); assert.equal(press('Z', { ...c, shiftKey: true }), 'redo !'); assert.equal(press('y', c), 'redo !');
    for (const k of ['s', 'f', 'b', 'e', '1', 'Enter', 'ArrowLeft']) assert.equal(press(k, c), '', k);
  }
});
test('typing fields, dialogs and the console keep their keys; a button keeps Space, Enter and the arrows', () => {
  at(4, 2);
  for (const on of ['input', 'textarea', 'select', 'dialog', '#console', 'sentence']) for (const k of ['q', 'Enter', ' ', 'Backspace', '1']) assert.equal(press(k, {}, on), '', `${k} in ${on}`);
  for (const on of ['button', 'summary', 'a', '[role=tab]', 'video']) {
    for (const k of [' ', 'Enter', 'ArrowLeft', 'ArrowDown']) assert.equal(press(k, {}, on), '', `${k} on ${on}`);
    assert.equal(press('q', {}, on), 'mergeBack', on);
  }
  assert.equal(press('Enter', { isComposing: true }), ''); assert.equal(press('q', { keyCode: 229 }), '', 'an input method is using it');
});
test('letters can be switched off (speech input); the other keys stay', () => {
  at(4, 2); X.letters(false);
  for (const k of ['q', 'E', '1', '[', ']', 'b']) assert.equal(press(k), '', k);
  assert.equal(press('Enter'), 'okNext !'); assert.equal(press('Backspace'), 'mergeBack'); assert.equal(press('z', { ctrlKey: true }), 'undo !');
  X.letters(true);
});
test('with nothing open no key does anything', () => {
  X.S.blocks = [];
  for (const k of Object.keys(X.KEYS)) assert.equal(press(k), '', k);
});
