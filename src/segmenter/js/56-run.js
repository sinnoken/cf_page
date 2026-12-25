/* ---------- one analysis run ----------
   runAnalysis: settings, models, cache, then analyseFull or analyseQuick (they return the probes), then the final blocks, the
   cache and the log. R is the run: its settings, models, probes so far and the counters for the log. */
let RUN = null;
const cancelRun = () => stopJob(RUN?.ac);
async function runAnalysis() {
  if (!S.src || S.busy || S.opening) return;
  if (S.src.dur < 3) return UI.notice('這個檔案不到 3 秒，太短了，無法分析', true);
  S.busy = true;
  UI.started();
  const R = (RUN = newRun(UI.cfg()));
  try {
    UI.progress(0, '準備中…');
    await loadModels(R);
    R.sig.throwIfAborted(); // cancelled while the model was loading: the show on screen stays
    startBlank(R);
    if (await fromCache(R)) return;
    const res = await (R.full ? analyseFull(R) : analyseQuick(R));
    R.note = rebuild(res.P, true);
    S.P = res.P;
    try {
      const { shift, outSr, chan } = R.src;
      await idb.set(R.key, {
        ...res.store,
        dur: R.dur,
        mode: R.mode,
        env: S.env,
        at: Date.now(),
        shift,
        outSr,
        chan: chan || undefined
      });
    } catch (e) {
      perr('cache write: ' + e.message);
    }
    logResult(R);
    const { songs, parts } = R.log,
      more = closing(R);
    UI.notice(
      (R.full
        ? `完整分析完成：${songs} 首歌、${parts} 個分段`
        : `分析完成：${songs} 首歌、${parts} 個分段（抽樣 ${R.n.probes} 處）`) + more,
      !!more
    );
  } catch (e) {
    const cancelled = e.message === CANCELLED,
      told = cancelled || R.C.dev !== 'webgpu' ? e.message : await gpuWhy(e, R.t0),
      why = told + (told === e.message ? '' : '。請再分析一次；一直發生的話，到設定把「運算」改成 CPU');
    R.log.status = cancelled ? 'cancelled' : 'failed: ' + e.message;
    if (!cancelled) {
      console.error(e);
      perr('analysis: ' + e.message);
    }
    // a first analysis that stops leaves what it had found on screen: that must not pass for a result
    const left =
      R.before || (!R.begun && S.blocks.length)
        ? '，原本的結果還在'
        : !cancelled && S.blocks.length
          ? '。畫面上是分析到一半的段落，請重新分析'
          : '';
    UI.notice((cancelled ? '已取消分析' : '分析失敗：' + why) + left, !cancelled);
  } finally {
    stopJob(R.ac); // reads that were started ahead
    RUN = null;
    logTimes(R);
    PERF.runs.push(R.log);
    perfSave();
    S.busy = false;
    S.frontier = null;
    if (R.log.status === 'done') {
      docDone(R.before);
      UI.save();
    } else if (R.begun) {
      if (R.before) Object.assign(S, R.prev, { P: null, FM: null }); // ensureP reads them again when needed
      docStopped(R.before);
    }
    UI.done();
    UI.mode();
    UI.update();
  }
}
// what the closing message adds to the numbers
function closing(R) {
  const more = [
    R.note, // the song count the user asked for
    R.before && '對得上的歌名已保留，按復原可回到上次的結果',
    // fell back to the rules alone: the last word must not read like a normal result
    R.noModel && `${MN[R.C.model]} 沒有載入（${R.noModel}），這是簡易模式的結果，比較粗略；排除後請按「重新分析」`
  ];
  return more
    .filter(Boolean)
    .map(x => '。' + x)
    .join('');
}
function newRun(C) {
  const f = S.file,
    log = {
      at: new Date().toLocaleString(),
      file: {
        name: f?.name,
        MB: f ? +(f.size / 1e6).toFixed(0) : null,
        kind: S.src.kind,
        codec: S.src.cfg?.codec,
        sr: S.src.sr,
        ch: S.src.cfg?.numberOfChannels,
        chan: S.src.chan || undefined,
        durMin: +(S.src.dur / 60).toFixed(1)
      },
      cfg: C,
      envi: S.envi || null,
      status: 'running'
    };
  try {
    if (S.envi && f) log.est = estimate(S.envi, S.src.dur, f.size / 1e6, true);
  } catch (e) {
    perr('estimate: ' + e.message);
  }
  const ac = new AbortController();
  return {
    C,
    log,
    ac,
    sig: ac.signal,
    src: S.src,
    full: C.hop === 'full',
    dur: S.src.dur,
    t0: ms0(),
    io0: null, // read counters when the run's own reading starts
    models: {}, // loaded models by name
    mode: 'basic',
    key: '',
    P: [], // probes
    phases: {},
    n: { probes: 0, live: 0 },
    sec: { audio: 0, load: 0 },
    ms: { decode: 0, infer: 0, live: 0 }
  };
}
async function loadModels(R) {
  const m = R.C.model;
  R.log.models = {};
  try {
    const t = ms0();
    UI.progress(0, `載入 ${MN[m]} 模型中…`);
    R.models[m] = await loadClf(m, R.C.dev);
    R.sec.load += (ms0() - t) / 1000;
    R.log.models[m] = PERF.last;
  } catch (e) {
    console.warn(e);
    perr(m + ' load: ' + e.message);
    R.noModel = /Failed to fetch|NetworkError|Load failed|HTTP \d/.test(e.message)
      ? '連不上網路或檔案下載失敗'
      : e.message;
    UI.notice(`${MN[m]} 載入失敗，改用簡易模式：` + e.message, true);
  }
  const ok = R.models[m];
  R.mode = (R.full ? 'F:' : '') + (ok ? m : 'basic');
  if (ok && !R.full) R.log.model = R.log.models[m];
  R.log.gpuFront = ok && 'front' in ok ? { [m]: ok.front } : {};
  if (m === 'eat' && ok) R.log.eatRate = ok.sr2;
  R.log.mode = R.mode;
  if (S.src.layout) R.log.file.layout = S.src.layout;
}
// an empty show that fills in while the analysis runs; the one before it is kept (R.before)
function startBlank(R) {
  R.io0 = S.src.st ? { ...S.src.st } : null;
  R.key = S.key + '|' + R.mode;
  R.prev = { mode: S.mode, cur: S.cur };
  forgetAnalysis();
  S.cur = null;
  S.mode = R.mode;
  R.before = docBegin();
  R.begun = true;
  UI.mode();
  UI.update();
}
/* a stored analysis of the same file and model: blocks without reading the video */
async function fromCache(R) {
  R.log.cache = R.C.fresh ? 'skipped' : 'none';
  if (R.C.fresh) return false;
  let c = null;
  try {
    c = await idb.get(R.key);
  } catch (e) {
    R.log.cache = 'error';
    perr('cache read: ' + e.message);
  }
  R.sig.throwIfAborted();
  if (!c || !(c.P || c.FM) || !cacheFits(c, R.src)) return false;
  if (c.FM) S.FM = c.FM;
  const P = c.FM ? fuseP(c.FM) : c.P;
  if (c.env && c.env.length === S.env.length) S.env.set(c.env);
  R.log.cache = 'hit';
  R.log.cachedProbes = P.length;
  if (!P.length) return false;
  UI.steps(4, 1, `用已儲存的分析結果重算（不讀影片）……`);
  R.note = rebuild(P, true);
  S.P = P;
  R.log.recomputeOnly = true;
  logResult(R);
  const more = closing(R);
  UI.notice(`已用儲存的分析結果重算：${R.log.songs} 首歌、${R.log.parts} 個分段` + more, !!more);
  return true;
}
// redraw the blocks from what is known so far
function live(R, P, upto) {
  const t = ms0();
  rebuild(P, false, upto);
  R.ms.live += ms0() - t;
  R.n.live++;
}
function logResult(R) {
  const count = t => S.blocks.filter(b => b.type === t).length;
  Object.assign(R.log, {
    status: 'done',
    labelSec: labelStats(S.cur),
    songs: count('song'),
    talks: count('talk'),
    parts: S.parts.length + 1
  });
}
function logTimes(R) {
  const { log, n, sec, ms } = R,
    tot = (ms0() - R.t0) / 1000,
    st = R.io0 && S.src.st,
    per = n.probes && st;
  Object.assign(log, {
    totalSec: +tot.toFixed(1),
    modelLoadSec: +sec.load.toFixed(1),
    probes: n.probes,
    coveragePct: S.src ? +Math.min(100, (sec.audio / S.src.dur) * 100).toFixed(1) : 0,
    decodeSec: +(ms.decode / 1000).toFixed(1),
    inferSec: +(ms.infer / 1000).toFixed(1),
    msPerProbe: n.probes ? Math.round((ms.decode + ms.infer) / n.probes) : undefined,
    phases: R.phases,
    liveUpdates: n.live,
    liveSec: +(ms.live / 1000).toFixed(1),
    readsPerProbe: per ? +((st.reads - R.io0.reads) / n.probes).toFixed(1) : undefined,
    MBPerProbe: per ? +((st.bytes - R.io0.bytes) / n.probes / 1e6).toFixed(2) : undefined,
    MBRead: st ? Math.round((st.bytes - R.io0.bytes) / 1e6) : undefined,
    readSec: st ? +((st.ms - R.io0.ms) / 1000).toFixed(1) : undefined,
    speedX: S.src && log.status === 'done' ? +(S.src.dur / Math.max(0.1, tot - sec.load)).toFixed(1) : 0
  });
}
/* ----- full mode: every second of the show through EfficientAT ----- */
async function analyseFull(R) {
  const { dur } = R,
    fm = (S.FM = {
      v: 2,
      grid: [],
      raw: {},
      vecModel: null,
      fx: { flux: new Float32Array(Math.ceil(dur * 100)) }
    });
  S.frontier = 0; // how far the analysis has come; null when done
  const st = await runFull(R, fm, {
    prog: (f, t) => UI.progress(f, t, true),
    live: end => {
      S.frontier = end < dur - 0.5 ? end : null;
      live(R, fuseP(fm), S.frontier ? end : 0);
    }
  });
  S.frontier = null;
  R.n.probes = fm.grid.length;
  R.sec.audio = dur;
  R.ms.decode = st.read;
  R.ms.infer = Object.values(st.inf).reduce((a, b) => a + b, 0);
  R.log.full = {
    readSec: +(st.read / 1000).toFixed(1),
    waitSec: +(st.wait / 1000).toFixed(1),
    inferSec: Object.fromEntries(Object.entries(st.inf).map(([k, v]) => [k, +(v / 1000).toFixed(1)])),
    windows: Object.fromEntries(Object.entries(fm.raw).map(([k, v]) => [k, v.length]))
  };
  UI.progress(1, '整理結果…');
  return { P: fuseP(fm), store: { v: 2, FM: fm } };
}
/* ----- quick mode: samples first everywhere, then only where something may hide ----- */
const QUICK = { coarse: [64, 32, 16], longRun: 330, longStep: 6, distStep: 4, bisect: 1.2, segStep: 2, chunk: 48 };
async function analyseQuick(R) {
  const { dur, P } = R,
    IO = readTuner(),
    pr = prober(R, IO),
    L = pr.len;
  let tp = ms0();
  const mark = n => {
    R.phases[n] = +((ms0() - tp) / 1000).toFixed(1);
    tp = ms0();
  };
  // 1) coarse passes over the whole show: every 64 s, then 32 s, then 16 s
  for (const [li, g] of QUICK.coarse.entries()) {
    pr.stage(0, li ? '補抽樣點' : '粗掃整場', li / 3, 1 / 3);
    const ts = [];
    for (let t = li ? g : 0; t < dur; t += g) ts.push(t);
    if (!li) ts.push(dur - L);
    await pr.at(ts);
    rebuild(P, false);
  }
  mark('coarse');
  // 2) look closer only where something may hide
  pr.stage(1, '檢查可能漏掉的換歌點');
  await pr.at(suspectTimes(P));
  mark('suspicious');
  // 3) binary search every place where the label changes between neighbouring probes
  for (let it = 0; it < 9; it++) {
    pr.stage(2, '精確定位接點', it / 9, 1 / 9);
    if (!(await pr.at(bisectTimes(P, L)))) break;
  }
  mark('bisect');
  R.log.io = ioReport(IO);
  // 4) direct segues (song straight into song): sample ±12 s around each one every 2 s, then place it again
  pr.stage(3, '細找直接接歌的位置');
  rebuild(P, false);
  const ts = [];
  S.blocks.forEach((b, i) => {
    if (i && b.type === 'song' && S.blocks[i - 1].type === 'song')
      for (let t = b.s - 12; t <= b.s + 12; t += QUICK.segStep) ts.push(t);
  });
  await pr.at(ts);
  mark('segue');
  R.log.loud = await loudScan(R, Math.max(2, IO.conc || 4), f =>
    UI.steps(3, f, '音量掃描：找很小聲的地方（換歌的主要線索）')
  );
  mark('loud');
  UI.steps(4, 1, '整理結果…');
  return { P, store: { v: 1, P } };
}
const byTime = P => [...P].sort((a, b) => a.t - b.t),
  loudRef = P =>
    pct(
      P.map(p => p.db),
      0.75
    );
