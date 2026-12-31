// Rules of 健忘松鼠的保險箱. No DOM in here: the page and the node tests use the same code.
// One try = drop(game, symbols, loaded), then reveal(game, said) to lift 小閘門, or dare(game) to push the tail without looking.
// When every used dial was loaded and right, push(game) opens the drawer.
const Safe = (() => {
  const data = typeof SAFE_DATA !== 'undefined' ? SAFE_DATA : require('./missions.js');
  const { symbols: SYMBOLS, caps: CAPS, rules: RULES, missions: MISSIONS } = data;
  const SIDES = SYMBOLS.length;
  const FULL = ['predict', 'two', 'one', 'all', 'click', 'double2'];   // 每次都放滿
  const LIMIT = { two: 2, double2: 2, one: 1 };                        // most dials that may change after the first try on a lock
  const SCOUT = { scout: 2 };                                          // balls in an ordinary try
  const FREE = 3;                                                      // 先猜後看: free tries in one game
  const TURN = 4;                                                      // 凍住的轉盤: points for every try, on top of one for every click
  const DARE = { save: 1, click: 4 };                                  // extra for pushing the tail in vain, in the unit of the night (1 otherwise)
  const count = load => load.filter(Boolean).length;
  const fail = (code, text) => ({ code, text });
  const names = list => list.map(d => d + 1).join('、') + ' 號';

  function shake(dials, rng) {            // each marble lands in one of six cups, all equally likely
    if (rng) return Array.from({ length: dials }, () => Math.floor(rng() * SIDES));
    const out = [], box = new Uint8Array(1), top = 256 - 256 % SIDES;
    while (out.length < dials) { globalThis.crypto.getRandomValues(box); if (box[0] < top) out.push(box[0] % SIDES); }
    return out;
  }

  function create({ dials, rule = 'plain', unit = '次', pass = null, star = null }, rng) {
    if (![2, 3, 4].includes(dials)) throw Error('dials');
    if (!RULES[rule]) throw Error('rule');
    return { dials, rule, unit, pass, star, secret: shake(dials, rng), locks: rule.startsWith('double') ? 2 : 1, lock: 1, tries: [], cost: 0, free: 0, dared: 0, pending: null, open: false, gaveUp: false };
  }

  const current = g => g.tries.filter(t => t.lock === g.lock);       // tries on the lock being worked on
  const last = g => { const t = current(g); return t[t.length - 1] || null; };
  const hitsOf = (secret, sym, load) => sym.reduce((n, s, d) => n + (load[d] && secret[d] === s ? 1 : 0), 0);
  const solved = g => { const t = last(g); return !!t && t.balls === g.dials && t.hits === g.dials; };
  const same = (g, sym) => { const t = last(g); return t ? sym.map((s, d) => s === t.sym[d] ? d : -1).filter(d => d >= 0) : []; };   // dials not moved since the last try
  const changed = (g, sym) => last(g) ? sym.length - same(g, sym).length : 0;
  const clicks = (g, sym) => { const t = last(g); return t ? sym.reduce((n, s, d) => n + (s - t.sym[d] + SIDES) % SIDES, 0) : 0; };   // clockwise only; the first setting is free
  const fine = g => DARE[g.rule] || 1;
  const asks = g => g.rule === 'predict' && g.free < FREE;           // a count must be said before looking

  // Why this try is not allowed now, or null when it is.
  function refuse(g, sym, load) {
    if (g.open || g.gaveUp) return fail('over', '這一局已經結束了。');
    if (g.pending) return fail('pending', '珠子已經掉下去了，先掀小閘門。');
    if (solved(g)) return fail('solved', '四顆都亮了，推尾巴就能打開。');
    if (sym.length !== g.dials || load.length !== g.dials || sym.some(s => !(Number.isInteger(s) && s >= 0 && s < SIDES))) return fail('shape', '轉盤沒有轉好。');
    const n = count(load), all = n === g.dials;
    if (!n) return fail('empty', '四葉草是空的，至少放一顆珠子。');
    if (FULL.includes(g.rule) && !all) return fail('full', `今晚每次都要放滿 ${g.dials} 顆。`);
    if (LIMIT[g.rule] && last(g)) { const c = changed(g, sym), k = LIMIT[g.rule]; if (c > k) return fail('limit', `跟上一次比，你改了 ${c} 個轉盤，最多只能改 ${k} 個。`); }
    if (g.rule === 'all' && same(g, sym).length) return fail('all', `每個轉盤都要換圖案，${names(same(g, sym))}還沒換。`);
    if (SCOUT[g.rule] && !all && n !== SCOUT[g.rule]) return fail('scout', `平常只能放 ${SCOUT[g.rule]} 顆。想開鎖就放滿 ${g.dials} 顆。`);
    return null;
  }

  function drop(g, sym, load) {
    const no = refuse(g, sym, load); if (no) return no;
    g.pending = { sym: sym.slice(), load: load.map(Boolean), clicks: clicks(g, sym), extra: 0 }; return null;
  }

  // Write the try down. The extra for a push in vain was paid when it happened and is only noted here.
  function settle(g, said, dared) {
    const { sym, load, clicks: turned, extra } = g.pending, balls = count(load), hits = hitsOf(g.secret, sym, load), won = hits === g.dials;
    let cost = 1, free = false;
    if (g.rule === 'predict' && said === hits && !won && g.free < FREE) { cost = 0; free = true; g.free++; }   // the opening try always counts
    if (g.rule === 'save') cost = balls + 1;
    if (g.rule === 'click') cost = turned + TURN;
    if (SCOUT[g.rule] && balls === g.dials && !won) cost = 2;
    const t = { sym, load, balls, hits, cost, extra, free, said, dared, lock: g.lock };
    g.tries.push(t); g.cost += cost; g.pending = null; return t;
  }

  // Lift 小閘門. `said` is only used by 先猜後看, where it must come first while free tries are left.
  function reveal(g, said = null) {
    if (!g.pending) return fail('nothing', '還沒有珠子掉下去。');
    const ask = asks(g);
    if (ask && !(Number.isInteger(said) && said >= 0 && said <= count(g.pending.load))) return fail('say', '先說你猜對了幾個，再掀小閘門。');
    return settle(g, ask ? said : null, false);
  }

  function unlock(g, rng) {
    if (g.lock < g.locks) { g.lock++; g.secret = shake(g.dials, rng); return { open: false, next: g.lock }; }
    g.open = true; return { open: true, ...marks(g) };
  }

  // Push the tail after looking. Only a full row of balls reaches the drawer.
  function push(g, rng) {
    if (g.open || g.gaveUp) return fail('over', '這一局已經結束了。');
    if (g.pending) return fail('pending', '小閘門還沒掀。');
    if (!solved(g)) return fail('short', '尾巴推不到抽屜。四顆都亮才夠長。');
    return unlock(g, rng);
  }

  // 有把握時: push the tail while 小閘門 is still down. Opened = one more star; not opened = one extra, and then the player lifts the gate.
  function dare(g, rng) {
    if (g.open || g.gaveUp) return fail('over', '這一局已經結束了。');
    if (!g.pending) return fail('nothing', '還沒有珠子掉下去。');
    if (count(g.pending.load) < g.dials) return fail('few', '珠子沒有放滿，尾巴一定推不到抽屜。');
    if (g.pending.extra) return fail('again', '推過了，推不動。掀小閘門看看對了幾個。');
    if (hitsOf(g.secret, g.pending.sym, g.pending.load) < g.dials) { const extra = fine(g); g.pending.extra = extra; g.cost += extra; return { open: false, extra }; }
    settle(g, null, true); g.dared++; return { dared: true, ...unlock(g, rng) };
  }

  const marks = g => { const pass = g.open && g.pass !== null && g.cost <= g.pass, star = g.open && g.star !== null && g.cost <= g.star; return { cost: g.cost, pass, star, dared: g.dared, stars: (star ? 1 : 0) + (g.open ? g.dared : 0) }; };
  function giveUp(g) { if (!g.open) { g.gaveUp = true; g.pending = null; } return g.secret.slice(); }

  const codes = {};                       // every code for 2, 3 and 4 dials
  function all(dials) {
    if (!codes[dials]) { const list = []; for (let i = 0; i < SIDES ** dials; i++) list.push(Array.from({ length: dials }, (_, d) => Math.floor(i / SIDES ** d) % SIDES)); codes[dials] = list; }
    return codes[dials];
  }
  const fits = (g, code) => current(g).every(t => hitsOf(code, t.sym, t.load) === t.hits);
  const possible = g => all(g.dials).filter(c => fits(g, c));

  return { SYMBOLS, CAPS, RULES, MISSIONS, SIDES, FULL, LIMIT, SCOUT, FREE, TURN, create, refuse, drop, reveal, push, dare, giveUp, marks, solved, changed, same, clicks, fine, asks, names, current, last, hitsOf, fits, possible, all, count, shake };
})();
if (typeof module !== 'undefined') module.exports = Safe;
