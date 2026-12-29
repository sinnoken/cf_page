// The layering, checked on the source: who may touch the page, who may change the segments, and that nothing below calls upward.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { app, SRC } from './load.mjs';
const order = fs.readFileSync(path.join(SRC, 'js/ORDER'), 'utf8').split('\n').filter(Boolean),
  code = Object.fromEntries(order.map(f => [f, fs.readFileSync(path.join(SRC, `js/${f}.js`), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$|\s\/\/ .*$/gm, '')])),
  ui = order.slice(order.indexOf('70-persist')),
  core = order.slice(0, order.indexOf('70-persist')).filter(f => f !== '00-head' && f !== '10-helpers');
const find = (files, re) => files.flatMap(f => [...code[f].matchAll(re)].map(m => `${f}: ${m[0].trim()}`));

test('every file is in ORDER', () => {
  const have = fs.readdirSync(path.join(SRC, 'js')).filter(f => f.endsWith('.js')).map(f => f.slice(0, -3)).sort();
  assert.deepEqual([...order].sort(), have);
});
test('the core does not touch the page (embedded data blocks aside)', () => {
  assert.deepEqual(find(core, /\$\$?\(|\bvid\.|\bdocument\.(?!getElementById\((?:'ortJs'|'yamModel'|id|'budoux-' \+ k)\))|\btoast\(|\brenderAll\(/g), []);
});
test('the core calls nothing defined in the UI files; it reports through UI', () => {
  const up = new Set(ui.flatMap(f => [...code[f].matchAll(/^(?:async )?function (\w+)|^(?:const|let) (\w+)/gm)].map(m => m[1] || m[2])));
  // names that are also local variables or parameters in the core
  const local = { '53-subs': ['W'], '55-probing': ['tx'] };
  const bad = core.flatMap(f => [...new Set([...code[f].matchAll(/(?<![.\w])(\w+)\(/g)].map(m => m[1]))].filter(n => up.has(n) && !(local[f] || []).includes(n)).map(n => `${f}: ${n}`));
  assert.deepEqual(bad, []);
});
test('only 15-doc changes the segments', () => {
  const others = order.filter(f => f !== '15-doc' && f !== '97-selftest');
  assert.deepEqual(find(others, /\bS\.(?:blocks|text|base|parts|pn|fix|partsManual|undo|redo|nid|docNo)\s*(?:=(?!=)|\+\+|\+=)/g), []);
  assert.deepEqual(find(others, /\bS\.(?:blocks|text\.lines|text\.ranges|parts|undo|redo)\.(?:push|pop|splice|shift|unshift|sort|reverse)\(|\bS\.(?:parts|pn|blocks)\[[^\]]+\](?:\.\w+)?\s*=(?!=)/g), []);
  // b, a … is how blocks are named in the panels and the text code
  assert.deepEqual(find([...ui.filter(f => f !== '97-selftest'), '52-transcribe', '56-run'], /\bb\.(?:s|e|type|name|conf|rev|text|lyric)\s*=(?!=)/g), []);
});

test('the panels handle exactly the buttons they draw (no branch for a button that no longer exists)', () => {
  const src = order.map(f => code[f]).join('\n'),
    drawn = k => new Set([...src.matchAll(new RegExp(`data-${k}="(\\w+)"`, 'g'))].map(m => m[1])),
    handled = (f, v) => new Set([...code[f].matchAll(new RegExp(`\\b${v} === '(\\w+)'`, 'g'))].map(m => m[1]));
  assert.deepEqual([...handled('85-panels', 'a')].sort(), [...drawn('a')].sort());
  assert.deepEqual([...handled('85-panels', 'x')].sort(), [...drawn('x')].sort());
  // ids a handler asks for exist in the page or are drawn by the code
  const html = fs.readFileSync(path.join(SRC, 'index.html'), 'utf8'),
    ids = [...new Set([...src.matchAll(/\bid === '(\w+)'/g)].map(m => m[1]))];
  assert.deepEqual(ids.filter(id => !html.includes(`id="${id}"`) && !src.includes(`id="${id}"`)), []);
});

test('every field of S is declared in 00-head', () => {
  const has = Object.keys(app(['S']).S),
    // S is also a local name for something else in two functions of these files
    other = { '49-qwen': ['byteLength', 'length', 'set', 'subarray'], '53-subs': ['length', 'push'] };
  const lost = order.flatMap(f => [...new Set([...code[f].matchAll(/(?<![.\w])S\.(\w+)/g)].map(m => m[1]))].filter(k => !has.includes(k) && !(other[f] || []).includes(k)).map(k => `${f}: S.${k}`));
  assert.deepEqual(lost, []);
});

// the code with the text of strings, templates, regular expressions and comments blanked; ${…} parts stay. quoted: gets the '…' and "…" strings
function bare(c, quoted = []) {
  let o = '', i = 0;
  const str = q => { const a = i; for (i++; c[i] !== q; i++) if (c[i] === '\\') i++; i++; quoted.push(c.slice(a, i)); o += "''"; };
  const run = end => {
    while (i < c.length) {
      const x = c[i];
      if (end && x === '}') return;
      if (x === '{') { o += x; i++; run(true); o += '}'; i++; }
      else if (x === "'" || x === '"') str(x);
      else if (x === '`') {
        for (i++; c[i] !== '`'; ) {
          if (c[i] === '\\') i += 2;
          else if (c[i] === '$' && c[i + 1] === '{') { i += 2; o += ';'; run(true); i++; o += ';'; }
          else i++;
        }
        i++; o += "''";
      } else if (x === '/' && c[i + 1] === '/') while (i < c.length && c[i] !== '\n') i++;
      else if (x === '/' && c[i + 1] === '*') i = c.indexOf('*/', i) + 2;
      else if (x === '/' && /(?:^|[(,=:[!&|?{};>]|\breturn)\s*$/.test(o.slice(-20))) {
        for (let cls = false, k = (i++, 0); cls || c[i] !== '/'; i++, k++) { if (c[i] === '\\') i++; else if (c[i] === '[') cls = true; else if (c[i] === ']') cls = false; }
        i++; o += "''";
      } else { o += x; i++; }
    }
  };
  run(false);
  return o;
}
test('every function that is called is defined somewhere (a rename must not leave a caller behind)', () => {
  const all = bare(order.map(f => fs.readFileSync(path.join(SRC, `js/${f}.js`), 'utf8')).join('\n')),
    page = new Set('requestAnimationFrame,getComputedStyle,matchMedia,addEventListener,OfflineAudioContext,ResizeObserver,EncodedAudioChunk,AudioDecoder,Audio,Option,Worker,confirm'.split(',')),
    keyword = new Set('if,for,while,switch,catch,function,return,typeof,await,async,import'.split(','));
  const lost = [...new Set([...all.matchAll(/(?<![.\w$])([A-Za-z_$][\w$]*)\(/g)].map(m => m[1]))].filter(n => {
    if (keyword.has(n) || page.has(n) || n in globalThis) return false;
    const w = n.replace(/\$/g, '\\$');
    // a function, a method, or a name that is bound or used somewhere other than in a call
    return !new RegExp(`function\\*? ${w}\\(|(?<![.\\w$])${w}\\([^()]*\\) \\{|\\bwindow\\.${w} =|(?<![.\\w$])${w}(?![\\w$(])`).test(all);
  });
  assert.deepEqual(lost, []);
});

test('no ${…} inside an ordinary string: the user would see it as it is', () => {
  const quoted = [];
  bare(order.map(f => fs.readFileSync(path.join(SRC, `js/${f}.js`), 'utf8')).join('\n'), quoted);
  assert.ok(quoted.length > 1000);
  assert.deepEqual(quoted.filter(q => q.includes('${')), []);
});

/* the operations themselves */
const X = app(['S', 'UI', 'docReset', 'docLoad', 'docEdit', 'docPatch', 'docGenerated', 'handCount', 'docBegin', 'docDone', 'docStopped', 'undo', 'redo', 'opSplit', 'opMerge', 'opEdge', 'opPartMove', 'opType', 'opName', 'opParts', 'opPartName', 'FIX0', 'opSe', 'opForgetHand', 'opSongNames', 'opConfirm', 'labelOf']),
  plain = v => JSON.parse(JSON.stringify(v)),
  shape = () => plain(X.S.blocks).map(b => [b.type, b.s, b.e]);
let saves = 0;
Object.assign(X.UI, { save: () => saves++, update() {}, edited() {}, notice() {} });
const start = () => {
  X.S.dur = 300;
  X.S.busy = false;
  X.docLoad({ blocks: [{ id: 1, type: 'song', s: 0, e: 100, name: '甲', conf: 1 }, { id: 2, type: 'talk', s: 100, e: 160, name: '', conf: 1 }, { id: 3, type: 'song', s: 160, e: 300, name: '', conf: 1 }], parts: [160], pn: {} });
};
test('edit, undo, redo: one step each, every change saved', () => {
  start();
  const before = shape(), n = saves;
  X.docEdit(() => X.opSplit(2, 200));
  X.docEdit(() => X.opEdge(1, 110));
  assert.deepEqual(shape(), [['song', 0, 110], ['talk', 110, 160], ['song', 160, 200], ['song', 200, 300]]);
  assert.equal(saves, n + 2);
  X.undo(); X.undo();
  assert.deepEqual(shape(), before);
  X.redo();
  assert.equal(shape().length, 4);
  assert.equal(new Set(plain(X.S.blocks).map(b => b.id)).size, 4);
});
test('a part and its name move with the junction', () => {
  start();
  X.docEdit(() => X.opPartName(1, '下半場'));
  X.docEdit(() => X.opEdge(2, 170));
  assert.deepEqual([plain(X.S.parts), plain(X.S.pn)], [[170], { '170.0': '下半場' }]);
});
test('a junction takes along the part that starts there, by hand half a second off too, or the one it is told to', () => {
  start(); X.docEdit(() => X.opPartMove(0, 160.4)); X.docEdit(() => X.opPartName(1, '下半場'));
  X.docEdit(() => X.opEdge(2, 170)); assert.deepEqual([plain(X.S.parts), plain(X.S.pn)], [[170], { '170.0': '下半場' }]);
  start(); X.docEdit(() => X.opEdge(2, 170, -1)); assert.deepEqual(plain(X.S.parts), [160]);
  start(); X.docEdit(() => X.opEdge(1, 110)); assert.deepEqual(plain(X.S.parts), [160]); // another junction's part stays
});
test('a lyric that arrives after an undo still lands on its block', () => {
  start();
  X.docEdit(() => X.opName(0, '乙'));
  const old = X.S.blocks[1];
  X.undo(); // replaces every block object
  assert.ok(X.docPatch(2, { lyric: 'la' }));
  assert.ok(X.S.blocks[1].lyric && !old.lyric);
  assert.equal(X.docPatch(99, { lyric: '' }), null);
});
test('edits made while the analysis runs survive newer blocks', () => {
  X.S.dur = 300;
  X.docReset({ names: true, fix: X.FIX0() });
  X.S.busy = true;
  const gen = () => [{ id: X.S.nid + 50, type: 'song', s: 0, e: 100, name: '', conf: 1 }, { id: X.S.nid + 51, type: 'song', s: 100, e: 300, name: '', conf: 1 }];
  const put = () => X.docGenerated(gen(), { refix: true, parts: () => [] });
  put();
  X.docEdit(() => X.opType(0, 'talk'));
  X.docEdit(() => X.opSplit(1, 200));
  X.docEdit(() => X.opName(0, '改過類型'));
  X.docEdit(() => X.opName(2, '切開的後半'));
  put();
  X.S.busy = false;
  X.docDone(null);
  assert.deepEqual(shape().map(b => b[0]), ['talk', 'song', 'song']);
  assert.deepEqual(shape().map(b => b[1]), [0, 100, 200]);
  assert.deepEqual(plain(X.S.blocks).map(b => b.name), ['改過類型', '', '切開的後半']);
  assert.equal(X.S.fix, null); assert.deepEqual(plain(X.S.blocks).map(b => !!b.hand), [true, true, true]);
});
const live = (...b) => X.docGenerated(b.map(([type, s, e]) => ({ id: X.S.nid++, type, s, e, name: '', conf: 0.5 })), { refix: true, parts: () => [] });
test('the junction being checked and the selected block stay the same ones when an analysis in progress adds blocks before them', () => {
  X.S.dur = 300;
  X.docReset({ names: true, fix: X.FIX0() });
  X.S.busy = true;
  live(['song', 0, 100], ['talk', 100, 160], ['song', 160, 300]);
  X.S.edge = X.S.sel = 2;
  live(['song', 0, 40], ['song', 40, 100], ['talk', 100, 160], ['song', 160, 300]);
  assert.deepEqual([X.S.edge, X.S.blocks[X.S.edge].s, X.S.sel], [3, 160, 3]);
  X.S.busy = false;
  X.docDone(null);
});
test('undo and redo go back to the block and junction where the edit was made', () => {
  start();
  X.S.edge = X.S.sel = 1;
  X.docEdit(() => X.opMerge(0));
  X.S.edge = X.S.sel = 1; // on to the next junction
  assert.equal(X.S.blocks[1].s, 160);
  X.undo();
  assert.deepEqual([X.S.edge, X.S.sel, X.S.blocks[1].s], [1, 1, 100]);
  X.redo();
  assert.deepEqual([X.S.edge, X.S.blocks[1].s], [1, 160]);
});
test('opening another file forgets the last one, undo steps included', () => {
  start();
  X.docEdit(() => X.opName(0, 'x'));
  X.S.edge = X.S.sel = 2;
  X.docReset({ names: true });
  assert.deepEqual([X.S.blocks.length, X.S.undo.length, X.S.redo.length, X.S.sel, X.S.edge], [0, 0, 0, -1, -1]);
});
test('cutting again keeps what the user changed: cuts, merges, types, parts and what is entrance music', () => {
  const gen = () => [['song', 0, 60], ['talk', 60, 100], ['song', 100, 200], ['talk', 200, 230], ['song', 230, 300]].map(([type, s, e], i) => ({ id: 90 + i, type, s, e, name: '', conf: 1, ...(s ? {} : { se: 2 }) }));
  X.S.dur = 300; X.docReset({ names: true }); X.S.busy = false; X.docGenerated(gen(), { parts: () => [100] });
  X.docEdit(() => X.opType(1, 'crowd')); X.docEdit(() => X.opSplit(2, 150)); X.docEdit(() => X.opMerge(4)); X.docEdit(() => X.opParts([100, 150])); X.docEdit(() => X.opSe(0, 0));
  const want = shape(); X.docGenerated(gen(), { parts: () => [100] });
  assert.deepEqual(shape(), want); assert.deepEqual(plain(X.S.parts), [100, 150]); assert.equal(X.S.blocks[0].se, 0); assert.deepEqual(plain(X.S.pok), { '150.0': 1 });
  const moved = gen(); moved[2].s = moved[1].e = 97; X.docGenerated(moved, { parts: () => [] }); assert.ok(plain(X.S.parts).every(t => shape().some(b => b[1] === t)), JSON.stringify([X.S.parts, shape()])); // a part stays on a junction
  X.undo(); assert.equal(X.S.blocks[0].se, 2);
  X.docEdit(() => { X.opForgetHand(); X.docGenerated(gen(), { parts: () => [100] }); }); assert.deepEqual([shape().length, plain(X.S.parts)], [5, [100]]);
});
test('a set list: a line SE goes to entrance music, songs take the rest; a part is confirmed by naming it or checking its junction', () => {
  X.S.dur = 400; X.docLoad({ v: 2, parts: [100, 200], pn: {}, blocks: [['song', 0, 60, 2], ['song', 60, 100], ['song', 100, 200, 2], ['song', 200, 400]].map(([type, s, e, se], i) => ({ id: i + 1, type, s, e, name: '', conf: 1, ...(se ? { se } : {}) })) });
  X.docEdit(() => X.opSongNames(['甲', '乙'])); assert.deepEqual(plain(X.S.blocks).map(b => b.name), ['', '甲', '', '乙']);
  X.docEdit(() => X.opSongNames(['SE', '丙', '丁'])); assert.deepEqual(plain(X.S.blocks).map(b => b.name + b.se), ['SE1', '丙undefined', '2', '丁undefined']);
  assert.deepEqual([0, 1, 2, 3].map(X.labelOf), ['SE', '第 1 首　丙', 'SE', '第 2 首　丁']);
  X.docEdit(() => X.opPartName(1, '乙團')); X.docEdit(() => X.opConfirm(3)); assert.deepEqual(plain(X.S.pok), { '100.0': 1, '200.0': 1 }); assert.equal(X.S.partsManual, true);
});
