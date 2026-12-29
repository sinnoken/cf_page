// The user's hands on the real page: typing, input methods, touch, opening files in a hurry, cancelling. Asserts; prints one line per check.
// Needs Chrome, ffmpeg and puppeteer-core (npm i --no-save puppeteer-core) and a recording of about five minutes with songs and talk:
//   node test/edits.mjs <recording> [filter]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
const [, , rec, filter = ''] = process.argv,
  ROOT = process.env.SITE || path.join(path.dirname(fileURLToPath(import.meta.url)), '../../..'),
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'seg-')),
  T = f => path.join(tmp, f),
  ff = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a]);
ff('-i', rec, '-t', '60', '-vn', '-c:a', 'aac', T('a.m4a'));
ff('-ss', '60', '-i', rec, '-t', '50', '-vn', '-c:a', 'aac', T('b.m4a'));
ff('-i', rec, '-t', '1.5', '-vn', '-c:a', 'aac', T('tiny.m4a'));
ff('-i', rec, '-vn', '-ar', '44100', '-ac', '2', T('slow.flac'));
ff('-f', 'lavfi', '-i', 'testsrc=s=64x36:r=15:d=60', '-i', T('a.m4a'), '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'copy', '-shortest', T('v15.mp4'));
fs.writeFileSync(T('note.mp4'), 'not a video');
// a tone of half a second every ten, from 0:00 of the sound; in late.mp4 the sound starts 2 s after the picture
ff('-f', 'lavfi', '-i', "aevalsrc='0.6*sin(2*PI*1000*t)*lt(mod(t,10),0.5)':s=48000:d=60", '-c:a', 'aac', T('tone.m4a'));
ff('-f', 'lavfi', '-i', 'testsrc=s=64x36:r=25:d=62', '-itsoffset', '2', '-i', T('tone.m4a'), '-map', '0:v', '-map', '1:a', '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'copy', T('late.mp4'));
ff('-i', rec, '-t', '60', '-vn', '-c:a', 'aac', '-movflags', '+faststart', T('fs.m4a'));
{
  // like HE-AAC: the container states half the rate the decoder puts out
  const u = fs.readFileSync(T('tone.m4a')), i = u.indexOf('mp4a', u.indexOf('stsd'));
  u.writeUInt32BE(24000 * 65536, i + 28); fs.writeFileSync(T('half.m4a'), u);
  // a download that stopped
  const c = fs.readFileSync(T('fs.m4a')); fs.writeFileSync(T('cut.m4a'), c.subarray(0, Math.round(c.length * 0.6)));
}

const srv = http.createServer((q, r) => {
  let p = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]));
  if (p.endsWith('/')) p += 'index.html';
  fs.readFile(p, (e, d) => (e ? r.writeHead(404) && r.end() : (r.writeHead(200, { 'content-type': p.endsWith('.html') ? 'text/html' : 'application/octet-stream' }), r.end(d))));
}).listen(0);
const URL_ = `http://localhost:${srv.address().port}/apps/segmenter/?hooks`,
  b = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox', '--window-size=1500,1100'], protocolTimeout: 600000 }),
  p = await b.newPage(), errs = [];
await p.setViewport({ width: 1500, height: 1100 });
p.on('pageerror', e => errs.push(e.message));
let answer = true, asked = []; // answer: yes or no, or by the question; leaving the page asks 'leave?'
p.on('dialog', d => { const q = d.type() === 'beforeunload' ? 'leave?' : d.message(); asked.push(q); return (typeof answer === 'function' ? answer(q) : answer) ? d.accept() : d.dismiss(); });
const ev = (f, ...a) => p.evaluate(f, ...a),
  wait = ms => new Promise(r => setTimeout(r, ms)),
  until = (f, ...a) => p.waitForFunction(f, { timeout: 120000, polling: 50 }, ...a),
  pick = async f => (await p.$('#pick')).uploadFile(T(f)),
  idle = () => until(() => __S.blocks.length > 0 && !__S.busy),
  setv = (s, v, t = 'change') => ev((s, v, t) => { const e = document.querySelector(s); e.value = v; e.dispatchEvent(new Event(t, { bubbles: true })); }, s, v, t),
  click = s => ev(s => document.querySelector(s).click(), s),
  name = v => setv('#rows input.nm', v),
  blocks = () => ev(() => __S.blocks.map(b => `${b.type}${Math.round(b.s)}-${Math.round(b.e)}:${b.name}`)),
  toastText = () => ev(() => document.querySelector('#toast').firstChild?.textContent || ''),
  saved = f => ev(f => { const k = Object.keys(localStorage).find(k => k.startsWith('seg:' + f + '|')); return k ? JSON.parse(localStorage.getItem(k)) : null; }, f);
const fresh = async (mode = 'quick') => {
  answer = true;
  await p.goto(URL_);
  await ev(async () => { localStorage.clear(); for (const d of await indexedDB.databases()) indexedDB.deleteDatabase(d.name); });
  await p.goto(URL_);
  await setv('#cMode', mode); await setv('#cDev', 'wasm');
};
const open = async f => { await pick(f); await until(f => document.querySelector('#fname').textContent === f && __S.file?.name === f, f); await wait(100); await idle(); };
const project = o => ({ v: 1, dur: 300, fps: 29.97, mode: 'yam', cur: null, pn: {}, parts: [200], file: { name: 'x.mp4', size: 1 },
  blocks: [{ id: 1, type: 'song', s: 0, e: 100, name: '甲', conf: 1 }, { id: 2, type: 'talk', s: 100, e: 200, name: '', conf: 1, text: { s: 100, e: 200, lang: 'zh', lines: [{ s: 110, e: 113, t: '他說第一句' }, { s: 150, e: 153, t: '第二句' }] } }, { id: 3, type: 'song', s: 200, e: 300, name: '乙', conf: 1 }], ...o });
const load = async o => { fs.writeFileSync(T('p.json'), JSON.stringify(project(o))); await (await p.$('#pickProj')).uploadFile(T('p.json')); await wait(300); };
const caret = () => ev(() => { const x = document.querySelector('#sel .lx'); x.focus(); getSelection().selectAllChildren(x); getSelection().collapseToEnd(); });
// the export text: made while its tab is open
const exported = async () => { await click('.tabs [data-tab="exp"]'); const t = await ev(() => document.querySelector('#xOut').value); await click('.tabs [data-tab="list"]'); return t; };
let bad = 0;
const check = async (what, f) => {
  if (!what.includes(filter)) return;
  errs.length = 0;
  try { await f(); assert.deepEqual(errs, []); console.log('ok     ' + what); }
  catch (e) { bad++; console.log('FAILED ' + what + '\n       ' + e.message.split('\n').slice(0, 14).join('\n       ')); }
};
const types = ['song', 'talk', 'song'], kinds = () => ev(() => __S.blocks.map(b => b.type));

