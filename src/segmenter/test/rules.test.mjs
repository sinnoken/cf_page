// The decision layer on anything it may be given: made-up shows, silence, noise, missing values, a few seconds of sound,
// and every setting at both ends of its slider. Whatever comes in, the blocks must be a show: from 0:00 to the end, in order,
// without holes, and the same every time.
import test from 'node:test';
import assert from 'node:assert/strict';
import { app } from './load.mjs';
import { rng } from './formats.mjs';
const X = app(['S', 'decide', 'segment', 'splitB', 'planParts', 'partPlan', 'regionTable', 'applyFix', 'carry', 'FIX0', 'PRM_DEF', 'PRM0', 'setPRM: v => (PRM = v)']),
  plain = v => JSON.parse(JSON.stringify(v)),
  TYPES = ['song', 'talk', 'crowd', 'quiet'];

/* ----- inputs ----- */
const fill = (n, f) => Float32Array.from({ length: n }, (_, i) => f(i));
// one value per second, like the analysis makes them
function curves(kind, n, r) {
  const all = f => ({ n, sp: fill(n, f), si: fill(n, f), mu: fill(n, f), cr: fill(n, f), db: fill(n, i => -60 * f(i)), nov: fill(n, f) });
  if (kind === 'silence') return { ...all(() => 0), db: fill(n, () => -100) };
  if (kind === 'one long song') return { n, sp: fill(n, () => 0.02), si: fill(n, () => 0.6), mu: fill(n, () => 0.9), cr: fill(n, () => 0.05), db: fill(n, () => -18), nov: fill(n, () => 0.1) };
  if (kind === 'the same value everywhere') return all(() => 0.5);
  if (kind === 'noise') return all(() => r());
  if (kind === 'missing values') return all(() => (r() < 0.3 ? NaN : r()));
  if (kind === 'nothing but missing values') return all(() => NaN);
  // a show: songs, talk, applause and pauses of plausible lengths, with a change of key now and then
  const c = all(() => 0);
  for (let t = 0; t < n;) {
    const type = r.pick(['song', 'song', 'song', 'talk', 'crowd', 'quiet']),
      len = type === 'song' ? r.int(5, 700) : r.int(1, 120);
    for (let i = t; i < Math.min(n, t + len); i++) {
      const j = () => 0.1 * r();
      c.sp[i] = type === 'talk' ? 0.8 + j() : j();
      c.si[i] = type === 'song' ? 0.5 + j() : j();
      c.mu[i] = type === 'song' ? 0.8 + j() : j();
      c.cr[i] = type === 'crowd' ? 0.8 : j();
      c.db[i] = type === 'quiet' ? -80 : type === 'song' ? -20 + 5 * r() : -28;
      c.nov[i] = r() < 0.02 ? r() : 0.05 * r();
    }
    t += len;
  }
  return c;
}
// ten loudness values per second: none, complete with quiet dips, or with holes (quick mode reads only parts of the file)
function loudness(kind, n, r) {
  if (kind === 'none') return null;
  const E = fill(n * 10, () => (kind === 'holes' && r() < 0.5 ? NaN : -20 - 10 * r()));
  if (kind === 'dips') for (let t = 50; t < n; t += r.int(20, 400)) E.fill(-70, t * 10, t * 10 + 40);
  return E;
}
const KINDS = ['a show', 'silence', 'one long song', 'the same value everywhere', 'noise', 'missing values', 'nothing but missing values'];
const shape = B => JSON.stringify(B.map(b => [b.type, b.s, b.e, b.conf]));
function isShow(B, dur, where) {
  assert.ok(B.length > 0, `${where}: no blocks`);
  assert.equal(B[0].s, 0, `${where}: starts at ${B[0].s}`);
  assert.equal(B.at(-1).e, dur, `${where}: ends at ${B.at(-1).e}, the show at ${dur}`);
  B.forEach((b, i) => {
    assert.ok(TYPES.includes(b.type) && b.e > b.s, `${where}: block ${i} is ${JSON.stringify(b)}`);
    if (i) assert.equal(b.s, B[i - 1].e, `${where}: block ${i} starts at ${b.s}, the one before ends at ${B[i - 1].e}`);
  });
  assert.equal(new Set(B.map(b => b.id)).size, B.length, `${where}: two blocks share an id`);
}
function decide(c, dur, env, songs = 0) {
  let id = 1;
  return X.decide(c, { songs }, { env, dur, nextId: () => id++ });
}
const ENDS = [['every setting as delivered', { ...X.PRM0 }], ...X.PRM_DEF.flatMap(d => [[`${d[0]} at its lowest (${d[3]})`, { ...X.PRM0, [d[0]]: d[3] }], [`${d[0]} at its highest (${d[4]})`, { ...X.PRM0, [d[0]]: d[4] }]]),
  ['every setting at its lowest', Object.fromEntries(X.PRM_DEF.map(d => [d[0], d[3]]))], ['every setting at its highest', Object.fromEntries(X.PRM_DEF.map(d => [d[0], d[4]]))]];

