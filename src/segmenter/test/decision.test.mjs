// The decision layer on two recorded shows (curves saved from real analyses; no model runs here).
import test from 'node:test';
import assert from 'node:assert/strict';
import { app, gz } from './load.mjs';
const X = app(['S', 'UI', 'decide', 'score', 'parseGT', 'songCount', 'shareCuts', 'resegment', 'rebuild', 'docLoad', 'coreCtx', 'partPlan', 'docEdit', 'docGenerated', 'opParts', 'hardNote', 'PRM0', 'setPRM: v => (PRM = v)']);
const C = { songs: 0, tsp: 0.35, pmin: 20, pmax: 30 },
  F = a => Float32Array.from(a, v => (v == null ? NaN : v));
function run(fx, cfg = {}) {
  X.S.dur = fx.dur;
  X.S.env = F(fx.env);
  X.S.novScale = fx.novScale;
  const c = { n: fx.cur.n };
  for (const [k, v] of Object.entries(fx.cur)) if (k !== 'n') c[k] = F(v);
  X.S.cur = c;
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
test('a song count from the user: exactly that many, none under 30 s, and as good as the automatic result', () => {
  for (const [nm, fx, lo, hi] of [['show 1 quick', one.quick, 1, 30], ['show 1 full', one.full, 1, 17], ['show 2 quick', two.quick, 20, 60], ['show 2 full', two.full, 16, 45]]) {
    const auto = run(fx),
      at = B => Array.from(B, b => [b.type, b.s, b.e]);
    assert.deepEqual(at(run(fx, { songs: X.songCount(auto) })), at(auto), `${nm}: asking for the number it finds by itself changes nothing`);
    for (let k = lo; k <= hi; k += k + 5 > hi && k < hi ? hi - k : 5) { // every fifth, and the last (all were tried once: 121 runs)
      const B = run(fx, { songs: k });
      assert.equal(X.songCount(B), k, nm);
      assert.ok(Math.min(...B.filter(b => b.type === 'song').map(b => b.e - b.s)) >= 30, `${nm}, ${k} songs: one is under 30 s`);
      assert.ok(B[0].s <= 0.01 && Math.abs(B.at(-1).e - fx.dur) < 1.1 && B.every((b, i) => !i || (Math.abs(b.s - B[i - 1].e) < 0.01 && b.e > b.s)), `${nm}, ${k} songs: gaps or overlaps`);
    }
    // more or fewer than the show allows: the nearest number, and never an error
    for (const k of [lo - 1, hi + 1, hi + 20, 99999]) {
      if (!k) continue;
      const S = run(fx, { songs: k }).filter(b => b.type === 'song');
      assert.ok(S.length > 0 && (k < lo || S.length >= hi), `${nm}: asked for ${k}, got ${S.length}`);
      assert.ok(Math.min(...S.map(b => b.e - b.s)) >= 30, `${nm}, ${k} songs asked: one is under 30 s`);
    }
    if (lo > 1) assert.equal(X.songCount(run(fx, { songs: lo - 1 })), lo, nm);
  }
  for (const [mode, least] of [['quick', 92], ['full', 100]]) {
    const gt = X.parseGT(((X.S.dur = one[mode].dur), one.gt)),
      t = X.score(run(one[mode], { songs: X.songCount(gt.filter(b => !b.opt)) }), gt).total * 100;
    assert.ok(t >= least - 0.05, `show 1 ${mode} with its real number of songs: ${t.toFixed(1)}, expected ${least}`);
  }
});
test('sharing out cuts: as many as asked, the most there can be, stretches without a choice', () => {
  const t = (...v) => v.map(v => ({ v, cuts: [] })),
    no = -Infinity,
    pick = (tabs, need) => Array.from(X.shareCuts(tabs, need));
  assert.deepEqual(pick([t(0, 3, 4), t(0, 2, 5)], 0), [0, 0]);
  assert.deepEqual(pick([t(0, 3, 4), t(0, 3, 5)], 2), [1, 1]);
  assert.deepEqual(pick([t(0, 3, 4), t(0, 2, 9)], 2), [0, 2]);
  assert.deepEqual(pick([t(0, 3, 4), t(0, 2, 5)], 50), [2, 2]);
  assert.deepEqual(pick([t(0, no, 4), t(0)], 1), [0, 0]); // one cut is impossible: none
  assert.deepEqual(pick([t(0, no, 4), t(-1e9)], 2), [2, 0]); // a stretch that is itself under 30 s stays
  assert.deepEqual(pick([], 3), []);
});
test('the user is told when the asked number of songs was not reached', () => {
  const said = [];
  let songs = 0;
  Object.assign(X.UI, { cfg: () => ({ ...C, songs }), edited: m => said.push(m), save() {}, update() {} });
  run(two.quick); // sets S.dur, S.env
  X.docLoad({ blocks: [{ id: 1, type: 'song', s: 0, e: two.quick.dur, name: '', conf: 1 }], parts: [], pn: {} });
  X.S.cur = { n: two.quick.cur.n };
  for (const [k, v] of Object.entries(two.quick.cur)) if (k !== 'n') X.S.cur[k] = F(v);
  songs = 25;
  X.resegment('已依 25 首重新切歌');
  songs = 3;
  X.resegment('已依 3 首重新切歌');
  assert.deepEqual(said, ['已依 25 首重新切歌', '切不出 3 首，已切成最接近的 8 首']);
});
// a share of certainty, shown as a percentage in the list and the CSV
test('with 「很小聲對換歌的加分」 above 1, a change at a quiet spot is still at most 100 % sure', () => {
  const n = 900,
    c = { n, sp: new Float32Array(n), si: new Float32Array(n).fill(0.6), mu: new Float32Array(n).fill(0.9), cr: new Float32Array(n), db: new Float32Array(n).fill(-18), nov: new Float32Array(n).fill(0.01) };
  c.db.fill(-45, 448, 452); // four quiet seconds in the middle of fifteen minutes of music
  X.setPRM({ ...X.PRM0, dipW: 1.5, gapMerge: 15 });
  let id = 1;
  const B = X.decide(c, { songs: 2 }, { env: null, dur: n, nextId: () => id++ });
  X.setPRM({ ...X.PRM0 });
  assert.equal(B.filter(b => b.type === 'song').length, 2, JSON.stringify(B));
  for (const b of B) assert.ok(b.conf >= 0 && b.conf <= 1, `confidence ${b.conf} at ${b.s}`);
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
/* the parts of the two shows. Show 1: the second group comes on at 34:53, straight after a song. Show 2: the groups change at
   24:39, 47:35, 1:07:56, 1:26:45 and 2:03:00 (they say goodbye); a part starts with the music after that */
test('parts of the two shows: the two longest breaks are clear in both modes, the rest are marked as guesses', () => {
  const of = (fx, o = {}) => { const B = run(fx); return Array.from(X.partPlan(B, { ...C, ...o }, fx.dur), p => (p.clear ? '*' : '') + Math.round(p.t)); };
  assert.deepEqual({ one: of(one.full), oneQ: of(one.quick), two: of(two.full), twoQ: of(two.quick), oneAs2: of(one.full, { parts: 2 }), twoAs6: of(two.full, { parts: 6 }) }, { one: ['2127'], oneQ: ['2130'], two: ['*1644', '2932', '4124', '*5418', '6587'], twoQ: ['*1646', '2613', '3832', '*5418', '6586'], oneAs2: ['2127'], twoAs6: ['*1644', '2611', '4124', '*5418', '6587'] });
});
/* the hard ones: the three stretches of entrance music in show 2, and nothing else in either show */
test('entrance music is pointed out in both modes, songs and plain talks are not; a name settles it', () => {
  const of = (fx, mode) => { X.S.mode = mode; X.S.blocks = []; const B = run(fx); return Array.from(B).map(b => [b, X.hardNote(b)]).filter(x => x[1]).map(([b, n]) => n.tag + Math.round(b.s)); };
  assert.deepEqual([of(one.full, 'F:eat'), of(one.quick, 'yam')], [[], []]);
  assert.deepEqual(of(two.full, 'F:eat'), ['SE？1644', 'SE？4124', 'SE？5418']);
  assert.deepEqual(of(two.quick, 'yam'), ['SE？1646', 'SE？5418']); // the third is one block with the song after it there
  const b = { type: 'song', s: 0, e: 60, name: '' }, c = v => new Float32Array(60).fill(v); X.S.mode = 'F:eat';
  const tag = (o, si, sp, mu) => { X.S.cur = { n: 60, si: c(si), sp: c(sp), mu: c(mu) }; return X.hardNote({ ...b, ...o })?.tag; };
  assert.deepEqual([tag({}, 0, 0.5, 0.7), tag({ type: 'talk' }, 0, 0.8, 0.5), tag({ type: 'talk' }, 0, 0.8, 0.1), tag({ name: 'SE' }, 0, 0, 0.8), tag({ e: 10 }, 0, 0, 0.8), tag({}, 0.1, 0.4, 0.8)], ['講話？', '有音樂', undefined, undefined, undefined, undefined]);
  X.S.mode = 'F:basic'; assert.equal(tag({}, 0, 0, 0.8), undefined); X.S.mode = 'F:eat'; // no model: no singing score
  X.S.cur = { n: 60, db: c(0) }; assert.equal(X.hardNote(b), null); // an old save without them
  X.S.cur = null; assert.equal(X.hardNote(b), null);
});
test('a group put on a cut that the rules would now make 11 s earlier: the cut stays, and no 11-second song appears', () => {
  X.S.mode = 'F:eat'; const B = run(two.full), C2 = { ...C }, i = B.findIndex(b => Math.abs(b.s - 3541) < 3);
  X.docLoad({ v: 2, blocks: JSON.parse(JSON.stringify(B)), parts: [], pn: {} }); const n = X.songCount(X.S.blocks);
  X.docEdit(() => X.opParts([X.S.blocks[i].s])); const at = X.S.parts[0];
  for (const off of [-11, -25, 11, 25]) { const G = run(two.full); G[i].s = G[i - 1].e = at + off; X.docEdit(() => X.docGenerated(G, { parts: () => [] })); assert.equal(X.songCount(X.S.blocks), n, 'off by ' + off); assert.ok(X.S.blocks.some(b => b.s === at)); }
});
