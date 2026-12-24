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
ff('-i', rec, '-vn', '-ar', '44100', '-ac', '2', T('slow.wav'));
ff('-f', 'lavfi', '-i', 'testsrc=s=64x36:r=15:d=60', '-i', T('a.m4a'), '-c:v', 'libx264', '-preset', 'ultrafast', '-c:a', 'copy', '-shortest', T('v15.mp4'));
fs.writeFileSync(T('note.mp4'), 'not a video');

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
  assert.match(await ev(() => document.querySelector('#xOut').value), /她說第一句/);
  assert.notEqual(await ev(() => document.querySelector('video track').src), cap);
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
/* ----- frame rates ----- */
await check('a project without its video exports at its own frame rate', async () => {
  await fresh(); await setv('#xFmt', 'edl'); await load(); await ev(() => { document.querySelector('#xDf').checked = true; }); await setv('#xDf', 'on');
  assert.equal(await ev(() => document.querySelector('#xFps').value), '29.97');
  assert.match(await ev(() => document.querySelector('#xOut').value), /DROP FRAME[\s\S]*01:03:20;00/);
});
await check('a frame rate outside the list still gives timecodes', async () => {
  await fresh(); await setv('#xFmt', 'edl'); await open('v15.mp4');
  assert.equal(await ev(() => document.querySelector('#xFps').value), '15');
  assert.doesNotMatch(await ev(() => document.querySelector('#xOut').value), /NaN/);
});
await check('a file under 3 seconds is refused in plain words', async () => {
  await fresh(); await pick('tiny.m4a'); await until(() => /太短/.test(document.querySelector('#toast').textContent));
});
/* more */
await b.close();
srv.close();
fs.rmSync(tmp, { recursive: true });
console.log(bad ? bad + ' failed' : 'all passed');
process.exit(bad ? 1 : 0);