// where a song change may hide: song stretches too long to be one song, dips in loudness, or a big change in sound between two song probes
function suspectTimes(P) {
  const ref = loudRef(P),
    Q = byTime(P),
    song = q => plab(q, ref) === 0,
    ts = [];
  for (let i = 0; i < Q.length; i++) {
    if (!song(Q[i])) continue;
    let j = i;
    while (j + 1 < Q.length && song(Q[j + 1])) j++;
    if (Q[j].s - Q[i].s > QUICK.longRun) for (let t = Q[i].s; t < Q[j].s; t += QUICK.longStep) ts.push(t);
    i = j;
  }
  const med = pct(
    Q.filter(song).map(q => q.db),
    0.5
  );
  for (const q of Q)
    if (song(q) && q.db < med - PRM.dipDb * 0.6) for (let t = q.s - 10; t <= q.s + 10; t += 2) ts.push(t);
  const ds = [];
  for (let k = 1; k < Q.length; k++) if (song(Q[k - 1]) && song(Q[k])) ds.push([k, pdist(Q[k - 1], Q[k])]);
  const th = pct(
    ds.map(d => d[1]),
    0.9
  );
  for (const [k, d] of ds)
    if (d >= th && d > 0.12) for (let t = Q[k - 1].s + QUICK.distStep; t < Q[k].s; t += QUICK.distStep) ts.push(t);
  return ts;
}
// halfway between neighbouring probes with different labels (L: length of a probe)
function bisectTimes(P, L) {
  const ref = loudRef(P),
    Q = byTime(P),
    ts = [];
  for (let k = 1; k < Q.length; k++) {
    const a = Q[k - 1],
      b = Q[k];
    if (b.t - a.t > QUICK.bisect && plab(a, ref) !== plab(b, ref)) ts.push((a.t + b.t) / 2 - L / 2);
  }
  return ts;
}
// storage cannot be queried from a browser, so measure it: try 1, 2, 4, 8 parallel reads on the first samples and keep the fastest
function readTuner() {
  const disk = S.envi && S.envi.disk;
  return {
    tries: disk === 'hdd' ? [1, 2, 4] : disk === 'ssd' ? [2, 4, 8] : [1, 2, 4, 8],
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
}
/* reads and classifies samples; at(times) adds them to R.P (each place once) and returns how many were new.
   The next chunk is read while the model works on this one. */
function prober(R, IO) {
  const { dur, P } = R,
    clf = R.models[R.C.model],
    len = clf ? clf.len : 2,
    have = new Set(),
    key = t => Math.round(t * 4),
    place = t => Math.round(clamp(t, 0, Math.max(0, dur - len)) * 100) / 100;
  let step = 0,
    phase = '',
    from = 0,
    span = 1,
    lastLive = 0;
  const read = (ch, c) => {
    const st = S.src.st,
      b0 = st ? st.bytes : 0,
      r0 = st ? st.reads : 0,
      t = ms0();
    return pMap(ch, x => getRange(R.src, x, Math.min(dur, x + len), R.sig), c, R.sig).then(auds => ({
      auds,
      dt: ms0() - t,
      mb: st ? (st.bytes - b0) / 1e6 : 0,
      reads: st ? st.reads - r0 : 0
    }));
  };
  const add = (s, f, r) => {
    P.push({
      t: s + len / 2,
      s,
      sp: r.sp,
      si: r.si,
      mu: r.mu,
      cr: r.cr,
      vec: r.vec,
      db: f.db,
      flat: f.flat,
      chroma: f.chroma
    });
    const e0 = Math.round(s * 10);
    for (let k = 0; k < f.rms.length && e0 + k < S.env.length; k++) S.env[e0 + k] = 20 * Math.log10(f.rms[k] + 1e-9);
  };
  return {
    len,
    // what the progress line says from now on: step 0–3, its name, and which part of the step's bar the next samples fill
    stage(s, name, f = 0, w = 1) {
      step = s;
      phase = name;
      from = f;
      span = w;
    },
    async at(ts) {
      ts = [...new Set(ts.map(place))].filter(t => !have.has(key(t))).sort((a, b) => a - b);
      if (!ts.length) return 0;
      ts.forEach(t => have.add(key(t)));
      let i = 0,
        done = 0,
        next = null;
      while (i < ts.length || next) {
        R.sig.throwIfAborted();
        let cur = next;
        next = null;
        if (!cur) {
          const c = IO.pick(),
            ch = ts.slice(i, i + (IO.conc ? QUICK.chunk : Math.max(8, c * 3)));
          i += ch.length;
          cur = { ch, c, p: read(ch, c) };
        }
        const rd = await cur.p,
          ch = cur.ch;
        R.ms.decode += rd.dt;
        if (!IO.conc && !cur.ahead) IO.done(cur.c, rd.mb, rd.dt, rd.reads, ch.length);
        if (IO.conc && i < ts.length) {
          const nch = ts.slice(i, i + QUICK.chunk);
          i += nch.length;
          next = { ch: nch, c: IO.conc, ahead: true, p: read(nch, IO.conc) };
          next.p.catch(() => {}); // reported when it is awaited
        }
        const fs = rd.auds.map(probeFeat),
          ti = ms0(),
          rs = clf ? await clf.run(rd.auds) : fs.map(heurP);
        R.ms.infer += ms0() - ti;
        ch.forEach((t, j) => add(t, fs[j], rs[j]));
        R.n.probes += ch.length;
        R.sec.audio += len * ch.length;
        done += ch.length;
        UI.steps(
          step,
          from + span * Math.min(1, done / ts.length),
          `步驟 ${step + 1}/4　${phase}　已抽樣 ${R.n.probes} 處（只分析了全長的 ${Math.min(100, (R.sec.audio / dur) * 100).toFixed(0)}%）`
        );
        if (P.length > 2 && performance.now() - lastLive > 700) {
          live(R, P);
          lastLive = performance.now();
        }
      }
      return ts.length;
    }
  };
}
