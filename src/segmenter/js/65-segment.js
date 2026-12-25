/* ---------- segmentation ---------- */
/* what the decision layer reads besides the curves: the 0.1-s loudness envelope, the show length and an id source.
   The app passes its own state; tests or a native shell can pass their own. */
function coreCtx() {
  return { env: S.env, dur: S.dur, nextId: docId };
}
function segment(c, C, ctx = coreCtx()) {
  if (c.n < 1) return [];
  const n = c.n,
    lab = new Uint8Array(n),
    ref = pct(c.db, 0.75),
    qth = Math.max(-62, ref - PRM.quietDb);
  for (let s = 0; s < n; s++) {
    const sp = c.sp[s],
      si = c.si[s],
      mu = c.mu[s],
      cr = c.cr[s];
    lab[s] = labOf(sp, si, mu, cr, c.db[s], qth);
  }
  const sm = new Uint8Array(n),
    SR2 = Math.round(PRM.smooth);
  for (let s = 0; s < n; s++) {
    const h = [0, 0, 0, 0];
    for (let i = Math.max(0, s - SR2); i <= Math.min(n - 1, s + SR2); i++) h[lab[i]]++;
    let b = lab[s];
    for (let l = 0; l < 4; l++) if (h[l] > h[b]) b = l;
    sm[s] = b;
  }
  let runs = [];
  for (let s = 0; s < n; s++) {
    if (runs.length && runs[runs.length - 1].l === sm[s]) runs[runs.length - 1].e = s + 1;
    else runs.push({ l: sm[s], s, e: s + 1 });
  }
  const merge = () => {
    const o = [];
    for (const r of runs) {
      if (o.length && o[o.length - 1].l === r.l) o[o.length - 1].e = r.e;
      else o.push({ ...r });
    }
    runs = o;
  };
  runs.forEach((r, i) => {
    if (r.l && r.e - r.s < PRM.gapMerge && i > 0 && i < runs.length - 1 && runs[i - 1].l === 0 && runs[i + 1].l === 0)
      r.l = 0;
  });
  merge();
  runs.forEach((r, i) => {
    if (
      r.l === 1 &&
      r.e - r.s < PRM.talkRunMin &&
      i > 0 &&
      i < runs.length - 1 &&
      runs[i - 1].l === 0 &&
      runs[i + 1].l === 0
    )
      r.l = 0;
  });
  merge();
  runs.forEach((r, i) => {
    if (r.l === 0 && r.e - r.s < PRM.minSong) {
      const p = runs[i - 1],
        q = runs[i + 1];
      const nb = [p, q].filter(x => x && x.l).sort((a, b) => b.e - b.s - (a.e - a.s))[0];
      r.l = nb ? nb.l : 2;
    }
  });
  merge();
  // items: song regions and gap blocks
  let items = [];
  for (const r of runs) {
    if (r.l === 0) {
      items.push({ k: 'song', s: r.s, e: r.e });
      continue;
    }
    const last = items[items.length - 1];
    if (last && last.k === 'gap') {
      last.e = r.e;
      last.d[r.l] += r.e - r.s;
    } else {
      const d = [0, 0, 0, 0];
      d[r.l] = r.e - r.s;
      items.push({ k: 'gap', s: r.s, e: r.e, d });
    }
  }
  for (let chg = true; chg;) {
    chg = false;
    for (let i = 1; i < items.length - 1; i++) {
      const g = items[i],
        a = items[i - 1],
        b = items[i + 1];
      if (g.k !== 'gap' || a.k !== 'song' || b.k !== 'song') continue;
      const gl = g.e - g.s;
      if (
        gl <= PRM.mergeGapMax &&
        g.d[3] < gl * 0.5 &&
        !(gl >= PRM.talkMin && g.d[1] >= Math.max(4, PRM.talkFrac * gl)) &&
        (a.e - a.s < PRM.songMinLen || b.e - b.s < PRM.songMinLen)
      ) {
        a.e = b.e;
        items.splice(i, 2);
        chg = true;
        break;
      }
    }
  }
  // a known song count: merge across the shortest gaps when there are too many regions
  let songs = items.filter(x => x.k === 'song');
  if (C.songs && songs.length > C.songs) {
    while (items.filter(x => x.k === 'song').length > C.songs) {
      let bi = -1,
        bl = 1e9;
      for (let i = 1; i < items.length - 1; i++)
        if (
          items[i].k === 'gap' &&
          items[i - 1].k === 'song' &&
          items[i + 1].k === 'song' &&
          items[i].e - items[i].s < bl
        ) {
          bl = items[i].e - items[i].s;
          bi = i;
        }
      if (bi < 0) break;
      items[bi - 1].e = items[bi + 1].e;
      items.splice(bi, 2);
    }
    songs = items.filter(x => x.k === 'song');
  }
  // split long regions where the music changes (segues)
  const nov2 = new Float32Array(n);
  for (let s = 0; s < n; s++) nov2[s] = Math.max(c.nov[s], c.db[s] < ref - PRM.dipDb ? PRM.dipW : 0);
  const tabs = songs.map(r => regionTable(r.s, r.e, nov2));
  let pick = tabs.map(t => {
    let b = 0;
    t.forEach((x, i) => {
      if (x.v > t[b].v) b = i;
    });
    return b;
  });
  if (C.songs > songs.length) pick = shareCuts(tabs, C.songs - songs.length);
  const out = [];
  let sIdx = 0;
  for (const it of items) {
    if (it.e <= it.s) continue;
    if (it.k === 'gap') {
      const L = it.e - it.s,
        d = it.d,
        type = L >= PRM.talkMin && d[1] >= Math.max(4, PRM.talkFrac * L) ? 'talk' : d[3] > d[2] ? 'quiet' : 'crowd';
      out.push(mk(type, it.s, it.e, 1, ctx));
      continue;
    }
    const cuts = tabs[sIdx][pick[sIdx]].cuts;
    sIdx++;
    let a = it.s;
    for (const x of cuts) {
      out.push(mk('song', a, x.t, a === it.s ? 1 : out[out.length - 1].conf, ctx));
      out[out.length - 1].confNext = x.v;
      a = x.t;
    }
    out.push(mk('song', a, it.e, 1, ctx));
  }
  for (let i = 1; i < out.length; i++)
    if (out[i].type === 'song' && out[i - 1].type === 'song')
      out[i].conf = Math.round(clamp(out[i - 1].confNext ?? 0.5) * 100) / 100;
  out.forEach(b => delete b.confNext);
  if (out.length) {
    out[0].s = 0;
    out[out.length - 1].e = ctx.dur;
  }
  return out;
}
/* B: song changes decided for the whole show at once. Candidates are quiet dips: 1-s loudness from the 0.1-s envelope, at least bDip dB under the
   median of the surrounding ±40 s and the lowest point within ±5 s (plus, with weight bA, the song changes the rules found). Inside every stretch the
   rules call song, a dynamic programme picks the candidates that make the most plausible songs: no penalty between bLo and bHi seconds, quadratic outside.
   A very deep dip (at least bHard dB) that lasts 3 s or more scores so high that it is always cut, whatever the song lengths.
   Needs loudness over at least 90% of the show: the envelope from the full read, or quick mode's 3-s loudness scan; otherwise the rules' result stands. */
