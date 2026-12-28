// The time the page predicts, checked against real runs from the user's performance reports. Run: node --test src/segmenter/test/
import test from 'node:test';
import assert from 'node:assert/strict';
import { app } from './load.mjs';

const X = app(['estimate', 'PERF', 'UI']);
let dev = 'webgpu';
X.UI.cfg = () => ({ dev });
// Edge on an Intel processor's own graphics, 2026-12-28: 125.8 minutes, full mode, 136.5 s
const envi = { gpu: { ok: true, f16: true, name: 'intel gen-12lp' }, sr: 48000, ch: 2, MBperSec: 0.04, latMs: 0.6, seqMBps: 1608, decodeX: 347, disk: 'ssd' },
  run = { status: 'done', cache: 'none', envi, est: { full: 37.96, quick: 13.69 }, file: { durMin: 125.8, MB: 303 }, cfg: { dev: 'webgpu' }, models: { eat: { dev: 'webgpu' } }, full: { inferSec: { eatSpec: 47.9, eat: 72 }, windows: { eat: 1886 } }, totalSec: 136.5, probes: 3774 },
  full = (min = 125.8) => X.estimate(envi, min * 60, 303 * (min / 125.8)).full,
  past = (...r) => X.PERF.runs.splice(0, 99, ...r);
const near = (x, want, by = 0.25) => assert.ok(Math.abs(x / want - 1) < by, `${Math.round(x)} s, expected about ${want} s`);

test('before the first run: a guess for the kind of graphics', () => {
  past();
  X.PERF.env.gpu = { vendor: 'intel', arch: 'gen-12lp' };
  near(full(), 136.5);
  X.PERF.env.gpu = { vendor: 'nvidia', arch: 'lovelace' };
  assert.ok(full() < 60);
});
test('after a run: what was measured, counted once', () => {
  past(run);
  near(full(), 136.5, 0.05); // it said 406 s: the measured speed, times how far off the guess before it had been
  near(full(60), (136.5 * 60) / 125.8, 0.1);
  past(run, { ...run, totalSec: 200 }, { ...run, totalSec: 210 }); // something else slows this computer down: that is learnt too
  near(full(), 200, 0.08);
});
test('runs on the other device, cancelled runs and answers from the store say nothing', () => {
  past(run, { ...run, status: 'cancelled', totalSec: 9 }, { ...run, cache: 'hit', totalSec: 1 }, { ...run, cfg: { dev: 'wasm' }, totalSec: 4000 });
  near(full(), 136.5, 0.05);
  dev = 'wasm';
  past(run);
  assert.ok(full() > 160, 'the CPU keeps its own guess');
  dev = 'webgpu';
});
