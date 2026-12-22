/* ---------- analysis: jump around the file (coarse to fine) instead of reading it start to end ---------- */
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function pMap(arr, fn, k) {
  const out = new Array(arr.length);
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(k, arr.length) }, async () => {
      while (i < arr.length) {
        const j = i++;
        out[j] = await fn(arr[j], j);
      }
    })
  );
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
  return labOf(p.sp, p.si, p.mu, p.cr, p.db, Math.max(-62, ref - PRM.quietDb), ref);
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
    dbp ||
    (dbp = new Promise((res, rej) => {
      const r = indexedDB.open('seg-probes', 1);
      r.onupgradeneeded = () => r.result.createObjectStore('p');
      r.onsuccess = () => res(r.result);
      r.onerror = () => rej(r.error);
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
async function ensureP() {
  if (S.P) return S.P;
  if (!S.key || !S.mode) return null;
  try {
    const c = await idb.get(S.key + '|' + S.mode);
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
async function runFull(MS, dur, FM, cb) {
  const need2 = !!MS.eat,
    R2 = MS.eat ? MS.eat.sr2 : 32000,
    G = FULL.grid,
    W = WIN / SR,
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
      p = getRange2(segs[k][0], segs[k][1], need2 ? R2 : 0).then(r => {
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
    abortSig.throwIfAborted();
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
          MS.eat.runW(ws.map(t => eaWin(sp, Math.max(0, Math.round((t - o) * 100 - f0)))))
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
  const ref = pct(
      G.map(g => g.db),
      0.75
    ),
    vm = FM.vecModel;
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
async function runAnalysis(opt = {}) {
  if (!S.src || S.busy) return;
  S.busy = true;
  S.abort = false;
  UI.started();
  const C = cfg();
  const RUN = {
    at: new Date().toLocaleString(),
    file: {
      name: S.file?.name,
      MB: S.file ? +(S.file.size / 1e6).toFixed(0) : null,
      kind: S.src.kind,
      codec: S.src.cfg?.codec,
      sr: S.src.sr,
      ch: S.src.cfg?.numberOfChannels,
      durMin: +(S.src.dur / 60).toFixed(1)
    },
    cfg: C,
    envi: S.envi || null,
    status: 'running'
  };
  try {
    if (S.envi && S.file) RUN.est = estimate(S.envi, S.src.dur, S.file.size / 1e6, true);
  } catch (_) {}
  const T0 = ms0();
  let st0 = null,
    secAud = 0,
    loadSec = 0,
    decMs = 0,
    infMs = 0,
    nProbe = 0,
    liveMs = 0,
    liveN = 0,
    P = [],
    phases = {};
  try {
    let clf = null,
      mode = 'basic';
    UI.progress(0, '準備中…');
    const full = C.hop === 'full',
      want = [C.model],
      MS = {};
    RUN.models = {};
    for (const m of want) {
      try {
        const tl = ms0();
        UI.progress(
          0,
          {
            yam: '載入 YAMNet 模型中…',
            eat: '載入 EfficientAT 模型中…'
          }[m]
        );
        MS[m] = await loadClf(m, C.dev);
        loadSec += (ms0() - tl) / 1000;
        RUN.models[m] = PERF.last;
      } catch (e) {
        console.warn(e);
        perr(m + ' load: ' + e.message);
        UI.notice(`${MN[m]} 載入失敗，改用簡易模式：` + e.message, true);
      }
    }
    {
      const ns = Object.keys(MS);
      if (full) mode = 'F:' + (ns.length ? ns.join('+') : 'basic');
      else if (ns.length) {
        clf = MS[ns[0]];
        mode = ns[0];
        RUN.model = RUN.models[mode];
      }
    }
    RUN.gpuFront = Object.fromEntries(
      Object.entries(MS)
        .filter(([k, c]) => 'front' in c)
        .map(([k, c]) => [k, c.front])
    );
    if (MS.eat) RUN.eatRate = MS.eat.sr2;
    RUN.mode = mode;
    if (S.src.layout) RUN.file.layout = S.src.layout;
    st0 = S.src.st ? { ...S.src.st } : null;
    const dur = S.src.dur,
      L = clf ? clf.len : 2;
    const ST = { coarse: [64, 32, 16], longRun: 330, longStep: 6, distStep: 4, bisect: 1.2, segStep: 2, chunk: 48 };
    const est = Math.round((dur / ST.coarse[2]) * 1.7);
    S.novScale = 1;
    S.blocks = [];
    S.parts = [];
    S.cur = null;
    S.fix = FIX0();
    S.userEdited = false;
    S.partsManual = false;
    S.sel = -1;
    S.selId = null;
    S.undo = [];
    S.redo = [];
    S.mode = mode;
    showMode();
    UI.update();
    // storage cannot be queried from a browser, so measure it: try 1, 2, 4, 8 parallel reads on the first samples and keep the fastest
    const IO = {
      tries: S.envi && S.envi.disk === 'hdd' ? [1, 2, 4] : S.envi && S.envi.disk === 'ssd' ? [2, 4, 8] : [1, 2, 4, 8],
      res: {},
      mbps: {},
      conc: S.src.st ? 0 : 4,
      ms1: null,
      mbRead: 0,
      pick() {
        return this.conc || this.tries.find(x => this.res[x] == null) || 4;
      },
      done(c, mb, ms, reads, n) {
        this.res[c] = +(n / Math.max(0.001, ms / 1000)).toFixed(1);
        this.mbps[c] = +(mb / Math.max(0.001, ms / 1000)).toFixed(0);
        if (reads) this.mbRead = mb / reads;
        if (c === 1 && reads) this.ms1 = +(ms / reads).toFixed(0);
        const k = this.tries.indexOf(c);
        if (k === this.tries.length - 1 || (k > 0 && this.res[c] < this.res[this.tries[k - 1]] * 0.9)) {
          const best = Math.max(...Object.values(this.res));
          this.conc =
            Object.keys(this.res)
              .map(Number)
              .sort((a, b) => a - b)
              .find(x => this.res[x] >= best * 0.9) || 4;
        }
      }
    };
    let stp = 0,
      pb = 0,
      ps = 1;
    const have = new Set(),
      key = t => Math.round(t * 4),
      at = (t, len) => Math.round(clamp(t, 0, Math.max(0, dur - len)) * 100) / 100;
    let phase = '',
      lastW = 0,
      tp = ms0();
    // reuse probes saved by an earlier run of the same file and model: only new positions touch the disk
    const ck = S.key + '|' + mode;
    S.P = null;
    S.FM = null;
    RUN.cache = C.fresh ? 'skipped' : 'none';
    if (!C.fresh)
      try {
        const c = await idb.get(ck);
        if (c && (c.P || c.FM) && Math.abs(c.dur - dur) < 1) {
          RUN.cache = 'hit';
          if (c.FM) {
            S.FM = c.FM;
            for (const q of fuseP(c.FM)) P.push(q);
          } else
            for (const q of c.P) {
              P.push(q);
              have.add(key(q.s));
            }
          if (c.env && c.env.length === S.env.length) S.env.set(c.env);
          RUN.cachedProbes = P.length;
        }
      } catch (e) {
        RUN.cache = 'error';
        perr('cache read: ' + e.message);
      }
    if (P.length && (!opt.extend || S.FM)) {
      UI.steps(4, 1, `用已儲存的分析結果重算（不讀影片）……`);
      rebuild(P, true);
      S.P = P;
      RUN.recomputeOnly = true;
      RUN.status = 'done';
      RUN.labelSec = labelStats(S.cur);
      RUN.songs = S.blocks.filter(b => b.type === 'song').length;
      RUN.talks = S.blocks.filter(b => b.type === 'talk').length;
      RUN.parts = S.parts.length + 1;
      UI.notice(`已用儲存的分析結果重算：${RUN.songs} 首歌、${RUN.parts} 個分段`);
      return;
    }
    if (P.length) {
      UI.steps(0, 0, `使用已儲存的分析結果，只讀取新的位置……`);
      rebuild(P, false);
    }
    if (full) {
      const fm = (S.FM = {
        v: 2,
        grid: [],
        raw: {},
        vecModel: null,
        fx: { flux: new Float32Array(Math.ceil(dur * 100)) }
      });
      S.frontier = 0;
      const st = await runFull(MS, dur, fm, {
        prog: (f, t) => UI.progress(f, t, true),
        live: end => {
          const tq = ms0();
          S.frontier = end < dur - 0.5 ? end : null;
          rebuild(fuseP(fm), false, S.frontier ? end : 0);
          liveMs += ms0() - tq;
          liveN++;
        }
      });
      S.frontier = null;
      nProbe = fm.grid.length;
      secAud = dur;
      decMs = st.read;
      infMs = Object.values(st.inf).reduce((a, b) => a + b, 0);
      RUN.full = {
        readSec: +(st.read / 1000).toFixed(1),
        waitSec: +(st.wait / 1000).toFixed(1),
        inferSec: Object.fromEntries(Object.entries(st.inf).map(([k, v]) => [k, +(v / 1000).toFixed(1)])),
        windows: Object.fromEntries(Object.entries(fm.raw).map(([k, v]) => [k, v.length]))
      };
      UI.progress(1, '整理結果…');
      P.length = 0;
      for (const q of fuseP(fm)) P.push(q);
      rebuild(P, true);
      S.P = P;
      try {
        await idb.set(ck, { v: 2, dur, mode, FM: fm, env: S.env, at: Date.now() });
      } catch (e) {
        perr('cache write: ' + e.message);
      }
      RUN.status = 'done';
      RUN.songs = S.blocks.filter(b => b.type === 'song').length;
      RUN.talks = S.blocks.filter(b => b.type === 'talk').length;
      RUN.parts = S.parts.length + 1;
      RUN.labelSec = labelStats(S.cur);
      UI.notice(`完整分析完成：${RUN.songs} 首歌、${RUN.parts} 個分段`);
      return;
    }
    const probe = async (ts, len = L) => {
      ts = [...new Set(ts.map(t => at(t, len)))].filter(t => !have.has(key(t))).sort((a, b) => a - b);
      if (!ts.length) return 0;
      ts.forEach(t => have.add(key(t)));
      const readB = (ch, c) => {
        const b0 = S.src.st ? S.src.st.bytes : 0,
          r0 = S.src.st ? S.src.st.reads : 0,
          td = ms0();
        return pMap(ch, t => getRange(t, Math.min(dur, t + len)), c).then(auds => ({
          auds,
          dt: ms0() - td,
          mb: S.src.st ? (S.src.st.bytes - b0) / 1e6 : 0,
          reads: S.src.st ? S.src.st.reads - r0 : 0
        }));
      };
      let i = 0,
        doneN = 0,
        next = null;
      while (i < ts.length || next) {
        abortSig.throwIfAborted();
        let cur;
        if (next) {
          cur = next;
          next = null;
        } else {
          const c = IO.pick(),
            n = IO.conc ? ST.chunk : Math.max(8, c * 3),
            ch = ts.slice(i, i + n);
          i += n;
          cur = { ch, c, p: readB(ch, c) };
        }
        const RB = await cur.p,
          ch = cur.ch,
          auds = RB.auds;
        decMs += RB.dt;
        if (!IO.conc && !cur.pre) IO.done(cur.c, RB.mb, RB.dt, RB.reads, ch.length);
        if (IO.conc && i < ts.length) {
          const nch = ts.slice(i, i + ST.chunk);
          i += nch.length;
          next = { ch: nch, c: IO.conc, pre: true, p: readB(nch, IO.conc) };
          next.p.catch(() => {});
        }
        const fs = auds.map(probeFeat);
        const ti = ms0();
        const rs = clf ? await clf.run(auds) : fs.map(heurP);
        infMs += ms0() - ti;
        ch.forEach((t, j) => {
          const f = fs[j];
          P.push({
            t: t + len / 2,
            s: t,
            sp: rs[j].sp,
            si: rs[j].si,
            mu: rs[j].mu,
            cr: rs[j].cr,
            vec: rs[j].vec,
            db: f.db,
            flat: f.flat,
            chroma: f.chroma
          });
          const e0 = Math.round(t * 10);
          for (let k = 0; k < f.rms.length && e0 + k < S.env.length; k++)
            S.env[e0 + k] = 20 * Math.log10(f.rms[k] + 1e-9);
        });
        nProbe += ch.length;
        secAud += len * ch.length;
        doneN += ch.length;
        UI.steps(
          stp,
          pb + ps * Math.min(1, doneN / ts.length),
          `步驟 ${stp + 1}/4　${phase}　已抽樣 ${nProbe} 處（只分析了全長的 ${Math.min(100, (secAud / dur) * 100).toFixed(0)}%）`
        );
        if (P.length > 2 && performance.now() - lastW > 700) {
          const tq = ms0();
          rebuild(P, false);
          liveMs += ms0() - tq;
          liveN++;
          lastW = performance.now();
        }
      }
      return ts.length;
    };
    const mark = n => {
      phases[n] = +((ms0() - tp) / 1000).toFixed(1);
      tp = ms0();
    };
    const sorted = () => [...P].sort((a, b) => a.t - b.t),
      refDb = () =>
        pct(
          P.map(p => p.db),
          0.75
        );
    // 1) coarse passes over the whole show: every 64 s, then 32 s, then 16 s
    for (const [li, g] of ST.coarse.entries()) {
      stp = 0;
      pb = li / 3;
      ps = 1 / 3;
      const g0 = li === 0;
      phase = g0 ? '粗掃整場' : '補抽樣點';
      const ts = [];
      for (let t = g0 ? 0 : g; t < dur; t += g) ts.push(t);
      if (g0) ts.push(dur - L);
      await probe(ts);
      rebuild(P, false);
    }
    mark('coarse');
    // 2) look closer only where something may hide: song stretches too long to be one song, or a big change in sound between two song probes
    stp = 1;
    pb = 0;
    ps = 1;
    phase = '檢查可能漏掉的換歌點';
    {
      const ref = refDb(),
        Q = sorted(),
        ts = [];
      let i = 0;
      while (i < Q.length) {
        if (plab(Q[i], ref) !== 0) {
          i++;
          continue;
        }
        let j = i;
        while (j + 1 < Q.length && plab(Q[j + 1], ref) === 0) j++;
        if (Q[j].s - Q[i].s > ST.longRun) for (let t = Q[i].s; t < Q[j].s; t += ST.longStep) ts.push(t);
        i = j + 1;
      }
      {
        const med = pct(
          Q.filter(q => plab(q, ref) === 0).map(q => q.db),
          0.5
        );
        for (const q of Q)
          if (plab(q, ref) === 0 && q.db < med - PRM.dipDb * 0.6)
            for (let t = q.s - 10; t <= q.s + 10; t += 2) ts.push(t);
      }
      const ds = [];
      for (let k = 1; k < Q.length; k++)
        if (plab(Q[k - 1], ref) === 0 && plab(Q[k], ref) === 0) ds.push([k, pdist(Q[k - 1], Q[k])]);
      const th = pct(
        ds.map(d => d[1]),
        0.9
      );
      if (ST.distStep)
        for (const [k, d] of ds)
          if (d >= th && d > 0.12) for (let t = Q[k - 1].s + ST.distStep; t < Q[k].s; t += ST.distStep) ts.push(t);
      await probe(ts, L);
    }
    mark('suspicious');
    // 3) binary search every place where the label changes between neighbouring probes
    stp = 2;
    phase = '精確定位接點';
    for (let it = 0; it < 9; it++) {
      pb = it / 9;
      ps = 1 / 9;
      const ref = refDb(),
        Q = sorted(),
        ts = [];
      for (let k = 1; k < Q.length; k++) {
        const a = Q[k - 1],
          b = Q[k];
        if (b.t - a.t > ST.bisect && plab(a, ref) !== plab(b, ref)) ts.push((a.t + b.t) / 2 - L / 2);
      }
      if (!(await probe(ts, L))) break;
    }
    mark('bisect');
    RUN.io = ioReport(IO);
    // 4) direct segues (song straight into song): sample ±12 s around each one every 2 s, then place it again
    stp = 3;
    pb = 0;
    ps = 1;
    phase = '細找直接接歌的位置';
    rebuild(P, false);
    {
      const ts = [];
      S.blocks.forEach((b, i) => {
        if (i && b.type === 'song' && S.blocks[i - 1].type === 'song')
          for (let t = b.s - 12; t <= b.s + 12; t += ST.segStep) ts.push(t);
      });
      await probe(ts, L);
    }
    mark('segue');
    stp = 3;
    phase = '音量掃描（每 3 秒）';
    {
      const r = await loudScan(dur, Math.max(2, IO.conc || 4), f =>
        UI.steps(3, f, '音量掃描：找很小聲的地方（換歌的主要線索）')
      );
      RUN.loud = r;
    }
    mark('loud');
    UI.steps(4, 1, '整理結果…');
    rebuild(P, true);
    S.P = P;
    try {
      await idb.set(ck, { v: 1, dur, mode, P, env: S.env, at: Date.now() });
    } catch (e) {
      perr('cache write: ' + e.message);
    }
    UI.notice(
      `分析完成：${S.blocks.filter(b => b.type === 'song').length} 首歌、${S.parts.length + 1} 個分段（抽樣 ${nProbe} 處）`
    );
    RUN.status = 'done';
    RUN.songs = S.blocks.filter(b => b.type === 'song').length;
    RUN.talks = S.blocks.filter(b => b.type === 'talk').length;
    RUN.parts = S.parts.length + 1;
    RUN.labelSec = labelStats(S.cur);
  } catch (e) {
    RUN.status = e.message === '已取消' ? 'cancelled' : 'failed: ' + e.message;
    if (e.message !== '已取消') {
      console.error(e);
      perr('analysis: ' + e.message);
      UI.notice('分析失敗：' + e.message, true);
    } else UI.notice('已取消分析');
  } finally {
    const tot = (ms0() - T0) / 1000;
    Object.assign(RUN, {
      totalSec: +tot.toFixed(1),
      modelLoadSec: +loadSec.toFixed(1),
      probes: nProbe,
      coveragePct: S.src ? +Math.min(100, (secAud / S.src.dur) * 100).toFixed(1) : 0,
      decodeSec: +(decMs / 1000).toFixed(1),
      inferSec: +(infMs / 1000).toFixed(1),
      msPerProbe: nProbe ? Math.round((decMs + infMs) / nProbe) : undefined,
      phases,
      liveUpdates: liveN,
      liveSec: +(liveMs / 1000).toFixed(1),
      readsPerProbe: st0 && nProbe ? +((S.src.st.reads - st0.reads) / nProbe).toFixed(1) : undefined,
      MBPerProbe: st0 && nProbe ? +((S.src.st.bytes - st0.bytes) / nProbe / 1e6).toFixed(2) : undefined,
      MBRead: st0 ? Math.round((S.src.st.bytes - st0.bytes) / 1e6) : undefined,
      readSec: st0 ? +((S.src.st.ms - st0.ms) / 1000).toFixed(1) : undefined,
      speedX: S.src && RUN.status === 'done' ? +(S.src.dur / Math.max(0.1, tot - loadSec)).toFixed(1) : 0
    });
    PERF.runs.push(RUN);
    perfSave();
    S.busy = false;
    S.fix = null;
    if (RUN.status === 'done') save();
    UI.done();
    showMode();
    UI.update();
  }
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
function carry(old, tail) {
  const used = new Set();
  for (const t of tail) {
    let best = null,
      bo = 0;
    for (const o of old) {
      if (used.has(o.id) || o.type !== t.type) continue;
      const ov = Math.min(o.e, t.e) - Math.max(o.s, t.s);
      if (ov > bo && ov > 0.5 * Math.min(o.e - o.s, t.e - t.s)) {
        bo = ov;
        best = o;
      }
    }
    if (best) {
      used.add(best.id);
      t.id = best.id;
      if (best.name) t.name = best.name;
      if (best.lyric) t.lyric = best.lyric;
      if (best.text) t.text = best.text;
    }
  }
}
/* rebuild blocks from the probes; edits the user made during analysis are re-applied on top */
function labelStats(c) {
  const ref = pct(c.db, 0.75),
    q = Math.max(-62, ref - PRM.quietDb),
    n = [0, 0, 0, 0];
  for (let s = 0; s < c.n; s++) n[labOf(c.sp[s], c.si[s], c.mu[s], c.cr[s], c.db[s], q, ref)]++;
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
function rebuild(P, fin, upto) {
  if (P.length < 2) return;
  const C = cfg();
  S.cur = buildCurvesP(P, upto ? Math.min(S.dur, upto) : S.dur);
  S.cur.fromP = P;
  const c = S.cur,
    F = S.fix,
    edited = F && (F.edges.length || F.noEdges.length || F.types.length);
  const old = S.blocks,
    gen = decide(c, { ...C, songs: fin && !edited ? C.songs : 0 });
  carry(old, gen);
  S.blocks = applyFix(gen);
  if (fin && C.songs && edited)
    UI.notice('你在分析中手動編輯過，所以沒有套用「歌曲數」；需要的話可到設定按「套用」重切', true);
  if (!S.partsManual) S.parts = upto ? planParts(S.blocks, C, upto, true) : planParts(S.blocks, C);
  after();
}