test('any curves give a whole show: from 0:00 to the end, in order, no holes, the same every time', () => {
  X.setPRM({ ...X.PRM0 });
  let seed = 0;
  for (const kind of KINDS)
    for (const n of kind === 'a show' || kind === 'noise' ? [1, 2, 5, 30, 61, 200, 1800] : [1, 5, 61, 400])
      for (const env of n < 1800 ? ['none', 'dips'] : ['dips', 'holes'])
        for (const songs of n >= 1800 ? [0, 40] : [0, 3]) {
          const r = rng(++seed),
            dur = n - (seed % 2 ? 0 : 0.37), // the last second of a file is rarely whole
            c = curves(kind, n, r),
            E = loudness(env, n, r),
            where = `${kind}, ${n} s, loudness: ${env}, songs asked: ${songs} (seed ${seed})`,
            B = decide(c, dur, E, songs);
          isShow(B, dur, where);
          assert.equal(shape(decide(c, dur, E, songs)), shape(B), `${where}: a second run decided differently`);
        }
});
test('every setting at either end of its slider still gives a whole show', () => {
  let seed = 1000;
  try {
    for (const [name, P] of ENDS) {
      X.setPRM(P);
      for (const [kind, n, env] of [['a show', 500, 'dips'], ['noise', 150, 'holes'], ['a show', 12, 'none']]) {
        const r = rng(++seed),
          c = curves(kind, n, r),
          E = loudness(env, n, r);
        for (const songs of n >= 500 ? [0, 7] : [0]) isShow(decide(c, n, E, songs), n, `${name}; ${kind}, ${n} s, loudness: ${env}, songs asked: ${songs} (seed ${seed})`);
      }
    }
  } finally {
    X.setPRM({ ...X.PRM0 });
  }
});
test('song changes found from the loudness never leave a song under half a minute', () => {
  X.setPRM({ ...X.PRM0 });
  for (let seed = 1; seed <= 5; seed++) {
    const r = rng(seed), n = 2400,
      c = curves('one long song', n, r),
      E = fill(n * 10, () => -20 - 3 * r());
    for (let t = 40; t < n - 40; t += r.int(8, 200)) E.fill(-75, t * 10, t * 10 + 35); // quiet for 3.5 s, some only seconds apart
    const B = decide(c, n, E);
    isShow(B, n, `seed ${seed}`);
    assert.ok(B.length > 3, `seed ${seed}: the dips were not used`);
    for (const b of B) assert.ok(b.type !== 'song' || b.e - b.s >= 30, `seed ${seed}: a song of ${b.e - b.s} s at ${b.s}`);
  }
});
/* ----- parts ----- */
test('parts: every start is a cut of the show, in order; none for a show that fits in one', () => {
  X.setPRM({ ...X.PRM0 });
  for (let seed = 1; seed <= 12; seed++) {
    const r = rng(seed), n = r.pick([600, 3000, 9000]),
      B = decide(curves('a show', n, r), n, null);
    for (const [pmin, pmax] of [[20, 30], [10, 12], [40, 90], [30, 30]]) {
      const P = plain(X.planParts(B, { pmin, pmax }, n)),
        where = `seed ${seed}, ${n} s, parts of ${pmin}–${pmax} min: ${P}`,
        cuts = new Set(B.slice(1).map(b => b.s));
      assert.deepEqual(P, [...new Set(P)].sort((a, b) => a - b), where);
      assert.ok(P.every(t => cuts.has(t)), `${where}: not all on a cut`);
      if (n <= Math.max(pmax, pmin + 1) * 60) assert.deepEqual(P, [], `${where}: a show that fits in one part needs none`);
      assert.deepEqual(plain(X.planParts(B, { pmin, pmax }, n)), P, `${where}: a second run planned differently`);
    }
  }
});
// type and minutes, one block after the other
const show = (...L) => { let t = 0; return L.map(([type, m], i) => ({ id: i + 1, type, s: t, e: (t += m * 60), name: '', conf: 1 })); },
  plan = (B, o = {}) => plain(X.partPlan(B, { pmin: 20, pmax: 30, ...o }, B.at(-1)?.e ?? 0)),
  songs = n => Array.from({ length: n }, () => ['song', 4.5]);