const songCount = B => B.filter(b => b.type === 'song').length;
// A then B. A song count the user gave (C.songs) is reached by B's own scoring: the best way to have that many. When the show does not
// allow it, B or the rules, whichever comes closer
function decide(c, C, ctx = coreCtx()) {
  const A = segment(c, { ...C, songs: 0 }, ctx);
  if (!C.songs) return splitB(A, ctx);
  const off = B => Math.abs(songCount(B) - C.songs),
    B = splitB(A, ctx, C.songs);
  if (!off(B)) return B;
  const R = segment(c, C, ctx);
  return off(R) < off(B) ? R : B;
}
const LOUD = { step: 3, len: 0.3, look: 3 };
function envFill(t0, x) {
  const E = S.env,
    n = Math.floor(x.length / 1600);
  for (let j = 0; j < n; j++) {
    let e = 0;
    for (let k = j * 1600; k < (j + 1) * 1600; k++) e += x[k] * x[k];
    const d = Math.round(t0 * 10) + j;
    if (d >= 0 && d < E.length) E[d] = 20 * Math.log10(Math.sqrt(e / 1600) + 1e-9);
  }
}
// loudness on a grid: every second when the envelope is (nearly) complete, else every LOUD.step s from the quick scan's snippets
function loudGrid(ctx = coreCtx()) {
  const E = ctx.env;
  if (!E) return null;
  const n = Math.floor(Math.min(ctx.dur, E.length / 10));
  if (n < 60) return null;
  let ok = 0;
  for (let i = 0; i < n * 10; i++) if (!isNaN(E[i])) ok++;
  if (ok >= 0.9 * n * 10) {
    const L = new Float32Array(n);
    for (let t = 0; t < n; t++) {
      let v = 0,
        k = 0;
      for (let j = t * 10; j < t * 10 + 10; j++) {
        const x = E[j];
        if (!isNaN(x)) {
          v += Math.pow(10, x / 10);
          k++;
        }
      }
      L[t] = k ? 10 * Math.log10(v / k + 1e-12) : -100;
    }
    const L5 = new Float32Array(n);
    for (let t = 0; t < n; t++) {
      let v = 0,
        k = 0;
      for (let j = Math.max(0, t - 2); j <= Math.min(n - 1, t + 2); j++) {
        v += L[j];
        k++;
      }
      L5[t] = v / k;
    }
    return { step: 1, L: L5 };
  }
  const st = LOUD.step,
    m = Math.floor((n - 1) / st),
    L = new Float32Array(m).fill(NaN);
  let got = 0;
  for (let k = 0; k < m; k++) {
    const d = Math.round(k * st * 10);
    let v = 0,
      c = 0;
    for (let j = d; j < d + 3; j++) {
      const x = E[j];
      if (!isNaN(x)) {
        v += Math.pow(10, x / 10);
        c++;
      }
    }
    if (c) {
      L[k] = 10 * Math.log10(v / c + 1e-12);
      got++;
    }
  }
  return got >= 0.9 * m ? { step: st, L } : null;
}
function lowest1s(a, b, E) {
  let best = null,
    bv = Infinity;
  for (let j = Math.max(5, Math.round(a * 10)); j <= Math.min(E.length - 5, Math.round(b * 10)); j++) {
    let v = 0,
      c = 0;
    for (let q = j - 5; q < j + 5; q++) {
      const x = E[q];
      if (!isNaN(x)) {
        v += Math.pow(10, x / 10);
        c++;
      }
    }
    if (c >= 8) {
      const y = v / c;
      if (y < bv) {
        bv = y;
        best = j / 10;
      }
    }
  }
  return best;
}
// quiet dips: the lowest point within ±5 s, at least bDip dB under the median of the surrounding ±40 s
function dipCands(G, refine = true, env = S.env) {
  const { step, L } = G,
    m = L.length,
    w = Math.max(3, Math.round(40 / step)),
    r = Math.max(1, Math.floor(5 / step)),
    out = [],
    tmp = [];
  for (let i = Math.max(r, Math.round(10 / step)); i < m - Math.max(r, Math.round(10 / step)); i++) {
    const v = L[i];
    if (isNaN(v)) continue;
    let lo = true;
    for (let j = i - r; j <= i + r; j++)
      if (L[j] < v) {
        lo = false;
        break;
      }
    if (!lo) continue;
    tmp.length = 0;
    for (let j = Math.max(0, i - w); j < Math.min(m, i + w); j++) if (!isNaN(L[j])) tmp.push(L[j]);
    tmp.sort((a, b) => a - b);
    const dep = tmp[tmp.length >> 1] - v;
    if (dep < PRM.bDip) continue;
    let a = i,
      b = i;
    while (a > 0 && L[a - 1] <= v + 6) a--;
    while (b < m - 1 && L[b + 1] <= v + 6) b++;
    const hard = PRM.bHard > 0 && dep >= PRM.bHard && b - a + 1 >= Math.max(2, 3 / step); // very quiet for a few seconds: a change for sure
    let t = step === 1 ? i + 0.5 : i * step + 0.15;
    if (refine && step > 1) {
      const q = lowest1s(t - step, t + step, env);
      if (q != null) t = q;
    }
    out.push({ t, sc: dep / 10 + (hard ? 20 : 0), hard });
  }
  return out;
}
// quick mode: a 0.3-s snippet every LOUD.step s, then a 6-s look at each dip, so the decision below works without reading the whole file
async function loudScan({ dur, src, sig }, conc, tick) {
  const ts = [];
  for (let t = 0; t + LOUD.len <= dur; t += LOUD.step) {
    const d = Math.round(t * 10);
    if (isNaN(S.env[d]) || isNaN(S.env[d + 2])) ts.push(t);
  }
  for (let i = 0; i < ts.length; i += 96) {
    sig.throwIfAborted();
    const ch = ts.slice(i, i + 96),
      xs = await pMap(ch, t => getRange(src, t, t + LOUD.len, sig), conc, sig);
    xs.forEach((x, k) => envFill(ch[k], x));
    tick((0.8 * (i + ch.length)) / ts.length);
  }
  const G = loudGrid();
  if (!G || G.step === 1) return { scan: ts.length, look: 0 };
  const look = dipCands(G, false)
    .map(q => q.t)
    .filter(t => {
      const d = Math.round(t * 10);
      let miss = 0;
      for (let j = d - 30; j < d + 30; j++) if (j >= 0 && j < S.env.length && isNaN(S.env[j])) miss++;
      return miss > 5;
    });
  for (let i = 0; i < look.length; i += 16) {
    sig.throwIfAborted();
    const ch = look.slice(i, i + 16),
      xs = await pMap(ch, t => getRange(src, Math.max(0, t - LOUD.look), Math.min(dur, t + LOUD.look), sig), conc, sig);
    xs.forEach((x, k) => envFill(Math.max(0, ch[k] - LOUD.look), x));
    tick(0.8 + (0.2 * (i + ch.length)) / look.length);
  }
  return { scan: ts.length, look: look.length };
}
/* the best cuts of one stretch. T: its start, the places to cut, its end; sc: what a cut at each brings; pri(d): what a song of d seconds
   costs. One entry, the best of all; with `most`, one entry for every number of cuts from 0 to `most`, and end[k] is where the song
   before place k ends (a gap may lie between the two) */