/* ----- typing ----- */
await fresh();
await check('correcting a sentence: letters, digits, arrows and Backspace stay in the text', async () => {
  await load(); await click('#rows tr.b[data-i="1"]'); await wait(100); await caret();
  await p.keyboard.type(' s4eq'); await p.keyboard.press('ArrowLeft'); await p.keyboard.press('Backspace');
  assert.deepEqual(await kinds(), types);
  assert.equal(await ev(() => document.querySelector('#sel .lx').textContent), '他說第一句 s4q');
  await p.keyboard.press('Enter'); await wait(100);
  assert.equal(await ev(() => __T.srtText(0, 1e9).includes('他說第一句 s4q') && __S.edge), -1);
});
await check('a corrected sentence is in the export and on the video at once, also when the length is the same', async () => {
  await load(); await setv('#xFmt', 'srt'); await click('#rows tr.b[data-i="1"]'); await wait(100);
  const cap = await ev(() => document.querySelector('video track').src);
  await caret(); await p.keyboard.down('Shift'); await p.keyboard.press('Home'); await p.keyboard.up('Shift'); await p.keyboard.type('她說第一句'); await p.keyboard.press('Enter'); await wait(100);
  const t = await exported(); assert.match(t, /她說第一句/); assert.equal(t, await ev(() => __T.srtText(0, Infinity)));
  assert.notEqual(await ev(() => document.querySelector('video track').src), cap);
});
await check('the export tab follows edits while it is open, and catches up when it is opened', async () => {
  await load(); await setv('#xFmt', 'yt'); await name('關著改的'); await wait(50);
  assert.doesNotMatch(await ev(() => document.querySelector('#xOut').value), /關著改的/); assert.match(await exported(), /關著改的/);
  await click('.tabs [data-tab="exp"]'); await click('#edgeBar [data-x="undo"]'); await wait(50); assert.match(await ev(() => document.querySelector('#xOut').value), /甲/); await click('.tabs [data-tab="list"]');
});
await check('redrawing the page does not disturb a sentence being corrected', async () => {
  await load(); await click('#rows tr.b[data-i="1"]'); await wait(100); await caret(); await p.keyboard.type('甲');
  await ev(() => __T.renderAll()); await p.keyboard.type('乙'); await p.keyboard.press('Enter'); await wait(100);
  assert.equal(await ev(() => document.querySelector('#sel .lx').textContent), '他說第一句甲乙');
  assert.match(await ev(() => __T.srtText(0, 1e9)), /他說第一句甲乙/);
});
await check('name, click the next name, type: both arrive', async () => {
  await load(); const h = await p.$$('#rows input.nm');
  await h[0].click({ count: 3 }); await p.keyboard.type('sol'); await h[2].click(); await p.keyboard.press('End'); await p.keyboard.type('sq4'); await p.keyboard.press('Tab'); await wait(100);
  assert.deepEqual(await blocks(), ['song0-100:sol', 'talk100-200:', 'song200-300:乙sq4']);
  assert.equal(await ev(() => __S.undo.length), 2);
  await ev(() => document.activeElement.blur()); await wait(100);
  assert.equal(await ev(() => document.querySelectorAll('#rows input.nm')[2].value), '乙sq4');
});
await check('Enter goes to the next name; an unchanged name is no edit and keeps redo', async () => {
  await load(); await name('新'); await wait(50); await click('#edgeBar [data-x="undo"]'); await wait(50);
  await (await p.$('#rows input.nm')).focus(); await p.keyboard.press('Enter'); await wait(120);
  assert.deepEqual(await ev(() => [__S.undo.length, __S.redo.length, document.activeElement.dataset.i]), [0, 1, '1']);
});
await check('an input method keeps Enter and the arrows in a name field', async () => {
  await load();
  assert.equal(await ev(() => { const x = document.querySelector('#rows input.nm'); x.focus(); for (const key of ['Enter', 'ArrowDown']) x.dispatchEvent(new KeyboardEvent('keydown', { key, isComposing: true, bubbles: true, cancelable: true })); return document.activeElement === x; }), true);
});
await check('Ctrl+letter is left to the browser, Ctrl+Z still undoes', async () => {
  await load({ parts: [] }); await click('#rows tr.b[data-i="1"]'); await ev(() => document.activeElement.blur());
  await p.keyboard.down('Control'); for (const k of ['b', 'e']) await p.keyboard.press(k); await p.keyboard.up('Control');
  assert.deepEqual([await ev(() => __S.parts), await kinds()], [[], types]);
  await p.keyboard.press('b'); assert.deepEqual(await ev(() => __S.parts), [100]);
  await p.keyboard.down('Control'); await p.keyboard.press('z'); await p.keyboard.up('Control'); assert.deepEqual(await ev(() => __S.parts), []);
});
const ten = { dur: 1000, parts: [], blocks: Array.from({ length: 10 }, (_, i) => ({ id: i + 1, type: i % 2 ? 'talk' : 'song', s: i * 100, e: i * 100 + 100, name: '', conf: 1 })) },
  hold = async k => { await p.keyboard.down(k); for (let i = 0; i < 6; i++) await p.keyboard.down(k); await p.keyboard.up(k); await wait(80); },
  focus = s => ev(s => document.querySelector(s).focus(), s),
  focused = () => ev(() => { const a = document.activeElement; return a.dataset.x || a.dataset.n || a.dataset.type || a.dataset.a || (a.hasAttribute('data-rmp') ? 'part ' + a.dataset.t : a.tagName); }),
  confirmed = () => ev(() => __S.blocks.filter(b => b.rev).length);