test('parts: the longest break is taken even when a part gets longer than wished; a run of songs stays together', () => {
  const B = show(...songs(4), ['talk', 1.2], ...songs(4), ['talk', 5], ...songs(3), ['quiet', 0.2], ...songs(2), ['talk', 1.3], ...songs(1)),
    P = plan(B);
  assert.ok(P.some(p => p.t === B[10].s && p.clear), JSON.stringify(P)); // the song after the 5-minute talk; the talk stays with the part before
  assert.ok(P.every(p => p.clear || B.find(b => b.s === p.t) && !/沒有空檔/.test(p.why)), JSON.stringify(P));
  assert.match(P.find(p => p.clear).why, /講話 5:00/);
});
test('parts: with entrance music the part starts there; ordinary talks are never called clear, with or without a jingle', () => {
  const B = show(...songs(5), ['talk', 2], ['song', 1], ['quiet', 0.2], ...songs(5), ['talk', 1], ...songs(3), ['talk', 1], ...songs(3)), P = plan(B);
  assert.equal(P[0].t, B[6].s); assert.equal(P[0].clear, true); assert.match(P[0].why, /進場音樂/);
  const even = plan(show(...[1, 2, 3, 4, 5, 6].flatMap(i => [...songs(3), ['talk', 4], ...(i === 3 ? [['song', 1], ['quiet', 0.1]] : [])]), ...songs(3)));
  assert.ok(even.length && even.every(p => !p.clear), JSON.stringify(even));
});
test('parts: a number of groups from the user, also in a short show; one group is none; more than there are places gives what there is', () => {
  const B = show(...songs(4), ['talk', 1], ...songs(1));
  assert.deepEqual(plan(B), []); assert.equal(plan(B, { parts: 2 }).length, 1); assert.deepEqual(plan(B, { parts: 1 }), []); assert.equal(plan(B, { parts: 99 }).length, 4);
  const L = show(...songs(20)); for (const k of [2, 3, 5]) assert.equal(plan(L, { parts: k }).length, k - 1);
  assert.deepEqual(plan([], { parts: 3 }), []); assert.deepEqual(plan(show(['talk', 90])), []);
});
test('parts: a show of even songs is cut into parts of about the wished length', () => {
  const B = Array.from({ length: 40 }, (_, i) => ({ id: i + 1, type: 'song', s: i * 240, e: (i + 1) * 240, name: '', conf: 0.5 })),
    P = plain(X.planParts(B, { pmin: 20, pmax: 30 }, 9600)),
    L = [0, ...P, 9600].slice(1).map((t, i) => t - [0, ...P][i]);
  assert.ok(P.length >= 4 && L.every(x => x >= 1200 && x <= 1980), `parts of ${L} s`);
  assert.deepEqual(plain(X.planParts(B, { pmin: 20, pmax: 30 }, 1700)), []);
});