function bestCuts(T, sc, pri, most, end = T) {
  const n = T.length,
    count = most != null,
    M = count ? Math.min(n - 2, most) : 0,
    best = Array.from({ length: n }, () => new Float64Array(M + 1).fill(-Infinity)),
    arg = Array.from({ length: n }, () => new Int32Array(M + 1).fill(-1));
  best[0][0] = 0;
  for (let b = 1; b < n; b++) {
    const one = count && b < n - 1 ? 1 : 0; // the end of the stretch is no cut
    for (let a = b - 1; a >= 0; a--) {
      const d = end[b] - T[a];
      if (!count && d > 900 && a < b - 1) break;
      for (let m = one; m <= M; m++) {
        const v = best[a][m - one] + sc[b] + pri(d);
        if (v > best[b][m]) {
          best[b][m] = v;
          arg[b][m] = a;
        }
      }
    }
  }
  return Array.from(best[n - 1], (v, m) => {
    const cuts = [];
    if (v > -Infinity)
      for (let b = arg[n - 1][m], k = m; b > 0; b = arg[b][k], count && k--) cuts.unshift(b);
    return { v: m && v < -1e8 ? -Infinity : v, cuts }; // a number that takes songs under 30 s is not offered
  });
}
/* tabs[r][m].v: what m cuts bring in stretch r. How many cuts each stretch gets so that together they are `need`, or as many as there
   can be, and bring the most */