await check('a key held down does not merge, cut, retype or confirm again and again; arrows still repeat', async () => {
  for (const k of ['q', 'e', 'Backspace', '1', 'Enter']) {
    await load(ten); await click('#rows tr.b[data-i="5"]'); await ev(() => document.activeElement.blur()); await hold(k);
    assert.ok(await ev(() => __S.blocks.length) >= 9, k + ' merged more than once'); assert.ok(await ev(() => __S.undo.length) <= 1, k + ' made more than one step');
    assert.ok(await ev(() => __S.blocks.filter(b => b.rev).length) <= 1, k + ' confirmed more than one junction');
  }
  await load(ten); await ev(() => { __S.edge = 5; __T.renderAll(); document.activeElement.blur(); }); await hold('ArrowRight');
  assert.ok(await ev(() => __S.blocks[5].s) > 501);
});
await check('a button pressed from the keyboard keeps the focus when its panel is drawn again, and held down it acts once', async () => {
  await load(ten); await ev(() => { __S.edge = 5; __T.renderAll(); });
  await focus('#edgeBar [data-x="ok"]'); await p.keyboard.press('Enter'); await wait(50); assert.deepEqual([await focused(), await confirmed()], ['ok', 1]);
  await hold('Enter'); assert.deepEqual([await focused(), await confirmed()], ['ok', 2]);
  await focus('#edgeBar [data-n="0.1"]'); await p.keyboard.press('Enter'); await p.keyboard.press('Enter'); await wait(50); assert.equal(await focused(), '0.1'); assert.equal(await ev(() => Math.round(__S.blocks[__S.edge].s * 10) % 10), 2);
  await focus('#edgeBar [data-x="mb"]'); await hold('Enter'); assert.deepEqual([await focused(), await ev(() => __S.blocks.length)], ['mb', 9]);
  await load({ ...ten, parts: [200, 400] }); await click('#rows tr.b[data-i="1"]'); await wait(50);
  await focus('#sel [data-type="crowd"]'); await p.keyboard.press('Enter'); await wait(50); assert.deepEqual([await focused(), await ev(() => __S.blocks[1].type)], ['crowd', 'crowd']);
  // the button turns into another one: transcribe ↔ cancel; when it just goes, no other button gets the focus
  await load(); await click('#rows tr.b[data-i="1"]'); await wait(50); await focus('#sel [data-a="txThis"]'); await ev(() => { __T.TX().queue.push(2); __T.renderAll(); }); assert.equal(await focused(), 'txCancel');
  await ev(() => { __T.TX().queue.length = 0; __T.renderAll(); }); assert.equal(await focused(), 'txThis');
  await ev(() => { __S.text = { ranges: [], lines: [] }; }); await focus('#sel [data-a="txCopy"]'); await ev(() => __T.renderAll()); assert.equal(await focused(), 'BODY');
  await load({ ...ten, parts: [200, 400] });
  await focus('#rows [data-t="400"][data-rmp]'); await ev(() => __T.renderAll()); assert.equal(await focused(), 'part 400');
  await p.keyboard.press('Enter'); await wait(50); assert.deepEqual([await focused(), await ev(() => __S.parts)], ['BODY', [200]], 'the button is gone: no other row gets the focus');
});
await check('after a mouse click Space and Enter drive the page, not the button that took the place of the clicked one', async () => {
  await load(ten); await ev(() => { __S.edge = 3; __T.renderAll(); }); await (await p.$('#edgeBar [data-x="ok"]')).click(); await wait(80);
  assert.deepEqual([await focused(), await confirmed()], ['BODY', 1]);
  await p.keyboard.press('Space'); await wait(50); assert.equal(await confirmed(), 1);
  await p.keyboard.press('Enter'); await wait(50); assert.equal(await confirmed(), 2);
});
await check('the time field: left alone it is drawn again without an edit; what was typed and left goes back when it is no time', async () => {
  await load(ten); await ev(() => { __S.edge = 3; __T.renderAll(); }); await focus('#eT'); await ev(() => __T.renderAll()); await wait(50);
  assert.deepEqual(await ev(() => [__S.undo.length, __S.blocks[3].s, document.querySelector('#eT').value]), [0, 300, '5:00.0']);
  await (await p.$('#eT')).click({ count: 3 }); await p.keyboard.type('4:x'); await ev(() => __T.renderAll()); assert.equal(await ev(() => document.querySelector('#eT').value), '4:x');
  await p.keyboard.press('Enter'); await wait(80); assert.deepEqual(await ev(() => [__S.undo.length, document.querySelector('#eT').value]), [0, '5:00.0']);
  await (await p.$('#eT')).click({ count: 3 }); await p.keyboard.type('5:10'); await p.keyboard.press('Enter'); await wait(80); assert.deepEqual(await ev(() => [__S.blocks[3].s, document.querySelector('#eT').value]), [310, '5:10.0']);
  // Tab goes on to the next control, though the bar is drawn again
  await (await p.$('#eT')).click({ count: 3 }); await p.keyboard.type('5:20'); await p.keyboard.press('Tab'); await wait(80); assert.deepEqual(await ev(() => [__S.blocks[3].s, document.activeElement.dataset.x]), [320, 'up']);
});
await check('help: all of it on the screen, Esc and a click beside it close it, the keys behind it rest; tabs follow the arrows', async () => {
  for (const [w, h] of [[1500, 1000], [390, 844]]) {
    await p.setViewport({ width: w, height: h }); await load(ten); await (await p.$('#bHelp')).click(); await wait(100);
    const r = await ev(() => { const d = document.querySelector('#helpDlg'), r = d.getBoundingClientRect(); return { open: d.open, in: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, wide: d.scrollWidth <= d.clientWidth }; });
    assert.deepEqual(r, { open: true, in: true, wide: true }, w + ' px');
    await p.keyboard.press('q'); assert.equal(await ev(() => __S.blocks.length), 10);
    await p.keyboard.press('Escape'); assert.equal(await ev(() => document.querySelector('#helpDlg').open), false);
    await (await p.$('#bHelp')).click(); await wait(50); await p.mouse.click(3, h - 3); assert.equal(await ev(() => document.querySelector('#helpDlg').open), false);
  }
  await p.setViewport({ width: 1500, height: 1100 }); await focus('.tabs [data-tab="list"]');
  const at = () => ev(() => [document.activeElement.dataset.tab, document.querySelector('[data-pane]:not([hidden])').dataset.pane, document.querySelectorAll('.tabs [tabindex="0"]').length].join());
  await p.keyboard.press('ArrowRight'); assert.equal(await at(), 'setlist,setlist,1'); await p.keyboard.press('End'); assert.equal(await at(), 'exp,exp,1'); await p.keyboard.press('ArrowRight'); assert.equal(await at(), 'list,list,1');
});
/* ----- the time line ----- */
const pointer = `(type, id, x, y) => document.querySelector('#tl').dispatchEvent(new PointerEvent(type, { pointerId: id, clientX: x, clientY: y, bubbles: true, pointerType: 'touch', isPrimary: id === 1, button: 0, buttons: 1 }))`;
const onEdge = async t => { const c = await (await p.$('#tl')).boundingBox(); return ev((t, c) => { document.querySelector('#tl').setPointerCapture = () => {}; return { x: c.x + ((t - __S.view.t0) / __S.view.span) * c.width, y: c.y + c.height * 0.4 }; }, t, c); };
await check('a second finger or a cancelled touch puts a dragged junction back', async () => {
  for (const end of [`f('pointerdown', 2, x + 200, y); f('pointermove', 1, x + 60, y)`, `f('pointercancel', 1, x, y); f('pointermove', 1, x + 60, y)`]) {
    await load(); const { x, y } = await onEdge(100);
    const r = await p.evaluate(`(() => { const f = ${pointer}, x = ${x}, y = ${y}, o = []; f('pointerdown', 1, x, y); f('pointermove', 1, x + 30, y); o.push(__S.blocks[0].e); ${end}; o.push(__S.blocks[0].e); f('pointerup', 2, x + 200, y); f('pointerup', 1, x + 60, y); o.push(__S.blocks[0].e, __S.undo.length); return o; })()`);
    assert.ok(r[0] > 100.5); assert.deepEqual(r.slice(1), [100, 100, 0]);
  }
});
await check('a right click does not grab a junction, and a release the page never sees ends a drag', async () => {
  for (const [down, want] of [[2, false], [0, true]]) {
    await load(); const { x, y } = await onEdge(100);
    const r = await p.evaluate(`(() => { const f = (t, x, o) => document.querySelector('#tl').dispatchEvent(new PointerEvent(t, { pointerId: 1, clientX: x, clientY: ${y}, bubbles: true, pointerType: 'mouse', isPrimary: true, ...o })); f('pointerdown', ${x}, { button: ${down}, buttons: ${down ? 2 : 1} }); f('pointermove', ${x} + 30, { button: -1, buttons: ${down ? 2 : 1} }); const o = [__S.blocks[0].e]; f('pointermove', ${x} + 60, { button: -1, buttons: 0 }); o.push(__S.blocks[0].e, __S.undo.length); return o; })()`);
    assert.equal(r[0] > 100.5, want); assert.deepEqual(r.slice(1), [100, 0]);
  }
});
// a drag with the mouse on the time line. from: the time of the line taken, off: px right of it (a part is taken by its label);
// to: [time, px beside it] for each move. row: 0 the ruler with the part labels, 1 the blocks
const pull = async (from, row, off, to, o = {}) => ev((from, row, off, to, o) => {
  const c = document.querySelector('#tl'), r = c.getBoundingClientRect(), X = t => r.x + ((t - __S.view.t0) / __S.view.span) * r.width, y = r.y + (row ? 90 : 40), x0 = X(from) + off, seen = []; c.setPointerCapture = () => {};
  const f = (type, x) => c.dispatchEvent(new PointerEvent(type, { pointerId: 1, clientX: x, clientY: y, bubbles: true, pointerType: 'mouse', isPrimary: true, button: 0, buttons: type === 'pointerup' ? 0 : 1, altKey: !!o.alt }));
  f('pointerdown', x0); for (const [t, px] of to) { f('pointermove', X(t) + off + px); seen.push([[...__S.parts], __S.blocks.map(b => b.s)]); }
  if (o.end !== 'cancel') f('pointerup', X(to.at(-1)[0]) + off + to.at(-1)[1]); else c.dispatchEvent(new PointerEvent('pointercancel', { pointerId: 1, bubbles: true }));
  return { seen, parts: __S.parts, starts: __S.blocks.map(b => b.s), steps: __S.undo.length, manual: !!__S.partsManual, pn: __S.pn, px: __S.view.span / r.width, toast: document.querySelector('#toast').firstChild?.textContent || '' };
}, from, row, off, to, o);
await check('a dragged part marker clings to the junctions, goes by what the pointer moved, and Alt lets it go anywhere', async () => {
  await fresh(); await load();
  // taken by the middle of its label: it does not jump to the pointer, and near a junction it lies exactly on it
  let r = await pull(200, 0, 40, [[200, -30], [100, 7]]);
  assert.ok(Math.abs(r.seen[0][0][0] - (200 - 30 * r.px)) < 0.11, 'after 30 px: ' + r.seen[0][0]); assert.deepEqual(r.parts, [100]); assert.equal(r.manual, true); assert.equal(r.toast, '分組點移到 1:40.0（-100.0 秒）');
  await click('#edgeBar [data-x="undo"]'); assert.deepEqual(await ev(() => __S.parts), [200]);
  // with Alt, and more than 10 px away: where the pointer is
  await load(); r = await pull(200, 0, 40, [[150, 0], [100, 7]], { alt: true }); assert.ok(Math.abs(r.parts[0] - (100 + 7 * r.px)) < 0.11 && r.parts[0] > 100.3, 'Alt: ' + r.parts);
  await load(); r = await pull(200, 0, 40, [[100, 14]]); assert.ok(Math.abs(r.parts[0] - (100 + 14 * r.px)) < 0.11, '14 px away: ' + r.parts);
  // put back where it was: no undo step, and the plan is not taken for a manual one
  await load(); r = await pull(200, 0, 40, [[150, 0], [200, 6]]); assert.deepEqual([r.parts, r.steps, r.manual], [[200], 0, false]);
  // never two in one place; a cancelled drag goes back
  await load({ parts: [100, 200] }); r = await pull(200, 0, 40, [[150, 0], [100, 0]]); assert.equal(r.parts.length, 2); assert.equal(r.parts[0], 100);
  await load(); r = await pull(200, 0, 40, [[100, 0]], { end: 'cancel' }); assert.deepEqual([r.parts, r.steps], [[200], 0]);
});
await check('a dragged junction clings to a part marker and does not take it along; its own part comes with its name', async () => {
  await fresh(); await load({ parts: [150] }); let r = await pull(100, 1, 0, [[150, 5]]); assert.deepEqual([r.starts, r.parts], [[0, 150, 200], [150]]);
  // over it and on: every step near the marker
  await load({ parts: [150] }); r = await pull(100, 1, 0, [[140, 0], [149.8, 0], [150, 0], [150.2, 0], [170, 0]]); assert.deepEqual(r.parts, [150]); assert.ok(Math.abs(r.starts[1] - 170) < 0.11, 'junction at ' + r.starts[1]);
  await load({ parts: [200], pn: { '200.0': '下半場' } }); r = await pull(200, 1, 0, [[230, 0]]); assert.equal(r.parts[0], r.starts[2]); assert.deepEqual(Object.values(r.pn), ['下半場']); assert.equal(await ev(() => document.querySelectorAll('#rows input.pn')[1].value), '下半場');
});
await check('a junction at the very edge of the picture has its whole handle inside, and is taken there', async () => {
  await fresh(); await load({ dur: 8600, blocks: [[0, 'quiet'], [2, 'song'], [4000, 'talk']].map(([s, type], i) => ({ id: i + 1, type, s, e: [2, 4000, 8600][i], name: '', conf: 1 })), parts: [] }); await click('#zAll'); await wait(100);
  const r = await pull(2, 1, 8, [[2, 30]]); assert.ok(Math.abs(r.starts[1] - (2 + 30 * r.px)) < 0.2, 'junction at ' + r.starts[1]);
});
await check('both cling to the play position; a part prefers a junction', async () => {
  await fresh(); await open('a.m4a'); const at = async t => { await ev(t => { const v = document.querySelector('video'); v.pause(); v.currentTime = t; }, t); await wait(300); };
  const lay = () => ev(() => { const B = [[0, 'song'], [15, 'talk'], [30, 'song']]; __S.blocks = B.map(([s, type], i) => ({ id: 50 + i, type, s, e: B[i + 1]?.[0] ?? __S.dur, name: '', conf: 1 })); __S.parts = [30]; __S.undo = []; __T.renderAll(); });
  await setv('#follow', 'off'); await lay(); await at(22); let r = await pull(30, 0, 40, [[22, 4]]); assert.deepEqual(r.parts, [22]);
  await lay(); r = await pull(15, 1, 0, [[22, 4]]); assert.equal(r.starts[1], 22);
  await lay(); await at(15.2); r = await pull(30, 0, 40, [[15.2, 1]]); assert.deepEqual(r.parts, [15]);
});
await check('MC text for an AI: one button, what was typed about the event is in it and is kept for this show', async () => {
  await fresh(); await load(); await click('.tabs [data-tab="exp"]'); await p.click('#mcAi');
  assert.deepEqual(await ev(() => [document.querySelector('#xFmt').value, document.activeElement.id, document.querySelector('.xai').hidden]), ['ai', 'xInfo', false]);
  await p.keyboard.type('團體：甲乙丙'); let t = await ev(() => document.querySelector('#xOut').value); assert.match(t, /團體：甲乙丙\n/); assert.match(t, /\[1:50\.0\] 他說第一句\n\[2:30\.0\] 第二句/); assert.match(t, /【第 2 組】/);
  await load(); assert.match(await ev(() => document.querySelector('#xOut').value), /團體：甲乙丙/);
  await setv('#xFmt', 'yt'); assert.equal(await ev(() => document.querySelector('.xai').hidden), true); assert.equal((await ev(() => document.querySelector('#xOut').value)), '第 1 組\n0:00 甲\n1:40 MC\n\n第 2 組\n3:20 乙');
  await ev(() => { __S.key = 'other'; }); await setv('#xFmt', 'ai'); assert.equal(await ev(() => document.querySelector('#xInfo').value), ''); await click('.tabs [data-tab="list"]');
});
await check('groups: clear breaks and guesses are marked with the reason; a hand edit keeps the marks of the others; the number of groups', async () => {
  await fresh(); let t = 0; const B = [['song', 9], ['talk', 1], ['song', 9], ['talk', 1.5], ['song', 9], ['talk', 6], ['song', 9], ['talk', 1.2], ['song', 9], ['song', 9], ['song', 9]].map(([type, m], i) => ({ id: i + 1, type, s: t, e: (t += m * 60), name: '', conf: 1 }));
  await load({ dur: t, blocks: B, parts: [] }); await click('.acts .icon'); await p.click('#ctab-cfg'); await click('#bParts');
  const why = () => ev(() => [...document.querySelectorAll('#rows .pwhy')].map(e => e.innerText.replace(/\s+/g, ' ').trim())); let w = await why();
  assert.ok(w.includes('明顯空檔 前面有講話 6分'), w.join('|')); assert.deepEqual(await ev(() => __S.parts.includes(__S.blocks[6].s)), true);
  await setv('#cParts', '3'); await click('#bParts'); assert.equal(await ev(() => __S.parts.length), 2); assert.match(await toastText(), /3 組/); w = await why(); assert.equal(w.length, 2); assert.ok(w.some(x => /待確認 前面/.test(x)), w.join('|'));
  await ev(() => { const o = __S.parts.findIndex(x => x !== __S.blocks[6].s); document.querySelectorAll('#rows [data-rmp]')[o].click(); }); await wait(100); assert.deepEqual(await why(), ['明顯空檔 前面有講話 6分']); // still says why
  await setv('#cParts', ''); await setv('#cMin', '5'); await ev(() => __T.renderAll()); assert.deepEqual(await why(), ['明顯空檔 前面有講話 6分']); await setv('#cMin', '20'); // typing in the settings changes no mark
  await ev(() => { __S.sel = 4; __T.renderAll(); }); await click('#sel [data-a="cut"]'); await wait(100); assert.equal(await ev(() => __S.parts.length), 2); assert.ok((await why()).some(x => /已確認/.test(x))); // the user's own: nothing to check
  await setv('#cParts', '99'); await click('#bParts'); assert.match(await toastText(), /分不出 99 組，最多 7 組/); await click('#conClose');
});
await check('SE is told apart, one list of what to look at, and every answer is kept: undo, cutting again, a saved file', async () => {
  await fresh(); // SE, song, 1-minute talk with music, song, song by an unsure cut; a guessed group at 400 s
  const B = [['song', 0, 60, { se: 2 }], ['song', 60, 300, {}], ['talk', 300, 400, {}], ['song', 400, 700, {}], ['song', 700, 1000, { conf: 0.3 }]].map(([type, s, e, o], i) => ({ id: i + 1, type, s, e, name: '', conf: 1, ...o }));
  await load({ dur: 1000, blocks: B, parts: [400], mode: 'F:eat' });
  const curves = () => ev(() => { const F = f => Float32Array.from({ length: 1000 }, (_, i) => f(i)); __S.cur = { n: 1000, si: F(i => (i < 60 || (i >= 300 && i < 400) ? 0 : 0.3)), mu: F(() => 0.7), sp: F(i => (i >= 300 && i < 400 ? 0.8 : 0)), cr: F(() => 0), db: F(() => -20), ton: F(() => 0), nov: F(() => 0) }; __T.renderAll(); });
  await curves();
  const st = () => ev(() => ({ rows: [...document.querySelectorAll('#rows tr.b td:first-child')].map(t => t.innerText.replace(/\s+/g, ' ').trim()), n: document.querySelector('[data-x="nextU"]').innerText.replace(/\s+/g, ' ').trim(), sum: document.querySelector('#sum').textContent, sel: __S.sel }));
  let x = await st(); assert.deepEqual(x.rows, ['SE ♪?', '第 1 首', '講話 ♪?', '第 2 首', '第 3 首 ▲ 接點不確定']); assert.match(x.n, /待看 N 4/); assert.match(x.sum, /^3 首歌　1 段 SE/);
  const seen = []; for (let k = 0; k < 4; k++) { await p.keyboard.press('n'); await wait(60); seen.push((await st()).sel); } assert.deepEqual(seen, [0, 2, 3, 4]);
  // answer them one by one
  await ev(() => { __S.sel = 0; __S.edge = -1; __T.renderAll(); }); await click('#sel [data-a="se0"]'); x = await st(); assert.equal(x.rows[0], '第 1 首'); assert.match(x.n, /3$/);
  await click('#edgeBar [data-x="undo"]'); assert.match((await st()).n, /4$/); await click('#sel [data-a="se1"]'); assert.equal((await st()).rows[0], 'SE');
  await ev(() => { __S.sel = 2; __T.renderAll(); }); await click('#sel [data-a="se0"]'); assert.match((await st()).n, /2$/);
  await click('#rows [data-okp]'); assert.match((await st()).n, /1$/); assert.match(await ev(() => document.querySelector('#rows .pwhy').innerText), /已確認/);
  await ev(() => { __S.sel = 4; __S.edge = 4; __T.renderAll(); }); await click('#edgeBar [data-x="ok"]'); assert.match((await st()).n, /0$/);
  // the same with Enter alone: each doubt is settled as it stands, and the next one comes up; "是歌" is in the bar too
  for (let k = 0; k < 5; k++) await click('#edgeBar [data-x="undo"]'); await curves(); assert.match((await st()).n, /5$|4$/);
  await ev(() => { __S.sel = __S.edge = 1; __T.renderAll(); }); await p.keyboard.press('n'); await wait(60); const before = +(await st()).n.match(/\d+$/)[0];
  for (let k = 0; k < 3; k++) { await p.keyboard.press('Enter'); await wait(80); } x = await st(); assert.ok(+x.n.match(/\d+$/)[0] <= before - 3, x.n);
  await ev(() => { __S.blocks[0].se = 1; __S.blocks[4].conf = 1; __T.renderAll(); });
  // the set list, with and without a line for it
  await ev(() => { document.querySelector('#slText').value = 'SE\n甲\n乙\n丙'; __T.renderAll(); }); assert.match(await ev(() => document.querySelector('#slInfo').textContent), /3 首歌；歌單有 3 首。$/);
  await ev(() => document.querySelector('#slApply').click()); assert.deepEqual(await ev(() => __S.blocks.map(b => b.name)), ['SE', '甲', '', '乙', '丙']);
  await ev(() => { __S.sel = 2; __T.renderAll(); }); await click('#sel [data-type="song"]'); await wait(60); // by hand: stays a song when opened again, though nobody sings
  await setv('#cSongs', '3'); await setv('#cParts', '2');
  // saved and opened again: nothing to look at twice, the two numbers are back, and another show starts without them
  const file = await ev(() => JSON.parse(JSON.stringify(__T.project()))); await load({ blocks: [{ id: 1, type: 'song', s: 0, e: 300, name: '', conf: 1 }], parts: [] }); assert.deepEqual(await ev(() => [document.querySelector('#cSongs').value, document.querySelector('#cParts').value]), ['', '']);
  await load(file); await curves(); x = await st(); assert.match(x.n, /0$/); assert.equal(x.rows[0], 'SE'); assert.match(x.rows[2], /^第 2 首/); assert.deepEqual(await ev(() => [document.querySelector('#cSongs').value, document.querySelector('#cParts').value, !!__S.partsManual]), ['3', '2', true]);
});
/* ----- frame rates ----- */
await check('a project without its video exports at its own frame rate', async () => {
  await fresh(); await setv('#xFmt', 'edl'); await load(); await ev(() => { document.querySelector('#xDf').checked = true; }); await setv('#xDf', 'on');
  assert.equal(await ev(() => document.querySelector('#xFps').value), '29.97');
  assert.match(await exported(), /DROP FRAME[\s\S]*01:03:20;00/);
});
await check('a frame rate outside the list still gives timecodes', async () => {
  await fresh(); await setv('#xFmt', 'edl'); await open('v15.mp4');
  assert.equal(await ev(() => document.querySelector('#xFps').value), '15');
  const t = await exported(); assert.ok(t.length > 50); assert.doesNotMatch(t, /NaN/);
});
await check('a file under 3 seconds is refused in plain words', async () => {
  await fresh(); await pick('tiny.m4a'); await until(() => /太短/.test(document.querySelector('#toast').textContent));
});
/* ----- opening files and projects ----- */
const summary = f => saved(f).then(x => x && x.blocks.map(b => `${b.type}${Math.round(b.s)}-${Math.round(b.e)}:${b.name}`));
await check('two files in a row, the first one slow: the second one is shown, analysed and stored', async () => {
  await fresh(); await pick('slow.flac'); await open('b.m4a'); await wait(4000); await idle();
  assert.deepEqual(await ev(() => [document.querySelector('#fname').textContent, __S.key.split('|')[0], Math.round(__S.src.dur), Math.round(__S.blocks.at(-1).e)]), ['b.m4a', 'b.m4a', 50, 50]);
});
await check('open A from its last result, then B, then A again: A is still A', async () => {
  await fresh(); await open('a.m4a'); await name('A的歌'); await wait(50);
  const a = await summary('a.m4a'); assert.match(a.join(), /A的歌/);
  await p.goto(URL_); await pick('a.m4a'); await until(() => !document.querySelector('#resume').hidden); await click('#bResume'); await wait(100);
  await open('b.m4a');
  await pick('a.m4a'); await until(() => __S.file?.name === 'a.m4a' && !document.querySelector('#resume').hidden);
  assert.deepEqual(await summary('a.m4a'), a);
  await click('#bResume'); await wait(100); assert.deepEqual(await blocks(), a);
});
await check('a file that cannot be read leaves the show and its key alone', async () => {
  await fresh(); await open('a.m4a'); const n = await blocks();
  await pick('note.mp4'); await until(() => /無法解碼/.test(document.querySelector('#toast').textContent)); await name('改名'); await wait(50);
  assert.equal(await ev(() => document.querySelector('#fname').textContent), 'a.m4a'); assert.equal((await blocks()).length, n.length);
  assert.match((await summary('a.m4a')).join(), /改名/); assert.equal(await saved('note.mp4'), null);
});
await check('the first file cannot be read: back to the start page', async () => {
  await fresh(); await pick('note.mp4'); await until(() => /無法解碼/.test(document.querySelector('#toast').textContent));
  assert.deepEqual(await ev(() => [document.querySelector('#empty').hidden, document.querySelector('#work').hidden]), [false, true]);
});
await check('opening can be cancelled', async () => {
  await fresh(); await open('a.m4a'); await pick('slow.flac'); await until(() => __S.opening); await click('#bCancel'); await wait(3000);
  assert.deepEqual(await ev(() => [__S.opening, __S.file.name, document.querySelector('#prog').hidden]), [false, 'a.m4a', true]);
});
await check("another show's project closes the video and is not saved under it", async () => {
  await fresh(); await open('a.m4a'); await name('A的歌'); await wait(50); const a = await summary('a.m4a');
  await load(); assert.match(await toastText(), /不是同一場/); await name('別場'); await wait(50);
  assert.deepEqual(await summary('a.m4a'), a);
  assert.deepEqual(await ev(() => [__S.key, __S.src, __S.P, document.querySelector('#vid').getAttribute('src')]), ['', null, null, null]);
});
await check('a project of the same length but another file: the user says whether it is the same show', async () => {
  await fresh(); await open('a.m4a'); await name('A的歌'); await wait(50); const dur = await ev(() => __S.dur), a = await summary('a.m4a');
  const o = { dur, parts: [], blocks: [{ id: 1, type: 'song', s: 0, e: dur, name: '專案的歌', conf: 1 }], file: { name: 'part2.mp4', size: 5 } };
  answer = q => /還沒存起來/.test(q); asked = []; await load(o); await name('改'); await wait(50);
  assert.equal(asked.length, 1); assert.match(asked[0], /取代它已有的結果/); assert.deepEqual(await summary('a.m4a'), a); assert.equal(await ev(() => __S.src), null);
  await pick('a.m4a'); await until(() => __S.file?.name === 'a.m4a' && !document.querySelector('#resume').hidden); assert.equal(asked.length, 3); assert.match(asked[2], /還沒存起來/); assert.deepEqual(await summary('a.m4a'), a);
  answer = true; await click('#bResume'); await wait(100); await load(o); assert.match((await summary('a.m4a')).join(), /專案的歌/);
  await fresh(); await load(o); await pick('a.m4a'); await until(() => __S.file?.name === 'a.m4a'); await wait(200);
  assert.deepEqual(await ev(() => [__S.blocks[0].name, __S.busy]), ['專案的歌', false]); assert.match((await summary('a.m4a')).join(), /專案的歌/);
});
await check('edits that are stored nowhere: opening something else and leaving ask first, and no means no', async () => {
  await fresh(); await load(); asked = []; await load(ten); assert.deepEqual(asked, [], 'nothing was changed yet');
  await name('改'); await wait(50); answer = false;
  await load(); assert.equal(asked.length, 1); assert.match(asked[0], /還沒存起來/);
  await pick('a.m4a'); await until(() => !__S.opening); await wait(200); assert.equal(asked.length, 2);
  assert.deepEqual(await ev(() => [__S.blocks.length, __S.blocks[0].name, __S.src]), [10, '改', null]);
  await p.goto(URL_, { timeout: 4000 }).catch(() => {}); assert.equal(asked[2], 'leave?'); assert.equal(await ev(() => __S.blocks[0].name), '改');
  answer = true; await pick('a.m4a'); await until(() => __S.file?.name === 'a.m4a'); await idle(); asked = []; await name('存了'); await wait(50); await p.goto(URL_); assert.deepEqual(asked, [], 'stored: no question');
});
await check('a name and a sentence that are still being typed are stored when the page is left', async () => {
  await fresh(); await open('a.m4a'); await (await p.$('#rows input.nm')).click({ count: 3 }); await p.keyboard.type('打到一半'); await p.goto(URL_);
  assert.match((await summary('a.m4a')).join(), /打到一半/);
});
await check('a project that is not one changes nothing', async () => {
  await fresh(); await open('a.m4a'); const n = await blocks();
  await load({ blocks: [{ type: 'x' }] }); assert.match(await toastText(), /無法載入/); assert.deepEqual(await blocks(), n);
});
await check('a saved show that cannot be read is offered, never analysed over', async () => {
  await fresh(); await open('a.m4a'); const k = await ev(() => 'seg:' + __S.key);
  await ev(k => localStorage.setItem(k, JSON.stringify({ blocks: [{ type: 'song', s: 0 }] })), k); await p.goto(URL_);
  await pick('a.m4a'); await until(() => !document.querySelector('#resume').hidden); await wait(300);
  assert.deepEqual(await ev(k => [document.querySelector('#bResume').hidden, __S.busy, JSON.parse(localStorage.getItem(k)).blocks.length], k), [true, false, 1]);
});
/* ----- cancelling ----- */
await check('after a cancelled analysis everything still reads audio, and nothing goes on reading', async () => {
  await fresh(); await open('a.m4a'); await ev(() => { document.querySelector('#cFresh').checked = true; });
  await click('#bRerun'); await until(() => __S.busy && __S.src.st.reads > 3); await click('#bCancel'); await until(() => !__S.busy);
  const n = await ev(async () => { await new Promise(r => setTimeout(r, 300)); const a = __S.src.st.reads; await new Promise(r => setTimeout(r, 600)); return __S.src.st.reads - a; });
  assert.equal(n, 0);
  assert.equal(await ev(() => __T.readPCM(__S.src, 0, 5, () => {}).then(() => 'ok', e => e.message)), 'ok');
  await pick('b.m4a'); await until(() => __S.file?.name === 'b.m4a'); await idle();
  assert.ok(await ev(() => !!__S.envi && !__T.perf().errors.some(e => /env check/.test(e))));
});
/* ----- work that must survive ----- */
// busy from the click on; from the cache it can be over within 50 ms
const rerun = async f => { await click('#bRerun'); if (f) { await until(() => __S.busy); await f(); } await until(() => !__S.busy); await wait(100); };
await check('analysing again keeps names and the transcript, and can be undone', async () => {
  await fresh(); await open('a.m4a'); await name('我的歌'); await ev(() => { __S.text = { ranges: [{ s: 51, e: 60, lang: 'zh' }], lines: [{ s: 52, e: 55, t: '大家好' }] }; });
  await ev(() => { document.querySelector('#rows tr.b:last-of-type').click(); }); await click('#sel [data-type="talk"]'); await wait(50); const old = await blocks();
  for (const f of [false, true]) {
    await ev(f => { document.querySelector('#cFresh').checked = f; }, f); await rerun();
    assert.match((await blocks()).join(), /我的歌/); assert.match((await summary('a.m4a')).join(), /我的歌/);
    assert.equal(await ev(() => __S.text.lines[0].t), '大家好'); assert.match(await toastText(), /復原/);
    await click('#edgeBar [data-x="undo"]'); await wait(50); assert.deepEqual(await blocks(), old);
  }
});
await check('a cancelled analysis leaves the show as it was', async () => {
  const old = await blocks();
  await ev(() => { document.querySelector('#cFresh').checked = true; });
  await rerun(async () => { await until(() => __S.base.length > 0 && __S.blocks.length > 0); await click('#bCancel'); });
  assert.deepEqual(await blocks(), old); assert.match(await toastText(), /原本的結果還在/); assert.match((await summary('a.m4a')).join(), /我的歌/);
  assert.ok(await ev(() => __S.cur && document.querySelector('#mode').textContent));
});
await check('undo after an edit made during a full analysis does not bring back half a show', async () => {
  await fresh('full'); await pick('slow.flac'); await until(() => __S.busy && __S.blocks.length > 0 && __S.frontier > 0 && __S.frontier < 280); await name('分析中改的名'); await until(() => !__S.busy);
  const n = await blocks(); assert.match(n.join(), /分析中改的名/);
  await ev(() => document.querySelector('#edgeBar [data-x="undo"]').click()); await wait(50); assert.deepEqual(await blocks(), n);
});
await check('cutting again: names that fit stay, one undo brings the old cut back', async () => {
  const n = await blocks(); await click('#bReseg'); await wait(100); assert.match((await blocks()).join(), /分析中改的名/);
  await click('#edgeBar [data-x="undo"]'); await wait(50); assert.deepEqual(await blocks(), n);
});
/* ----- where the sound starts, how fast it runs ----- */
const tones = () => ev(async () => { const on = []; let last = -9; await __T.readPCM(__S.src, 0, 62, (x, t) => { for (let k = 0; k < x.length; k++) if (Math.abs(x[k]) > 0.1) { if (t + k / 16000 - last > 2) on.push(Math.round((t + k / 16000) * 10) / 10); last = t + k / 16000; } }); return on.slice(0, 4); });
await check('sound that starts 2 s after the picture is read where the player plays it', async () => {
  for (const m of ['quick', 'full']) { await fresh(m); await open('late.mp4'); assert.deepEqual(await tones(), [2, 12, 22, 32]); assert.equal(await ev(() => Math.round(__S.blocks.at(-1).e)), 62); }
});
await check('a show saved before that was known moves along, and its stored analysis is not used', async () => {
  await fresh(); await open('late.mp4'); await name('歌'); await wait(50); const k = await ev(() => 'seg:' + __S.key);
  // as an older version left it: times counted from the start of the sound
  await ev(async k => { const p = JSON.parse(localStorage.getItem(k)), t = x => Math.round(x * 100) / 100; delete p.shift; p.v = 1; p.dur = 60.02; p.blocks = [{ id: 1, type: 'song', s: 0, e: 20, name: '歌', conf: 1 }, { id: 2, type: 'talk', s: 20, e: 60.02, name: '', conf: 1, text: { s: 20, e: 60.02, lang: 'zh', lines: [{ s: 30, e: 33, t: '嗶' }] } }]; p.parts = [20]; localStorage.setItem(k, JSON.stringify(p));
    const db = await new Promise(r => { const q = indexedDB.open('seg-probes', 1); q.onsuccess = () => r(q.result); }), st = db.transaction('p', 'readwrite').objectStore('p'), key = k.slice(4) + '|yam';
    await new Promise(r => { const q = st.get(key); q.onsuccess = () => { const c = q.result; delete c.shift; c.dur = 61.5; st.put(c, key).onsuccess = r; }; }); }, k);
  await p.goto(URL_); await setv('#cMode', 'quick'); await setv('#cDev', 'wasm'); await pick('late.mp4'); await until(() => !document.querySelector('#resume').hidden); await click('#bResume'); await wait(150);
  assert.match(await toastText(), /2\.0 秒開始，時間已對齊/);
  assert.deepEqual(await ev(() => [__S.blocks.map(b => Math.round(b.s)), __S.parts, Math.round(__S.text.lines[0].s), Math.round(__S.dur)]), [[0, 22], [22], 32, 62]);
  await rerun(); assert.equal(await ev(() => __T.perf().runs.at(-1).cache), 'none'); await rerun(); assert.equal(await ev(() => __T.perf().runs.at(-1).cache), 'hit');
});
await check('a decoder that puts out twice the stated rate (HE-AAC) keeps time', async () => {
  await fresh('full'); await open('half.m4a'); assert.deepEqual(await ev(() => [__S.src.sr, __S.src.outSr]), [24000, 48000]); assert.deepEqual(await tones(), [0, 10, 20, 30]);
});
await check('a download that stopped is analysed as far as it goes', async () => {
  await fresh(); await pick('cut.m4a'); await until(() => /不完整/.test(document.querySelector('#toast').textContent)); await idle();
  const d = await ev(() => __S.dur); assert.ok(d > 25 && d < 45, 'length ' + d);
});
/* ----- found in the last review ----- */
await check("analysing again from the box that offers the last result keeps that result's names; cancelling it too", async () => {
  await fresh(); await open('a.m4a'); await name('A的歌'); await wait(50);
  for (const stop of [true, false]) {
    await p.goto(URL_); await setv('#cMode', 'quick'); await pick('a.m4a'); await until(() => !document.querySelector('#resume').hidden);
    await ev(() => { document.querySelector('#cFresh').checked = true; }); await click('#bFresh'); await until(() => __S.busy);
    if (stop) { await until(() => __S.base.length > 0); await click('#bCancel'); }
    await until(() => !__S.busy); await wait(100); assert.match((await blocks()).join(), /A的歌/); assert.match((await summary('a.m4a')).join(), /A的歌/); assert.equal(await ev(() => __S.undo.length), stop ? 0 : 1);
  }
});
await check('type a name, then click a button in another row or in the bar: the click arrives', async () => {
  await fresh(); await load(); await (await p.$('#rows input.nm')).click({ count: 3 }); await p.keyboard.type('新名'); await (await p.$('#rows tr.b[data-i="2"] td')).click(); await wait(100);
  assert.deepEqual(await ev(() => [__S.blocks[0].name, __S.sel]), ['新名', 2]);
  await (await p.$('#rows input.nm')).click({ count: 3 }); await p.keyboard.type('又改'); await (await p.$('#edgeBar [data-x="undo"]')).click(); await wait(100);
  assert.deepEqual(await blocks().then(b => b[0]), 'song0-100:新名'); assert.equal(await ev(() => document.querySelector('#rows input.nm').value), '新名');
});
await check('a junction held while the analysis ends: undo and a cancelled touch go back to its result', async () => {
  for (const cancel of [false, true]) {
    await load(); const { x, y } = await onEdge(100);
    const r = await p.evaluate(`(() => { const f = ${pointer}, x = ${x}, y = ${y}; f('pointerdown', 1, x, y); f('pointermove', 1, x + 30, y); __S.era++; __S.blocks.push({ id: 9, type: 'crowd', s: 300, e: 310, name: '', conf: 1 }); f('${cancel ? 'pointercancel' : 'pointerup'}', 1, x + 30, y); const o = [__S.blocks.length, __S.blocks[0].e]; if (${!cancel}) document.querySelector('#edgeBar [data-x="undo"]').click(); o.push(__S.blocks.length, __S.blocks[0].e); return o; })()`);
    assert.equal(r[0], 4); assert.deepEqual(r.slice(2), [4, 100]); assert.equal(r[1] === 100, cancel);
  }
});
await check('a junction time typed while the numbering changes goes to the junction it was typed for', async () => {
  await load(); await click('#rows tr.b[data-i="2"]'); await wait(50); await ev(() => { __S.edge = 2; __T.renderAll(); });
  await (await p.$('#eT')).click({ count: 3 }); await p.keyboard.type('3:25'); await ev(() => { const b = __S.blocks[0]; __S.blocks.splice(0, 1, { ...b, id: 8, e: 50 }, { ...b, id: 9, s: 50 }); }); await p.keyboard.press('Enter'); await wait(100);
  assert.deepEqual(await ev(() => __S.blocks.map(b => b.s)), [0, 50, 100, 205]);
});
await check('a double click on a row plays from its start', async () => {
  await fresh(); await open('a.m4a'); await ev(() => { const v = document.querySelector('video'); v.pause(); v.currentTime = 40; }); await wait(200);
  await (await p.$('#rows tr.b td.n')).click({ count: 2 }); await wait(300);
  const [paused, t] = await ev(() => { const v = document.querySelector('video'), r = [v.paused, v.currentTime]; v.pause(); return r; }); assert.equal(paused, false); assert.ok(t < 5, 'plays from ' + t);
});
await check('a row clicked while an analysis is running is marked at once; the line above the list never waits', async () => {
  await fresh('full'); await pick('slow.flac'); await until(() => __S.busy && __S.blocks.length > 1);
  await (await p.$('#rows tr.b[data-i="1"] td.n')).click(); assert.deepEqual(await ev(() => [__S.busy, __S.sel, document.querySelector('#rows tr.sel')?.dataset.i]), [true, 1, '1']);
  await (await p.$('#rows input.nm')).click(); await until(() => !__S.busy); assert.ok(!/分析中/.test(await ev(() => document.querySelector('#sum').textContent)));
});
await check('the first screen says which model needs installing, opens its card, and knows when it is there', async () => {
  await fresh(); const now = () => ev(() => [document.querySelector('#mdl0T').textContent.trim(), document.querySelector('#mdl0B').hidden ? '' : document.querySelector('#mdl0B').textContent]);
  await until(() => !document.querySelector('#mdl0B').hidden); assert.deepEqual(await now(), ['', '安裝轉錄模型']); await p.click('#mdl0B'); await until(() => document.querySelector('#asrDlg').open); await p.click('#asrClose'); assert.equal(await ev(() => document.querySelector('#empty').hidden), false);
  await ev(async () => { await __T.qwHave(); const db = await new Promise(r => { const q = indexedDB.open('seg-qwen', 1); q.onsuccess = () => r(q.result); }), tx = db.transaction('f', 'readwrite'), st = tx.objectStore('f'); for (const [n, size] of __T.QW()['0.6'].files) { for (let i = 0; i * 2 ** 26 < size; i++) st.put(new Blob(['x']), n + '#' + i); st.put({ size, n: 1 }, n + '#meta'); } await new Promise(r => (tx.oncomplete = r)); db.close(); });
  await p.click('#flow summary'); await wait(100); await p.reload(); await p.waitForFunction(() => window.__T); await wait(300); assert.equal(await ev(() => document.querySelector('#flow').open), false); // stays folded
  assert.deepEqual(await now(), ['✓ 轉錄模型 0.6B 已安裝', '加裝字幕對時模型']);
  await load(); await click('.acts .icon'); await p.click('#ctab-cfg'); await until(() => document.querySelector('#mdlList button')); answer = true; await p.click('#mdlList [data-del="0.6"]'); await until(() => !document.querySelector('#mdlList button')); await p.click('#conClose');
});
await check('the model card shows a script for the folder, for this system first, the other one a choice away', async () => {
  await fresh(); await ev(() => { __T.modelCard().catch(() => {}); }); await until(() => document.querySelector('#asrDlg').open);
  assert.equal(await ev(() => document.querySelector('.asrsh').open), false); await p.click('.asrsh summary'); const sh = () => ev(() => document.querySelector('#asrSh').value);
  assert.match(await sh(), /shasum[^]*af2a517a3d87/); await p.select('#asrSys', 'win'); assert.match(await sh(), /af2a517a3d87[^]*curl\.exe/); assert.match(await ev(() => document.querySelector('#asrHow').textContent), /PowerShell/);
  await p.click('#asrClose');
});
await check('both sizes: the script and the sizes shown follow the choice; the one in use can be changed and deleted alone', async () => {
  await fresh(); await ev(() => { __T.modelCard().catch(() => {}); }); await until(() => document.querySelector('#asrDlg').open);
  const now = () => ev(() => [document.querySelector('#asrSize').textContent.match(/[\d.]+ GB/)?.[0], /Qwen3-ASR-1\.7B/.test(document.querySelector('#asrSh').value), document.querySelector('#asrDirN').textContent, document.querySelector('#asrDl').disabled]);
  const off = (await now())[3]; assert.deepEqual((await now()).slice(0, 3), ['1.93 GB', false, 'Qwen3-ASR-0.6B']); await p.click('[name=asrSize][value="1.7"]'); assert.deepEqual(await now(), ['3.00 GB', true, 'Qwen3-ASR-1.7B', off]); await p.click('#asrFa'); assert.equal((await now())[0], '1.95 GB'); await p.click('#asrClose');
  await ev(async () => { await __T.qwHave(); const db = await new Promise(r => { const q = indexedDB.open('seg-qwen', 1); q.onsuccess = () => r(q.result); }), tx = db.transaction('f', 'readwrite'), st = tx.objectStore('f'); for (const s of ['0.6', '1.7']) for (const [n, size] of __T.QW()[s].files) { for (let i = 0; i * 2 ** 26 < size; i++) st.put(new Blob(['x']), n + '#' + i); st.put({ size, n: 1 }, n + '#meta'); } await new Promise(r => (tx.oncomplete = r)); db.close(); });
  await p.reload(); await p.waitForFunction(() => window.__T); await wait(300); await load(); await click('.acts .icon'); await p.click('#ctab-cfg');
  const row = () => ev(() => document.querySelector('#mdlList').innerText.replace(/\s+/g, ' ').trim()); assert.equal(await row(), '轉錄 0.6B：0.88 GB，使用中 刪除 轉錄 1.7B：1.95 GB 改用 1.7B 刪除');
  await p.click('#mdlList [data-use="1.7"]'); await wait(200); assert.equal(await row(), '轉錄 0.6B：0.88 GB 改用 0.6B 刪除 轉錄 1.7B：1.95 GB，使用中 刪除');
  answer = true; await p.click('#mdlList [data-del="1.7"]'); await wait(400); assert.equal(await row(), '轉錄 0.6B：0.88 GB，使用中 刪除'); await p.click('#mdlList [data-del="0.6"]'); await wait(400); await ev(() => localStorage.removeItem('seg:asrSize')); await p.click('#conClose');
});
await check('the speech model can be deleted in the settings; shows and their text stay', async () => {
  await fresh(); await load();
  // pieces with the names of the real ones, but tiny. all: the whole model, else a download that was broken off
  const put = all => ev(async all => { await __T.qwHave(); const db = await new Promise(r => { const q = indexedDB.open('seg-qwen', 1); q.onsuccess = () => r(q.result); }), tx = db.transaction('f', 'readwrite'), st = tx.objectStore('f');
      for (const [n, size] of __T.QW()['0.6'].files) { for (let i = 0; i * 2 ** 26 < size && (all || i < 2); i++) st.put(new Blob(['x']), n + '#' + i); if (!all) break; st.put({ size, n: 1 }, n + '#meta'); } await new Promise(r => (tx.oncomplete = r)); db.close(); }, all),
    row = () => ev(() => document.querySelector('#mdlList').innerText.replace(/\s+/g, ' ').trim()),
    cons = async () => { if (await ev(() => !document.querySelector('#console').hidden)) await p.click('#conClose'); await p.click('.acts .icon'); await p.click('#ctab-cfg'); await wait(150); };
  await cons(); assert.equal(await row(), '還沒有安裝轉錄模型');
  await put(false); await cons(); assert.equal(await row(), '轉錄 0.6B：0.13 GB，只下載到一半 刪除');
  await put(true); await cons(); assert.equal(await row(), '轉錄 0.6B：0.88 GB，使用中 刪除'); assert.equal(await ev(() => __T.qwHave()), true);
  // busy: not now. no: nothing happens
  asked = []; await ev(() => { __T.TX().running = true; }); await p.click('#mdlList [data-del="0.6"]'); await wait(100); assert.deepEqual(asked, []); assert.match(await ev(() => document.querySelector('#toast').textContent), /完成後才能更換或刪除模型/);
  await ev(() => { __T.TX().running = false; }); answer = false; await p.click('#mdlList [data-del="0.6"]'); await wait(150); assert.match(asked[0], /0\.88 GB.*\n已轉錄的文字和存檔都會留著/); assert.equal(await ev(() => __T.qwHave()), true);
  const before = await ev(() => JSON.stringify([__S.text, Object.keys(localStorage).sort()]));
  answer = true; await p.click('#mdlList [data-del="0.6"]'); await until(() => !document.querySelector('#mdlList button'));
  assert.equal(await ev(() => __T.qwHave()), false); assert.match(await ev(() => document.querySelector('#toast').textContent), /已刪除/);
  assert.equal(await ev(() => JSON.stringify([__S.text, Object.keys(localStorage).sort()])), before);
  await p.click('#conClose');
});
await check('on a touch screen: what was typed is kept, and the tap that ends the typing does what it says', async () => {
  await p.setViewport({ width: 800, height: 1000, hasTouch: true, isMobile: true }); await fresh(); await load();
  // a real tap: the finger is up before the field loses the focus, the click comes after that
  const tap = async s => { const [x, y] = await ev(s => { const e = document.querySelector(s); e.scrollIntoView({ block: 'center' }); const r = e.getBoundingClientRect(), at = [r.left + r.width / 2, r.top + r.height / 2]; if (!e.contains(document.elementFromPoint(...at))) throw new Error(s + ' is not there to be tapped'); return at; }, s); await p.touchscreen.tap(x, y); await wait(150); },
    type = async (s, t) => { await tap(s); await ev(() => document.activeElement.select?.()); await p.keyboard.type(t); },
    nm = i => `#rows tr.b[data-i="${i}"] input.nm`,
    is = f => ev(f);
  try {
    await type(nm(2), '丙'); await tap('#edgeBar [data-x="start"]'); assert.deepEqual(await is(() => [__S.blocks[2].name, __S.edge]), ['丙', 1]);
    await type(nm(0), '丁'); await tap('#edgeBar [data-x="ok"]'); assert.deepEqual(await is(() => [__S.blocks[0].name, __S.blocks[1].rev, __S.edge]), ['丁', true, 2]);
    await type('#eT', '3:10'); await tap(nm(2)); assert.deepEqual(await is(() => [__S.blocks[2].s, document.activeElement.dataset.i, document.activeElement.value]), [190, '2', '丙']);
    await type(nm(2), '戊'); await tap('#sel [data-type="crowd"]'); assert.deepEqual(await is(() => [__S.blocks[2].name, __S.blocks[2].type]), ['戊', 'crowd']);
    await type('#eT', '3:05'); await tap('#rows tr.b[data-i="0"] td.n'); assert.deepEqual(await is(() => [__S.blocks[2].s, __S.sel]), [185, 0]);
    await tap('#rows tr.b[data-i="2"] td.n'); await tap('#edgeBar [data-x="start"]'); await type('#eT', '3:00'); await tap('#edgeBar [data-x="mb"]'); assert.deepEqual(await blocks(), ['song0-100:丁', 'talk100-300:戊']);
    await load(); await tap('#rows tr.b[data-i="1"] td.n'); await tap('#sel .lx'); await p.keyboard.type('嗨'); await tap('#sel [data-type="crowd"]');
    assert.deepEqual(await is(() => [__S.text.lines[0].t.includes('嗨'), __S.blocks[1].type]), [true, 'crowd']);
  } finally {
    await p.setViewport({ width: 1500, height: 1100 });
  }
});
await b.close();
srv.close();
fs.rmSync(tmp, { recursive: true });
console.log(bad ? bad + ' failed' : 'all passed');
process.exit(bad ? 1 : 0);
