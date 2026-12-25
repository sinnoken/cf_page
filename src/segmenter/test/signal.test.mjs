// From decoded sound to the curves: resampling, loudness and tone features, per-second curves. Each is compared with the
// plain textbook formula, and fed in pieces of every size: how the decoder happens to deliver the sound must not matter.
import test from 'node:test';
import assert from 'node:assert/strict';
import { app } from './load.mjs';
import { rng } from './formats.mjs';
const X = app(['S', 'Rs', 'Rs2', 'Feat', 'fft', 'RE', 'IM', 'buildCurvesP']);
const tone = (hz, rate, n) => Float32Array.from({ length: n }, (_, i) => Math.sin((2 * Math.PI * hz * i) / rate)),
  sweep = (rate, n, f0, f1) => Float32Array.from({ length: n }, (_, i) => Math.sin(2 * Math.PI * (f0 * (i / rate) + ((f1 - f0) * (i / rate) ** 2) / (2 * n / rate)))),
  // everything through a resampler, n samples at a time
  through = (make, x, n) => {
    const r = make(), out = [];
    for (let i = 0; i < x.length; i += n) out.push(r.push(x.subarray(i, i + n)));
    return Float32Array.from(out.flatMap(a => [...a]));
  },
  level = (y, skip = 300) => 10 * Math.log10(y.slice(skip, y.length - skip).reduce((s, v) => s + v * v, 0) / (y.length - 2 * skip) + 1e-30),
  // how far y is from want, in dB below want
  cleaner = (y, want, skip = 300) => level(want, skip) - level(Float32Array.from(y, (v, i) => v - want[i]), skip);
const PIECES = [1, 7, 1024, 100000];

