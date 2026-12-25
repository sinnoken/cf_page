// Record what the page does (analysis, edits, undo, set list, tuning, exports, reload) as JSON, to compare two builds.
// Needs Chrome and puppeteer-core (npm i --no-save puppeteer-core) and a recording of at least a few minutes:
//   node test/trace.mjs <page.html> <audio> <out.json> [quick,full]
// ANALYSE_ONLY=1 records just the analysis (for a whole show).
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import puppeteer from 'puppeteer-core';
const [, , page, audio, outFile, modes = 'quick,full'] = process.argv;
const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox', '--window-size=1500,1100'], protocolTimeout: 1800000 });
const url = pathToFileURL(path.resolve(page)).href + '?hooks',
  wait = ms => new Promise(r => setTimeout(r, ms));
const all = {};
for (const mode of modes.split(',')) {
  const p = await b.newPage(), T = [], errs = [];
  await p.setViewport({ width: 1500, height: 1100 });
  p.on('pageerror', e => errs.push(e.message));
  p.on('dialog', d => d.accept()); // leaving may ask
  await p.goto(url);
  await p.evaluate(async () => { localStorage.clear(); for (const d of await indexedDB.databases()) indexedDB.deleteDatabase(d.name); });
  await p.reload();
  const state = () => p.evaluate(() => {
    const S = __S, r = x => (typeof x === 'number' ? +x.toFixed(3) : x);
    const saved = JSON.parse(localStorage.getItem('seg:' + S.key) || 'null');
    // the sentences a block shows: S.text by time, or (versions up to 2026-12-24b) the block's own copy
    const lines = (b, T) => (T ? T.filter(l => (l.s + l.e) / 2 >= b.s && (l.s + l.e) / 2 < b.e) : (b.text?.lines || []).filter(l => l.e > b.s - 1 && l.s < b.e + 1)).map(l => [r(l.s), r(l.e), l.t, l.flag, l.edited].join()),
      B = (l, T) => l.map(b => ({ type: b.type, s: r(b.s), e: r(b.e), name: b.name, conf: r(b.conf), rev: !!b.rev, text: lines(b, T).join('|') || undefined, lyric: b.lyric }));
    return { blocks: B(S.blocks, S.text?.lines), ids: new Set(S.blocks.map(b => b.id)).size === S.blocks.length, parts: S.parts.map(r), pn: S.pn, manual: !!S.partsManual, sel: S.sel, selOk: S.selId == null ? null : S.blocks[S.sel]?.id === S.selId, edge: S.edge, undo: S.undo.length, redo: S.redo.length, mode: S.mode, fix: S.fix || null,
      savedSame: saved ? JSON.stringify(B(saved.blocks)) === JSON.stringify(B(S.blocks, S.text?.lines)) && JSON.stringify(saved.parts) === JSON.stringify(S.parts) : null,
      toast: document.querySelector('.toast')?.firstChild?.textContent || document.querySelector('#toast')?.textContent || '', rows: document.querySelectorAll('#rows tr.b').length, edgeBar: document.querySelector('#edgeBar').textContent.replace(/\s+/g, ' ').slice(0, 90) };
  });
  const step = async (name, fn) => { await fn(); await wait(120); T.push({ step: name, ...(await state()) }); };
  const idle = () => p.waitForFunction(() => __S.blocks.length > 0 && !__S.busy, { timeout: 1500000, polling: 300 });
  const click = s => p.evaluate(s => { const e = document.querySelector(s); if (!e) throw new Error('no ' + s); e.click(); }, s);
  const setv = (s, v, ev = 'change') => p.evaluate((s, v, ev) => { const e = document.querySelector(s); if (!e) throw new Error('no ' + s); e.value = v; e.dispatchEvent(new Event(ev, { bubbles: true })); }, s, v, ev);
  const at = async t => { await p.evaluate(t => { document.querySelector('#vid').currentTime = t; }, t); await wait(300); };
  const key = async k => { await p.evaluate(() => document.activeElement?.blur()); await p.keyboard.press(k); };
  const run = () => p.evaluate(() => { const r = __T.perf().runs.at(-1), o = {}; for (const k of ['mode', 'status', 'cache', 'probes', 'songs', 'talks', 'parts', 'labelSec', 'coveragePct', 'recomputeOnly', 'loud', 'cachedProbes', 'gpuFront', 'eatRate', 'cfg']) o[k] = r[k]; o.keys = Object.keys(r).sort().join(); o.full = r.full && Object.keys(r.full).join() + JSON.stringify(r.full.windows); o.ph = Object.keys(r.phases).join(); return o; });
  await setv('#cMode', mode); await setv('#cDev', 'wasm');
  await (await p.$('#pick')).uploadFile(audio);
  await step('analysed', idle); T.at(-1).run = await run();
  if (!process.env.ANALYSE_ONLY) {
    const D = T[0].blocks, mid = i => (D[i].s + D[i].e) / 2;
    await step('select 1', () => click('#rows tr.b[data-i="1"]'));
    await step('type talk', () => click('#sel [data-type="talk"]'));
    await step('type same', () => click('#sel [data-type="talk"]'));
    await step('name', () => setv('#rows input.nm[data-i="0"]', ' 開場 '));
    await step('undo', () => key('z').then(() => click('#edgeBar [data-x="undo"]')));
    await step('undo 2', () => click('#edgeBar [data-x="undo"]'));
    await step('redo', () => click('#edgeBar [data-x="redo"]'));
    await step('start review', () => click('#edgeBar [data-x="start"]'));
    await step('nudge', () => click('#edgeBar [data-n="1"]'));
    await step('arrow', () => key('ArrowRight'));
    await step('edge time', () => setv('#eT', '1:20'));
    await step('confirm', () => key('Enter'));
    await step('split', async () => { await p.evaluate(() => document.querySelector('#vid').pause()); await at(mid(D.length - 1)); await key('s'); });
    await step('split near', async () => { const s = (await state()).blocks.at(-1).s; await at(s + 0.4); await key('s'); });
    await step('part', () => key('b'));
    await step('part name', () => p.evaluate(() => { const e = [...document.querySelectorAll('#rows input.pn')].at(-1); if (e) { e.value = '下半場'; e.dispatchEvent(new Event('change', { bubbles: true })); } }));
    await step('move edge with part', async () => { const s = (await state()).blocks.at(-1).s; await setv('#eT', String(s + 3)); });
    await step('drag edge', async () => {
      await p.evaluate(() => { window.__drag = null; });
      const c = await (await p.$('#tl, canvas')).boundingBox(), s = (await state()).blocks.at(-1).s, v = await p.evaluate(() => __S.view), x = c.x + ((s - v.t0) / v.span) * c.width;
      for (let y = c.y + 40; y < c.y + c.height; y += 12) { await p.mouse.move(x, y); if (await p.evaluate(() => __S.hoverEdge > 0)) { await p.mouse.down(); await p.mouse.move(x + 20, y, { steps: 4 }); await p.mouse.up(); break; } }
    });
    await step('remove part', () => p.evaluate(() => document.querySelector('#rows [data-rmp]')?.click()));
    await step('merge back', () => key('q'));
    await step('merge fwd', () => key('e'));
    await step('undo all', async () => { for (let i = 0; i < 30; i++) await click('#edgeBar [data-x="undo"]').catch(() => {}); });
    await step('redo all', async () => { for (let i = 0; i < 30; i++) await click('#edgeBar [data-x="redo"]').catch(() => {}); });
    await step('undo to start', async () => { for (let i = 0; i < 30; i++) await click('#edgeBar [data-x="undo"]').catch(() => {}); });
    await step('text on a talk block', async () => {
      await click('#rows tr.b[data-i="1"]'); await click('#sel [data-type="talk"]');
      await p.evaluate(() => { const b = __S.blocks[1], m = (b.s + b.e) / 2; L = [{ s: b.s, e: m, t: '大家晚安。' }, { s: m, e: b.e, t: '謝謝大家今天來到這裡，我們下一首歌。', flag: 1 }]; if (__S.text) __S.text = { ranges: [{ s: b.s, e: b.e, lang: 'zh' }], lines: L }; else b.text = { s: b.s, e: b.e, lang: 'zh', lines: L }; __T.renderAll(); });
    });
    await step('edit a line', () => p.evaluate(() => { const x = document.querySelectorAll('#sel .lx')[1]; x.textContent = '謝謝大家，下一首。'; x.dispatchEvent(new FocusEvent('focusout', { bubbles: true })); }));
    T.at(-1).srt = await p.evaluate(() => __T.srtText(0, Infinity) + __T.txtText(0, Infinity));
    await step('split text block', async () => { const B = (await state()).blocks[1]; await at((B.s + B.e) / 2 + 1); await key('s'); });
    await step('merge text blocks', () => key('q'));
    await step('set list', async () => { await setv('#slText', '甲\n乙\n丙', 'input'); await click('#slApply'); });
    await step('song count', () => click('#slSplit'));
    await step('reseg asks', () => setv('#cSongs', '').then(() => click('#bReseg')));
    await step('reseg', () => click('#bReseg'));
    await step('parts', () => setv('#cMin', '1').then(() => setv('#cMax', '2')).then(() => click('#bParts')));
    await step('tune', async () => { await click('#rows tr.b[data-i="0"]'); await setv('#rows input.nm[data-i="0"]', '保留'); await setv('#prmRows input[data-k]', '0.2').catch(() => {}); await wait(900); });
    await step('score', async () => { await setv('#gtText', D.map((x, i) => `${Math.floor(x.s / 60)}:${String(Math.round(x.s % 60)).padStart(2, '0')} ${{ song: '歌', talk: '講話', crowd: '觀眾', quiet: '安靜' }[x.type]}`).join('\n'), 'input'); await click('#gtScore'); });
    T.at(-1).score = await p.evaluate(() => document.querySelector('#scoreOut').textContent.replace(/\s+/g, ' '));
    await step('auto tune', async () => { await click('#tuAuto'); await p.waitForFunction(() => !document.querySelector('#tuAuto').disabled, { timeout: 120000 }); await p.evaluate(() => document.querySelector('#tuApply')?.click()); await wait(500); });
    T.at(-1).tune = await p.evaluate(() => document.querySelector('#tuOut').textContent);
    await step('reset', () => click('#tuReset').then(() => wait(700)));
    await setv('#cMode', mode); await setv('#cDev', 'wasm');
    await click('.tabs [data-tab="exp"]'); // the text is made while this tab is open
    for (const f of await p.evaluate(() => [...document.querySelectorAll('#xFmt option')].map(o => o.value))) {
      await setv('#xFmt', f); await wait(60);
      T.push({ step: 'export ' + f, text: (await p.evaluate(() => (document.querySelector('#xOut, #xText, [data-pane=exp] textarea, [data-pane=exp] pre')?.value || document.querySelector('[data-pane=exp] pre')?.textContent || ''))).replace(/"saved":\s*"[^"]*"/, '').replace(/"id":\s*\d+/g, '').replace(/uid="[^"]*"|UUID[^"]*/g, '') });
    }
    await click('.tabs [data-tab="list"]');
    await step('rerun (cached)', async () => { await click('#bRerun'); await wait(200); await idle(); }); T.at(-1).run = await run();
    await step('rename', () => setv('#rows input.nm[data-i="0"]', '存檔'));
    await p.reload(); await (await p.$('#pick')).uploadFile(audio);
    await p.waitForFunction(() => !document.querySelector('#resume').hidden, { timeout: 60000 });
    await step('resume', () => click('#bResume'));
    await step('edit after resume', () => setv('#rows input.nm[data-i="0"]', '又改'));
    await step('retune after resume', async () => { await click('#tuReset'); await wait(900); });
    await setv('#cMode', mode); await setv('#cDev', 'wasm'); await p.evaluate(() => { document.querySelector('#cFresh').checked = true; });
    await step('cancel', async () => { await click('#bRerun'); await wait(700); await click('#bCancel'); await p.waitForFunction(() => !__S.busy, { timeout: 60000 }); });
    T.at(-1).blocks = T.at(-1).parts = T.at(-1).rows = T.at(-1).edgeBar = T.at(-1).savedSame = 'timing'; T.at(-1).run = (await run()).status;
    await step('edit while analysing', async () => { await click('#bRerun'); await p.waitForFunction(() => __S.busy && __S.blocks.length > 0, { polling: 20, timeout: 60000 }); await click('#rows tr.b[data-i="0"]'); await click('#sel [data-type="quiet"]'); await wait(60); await click('#sel [data-type="crowd"]'); await idle(); });
    { const x = T.at(-1); x.first = x.blocks[0].type; x.blocks = x.parts = x.rows = x.edgeBar = x.undo = x.toast = x.sel = x.selOk = 'timing'; }
  }
  all[mode] = { trace: T, errs };
  await p.close();
}
fs.writeFileSync(outFile, JSON.stringify(all, null, 1));
for (const [m, x] of Object.entries(all)) console.log(m, x.trace.length, 'steps', 'errors', x.errs, x.trace.filter(t => t.savedSame === false).map(t => t.step + ' (not saved)'));
await b.close();