/* ----- edits made while the analysis runs, and names kept across a new analysis ----- */
function blocks(r, dur, id = 1) {
  const B = [];
  for (let t = 0; t < dur;) {
    let e = Math.round((t + r.int(10, 4000) / 10) * 10) / 10;
    if (dur - e < 1) e = dur;
    B.push({ id: id++, type: r.pick(TYPES), s: t, e, name: r() < 0.4 ? 'name ' + id : '', conf: 0.5, ...(r() < 0.3 ? { rev: true } : {}), ...(r() < 0.3 ? { lyric: 'la ' + id, lyricAt: id } : {}) });
    t = e;
  }
  return B;
}
test('edits made during the analysis are put onto newer blocks without tearing the show', () => {
  const r = rng(11);
  for (let i = 0; i < 1000; i++) {
    const dur = r.int(30, 3000),
      B = blocks(r, dur),
      at = () => (r() < 0.5 ? Math.round(r() * dur * 10) / 10 : Math.round((r.pick(B).s + r.int(-50, 50) / 10) * 10) / 10),
      fix = { edges: Array.from({ length: r.int(0, 4) }, at), noEdges: Array.from({ length: r.int(0, 4) }, at), types: Array.from({ length: r.int(0, 3) }, () => ({ t: at(), type: r.pick(TYPES) })) };
    X.S.fix = fix;
    X.S.nid = 10000;
    const G = X.applyFix(plain(B)),
      where = `run ${i}: ${JSON.stringify({ blocks: B.map(b => [b.type, b.s, b.e]), fix })}`;
    isShow(G, dur, where);
    // a cut the user made is there, unless another edit sits within a few seconds or the cut is at the very edge of a block
    for (const t of fix.edges)
      if (![...fix.edges, ...fix.noEdges].some(o => o !== t && Math.abs(o - t) <= 8) && !B.some(b => Math.abs(b.s - t) <= 4.5 && b.e - b.s < 9) && t > 1 && t < dur - 1)
        assert.ok(G.some(b => Math.abs(b.s - t) <= 0.5), `${where}: the cut at ${t} is gone`);
    for (const { t, type } of fix.types)
      if (fix.types.filter(o => o.t === t).length === 1 && t >= 0 && t < dur && !fix.types.some(o => o.t !== t && G.find(b => o.t >= b.s && o.t < b.e) === G.find(b => t >= b.s && t < b.e)))
        assert.equal(G.find(b => t >= b.s && t < b.e).type, type, `${where}: the type set at ${t}`);
  }
  X.S.fix = null;
});
test('a new analysis: every old name and lyric goes to at most one new block, ids stay unique, nothing is invented', () => {
  const r = rng(12);
  for (let i = 0; i < 500; i++) {
    const dur = r.int(30, 3000),
      old = blocks(r, dur, 1), before = blocks(r, dur, 500), gen = blocks(r, dur, 1000).map(b => ({ id: b.id, type: b.type, s: b.s, e: b.e, name: '', conf: 0.5 }));
    X.carry(gen, old, before);
    assert.equal(new Set(gen.map(b => b.id)).size, gen.length, `run ${i}: two blocks share an id`);
    const from = new Map([...old, ...before].map(b => [b.id, b]));
    for (const g of gen) {
      const o = from.get(g.id);
      if (!o) { assert.deepEqual([g.name, g.lyric, g.rev], ['', undefined, undefined], `run ${i}`); continue; }
      assert.equal(o.type, g.type, `run ${i}: a ${o.type} gave its name to a ${g.type}`);
      assert.ok(Math.min(o.e, g.e) - Math.max(o.s, g.s) > 0, `run ${i}: taken from a block elsewhere in the show`);
      assert.deepEqual([g.name, g.lyric], [o.name, o.lyric], `run ${i}`);
      if (g.rev) assert.ok(o.rev && Math.abs(o.s - g.s) < 0.1, `run ${i}: a cut that moved is still marked as checked`);
    }
  }
});
test('the same blocks again keep everything: names, lyrics, check marks, ids', () => {
  const r = rng(13);
  for (let i = 0; i < 50; i++) {
    const old = blocks(r, 2000),
      gen = old.map(b => ({ id: b.id + 5000, type: b.type, s: b.s, e: b.e, name: '', conf: 0.5 }));
    X.carry(gen, old);
    assert.deepEqual(plain(gen.map(b => [b.id, b.name, b.lyric, !!b.rev])), plain(old.map(b => [b.id, b.name, b.lyric, !!b.rev])), `run ${i}`);
  }
});
