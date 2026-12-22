// The decision layer on two recorded shows (curves saved from real analyses; no model runs here).
import test from 'node:test';
import assert from 'node:assert/strict';
import { app, gz } from './load.mjs';
const X = app(['S', 'decide', 'score', 'parseGT']);
const C = { songs: 0, tsp: 0.35, pmin: 20, pmax: 30 },
  F = a => Float32Array.from(a, v => (v == null ? NaN : v));
function run(fx, cfg = {}) {
  X.S.dur = fx.dur;
  X.S.env = F(fx.env);
  X.S.novScale = fx.novScale;
  const c = { n: fx.cur.n };
  for (const [k, v] of Object.entries(fx.cur)) if (k !== 'n') c[k] = F(v);
  return X.decide(c, { ...C, ...cfg });
}
const one = gz('vendor/selftest-fixture.json.gz'),
  two = gz('test/fixtures/show2.json.gz');

for (const mode of ['quick', 'full'])
  test(`show 1, ${mode}: score against the published set list`, () => {
    const r = X.score(run(one[mode]), X.parseGT(one.gt)),
      t = +(r.total * 100).toFixed(1);
    assert.ok(t >= one.expect[mode] - 0.05, `score ${t}, expected ${one.expect[mode]}`);
  });
for (const mode of ['quick', 'full'])
  test(`show 2, ${mode}: same blocks as 2026-12-16a`, () => {
    const got = Array.from(run(two[mode]), b => [b.type, b.s, b.e]),
      want = two[mode].blocks; // within 1 s: the saved curves are rounded
    assert.deepEqual(got.map(b => b[0]).join(' '), want.map(b => b[0]).join(' '));
    got.forEach((b, i) => assert.ok(Math.abs(b[1] - want[i][1]) <= 1.01, `block ${i} starts at ${b[1]}, expected ${want[i][1]}`));
  });
test('blocks cover the whole show in order, without gaps or overlaps', () => {
  for (const fx of [one.quick, one.full, two.quick, two.full]) {
    const B = run(fx);
    assert.ok(B[0].s <= 0.01 && Math.abs(B.at(-1).e - fx.dur) < 1.1);
    for (let i = 1; i < B.length; i++) assert.ok(Math.abs(B[i].s - B[i - 1].e) < 0.01 && B[i].e > B[i].s, `block ${i}`);
  }
});
test('set list: markdown links, commas in titles, SE lines are optional', () => {
  X.S.dur = 1000;
  const g = X.parseGT('[00:00:00](https://x.y/?a=1) SE\n0:01:30 Alpha, live / B\n12:00 Gamma\nnot a line');
  assert.deepEqual(Array.from(g, b => [b.s, b.type, !!b.opt]), [[0, 'song', true], [90, 'song', false], [720, 'song', false]]);
  assert.equal(g[1].name, 'Alpha, live / B');
  assert.equal(g[2].e, 1000);
});
test('set list: a title that starts with a type word keeps it; labels still work', () => {
  X.S.dur = 1000;
  const types = t => Array.from(X.parseGT(t), b => [b.type, b.name]);
  assert.deepEqual(types('0:10 Talk to me\n1:00 Song for you\n2:00 Quiet Night'), [['song', 'Talk to me'], ['song', 'Song for you'], ['song', 'Quiet Night']]);
  assert.deepEqual(types('0:00 歌 甲\n1:00 MC 打招呼\n2:00 song\n3:00 talk\n4:00 Song\n5:00 講話'), [['song', '甲'], ['talk', '打招呼'], ['song', ''], ['talk', ''], ['song', ''], ['talk', '']]);
});
