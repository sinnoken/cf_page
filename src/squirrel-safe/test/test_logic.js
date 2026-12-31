// node test_logic.js [games per mission]   Exercises every rule, then plays random games and writes win_shares.txt
const assert = require('assert'), fs = require('fs'), path = require('path');
const S = require('../../../apps/squirrel-safe/logic.js');
let n = 0; const test = (name, f) => { f(); n++; console.log('ok ', name); };
let seed = 20261225; const rnd = () => { seed = (seed + 0x6D2B79F5) | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const ALL = [1, 1, 1, 1], fixed = (cfg, secret) => { const g = S.create(cfg); g.secret = secret.slice(); return g; };
const drop = (g, sym, load = ALL.slice(0, g.dials)) => { const no = S.drop(g, sym, load); assert.equal(no, null, no && no.text); };
const play = (g, sym, load, said) => { drop(g, sym, load); return S.reveal(g, said); };
const untouched = (g, f, code) => { const before = JSON.stringify(g), r = f(); assert.equal(r && r.code, code); assert.ok(/[\u4e00-\u9fff]/.test(r.text)); assert.equal(JSON.stringify(g), before, 'a refusal must change nothing'); };
const refused = (g, sym, load, code) => untouched(g, () => S.drop(g, sym, load), code);

test('missions.js is the same as spec/missions.json', () => { const p = path.join(__dirname, '../spec/missions.json'); if (fs.existsSync(p)) assert.deepEqual(require('../../../apps/squirrel-safe/missions.js'), JSON.parse(fs.readFileSync(p, 'utf8'))); assert.equal(S.MISSIONS.length, 24); });
test('every rule is used, has known handling, and carries the right unit', () => { assert.deepEqual([...new Set(S.MISSIONS.map(m => m.rule))].sort(), Object.keys(S.RULES).sort()); assert.deepEqual(Object.keys(S.RULES).sort(), ['all', 'click', 'double', 'double2', 'memory', 'one', 'plain', 'predict', 'save', 'scout', 'two']); for (const m of S.MISSIONS) assert.equal(m.unit, { click: '點', save: '點' }[m.rule] || '次'); });
test('放滿 in the rule text and in the code agree', () => { for (const [k, r] of Object.entries(S.RULES)) assert.equal(r.text.includes('每次都放滿'), S.FULL.includes(k), k); });
test('secrets are fair (24,000 marbles, chi-square)', () => { const c = Array(6).fill(0); for (let i = 0; i < 6000; i++) S.create({ dials: 4 }).secret.forEach(s => c[s]++); const e = 4000, x = c.reduce((a, b) => a + (b - e) ** 2 / e, 0); assert.ok(x < 25, 'chi2 ' + x); });
test('the count is the loaded dials that are right, checked for every code and load', () => {
  for (const code of S.all(3)) for (let m = 1; m < 8; m++) { const load = [m & 1, m & 2, m & 4], g = fixed({ dials: 3 }, code), sym = [0, 1, 2]; let want = 0; for (let d = 0; d < 3; d++) if (load[d] && code[d] === sym[d]) want++; assert.equal(play(g, sym, load).hits, want); } });
test('plain: one try costs one; empty clover, wrong shapes and trying twice are refused', () => {
  const g = fixed({ dials: 4, pass: 3, star: 2 }, [0, 1, 2, 3]);
  refused(g, [0, 0, 0, 0], [0, 0, 0, 0], 'empty'); refused(g, [0, 0, 0], [1, 1, 1], 'shape'); refused(g, [0, 0, 0, 6], ALL, 'shape'); refused(g, [0, 0, 0, NaN], ALL, 'shape');
  untouched(g, () => S.reveal(g), 'nothing'); untouched(g, () => S.push(g), 'short'); untouched(g, () => S.dare(g), 'nothing');
  drop(g, [0, 0, 0, 0]); refused(g, [0, 0, 0, 0], ALL, 'pending'); untouched(g, () => S.push(g), 'pending'); assert.equal(S.reveal(g).hits, 1); assert.equal(g.cost, 1);
  play(g, [0, 1, 2, 3], [1, 1, 1, 0]); untouched(g, () => S.push(g), 'short');
  play(g, [0, 1, 2, 3]); refused(g, [0, 1, 2, 3], ALL, 'solved'); const r = S.push(g); assert.deepEqual(r, { open: true, cost: 3, pass: true, star: false, dared: 0, stars: 0 }); refused(g, [0, 0, 0, 0], ALL, 'over'); });
test('pass and star lines are inclusive', () => { for (const [cost, pass, star] of [[2, true, true], [3, true, false], [4, true, false], [5, false, false]]) { const g = fixed({ dials: 2, pass: 4, star: 2 }, [5, 5]); for (let i = 1; i < cost; i++) play(g, [0, 0]); play(g, [5, 5]); const r = S.push(g); assert.deepEqual([r.pass, r.star, r.cost, r.stars], [pass, star, cost, star ? 1 : 0]); } });
test('有把握時: opening without looking gives one more star, a push in vain costs one more and can be done once', () => {
  let g = fixed({ dials: 4, pass: 3, star: 1 }, [0, 1, 2, 3]); drop(g, [0, 1, 2, 4]); assert.deepEqual(S.dare(g), { open: false, extra: 1 }); assert.equal(g.cost, 1); assert.equal(g.tries.length, 0); untouched(g, () => S.dare(g), 'again');
  const t = S.reveal(g); assert.deepEqual([t.hits, t.cost, t.extra, g.cost], [3, 1, 1, 2]); drop(g, [0, 1, 2, 3]); assert.deepEqual(S.dare(g), { dared: true, open: true, cost: 3, pass: true, star: false, dared: 1, stars: 1 }); assert.equal(g.tries[1].dared, true); untouched(g, () => S.dare(g), 'over');
  g = fixed({ dials: 2, pass: 3, star: 1 }, [4, 4]); drop(g, [4, 4]); assert.equal(S.dare(g).stars, 2, 'star line and blind push both give a star');
  g = fixed({ dials: 4 }, [0, 1, 2, 3]); drop(g, [0, 1, 2, 3], [1, 1, 1, 0]); untouched(g, () => S.dare(g), 'few'); assert.equal(S.reveal(g).hits, 3);
  for (const [rule, extra] of [['save', 1], ['click', 4], ['two', 1], ['scout', 1], ['memory', 1], ['double', 1], ['double2', 1], ['all', 1], ['one', 1], ['predict', 1]]) { g = fixed({ dials: 4, rule }, [0, 0, 0, 0]); drop(g, [1, 1, 1, 1]); assert.equal(S.dare(g).extra, extra, rule); assert.equal(g.cost, extra); assert.equal(S.fine(g), extra); } });
test('predict: said first, full loads only, at most three free tries, the opening try always counts', () => {
  const g = fixed({ dials: 3, rule: 'predict' }, [1, 2, 3]); refused(g, [1, 0, 0], [1, 1, 0], 'full'); drop(g, [1, 0, 0]);
  for (const bad of [null, undefined, -1, 4, 1.5, '1']) untouched(g, () => S.reveal(g, bad), 'say');
  assert.equal(S.reveal(g, 1).cost, 0); assert.equal(play(g, [1, 0, 0], undefined, 2).cost, 1); assert.equal(play(g, [0, 0, 0], undefined, 0).cost, 0); assert.equal(play(g, [1, 2, 0], undefined, 2).cost, 0); assert.equal(g.free, 3); assert.equal(S.asks(g), false);
  const t = play(g, [1, 0, 0], undefined, 1); assert.deepEqual([t.cost, t.said], [1, null], 'no fourth free try, and nothing has to be said'); assert.equal(play(g, [1, 2, 3]).cost, 1); assert.equal(S.push(g).cost, 3);
  const h = fixed({ dials: 3, rule: 'predict' }, [1, 2, 3]); const o = play(h, [1, 2, 3], undefined, 3); assert.deepEqual([o.cost, o.free, h.free], [1, false, 0], 'saying three and being right still counts'); });
for (const [rule, k] of [['two', 2], ['one', 1], ['double2', 2]]) test(`${rule}: full loads; the first setting is free, then at most ${k} changed dial(s)`, () => {
  const g = fixed({ dials: 4, rule }, [5, 5, 5, 5]), s = [0, 1, 2, 3]; refused(g, s, [1, 1, 1, 0], 'full'); play(g, s);
  for (let c = 0; c <= 4; c++) { const t = s.map((v, d) => d < c ? (v + 1) % 6 : v); if (c > k) refused(g, t, ALL, 'limit'); else assert.equal(S.refuse(g, t, ALL), null); }
  play(g, s.map((v, d) => d < k ? 5 : v)); refused(g, s.map(v => (v + 2) % 6), ALL, 'limit'); assert.equal(S.refuse(g, s, ALL), null, 'compared with the last try, not the first'); });
test('all: full loads; every dial must change every time, the opening try too', () => { const g = fixed({ dials: 4, rule: 'all' }, [0, 1, 2, 3]); refused(g, [0, 1, 2, 4], [1, 1, 0, 0], 'full'); play(g, [0, 1, 2, 4]); refused(g, [0, 1, 2, 3], ALL, 'all'); refused(g, [1, 2, 3, 4], ALL, 'all'); play(g, [1, 2, 3, 5]); assert.equal(play(g, [0, 1, 2, 3]).hits, 4); assert.equal(S.push(g).cost, 3); assert.ok(S.refuse(fixed({ dials: 4, rule: 'all' }, [0, 0, 0, 0]), [0, 0, 0, 0], ALL) === null); });
test('click: full loads; points are the clockwise clicks plus four for every try, the first and the opening one too', () => { const g = fixed({ dials: 4, rule: 'click', pass: 26, star: 25 }, [0, 0, 0, 0]); refused(g, [1, 1, 1, 1], [1, 0, 0, 0], 'full'); assert.equal(play(g, [5, 5, 5, 5]).cost, 4, 'the first setting has no clicks'); assert.equal(play(g, [5, 5, 5, 5]).cost, 4, 'a try costs four even when nothing was turned'); assert.equal(play(g, [0, 5, 5, 4]).cost, 10, 'one forward, and one back is five forward'); assert.equal(play(g, [0, 0, 0, 0]).cost, 8); const r = S.push(g); assert.deepEqual([r.cost, r.pass, r.star], [26, true, false]); });
test('save: points are the balls plus one for every try, the opening one too', () => { const g = fixed({ dials: 4, rule: 'save', pass: 10, star: 9 }, [0, 0, 0, 0]); assert.equal(play(g, [1, 1, 1, 1], [1, 0, 0, 0]).cost, 2); assert.equal(play(g, [0, 1, 1, 1], [1, 1, 0, 0]).cost, 3); assert.equal(play(g, [0, 0, 0, 0]).cost, 5); const r = S.push(g); assert.deepEqual([r.cost, r.pass, r.star], [10, true, false]); });
test('scout: exactly two or all, a failed full try costs 2', () => { const g = fixed({ dials: 4, rule: 'scout' }, [0, 0, 0, 0]), sym = [0, 0, 1, 1]; for (let b = 1; b <= 4; b++) { const load = sym.map((_, d) => d < b); if (b === 2 || b === 4) assert.equal(S.refuse(g, sym, load), null); else refused(g, sym, load, 'scout'); }
  assert.equal(play(g, sym, [1, 1, 0, 0]).cost, 1); assert.equal(play(g, sym).cost, 2); drop(g, sym); S.dare(g); S.reveal(g); assert.equal(g.cost, 6, 'two for the failed opening and one for the push'); assert.equal(play(g, [0, 0, 0, 0]).cost, 1); assert.equal(S.push(g).cost, 7); });
test('memory: counts like plain (the page hides the log)', () => { const g = fixed({ dials: 4, rule: 'memory' }, [0, 1, 2, 3]); assert.equal(play(g, [0, 0, 0, 0]).cost, 1); });
for (const rule of ['double', 'double2']) test(`${rule}: two locks, a new secret between them, costs added up, a fresh start on each lock`, () => {
  const g = fixed({ dials: 4, rule, pass: 4, star: 3 }, [0, 0, 2, 3]); play(g, [0, 0, 0, 0]); drop(g, [0, 0, 2, 3]); assert.deepEqual(S.dare(g, () => .99), { dared: true, open: false, next: 2 });
  assert.deepEqual(g.secret, [5, 5, 5, 5]); assert.equal(S.current(g).length, 0); assert.equal(S.possible(g).length, 1296); untouched(g, () => S.push(g), 'short');
  play(g, [5, 5, 5, 5]); assert.deepEqual(S.push(g), { open: true, cost: 3, pass: true, star: true, dared: 1, stars: 2 }); if (rule === 'double') assert.equal(S.refuse(S.create({ dials: 4, rule }), [0, 0, 0, 0], [1, 0, 0, 0]), null, 'double does not ask for full loads'); });
test('possible codes and contradictions', () => { const g = fixed({ dials: 2 }, [3, 4]); assert.equal(S.possible(g).length, 36); play(g, [0, 0]); assert.equal(S.possible(g).length, 25); assert.equal(S.fits(g, [0, 1]), false); assert.equal(S.fits(g, [1, 1]), true); play(g, [3, 1], [1, 0]); assert.equal(S.possible(g).length, 5); });
test('giving up shows the code and ends the game', () => { const g = fixed({ dials: 2 }, [3, 4]); assert.deepEqual(S.giveUp(g), [3, 4]); refused(g, [3, 4], [1, 1], 'over'); assert.equal(S.push(g).code, 'over'); });

/* ---------- a careful player who only sees what a player sees ---------- */
const lg = Array.from({ length: 1300 }, (_, i) => i ? Math.log2(i) : 0), pick = a => a[Math.floor(rnd() * a.length)];
function spread(set, sym, load) { const h = [0, 0, 0, 0, 0]; for (const c of set) h[S.hitsOf(c, sym, load)]++; return h; }
const left = (h, n) => h.reduce((e, k) => e + k * lg[k], 0) / n;   // bits still unknown afterwards
const loads = d => Array.from({ length: 2 ** d - 1 }, (_, m) => Array.from({ length: d }, (_, i) => !!((m + 1) >> i & 1)));
const some = (set, k) => set.length > k ? Array.from({ length: k }, () => pick(set)) : set;
function moves(s, k) { const out = [s.slice()]; for (let a = 0; a < s.length; a++) for (let x = 0; x < 6; x++) { if (x === s[a]) continue; const m = s.slice(); m[a] = x; out.push(m); if (k > 1) for (let b = a + 1; b < s.length; b++) for (let y = 0; y < 6; y++) if (y !== s[b]) { const q = m.slice(); q[b] = y; out.push(q); } } return out; }
function choose(g, set) { // a guess that fits everything seen so far, as far as the rule lets the player make one
  const full = Array(g.dials).fill(true), prev = S.last(g), k = S.LIMIT[g.rule]; let sym = pick(set), load = full;
  const best = (list, worth) => { let low = 1e9; const few = some(set, 60); for (const m of list) { const e = worth(m, few) + rnd() * 1e-6; if (e < low) { low = e; sym = m; } } };
  if (k && prev) { const reach = set.filter(c => S.changed(g, c) <= k); if (reach.length) sym = pick(reach); // else walk towards the codes that are left
    else best(moves(prev.sym, k), (m, few) => left(spread(few, m, full), few.length) + .9 * Math.min(...few.map(c => c.filter((v, d) => v !== m[d]).length))); }
  else if (g.rule === 'all' && prev) { const reach = set.filter(c => !S.same(g, c).length); if (reach.length) sym = pick(reach); // else step aside so that the code can be set next time
    else best(some(S.all(g.dials).filter(c => !S.same(g, c).length), 200), (m, few) => left(spread(few, m, full), few.length) + .4 * Math.min(...few.map(c => c.filter((v, d) => v === m[d]).length))); }
  else if (g.rule === 'click' && prev) { const far = set.map(c => S.clicks(g, c)), low = Math.min(...far); sym = pick(set.filter((_, i) => far[i] === low)); } // the possible code that is nearest to turn to
  else if (S.SCOUT[g.rule] && set.length > 2 || g.rule === 'save' && set.length > 1) {
    let low = 1e9; for (const s of Array.from({ length: 12 }, () => pick(set))) for (const l of loads(g.dials)) { const b = S.count(l); if (S.SCOUT[g.rule] && b !== S.SCOUT[g.rule]) continue; const h = spread(set, s, l), gain = lg[set.length] - left(h, set.length) + (g.rule === 'save' && b === g.dials ? h[b] / set.length : 0), e = -gain / (g.rule === 'save' ? b + 1 : 1); if (e < low) { low = e; sym = s; load = l; } } }
  let said = null; if (S.asks(g)) { const h = spread(set, sym, load); said = h.indexOf(Math.max(...h)); }
  return { sym, load, said };
}
function game(m) {
  const g = S.create(m, rnd); let set = S.all(g.dials), sum = 0;
  for (let guard = 0; guard < 120; guard++) {
    if (guard % 3 === 0) { const s = Array.from({ length: g.dials }, () => Math.floor(rnd() * 6)), l = s.map(() => rnd() < .6), no = S.refuse(g, s, l), b = S.count(l), p = S.last(g), moved = p ? s.filter((v, d) => v !== p.sym[d]).length : 0; // a careless hand: the answer must match the rule text
      const r = m.rule, whole = b === g.dials, bad = !b || ['predict', 'two', 'one', 'all', 'click', 'double2'].includes(r) && !whole || (r === 'two' || r === 'double2') && moved > 2 || r === 'one' && moved > 1 || r === 'all' && !!p && moved < g.dials || r === 'scout' && !whole && b !== 2; assert.equal(!!no, bad); }
    const { sym, load, said } = choose(g, set), before = S.last(g), sure = set.length === 1 && set[0].join() === sym.join(), no = S.drop(g, sym, load); assert.equal(no, null, no && no.text);
    let r = null; if (sure && S.count(load) === g.dials) { r = S.dare(g, rnd); assert.ok(r.dared, 'the only code left must open'); } else S.reveal(g, said);
    const t = g.tries[g.tries.length - 1], won = t.hits === g.dials, b = S.count(load); let cost = 1; // the cost again, from the rule text
    if (m.rule === 'save') cost = b + 1; if (m.rule === 'click') cost = 4 + (before ? sym.reduce((a, s, d) => a + (s + 6 - before.sym[d]) % 6, 0) : 0); if (m.rule === 'scout' && b === 4 && !won) cost = 2; if (m.rule === 'predict' && said === t.hits && !won) cost = 0; assert.equal(t.cost, cost); sum += cost;
    set = set.filter(c => S.hitsOf(c, sym, load) === t.hits); assert.ok(set.length);
    if (!r && S.solved(g)) r = S.push(g, rnd);
    if (r) { if (r.open) { assert.equal(r.cost, sum); assert.equal(r.pass, sum <= m.pass); assert.equal(r.star, sum <= m.star); assert.ok(g.free <= 3); return r; } set = S.all(g.dials); } else assert.ok(set.some(c => c.join() === g.secret.join()), 'the secret is always still possible');
  } throw Error('never opened');
}
const games = +(process.argv[2] || 2000), lines = [`${games} games a mission. The player always makes a guess that still fits (when the rule allows one) and pushes the tail without looking only when one code is left.`, 'pass share under 80% or star share outside 20-50% is marked <<', 'night rule     dials unit  pass  star   mean  within pass  within star  opened unseen'];
for (const m of S.MISSIONS) { let p = 0, s = 0, c = 0, q = 0; for (let i = 0; i < games; i++) { const r = game(m); p += r.pass; s += r.star; c += r.cost; q += r.dared > 0; } const P = 100 * p / games, T = 100 * s / games;
  lines.push([String(m.n).padStart(5), m.rule.padEnd(8), String(m.dials).padStart(5), m.unit.padStart(3), String(m.pass).padStart(5), String(m.star).padStart(5), (c / games).toFixed(2).padStart(6), P.toFixed(1).padStart(11) + '%', T.toFixed(1).padStart(11) + '%', (100 * q / games).toFixed(0).padStart(13) + '%', P < 80 ? '<< pass' : '', T < 20 || T > 50 ? '<< star' : ''].join(' ').trimEnd()); }
// The old way round 凍住的轉盤: turn one dial one click per try and watch the count. It must not beat careful play.
function oneClick(m) { const g = S.create(m, rnd), sym = [0, 1, 2, 3], go = () => { assert.equal(S.drop(g, sym, ALL), null); return S.reveal(g).hits; }; let h = go();
  for (let d = 0; d < 4 && !S.solved(g); d++) { sym[d] = (sym[d] + 1) % 6; let x = go(); if (x < h) { sym[d] = (sym[d] + 5) % 6; h = go(); continue; } while (x === h) { sym[d] = (sym[d] + 1) % 6; x = go(); } h = x; } return S.push(g, rnd); }
lines.push('', '凍住的轉盤 played by turning one dial one click per try');
for (const m of S.MISSIONS.filter(m => m.rule === 'click')) { let p = 0, s = 0, c = 0, P = 0, C = 0; for (let i = 0; i < games; i++) { const r = oneClick(m), q = game(m); p += r.pass; s += r.star; c += r.cost; P += q.pass; C += q.cost; }
  lines.push([String(m.n).padStart(5), 'one click'.padEnd(23), (c / games).toFixed(2).padStart(6), (100 * p / games).toFixed(1).padStart(11) + '%', (100 * s / games).toFixed(1).padStart(11) + '%'].join(' ')); if (games >= 500) assert.ok(c > C && p < P, 'one click at a time must do worse than careful play'); }
fs.writeFileSync(path.join(__dirname, 'win_shares.txt'), lines.join('\n') + '\n'); console.log(lines.join('\n')); console.log(`${n} tests and ${games * 24} games passed`);
