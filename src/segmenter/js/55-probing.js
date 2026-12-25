/* ---------- analysis: jump around the file (coarse to fine) instead of reading it start to end ---------- */
const sleep = ms => new Promise(r => setTimeout(r, ms));
// fn over arr, k at a time; when sig is aborted no further ones are started
async function pMap(arr, fn, k, sig) {
  const out = new Array(arr.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(k, arr.length) }, async () => {
      while (i < arr.length && !sig?.aborted) {
        const j = i++;
        out[j] = await fn(arr[j], j);
      }
    })
  );
  sig?.throwIfAborted();
  return out;
}
function probeFeat(x) {
  const F = new Feat();
  F.push(x);
  let e = 0;
  for (let i = 0; i < x.length; i++) e += x[i] * x[i];
  const nf = F.flat.length;
  let fl = 0;
  for (const v of F.flat) fl += v;
  const ch = new Float32Array(12);
  for (let i = 0; i < nf; i++) for (let j = 0; j < 12; j++) ch[j] += F.chr[i * 12 + j];
  let nn = 0;
  for (const v of ch) nn += v * v;
  nn = Math.sqrt(nn) || 1;
  for (let j = 0; j < 12; j++) ch[j] /= nn;
  const dbs = F.rms.map(r => 20 * Math.log10(r + 1e-9)),
    med = pct(dbs, 0.5);
  return {
    db: 10 * Math.log10(e / Math.max(1, x.length) + 1e-12),
    flat: nf ? fl / nf : 1,
    chroma: ch,
    dips: dbs.length ? dbs.filter(d => d < med - 10).length / dbs.length : 0,
    rms: F.rms
  };
}
function heurP(f) {
  const mu = clamp((0.32 - f.flat) / 0.22),
    cr = clamp((f.flat - 0.28) / 0.2),
    sp = clamp((f.dips - 0.12) / 0.25) * (1 - cr) * 0.9;
  return { sp, si: mu * 0.6 * (1 - sp), mu: mu * (1 - sp * 0.5), cr };
}
function plab(p, ref) {
  return labOf(p.sp, p.si, p.mu, p.cr, p.db, Math.max(-62, ref - PRM.quietDb));
}
function ioReport(IO) {
  const best = Math.max(0, ...Object.values(IO.mbps));
  const guess = !Object.keys(IO.res).length
    ? '未知'
    : IO.mbRead < 1
      ? '每次讀取量太小，無法判斷'
      : best > 1500
        ? '大多已在記憶體快取中'
        : IO.ms1 > 25 && best < 250
          ? '傳統硬碟或外接硬碟（推測）'
          : best < 700
            ? 'SATA SSD 或較慢的磁碟（推測）'
            : 'NVMe SSD（推測）';
  return { probesPerSec: IO.res, MBps: IO.mbps, parallel: IO.conc, msPerRead1: IO.ms1, guess };
}
const idb = (() => {
  let dbp = null;
  const open = () =>
    (dbp ||= new Promise((res, rej) => {
      const r = indexedDB.open('seg-probes', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('p');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
    }).catch(e => {
      dbp = null; // tried again next time
      throw e;
    }));
  const tx = async (mode, fn) => {
    const db = await open();
    return new Promise((res, rej) => {
      const t = db.transaction('p', mode),
        q = fn(t.objectStore('p'));
      t.oncomplete = () => res(q.result);
      t.onerror = () => rej(t.error);
      t.onabort = () => rej(t.error || new Error('IndexedDB transaction aborted'));
    });
  };
  return {
    get: k => tx('readonly', st => st.get(k)),
    set: (k, v) => tx('readwrite', st => st.put(v, k)),
    del: k => tx('readwrite', st => st.delete(k))
  };
})();
// a stored analysis fits the open file: same length, and read on the same time base, at the rate it really has, from the same channel
// (analyses from before 2026-12-24d did not know about either)
const cacheFits = (c, src) =>
  Math.abs(c.dur - src.dur) < 1 &&
  Math.abs((c.shift || 0) - (src.shift || 0)) < 0.02 &&
  (!src.outSr || src.outSr === src.sr || c.outSr === src.outSr) &&
  (c.chan || 0) === (src.chan || 0); // made from another channel (before 2026-12-25 always the first, even when it was silent)
// the analysis of the show before; the curves and the mode are set by whoever shows the next one
const forgetAnalysis = () => Object.assign(S, { P: null, FM: null, novScale: 1, frontier: null });
async function ensureP() {
  if (S.P) return S.P;
  if (!S.key || !S.mode) return null;
  const doc = S.docNo;
  try {
    const c = await idb.get(S.key + '|' + S.mode);
    if (S.docNo !== doc || S.busy) return null; // another show was opened meanwhile
    if (c && S.src && !cacheFits(c, S.src)) return null;
    if (c && c.FM) {
      S.FM = c.FM;
      S.novScale = 1;
      S.P = fuseP(S.FM);
      return S.P;
    }
    if (c && c.P) {
      S.P = c.P;
      S.novScale = S.mode === 'eat' ? 2 : 1;
      return S.P;
    }
  } catch (e) {
    perr('ensureP: ' + e.message);
  }
  return null;
}
function cosd(a, b) {
  let ab = 0,
    aa = 0,
    bb = 0;
  for (let j = 0; j < a.length; j++) {
    ab += a[j] * b[j];
    aa += a[j] * a[j];
    bb += b[j] * b[j];
  }
  return aa && bb ? 1 - ab / Math.sqrt(aa * bb) : 0;
}
function pdist(a, b) {
  const c = cosd(a.chroma, b.chroma);
  return a.vec && b.vec ? 0.5 * c + 0.5 * cosd(a.vec, b.vec) : c;
}
const MN = { yam: 'YAMNet', eat: 'EfficientAT', basic: '簡易模式' };
async function loadClf(m, dev) {
  return m === 'yam' ? loadYAM(dev) : loadEAT(dev);
}
function modeName(m) {
  if (!m) return '';
  if (m.startsWith('F:'))
    return (
      '完整分析（' +
      m
        .slice(2)
        .split('+')
        .map(x => MN[x] || x)
        .join('＋') +
      '）'
    );
  return MN[m] || m;
}
/* full analysis: read the whole file once, front to back. The 2-s grid carries loudness/timbre/harmony; EfficientAT hears 10-s windows
   every 4 s, interpolated onto the grid, and its spectrogram also feeds the onset curve behind the tempo change. */
const FULL = { seg: 60, ov: 12, grid: 2, eatHop: 4 };
/* onset strength at 100 Hz from the log-mel spectrogram (sum of the rises over the 128 bands), kept for the tempo curve */
function fluxFill(F, sp, b0) {
  const nF = sp.nF,
    D = sp.data;
  for (let f = 1; f < nF; f++) {
    const d = b0 + f;
    if (d < 0 || d >= F.length) continue;
    let v = 0;
    for (let b = 0; b < 128; b++) {
      const x = D[b * nF + f] - D[b * nF + f - 1];
      if (x > 0) v += x;
    }
    F[d] = v / 0.2 / 128;
  }
}
/* tempo change: each second, the beat periodicity of the 8 s around it (60-240 BPM, double/half tempo folded together),
   then how different the 30 s before and after are. Song changes often change the tempo; on the two shows with answers this
   separates song starts from the rest better than harmony/timbre alone. */
function tempoNov(F, n, h = 30) {
  const W = 800,
    L0 = 25,
    L1 = 100,
    B = 24,
    C = new Float32Array(n * B),
    ph = [];
  for (let l = L0; l <= L1; l++) ph.push(Math.floor((Math.log2(l) % 1) * B) % B);
  const x = new Float64Array(W);
  for (let s = 0; s < n; s++) {
    const a = Math.max(0, s * 100 + 50 - W / 2),
      m = Math.min(W, F.length - a);
    if (m < W / 2) continue;
    let mu = 0;
    for (let i = 0; i < m; i++) mu += F[a + i];
    mu /= m;
    let d = 0;
    for (let i = 0; i < m; i++) {
      x[i] = F[a + i] - mu;
      d += x[i] * x[i];
    }
    if (d <= 1e-9) continue;
    for (let l = L0; l <= L1; l++) {
      let r = 0;
      for (let i = 0; i + l < m; i++) r += x[i] * x[i + l];
      r /= d;
      if (r > 0) C[s * B + ph[l - L0]] += r;
    }
  }
  const P = new Float64Array((n + 1) * B);
  for (let s = 0; s < n; s++) for (let j = 0; j < B; j++) P[(s + 1) * B + j] = P[s * B + j] + C[s * B + j];
  const out = new Float32Array(n);
  for (let s = h; s < n - h; s++) {
    let ab = 0,
      aa = 0,
      bb = 0;
    for (let j = 0; j < B; j++) {
      const u = P[s * B + j] - P[(s - h) * B + j],
        v = P[(s + h) * B + j] - P[s * B + j];
      ab += u * v;
      aa += u * u;
      bb += v * v;
    }
    out[s] = aa > 0 && bb > 0 ? 1 - ab / Math.sqrt(aa * bb) : 0;
  }
  const q =
    pct(
      out.filter(v => v > 0),
      0.98
    ) || 1;
  for (let s = 0; s < n; s++) out[s] = clamp(out[s] / q);
  return out;
}
function catF(a, b) {
  const o = new Float32Array(a.length + b.length);
  o.set(a);
  o.set(b, a.length);
  return o;
}
async function runFull({ models: MS, dur, src, sig }, FM, cb) {
  const need2 = !!MS.eat,
    R2 = MS.eat ? MS.eat.sr2 : 32000,
    G = FULL.grid,
    st = { read: 0, wait: 0, inf: {} },
    nx = { g: 0, eat: 0 };
  FM.vecModel = MS.eat ? 'eat' : null;
  for (const m of Object.keys(MS)) FM.raw[m] = [];
  if (!FM.vecModel) FM.raw.basic = [];
  let o = 0,
    a16 = new Float32Array(0),
    a32 = new Float32Array(0),
    lastLive = 0;
  const t0 = ms0(),
    segs = [];
  for (let t = 0; t < dur; t += FULL.seg) segs.push([t, Math.min(dur, t + FULL.seg)]);
  const rd = k => {
    const tr = ms0(),
      p = getRange2(src, segs[k][0], segs[k][1], need2 ? R2 : 0, sig).then(r => {
        st.read += ms0() - tr;
        return r;
      });
    p.catch(() => {});
    return p;
  };
  const pick = r => ({ sp: r.sp, si: r.si, mu: r.mu, cr: r.cr }),
    inf = async (m, f) => {
      const q = ms0();
      try {
        return await f();
      } finally {
        st.inf[m] = (st.inf[m] || 0) + ms0() - q;
      }
    };
  const depth = S.envi && S.envi.disk === 'ssd' ? 3 : 1,
    Q = [];
  let qi = 0;
  const fill = () => {
    while (Q.length < depth && qi < segs.length) Q.push(rd(qi++));
  };
  fill(); // an SSD can read several minutes ahead in parallel; a hard disk is best left reading one stream
  for (let si = 0; si < segs.length; si++) {
    sig.throwIfAborted();
    const [sa, sb] = segs[si],
      tw = ms0(),
      R = await Q.shift();
    st.wait += ms0() - tw;
    fill(); // the next minute is read while this one is classified
    const keep = Math.max(o, sa - FULL.ov);
    a16 = catF(a16.subarray(Math.min(a16.length, Math.round((keep - o) * SR))), R.a);
    if (need2) a32 = catF(a32.subarray(Math.min(a32.length, Math.round((keep - o) * R2))), R.b);
    o = keep;
    const E = sb,
      last = si === segs.length - 1,
      cl = (t, len) => Math.max(0, Math.min(t, dur - len)),
      s16 = (t, len) => {
        const i = Math.max(0, Math.round((t - o) * SR));
        return a16.slice(i, i + Math.round(len * SR));
      };
    const gs = [];
    while (nx.g < dur && (nx.g + G <= E + 1e-6 || last)) {
      gs.push(nx.g);
      nx.g += G;
    }
    if (gs.length) {
      const au = gs.map(t => s16(t, Math.min(G, dur - t))),
        fs = au.map(probeFeat);
      gs.forEach((t, j) => {
        const f = fs[j],
          g = { t: t + Math.min(G, dur - t) / 2, s: t, db: f.db, flat: f.flat, chroma: f.chroma };
        if (FM.raw.basic) FM.raw.basic.push({ t: g.t, ...pick(heurP(f)) });
        FM.grid.push(g);
        const e0 = Math.round(t * 10);
        for (let k = 0; k < f.rms.length && e0 + k < S.env.length; k++)
          S.env[e0 + k] = 20 * Math.log10(f.rms[k] + 1e-9);
      });
    }
    if (MS.eat) {
      const ws = [];
      while (nx.eat < dur && (nx.eat + 10 <= E + 1e-6 || last)) {
        const t = cl(nx.eat, 10);
        if (ws[ws.length - 1] !== t) ws.push(t);
        nx.eat += FULL.eatHop;
      }
      if (ws.length) {
        const a = Math.max(0, Math.round((ws[0] - o) * R2)),
          sp = await inf('eatSpec', () => MS.eat.spec(a32.slice(a))),
          f0 = a / (R2 / 100);
        if (FM.fx) {
          fluxFill(FM.fx.flux, sp, Math.round((o + a / R2) * 100));
          FM.fx.tn = null;
        }
        const r = await inf('eat', () =>
          MS.eat.runW(
            ws.map(t => eaWin(sp, Math.max(0, Math.round((t - o) * 100 - f0)))),
            sig
          )
        );
        ws.forEach((t, j) =>
          FM.raw.eat.push({
            t: t + Math.min(10, dur) / 2,
            ...pick(r[j]),
            vec: FM.vecModel === 'eat' ? r[j].vec : undefined
          })
        );
      }
    }
    const el = (ms0() - t0) / 1000;
    cb.prog(
      E / dur,
      `完整分析　${fmt(E)} / ${fmt(dur)}　${
        Object.keys(MS)
          .map(m => MN[m])
          .join('＋') || '簡易模式'
      }${E < dur ? '　約剩 ' + fmt((el / E) * (dur - E)) : ''}`
    );
    if (performance.now() - lastLive > 1500 || last) {
      cb.live(E);
      lastLive = performance.now();
    }
  }
  return st;
}
/* the model's scores interpolated onto the 2-s grid (an analysis saved by an older version may hold several models: their mean) */
function fuseP(FM) {
  const G = FM.grid,
    ms = Object.keys(FM.raw).filter(m => FM.raw[m].length);
  if (!ms.length || !G.length) return [];
  const al = {};
  for (const m of ms) {
    const R = FM.raw[m];
    let k = 0;
    al[m] = G.map(g => {
      while (k + 1 < R.length && R[k + 1].t <= g.t) k++;
      const A = R[k],
        B = R[Math.min(R.length - 1, k + 1)],
        a = g.t <= A.t || B.t <= A.t ? 0 : clamp((g.t - A.t) / (B.t - A.t));
      return {
        sp: A.sp * (1 - a) + B.sp * a,
        si: A.si * (1 - a) + B.si * a,
        mu: A.mu * (1 - a) + B.mu * a,
        cr: A.cr * (1 - a) + B.cr * a,
        vec: a < 0.5 ? A.vec : B.vec
      };
    });
  }
  const vm = FM.vecModel;
  return G.map((g, i) => {
    const o = {
      t: g.t,
      s: g.s,
      db: g.db,
      flat: g.flat,
      chroma: g.chroma,
      vec: g.vec || (vm && al[vm] ? al[vm][i].vec : undefined)
    };
    for (const f of ['sp', 'si', 'mu', 'cr']) o[f] = ms.reduce((a, m) => a + al[m][i][f], 0) / ms.length;
    return o;
  });
}
/* per-second curves from the probes (interpolated), plus change ("novelty") curves from timbre and harmony (and, in full mode, tempo change) */
function buildCurvesP(P, dur) {
  const Q = [...P].sort((a, b) => a.t - b.t),
    n = Math.ceil(dur),
    c = { n };
  for (const f of ['sp', 'si', 'mu', 'cr', 'db', 'ton', 'nov']) c[f] = new Float32Array(n);
  let k = 0;
  for (let s = 0; s < n; s++) {
    const t = s + 0.5;
    while (k + 1 < Q.length && Q[k + 1].t <= t) k++;
    const A = Q[k],
      B = Q[Math.min(Q.length - 1, k + 1)];
    const a = t <= A.t || B.t <= A.t ? 0 : clamp((t - A.t) / (B.t - A.t));
    for (const f of ['sp', 'si', 'mu', 'cr', 'db']) c[f][s] = A[f] * (1 - a) + B[f] * a;
    c.ton[s] = 1 - (A.flat * (1 - a) + B.flat * a);
  }
  const T = Q.map(q => q.t),
    lbT = x => {
      let lo = 0,
        hi = T.length;
      while (lo < hi) {
        const m = (lo + hi) >> 1;
        if (T[m] < x) lo = m + 1;
        else hi = m;
      }
      return lo;
    };
  const nov = (get, D, h) => {
    const M = Q.length,
      Pf = new Float64Array((M + 1) * D);
    for (let i = 0; i < M; i++) {
      const v = get(Q[i]);
      for (let j = 0; j < D; j++) Pf[(i + 1) * D + j] = Pf[i * D + j] + v[j];
    }
    const out = new Float32Array(n);
    for (let s = 0; s < n; s++) {
      const a = lbT(s - h),
        m = lbT(s),
        b = lbT(s + h);
      if (m - a < 4 || b - m < 4) continue;
      let ab = 0,
        aa = 0,
        bb = 0;
      for (let j = 0; j < D; j++) {
        const x = Pf[m * D + j] - Pf[a * D + j],
          y = Pf[b * D + j] - Pf[m * D + j];
        ab += x * y;
        aa += x * x;
        bb += y * y;
      }
      out[s] = aa && bb ? 1 - ab / Math.sqrt(aa * bb) : 0;
    }
    const q =
      pct(
        out.filter(v => v > 0),
        0.98
      ) || 1;
    for (let i = 0; i < n; i++) out[i] = clamp(out[i] / q);
    return out;
  };
  const ks = S.novScale || 1,
    B = nov(q => q.chroma, 12, 30 * ks),
    A = Q[0].vec ? nov(q => q.vec, Q[0].vec.length, 45 * ks) : null;
  for (let s = 0; s < n; s++) {
    let v = 0,
      m = 0;
    for (let i = Math.max(0, s - 2); i <= Math.min(n - 1, s + 2); i++) {
      v += A ? 0.5 * A[i] + 0.5 * B[i] : B[i];
      m++;
    }
    c.nov[s] = v / m;
  }
  const X = S.FM && S.FM.fx;
  if (X && X.flux && S.frontier == null) {
    const tn = X.tn && X.tn.length === n ? X.tn : (X.tn = tempoNov(X.flux, n));
    for (let s = 0; s < n; s++) c.nov[s] = 0.5 * c.nov[s] + 0.5 * tn[s];
  } // full mode only: half harmony/timbre change, half tempo change
  return c;
}
function labelStats(c) {
  const ref = pct(c.db, 0.75),
    q = Math.max(-62, ref - PRM.quietDb),
    n = [0, 0, 0, 0];
  for (let s = 0; s < c.n; s++) n[labOf(c.sp[s], c.si[s], c.mu[s], c.cr[s], c.db[s], q)]++;
  let sp = 0;
  for (let s = 0; s < c.n; s++) if (c.sp[s] > sp) sp = c.sp[s];
  return {
    song: n[0],
    talk: n[1],
    crowd: n[2],
    quiet: n[3],
    maxSpeech: +sp.toFixed(2),
    speechP90: +pct(c.sp, 0.9).toFixed(2)
  };
}
// the curves of a stored analysis, built once
function useCurves(P) {
  if (!S.cur || S.cur.fromP !== P) {
    S.cur = buildCurvesP(P, S.dur);
    S.cur.fromP = P;
  }
  return S.cur;
}
/* rebuild blocks from the probes; edits the user made during analysis are re-applied on top. The last one (fin) returns what to
   add to the closing message about the song count the user asked for */
function rebuild(P, fin, upto) {
  if (P.length < 2) return '';
  const C = UI.cfg();
  const c = (S.cur = buildCurvesP(P, upto ? Math.min(S.dur, upto) : S.dur)),
    F = S.fix,
    edited = F && (F.edges.length || F.noEdges.length || F.types.length);
  c.fromP = P;
  docGenerated(decide(c, { ...C, songs: fin && !edited ? C.songs : 0 }), {
    refix: true,
    parts: B => (upto ? planParts(B, C, upto, true) : planParts(B, C))
  });
  docChanged();
  if (!fin || !C.songs) return '';
  if (edited) return '你在分析中手動編輯過，所以沒有套用「歌曲數」，需要的話可到設定按「重算」';
  return songCount(S.blocks) === C.songs ? '' : `切不出指定的 ${C.songs} 首，這是最接近的結果`;
}
