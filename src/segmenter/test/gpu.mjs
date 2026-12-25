// The GPU refuses, breaks or goes away in the middle: the page must go on, say what happened, and work again at the next try.
// Runs on Chrome's software GPU, so it needs no graphics card (it is slow; the full model needs 16-bit floats, which that one lacks).
// Needs Chrome, ffmpeg and puppeteer-core (npm i --no-save puppeteer-core):
//   node test/gpu.mjs <recording> [filter]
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
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'seg-gpu-')),
  A = path.join(dir, 'a.m4a');
execFileSync('ffmpeg', ['-v', 'error', '-y', '-i', rec, '-t', '40', '-vn', '-c:a', 'aac', A]);
const srv = http.createServer((q, r) => {
  let p = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]));
  if (p.endsWith('/')) p += 'index.html';
  fs.readFile(p, (e, d) => (e ? r.writeHead(404) && r.end() : (r.writeHead(200, { 'content-type': p.endsWith('.html') ? 'text/html' : 'application/octet-stream' }), r.end(d))));
}).listen(0);
const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox', '--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--enable-features=Vulkan'], protocolTimeout: 240000 });
let bad = 0;
// before: runs in the page before its own code
async function check(name, before, body) {
  if (!name.includes(filter)) return;
  const p = await b.newPage(), errs = [];
  p.on('pageerror', e => errs.push(e.message));
  await p.evaluateOnNewDocument(() => {
    const ask = GPUAdapter.prototype.requestDevice;
    window.devices = [];
    GPUAdapter.prototype.requestDevice = async function (...a) { const d = await ask.apply(this, a); devices.push(d); return d; };
  });
  if (before) await p.evaluateOnNewDocument(before);
  const url = `http://localhost:${srv.address().port}/apps/segmenter/?hooks`;
  await p.goto(url);
  await p.evaluate(async () => { localStorage.clear(); for (const d of await indexedDB.databases()) indexedDB.deleteDatabase(d.name); }); // or the page offers the result of the check before
  await p.goto(url);
  const ev = (f, ...a) => p.evaluate(f, ...a),
    until = (f, t = 90000) => p.waitForFunction(f, { timeout: t, polling: 50 });
  await ev(() => {
    window.said = [];
    new MutationObserver(() => { const t = document.querySelector('#toast').firstChild?.textContent; if (t && said.at(-1) !== t) said.push(t); }).observe(document.querySelector('#toast'), { childList: true, subtree: true });
    for (const [id, v] of [['cMode', 'quick'], ['cDev', 'webgpu']]) { const e = document.querySelector('#' + id); e.value = v; e.dispatchEvent(new Event('change')); }
    document.querySelector('#cFresh').checked = true;
  });
  const H = {
    ev, until,
    open: async () => (await p.$('#pick')).uploadFile(A),
    again: () => ev(() => { said.length = 0; document.querySelector('#bRerun').click(); }),
    idle: async () => { await until(() => !__S.busy && __S.blocks.length); await new Promise(r => setTimeout(r, 200)); },
    last: () => ev(() => { const r = __T.perf().runs.at(-1); return { status: r.status, dev: r.model?.dev, said: [...said] }; })
  };
  try {
    await body(H);
    assert.deepEqual(errs, []);
    console.log('ok    ', name);
  } catch (e) {
    bad++;
    console.log('FAILED', name, '\n      ', e.message.split('\n').slice(0, 6).join('\n       '));
  }
  // the browser may ask whether to leave
  p.on('dialog', d => d.accept());
  await p.close({ runBeforeUnload: false });
}
await check('undisturbed: the analysis runs on the GPU', null, async H => {
  await H.open(); await H.idle();
  const r = await H.last();
  assert.equal(r.status, 'done'); assert.equal(r.dev, 'webgpu');
});
await check('a GPU that hands out no device: the CPU does it, and the user is told', () => { GPUAdapter.prototype.requestDevice = async () => { throw new DOMException('refused', 'OperationError'); }; }, async H => {
  await H.open(); await H.idle();
  const r = await H.last();
  assert.equal(r.status, 'done'); assert.equal(r.dev, 'wasm'); assert.match(r.said.join(), /改用 CPU/);
});
await check('the GPU is lost during the analysis: said plainly; the next analysis runs on the GPU again', null, async H => {
  await H.open();
  await H.until(() => __S.busy && /已抽樣/.test(document.querySelector('#progTxt').textContent));
  await H.ev(() => devices.at(-1).destroy());
  await H.until(() => !__S.busy);
  const r = await H.last();
  assert.match(r.status, /^failed/); assert.match(r.said.join(), /GPU 中斷了/); assert.doesNotMatch(r.said.join(), /OrtRun/);
  await H.again(); await H.until(() => __S.busy); await H.idle();
  const s = await H.last();
  assert.equal(s.status, 'done'); assert.equal(s.dev, 'webgpu');
});
await check('the model fails on the GPU, which is still there: the CPU goes on where it stopped', () => {
  // the third time results are read back from the GPU it fails, once
  const map = GPUBuffer.prototype.mapAsync; let n = 0;
  GPUBuffer.prototype.mapAsync = function (...a) { return ++n === 3 ? Promise.reject(new DOMException('no', 'OperationError')) : map.apply(this, a); };
}, async H => {
  await H.open(); await H.idle();
  const r = await H.last();
  assert.equal(r.status, 'done');
});
await b.close(); srv.close(); fs.rmSync(dir, { recursive: true });
console.log(bad ? bad + ' failed' : 'all passed');
process.exit(bad ? 1 : 0);