function shareCuts(tabs, need) {
  need = Math.min(
    need,
    tabs.reduce((n, t) => n + t.length - 1, 0)
  );
  const R = tabs.length,
    g = Array.from({ length: R + 1 }, () => new Float64Array(need + 1).fill(-Infinity)),
    by = Array.from({ length: R + 1 }, () => new Int32Array(need + 1));
  g[0][0] = 0;
  tabs.forEach((t, r) => {
    for (let u = 0; u <= need; u++)
      for (let m = 0; m < t.length && u + m <= need; m++) {
        const v = g[r][u] + t[m].v;
        if (v > g[r + 1][u + m]) {
          g[r + 1][u + m] = v;
          by[r + 1][u + m] = m;
        }
      }
  });
  let u = need;
  while (u > 0 && g[R][u] === -Infinity) u--;
  const pick = [];
  for (let r = R; r > 0; r--) {
    pick.unshift(by[r][u]);
    u -= by[r][u];
  }
  return pick;
}
// want: the number of songs to end up with (0: whatever scores best)
function splitB(B, ctx = coreCtx(), want = 0) {
  const P = PRM;
  if (!P.useB || B.length < 1) return B;
  const G = loudGrid(ctx);
  if (!G) return B;
  const cand = dipCands(G, true, ctx.env);
  const pri = d =>
    d < 30 ? -1e9 : d < P.bLo ? -P.bK * ((P.bLo - d) / 60) ** 2 : d > P.bHi ? -P.bK * ((d - P.bHi) / 120) ** 2 : 0;
  // a stretch = songs plus the short non-talk gaps between them (< talkRunMin): the rules' short gaps are candidates too, kept only if chosen
  const isGap = b => b.type !== 'song' && b.type !== 'talk' && b.e - b.s < P.talkRunMin,
    items = []; // the show in order: blocks that stay as they are, and stretches
  for (let i = 0; i < B.length;) {
    if (B[i].type !== 'song') {
      items.push(B[i]);
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < B.length) {
      const nb = B[j + 1];
      if (nb.type === 'song') {
        j++;
        continue;
      }
      if (isGap(nb) && j + 2 < B.length && B[j + 2].type === 'song') {
        j += 2;
        continue;
      }
      break;
    }
    const s = B[i].s,
      e = B[j].e,
      C2 = [];
    for (let k = i + 1; k <= j; k++) {
      const b = B[k];
      if (b.type !== 'song') C2.push({ t: b.e, gap: b, sc: P.bA });
      else if (B[k - 1].type === 'song' && b.s > s + 30 && b.s < e - 30) C2.push({ t: b.s, sc: P.bA });
    }
    for (const d of cand) {
      if (d.t <= s + 30 || d.t >= e - 30) continue;
      const q = C2.find(q => (q.gap ? d.t >= q.gap.s - 5 && d.t <= q.gap.e + 5 : Math.abs(q.t - d.t) < 5));
      if (q) q.sc += d.sc;
      else C2.push({ ...d });
    }
    C2.sort((a, b) => a.t - b.t);
    items.push({ s, e, conf: B[i].conf, C2 });
    i = j + 1;
  }
  const runs = items.filter(x => x.C2),
    extra = want ? Math.max(0, want - runs.length) : null, // every cut makes one more song
    tabs = runs.map(({ s, e, C2 }) => {
      const T = [s, ...C2.map(q => q.t), e],
        sc = [0, ...C2.map(q => q.sc + P.bBias), 0];
      return want ? bestCuts(T, sc, pri, extra, [s, ...C2.map(q => (q.gap ? q.gap.s : q.t)), e]) : bestCuts(T, sc, pri);
    }),
    pick = want ? shareCuts(tabs, extra) : tabs.map(() => 0);
  const out = [];
  for (const x of items) {
    if (!x.C2) {
      out.push(x);
      continue;
    }
    const r = runs.indexOf(x);
    let a = x.s,
      ca = x.conf;
    for (const k of tabs[r][pick[r]].cuts) {
      const q = x.C2[k - 1],
        cq = clamp(0.4 + q.sc / 3, 0.4, 1);
      if (q.gap) {
        if (q.gap.s - a >= 1) out.push(mk('song', a, q.gap.s, ca, ctx));
        out.push(q.gap);
        a = q.gap.e;
      } else {
        out.push(mk('song', a, q.t, ca, ctx));
        a = q.t;
      }
      ca = cq;
    } // a weak dip = an uncertain change, offered for review
    out.push(mk('song', a, x.e, ca, ctx));
  }
  return out;
}
function mk(type, s, e, conf, ctx) {
  return { id: ctx.nextId(), type, s, e, name: '', conf };
}
function regionTable(s, e, nov) {
  const L0 = e - s,
    g = L => 0.5 * ((L - PRM.songMean) / PRM.songSd) ** 2,
    pr = L => (L < 60 ? -8 : L < PRM.minSplit * 0.8 ? -4 : L < PRM.minSplit ? -1.5 - g(L) : -g(L));
  let cands = [];
  for (let t = s + 60; t <= e - 60; t++) {
    let ok = nov[t] > 0.05;
    for (let d = -30; d <= 30 && ok; d++) {
      const u = t + d;
      if (u >= s && u < e && nov[u] > nov[t]) ok = false;
    }
    if (ok) cands.push({ t, v: nov[t] });
  }
  cands = cands
    .sort((a, b) => b.v - a.v)
    .slice(0, 24)
    .sort((a, b) => a.t - b.t);
  const P = [{ t: s, v: 0 }, ...cands, { t: e, v: 0 }],
    K = Math.min(cands.length, Math.max(0, Math.floor(L0 / 60) - 1), 15),
    J = P.length;
  const dp = Array.from({ length: J }, () => new Float64Array(K + 1).fill(-Infinity)),
    bk = Array.from({ length: J }, () => new Int16Array(K + 1).fill(-1));
  dp[0][0] = 0;
  for (let j = 1; j < J; j++) {
    const inner = j < J - 1;
    for (let i = 0; i < j; i++) {
      // a cut never leaves a song under half a minute (as in splitB), however many songs were asked for
      if (P[j].t - P[i].t < 30 && (i > 0 || inner)) continue;
      const base = pr(P[j].t - P[i].t) + (inner ? PRM.novW * (P[j].v - PRM.novTh) : 0);
      for (let m = 0; m <= K; m++) {
        if (dp[i][m] === -Infinity) continue;
        const mm = m + (inner ? 1 : 0);
        if (mm > K) continue;
        const v = dp[i][m] + base;
        if (v > dp[j][mm]) {
          dp[j][mm] = v;
          bk[j][mm] = i;
        }
      }
    }
  }
  const res = [];
  for (let m = 0; m <= K; m++) {
    if (dp[J - 1][m] === -Infinity) {
      res.push({ v: -Infinity, cuts: [] }); // cannot be cut that often
      continue;
    }
    const cuts = [];
    let j = J - 1,
      mm = m;
    while (j > 0) {
      const i = bk[j][mm];
      if (j < J - 1) {
        cuts.unshift(P[j]);
        mm--;
      }
      j = i;
    }
    res.push({ v: dp[J - 1][m], cuts });
  }
  return res;
}
function planParts(blocks, C, end, partial) {
  const dur = end ?? S.dur,
    mn = C.pmin * 60,
    mx = Math.max(C.pmax, C.pmin + 1) * 60;
  if (dur <= mx) return [];
  const c = [];
  blocks.forEach((b, i) => {
    if (b.type !== 'song') {
      if (i === 0 || !blocks.slice(i + 1).some(x => x.type === 'song')) return;
      const L = b.e - b.s;
      c.push({ t: b.type === 'talk' ? b.s : b.e, q: 1 + Math.min(L, 20) / 40 });
    } else if (i > 0 && blocks[i - 1].type === 'song') c.push({ t: b.s, q: 0.3 * b.conf });
  });
  const P = [{ t: 0, q: 0 }, ...c, { t: dur, q: 0 }],
    tgt = (mn + mx) / 2;
  const solve = (lo, hi, lastLo) => {
    const J = P.length,
      dp = new Float64Array(J).fill(-Infinity),
      bk = new Int32Array(J).fill(-1);
    dp[0] = 0;
    for (let j = 1; j < J; j++)
      for (let i = 0; i < j; i++) {
        if (dp[i] === -Infinity) continue;
        const L = P[j].t - P[i].t;
        if (L > hi) continue;
        if (L < (j === J - 1 ? lastLo : lo)) continue;
        const v = dp[i] + P[j].q - 2 * ((L - tgt) / tgt) ** 2;
        if (v > dp[j]) {
          dp[j] = v;
          bk[j] = i;
        }
      }
    if (dp[J - 1] === -Infinity) return null;
    const r = [];
    let j = bk[J - 1];
    while (j > 0) {
      r.unshift(P[j].t);
      j = bk[j];
    }
    return r;
  };
  return (
    solve(mn, mx, partial ? 0 : mn) ||
    solve(mn, mx, Math.min(mn, 300)) ||
    solve(mn * 0.75, mx * 1.25, 300) ||
    solve(0, mx * 1.6, 0) ||
    []
  );
}
// cut again from the stored curves with the current settings, as one edit; names (a set list) go onto the songs in order
function resegment(msg, names) {
  const C = UI.cfg(),
    gen = decide(S.cur, C),
    n = songCount(gen);
  if (C.songs && n !== C.songs)
    msg = `切不出 ${C.songs} 首，已切成最接近的 ${n} 首${names ? '，並依序套用歌名' : ''}`;
  docEdit(() => {
    opPartsAuto([]);
    docGenerated(gen, { parts: B => planParts(B, C) });
    if (names) opSongNames(names);
  }, msg);
}