test('to 16 kHz: each output sample is the average of the input around it, however the sound arrives', () => {
  for (const rate of [16000, 32000, 48000, 96000]) {
    const x = sweep(rate, rate / 2, 50, 7000),
      k = rate / 16000, w = 2 * Math.floor(k / 2) + 1,
      want = Float32Array.from({ length: Math.floor((x.length - w) / k) + 1 }, (_, i) => x.slice(i * k, i * k + w).reduce((s, v) => s + v, 0) / w),
      whole = through(() => new X.Rs(rate), x, x.length);
    assert.equal(whole.length, want.length, `${rate} Hz`);
    assert.ok(cleaner(whole, want, 0) > 120, `${rate} Hz differs from the plain average`);
    for (const n of PIECES) assert.deepEqual(through(() => new X.Rs(rate), x, n), whole, `${rate} Hz in pieces of ${n}`);
  }
});
test('to 16 kHz from 44.1 kHz: two seconds stay two seconds and a 440 Hz tone stays one', () => {
  const y = through(() => new X.Rs(44100), tone(440, 44100, 88200), 1024),
    want = tone(440, 16000, y.length);
  assert.ok(Math.abs(y.length - 32000) <= 2, `${y.length} samples`);
  assert.ok(cleaner(y, want) > 25, `only ${cleaner(y, want).toFixed(0)} dB cleaner than its error`);
});
test('to 32 kHz for the full analysis: tones keep their pitch and level, what cannot be kept is removed, pieces do not matter', () => {
  for (const rate of [44100, 48000]) {
    const mk = () => new X.Rs2(rate, 32000);
    for (const hz of [100, 1000, 5000, 11000]) {
      const y = through(mk, tone(hz, rate, rate / 4), 4096);
      assert.ok(Math.abs(y.length - 8000) <= 16, `${rate} Hz: a quarter of a second became ${y.length} samples`);
      assert.ok(cleaner(y, tone(hz, 32000, y.length)) > 40, `${rate} Hz: ${hz} Hz tone, ${cleaner(y, tone(hz, 32000, y.length)).toFixed(0)} dB`);
    }
    assert.ok(level(through(mk, tone(20000, rate, rate / 4), 4096)) < -50, `${rate} Hz: a 20 kHz tone came through as something else`);
    const x = sweep(rate, rate / 10, 50, 14000), whole = through(mk, x, x.length);
    for (const n of PIECES) assert.deepEqual(through(mk, x, n), whole, `${rate} Hz in pieces of ${n}`);
  }
});
test('the spectrum equals the plain Fourier sum', () => {
  const r = rng(3), N = 4096,
    x = Float64Array.from({ length: N }, (_, i) => Math.sin(i * 0.3) + 0.5 * Math.cos(i * 1.1 + 1) + r() - 0.5);
  X.RE.set(x);
  X.IM.fill(0);
  X.fft();
  for (const k of [0, 1, 2, 37, 511, 1024, 2047, 2048, 3000, 4095]) {
    let re = 0, im = 0;
    for (let n = 0; n < N; n++) (re += x[n] * Math.cos((2 * Math.PI * k * n) / N)), (im -= x[n] * Math.sin((2 * Math.PI * k * n) / N));
    assert.ok(Math.abs(re - X.RE[k]) < 1e-8 && Math.abs(im - X.IM[k]) < 1e-8, `bin ${k}`);
  }
});
const feat = (x, n = x.length) => {
  const f = new X.Feat();
  for (let i = 0; i < x.length; i += n) f.push(x.subarray(i, i + n));
  return f;
};
test('features: loudness ten times a second, a tone is tonal and in its key, noise is not, silence is nothing', () => {
  const r = rng(4),
    a440 = feat(Float32Array.from(tone(440, 16000, 32000), v => 0.5 * v)),
    noise = feat(Float32Array.from({ length: 16000 }, () => r() - 0.5)),
    still = feat(new Float32Array(16000));
  assert.equal(a440.rms.length, 20);
  for (const v of a440.rms) assert.ok(Math.abs(v - 0.5 / Math.SQRT2) < 0.005, `level ${v}`);
  assert.equal(a440.flat.length, 4);
  assert.ok(a440.flat.every(v => v < 0.01) && noise.flat.every(v => v > 0.4), `tone ${a440.flat}, noise ${noise.flat}`);
  const chroma = a440.chr.slice(0, 12);
  assert.equal(chroma.indexOf(Math.max(...chroma)), 9, 'A is the tenth note counted from C');
  assert.ok(Math.abs(chroma.reduce((s, v) => s + v * v, 0) - 1) < 1e-9);
  assert.deepEqual([still.rms[0], still.flat[0], Math.max(...still.chr)], [0, 1, 0]);
});
test('features do not depend on how the sound arrives; what does not fill half a second waits for more', () => {
  const r = rng(5),
    x = Float32Array.from({ length: 16000 * 3 + 1234 }, (_, i) => 0.3 * Math.sin(i * 0.17) + 0.1 * (r() - 0.5)),
    whole = feat(x);
  assert.deepEqual([whole.rms.length, whole.flat.length, whole.chr.length, whole.b.length], [30, 6, 72, 1234]);
  for (const n of [7, 1024, 100000]) assert.deepEqual(feat(x, n), whole, `pieces of ${n}`);
  assert.deepEqual(feat(x.subarray(0, 9000), 1), feat(x.subarray(0, 9000)), 'one sample at a time');
});
// a classified sample of the show at time t
const probe = (t, r, key = 0) => ({ t, s: t - 0.5, sp: r(), si: r(), mu: r(), cr: r(), db: -60 * r(), flat: r(), chroma: Float32Array.from({ length: 12 }, (_, i) => (i === key ? 1 : 0) + 0.01 * r()) });
test('curves: one value per second, on the straight line between the two samples around it', () => {
  const r = rng(6), dur = 600.4, P = [];
  for (let t = 3; t < dur - 4; t += 0.3 + 5 * r()) P.push(probe(t, r));
  X.S.novScale = 1;
  X.S.FM = null;
  const c = X.buildCurvesP([...P].sort(() => r() - 0.5), dur); // the order they were measured in does not matter
  assert.equal(c.n, 601);
  for (const f of ['sp', 'si', 'mu', 'cr', 'db'])
    for (let s = 0; s < c.n; s++) {
      const t = s + 0.5, k = P.findLastIndex(p => p.t <= t), a = P[Math.max(0, k)], b = P[Math.min(P.length - 1, k + 1)],
        want = k < 0 || a === b ? a[f] : a[f] + ((b[f] - a[f]) * (t - a.t)) / (b.t - a.t);
      assert.ok(Math.abs(c[f][s] - want) < 1e-5, `${f} at ${s} s: ${c[f][s]}, expected ${want}`);
    }
  assert.ok(c.ton.every(v => v >= 0 && v <= 1));
});
test('curves: a change of key shows as a peak where it happens and nowhere else', () => {
  const r = rng(7), P = [];
  for (let t = 1; t < 600; t += 2) P.push(probe(t, r, t < 300 ? 0 : 5));
  X.S.novScale = 1;
  X.S.FM = null;
  const c = X.buildCurvesP(P, 600),
    top = c.nov.indexOf(Math.max(...c.nov));
  assert.ok(Math.abs(top - 300) <= 2 && c.nov[top] > 0.9, `peak of ${c.nov[top]} at ${top} s`);
  assert.ok(Math.max(...c.nov.slice(0, 260), ...c.nov.slice(340)) < 0.01);
});
test('curves from very little: one sample, a show shorter than a second', () => {
  const r = rng(8), p = probe(0.5, r);
  assert.deepEqual([...X.buildCurvesP([p], 10).sp], Array(10).fill(Math.fround(p.sp)));
  assert.equal(X.buildCurvesP([p, probe(0.9, r)], 0.4).n, 1);
});
