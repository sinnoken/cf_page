/* ---------- transcription: talk blocks → sentences with times, lyric snippets. Reports through UI, no page access ---------- */
// batch state. ac: stops the block being transcribed; lyric: the same for a lyric run (the two take turns: they share the model)
const TX = {
  queue: [],
  cur: null,
  ac: null,
  lyric: null,
  running: false,
  aligning: false,
  fetching: false,
  short: false,
  done: 0,
  total: 0
}; // fetching: the model is being downloaded or copied
const asrLang = () => {
  try {
    return localStorage.getItem('seg:asrLang') || 'auto';
  } catch (_) {
    return 'auto';
  }
};
// what to do when the larger model fails: most likely it does not fit on this GPU
const sizeTip = async size =>
  size !== '1.7'
    ? ''
    : '。1.7B 要比較多顯示卡記憶體，可以到「控制台 › 設定」' +
      ((await mdlHave(QW['0.6'].files)) ? '改用 0.6B' : '按「安裝模型」加裝 0.6B');
async function getQwen() {
  if (QWQ) return QWQ;
  if (QWP) return QWP;
  if (!(await qwHave())) await UI.model();
  QWP = (async () => {
    const t0 = ms0(),
      M = QW[(await mdlUse()) || mdlPick()],
      ort = await ortLib();
    UI.progress(0, `載入轉錄模型 ${M.size}B…（約 ${(M.total / 1e9).toFixed(2)} GB，第一次較久）`);
    const ep = QWCPU ? 'wasm' : 'webgpu';
    if (ep === 'webgpu' && !(await gpuF16()).ok) throw new Error('轉錄需要支援 f16 的 GPU');
    const m = embBytes('qwMel', '/models/qwen_mel_filters.f32').then(
        u => new Float32Array(u.buffer, u.byteOffset, u.byteLength / 4)
      ),
      Q = await qwLoad(n => qwGet(M.pre + n), ort, ep, await m, M.H)
        .catch(e => {
          PERF.lyr.push({
            at: new Date().toLocaleString(),
            kind: 'load',
            model: M.id,
            dev: ep,
            err: String(e.message).slice(0, 200)
          });
          perfSave();
          throw Object.assign(new Error(e.message), { size: M.size });
        })
        .finally(() => ep === 'webgpu' && watchGPU());
    Q.loadSec = +((ms0() - t0) / 1000).toFixed(1);
    Q.ep = ep;
    Q.id = M.id;
    Q.size = M.size;
    return (QWQ = Q);
  })();
  try {
    return await QWP;
  } finally {
    QWP = null;
    if (!S.busy && !TX.running) UI.done();
  }
}
// the model failed while running (the next try loads it again), or its memory is needed
function dropQwen() {
  const Q = QWQ;
  QWQ = null;
  return dropSessions(Q?.enc, Q?.init, Q?.step);
}
async function dropSessions(...L) {
  for (const s of L)
    try {
      await s?.release?.();
    } catch (_) {}
}
/* the exact times of sentences that are there. jobs: [{ s, e }], stretches that were transcribed in one go (textUntimed). Each is
   cut into the same pieces again, and a piece is heard together with its sentences. The transcription model makes room for this
   one, which goes again at the end: both together are more than many a GPU has. Whatever goes wrong here, the text stays, with
   the estimated times it has, and can be done later */
async function alignText(jobs) {
  const src = S.src,
    doc = S.docNo,
    { signal } = (TX.ac = new AbortController()),
    all = jobs.reduce((s, j) => s + j.e - j.s, 0),
    t0 = ms0(),
    L = { at: new Date().toLocaleString(), kind: 'align', model: 'qwen3-forcedaligner-0.6b', off: 0 };
  let A = null,
    sec = 0; // done
  TX.aligning = true;
  UI.update();
  try {
    UI.progress(0, '載入字幕對時模型…（約 1.05 GB）');
    await dropQwen();
    const ep = QWCPU ? 'wasm' : 'webgpu',
      m = await embBytes('qwMel', '/models/qwen_mel_filters.f32'),
      mel = new Float32Array(m.buffer, m.byteOffset, m.byteLength / 4);
    signal.throwIfAborted();
    const own = await mdlUse(); // the word list is the same in both sizes
    if (!own) throw new Error('對準也要用到轉錄模型的詞彙檔，請先安裝轉錄模型');
    A = await faLoad(n => qwGet((n === 'vocab.json' ? QW[own].pre : '') + n), await ortLib(), ep, mel).finally(
      () => ep === 'webgpu' && watchGPU()
    );
    L.dev = ep;
    L.loadSec = +((ms0() - t0) / 1000).toFixed(1);
    const t1 = ms0();
    for (const j of jobs) {
      const pcm = await getRange(src, j.s, j.e, signal),
        lines = S.text.lines.filter(l => midOf(l) >= j.s && midOf(l) < j.e),
        out = [];
      const own = lines.map(l => ({ s: l.s - j.s, e: l.e - j.s, l }));
      for (const { a, z, own: mine } of alignPieces(qwPieces(pcm, j.long), own, j.e - j.s)) {
        signal.throwIfAborted();
        const got = sec + a,
          left = got > 5 ? `，約還要 ${fmtD((((ms0() - t1) / 1000) * (all - got)) / got)}` : '';
        UI.progress(got / all, `對準字幕時間：${fmt(j.s + a)}${left}`);
        const texts = mine.map(x => x.l.t),
          r = await faRun(A, pcm.subarray(Math.round(a * SR), Math.round(z * SR)), texts.join('\n'));
        // text and sound do not go together (a wrong transcript, noise): the estimate is no worse
        if (r.kept < 0.6) L.off++;
        else faLines(texts, r.u, j.s + a).forEach((t, i) => t && out.push([mine[i].l, t]));
      }
      if (S.docNo !== doc) throw new Error(CANCELLED);
      docTimes(j.s, j.e, out);
      sec += j.e - j.s;
      UI.update();
    }
    L.inferSec = +((ms0() - t1) / 1000).toFixed(1);
  } catch (e) {
    L.err = String(e.message).slice(0, 200);
    if (e.message !== CANCELLED && !signal.aborted)
      UI.notice('字幕時間沒有全部對準，文字都在。可以在「匯出」的「MC 文字」再按一次：' + (await gpuWhy(e, t0)), true);
  } finally {
    L.audioSec = +sec.toFixed(1);
    TX.aligning = false;
    await dropSessions(A?.s);
    PERF.lyr.push(L);
    perfSave();
  }
}
/* which sentences to hear with which piece. The sentences of a piece fill it exactly when it is cut as it was when they were
   transcribed. After an edge was moved, or in an old file, the cuts can differ: pieces that a sentence reaches across are heard as
   one, so no sentence is looked for in sound it is not in. Over a minute in one go: left as they are */
function alignPieces(P, own, dur) {
  let G = P.map(([a, z]) => ({ a, z, own: [] }));
  for (const x of own) {
    const s = clamp(x.s, 0, dur),
      e = clamp(x.e, 0, dur),
      hit = G.filter(g => Math.min(g.z, e) - Math.max(g.a, s) > 0.05),
      n = hit[0] || { a: s, z: e, own: [] };
    n.a = Math.min(n.a, s, ...hit.map(g => g.a));
    n.z = Math.max(n.z, e, ...hit.map(g => g.z));
    n.own.push(...hit.slice(1).flatMap(g => g.own), x);
    G = [...G.filter(g => !hit.includes(g)), n];
  }
  for (const g of G) g.own.sort((x, y) => x.s + x.e - y.s - y.e);
  return G.filter(g => g.own.length && g.z - g.a <= 60).sort((x, y) => x.a - y.a);
}
// the transcribed stretches whose times are still estimates. One that was cut where segments meet (blocksOut) is whole again here
function textUntimed() {
  const o = [];
  for (const r of S.text.ranges) {
    const p = o.at(-1);
    if (p && !p.al === !r.al && r.at && p.at === r.at && r.s - p.e < 0.02) p.e = r.e;
    else o.push({ ...r });
  }
  return o.filter(r => !r.al && S.text.lines.some(l => midOf(l) >= r.s && midOf(l) < r.e));
}
/* text → lines with times: sentences spread over the piece by length; Chinese to Taiwan Traditional */
let CC_TW = null,
  CC_HK = null;
function toTrad(t, lang) {
  const L = String(lang || '').toLowerCase();
  if (!window.OpenCC || /^(ja|japanese|en|english|ko|korean)/.test(L)) return t;
  if (/[぀-ヿ]/.test(t)) return t; // kana: Japanese, leave it
  if (/^(yue|cantonese)/.test(L)) return (CC_HK ||= OpenCC.Converter({ from: 'cn', to: 'hk' }))(t);
  if (/^(zh|chinese)/.test(L) || !L || L === 'auto') {
    const o = (CC_TW ||= OpenCC.Converter({ from: 'cn', to: 'twp' }))(t);
    return /对象|對象/.test(t) && !t.includes('物件') ? o.replace(/物件/g, '對象') : o; // its word list takes 对象 for the programmer's
  }
  return t;
}
function toLines(text, a, z, flag) {
  const parts = (text.match(/[^。！？!?…]+[。！？!?…」』）)]*/g) || []).map(s => s.trim()).filter(Boolean),
    out = [];
  // long runs with no full stop: break at commas so a caption stays readable
  for (const p of parts)
    if (p.length <= 40) out.push(p);
    else {
      let cur = '';
      for (const c of p.split(/(?<=[，、,])/)) {
        if (cur && (cur + c).length > 32) (out.push(cur), (cur = ''));
        cur += c;
      }
      if (cur) out.push(cur);
    }
  const n = out.reduce((s, x) => s + x.length, 0) || 1;
  let t = a;
  return out.map(x => {
    const d = ((z - a) * x.length) / n,
      l = { s: +t.toFixed(2), e: +(t + d).toFixed(2), t: x };
    if (flag) l.flag = 1;
    t += d;
    return l;
  });
}
/* one range of a block → lines. The language is detected on the first clean piece and then kept for the
   rest of the range (a known language goes into the prompt, which the model's README recommends).
   A piece that hit the length limit runs again with twice the limit; one that looped is split at its
   quietest point and each half runs on its own. */
// long: see qwPieces
async function transcribeRange(Q, src, a, z, lang, sig, onPiece, long) {
  const pcm = await getRange(src, a, z, sig),
    P = qwPieces(pcm, long),
    all = P.reduce((s, p) => s + p[1] - p[0], 0),
    lines = [];
  let code = lang === 'auto' ? null : lang,
    det = null,
    k = 0,
    reruns = 0;
  const run = async (x, opt) => {
    sig.throwIfAborted();
    return qwRun(Q, x, code, sig, opt);
  };
  /* one piece → [{ s, e, r }]. A long one in which the model goes round in circles, or writes so little that it must have passed
     over something (a few quiet sentences between long pauses), is heard again in short pieces. A short one that goes round in
     circles: its two halves, each by itself, down to 3 s. whole: a long piece, not yet cut short */
  const hear = async (s, e, whole) => {
    const x = pcm.subarray(Math.round(s * SR), Math.round(e * SR));
    let r = await run(x);
    // a locked language that yields nothing on a loud piece: try once more letting the model detect it
    if (code && lang === 'auto' && !r.text && e - s > 3 && !whole) {
      const c = code;
      code = null;
      r = await run(x);
      code = c;
      reruns++;
    }
    if (whole) {
      // in tokens, so that it holds for any language: talk has 2–3 in a second
      if (r.finish === 'eos' && r.tokens >= 1.2 * (e - s)) return [{ s, e, r }];
      const L = [];
      for (const [u, v] of qwPieces(x)) L.push(...(await hear(s + u, s + v)));
      reruns += L.length;
      if (r.finish !== 'eos' || L.reduce((n, p) => n + p.r.text.length, 0) > r.text.length) return L;
    } else if (r.finish === 'max' || r.finish === 'rep') {
      if (e - s >= 6) {
        const m = s + qwMid(x) / SR,
          L = [...(await hear(s, m)), ...(await hear(m, e))];
        reruns += 2;
        if (r.finish === 'max' || L.reduce((n, p) => n + p.r.text.length, 0) >= r.text.length) return L;
      } else if (r.finish === 'max') {
        const r2 = await run(x, { maxNew: r.maxNew * 2 });
        reruns++;
        if (r2.finish === 'eos' || r2.text.length > r.text.length) r = r2;
      }
    }
    return [{ s, e, r }];
  };
  for (const p of P) {
    for (const { s, e, r } of await hear(...p, long && p[1] - p[0] > 21)) {
      if (!code && lang === 'auto' && r.finish === 'eos' && r.text) code = qwCode(Q, r.lang);
      det = det || r.lang;
      const txt = toTrad(r.text, r.lang || code),
        cps = txt.length / Math.max(0.5, e - s),
        bad = r.finish !== 'eos' || cps > 14 || (e - s > 8 && txt.length < 2);
      if (txt) lines.push(...toLines(txt, a + s, a + e, bad));
    }
    onPiece?.((k += p[1] - p[0]) / all);
  }
  return { lines, lang: code || det, reruns };
}
const firstLine = b => textOf(b)[0]?.t || '';
// what was transcribed of a block, in seconds, and the rest (after a moved edge or a merge)
const textCover = b => S.text.ranges.reduce((s, r) => s + Math.max(0, common(r, b)), 0),
  textGap = b => b.e - b.s - textCover(b);
// its language: that of the longest transcribed stretch in it
function textHow(b) {
  let best = null;
  for (const r of S.text.ranges) if (common(r, b) > Math.max(0, best ? common(best, b) : 0)) best = r;
  return best || { lang: '' };
}
function textState(b) {
  if (TX.cur === b.id) return 'run';
  if (TX.queue.includes(b.id)) return 'wait';
  const L = textOf(b);
  if (!L.length && textCover(b) < 1) return 'none'; // a second or less is a neighbour's, from before its edge moved
  if (textGap(b) > 2) return 'stale';
  return L.some(l => l.flag) ? 'flag' : 'ok';
}
// how long `sec` seconds of talk take on this computer, from its own past runs; before there are any: half their length
function asrTime(sec, Q) {
  const L = PERF.lyr.filter(l => l.kind === 'mc' && l.dev === Q.ep && l.model === Q.id && l.inferSec),
    sum = k => L.reduce((s, l) => s + l[k], 0);
  return L.length ? (sec * sum('inferSec')) / sum('audioSec') : Q.size === '1.7' ? sec * 0.8 : sec / 2;
}
/* the batch: talk blocks in order, one at a time; the analysis has the GPU first */
async function transcribe(ids) {
  if (S.busy) return UI.notice('分析完成後才能轉錄');
  if (!S.src || S.opening) return UI.notice('請先開啟這支影片');
  if (TX.lyric) return UI.notice('正在辨識歌詞，完成後再轉錄');
  for (const id of ids) if (!TX.queue.includes(id) && TX.cur !== id) TX.queue.push(id);
  TX.total = TX.queue.length + (TX.cur != null ? 1 : 0) + TX.done;
  UI.update();
  if (!TX.running) await textRun([]);
}
// exact times for what was transcribed without them
async function alignRest() {
  if (S.busy) return UI.notice('分析完成後才能對準');
  if (!S.src || S.opening) return UI.notice('請先開啟這支影片');
  if (TX.lyric || TX.running) return;
  await textRun(textUntimed());
}
// what is asked for while the times are being worked out comes after them
async function textRun(jobs) {
  TX.running = true;
  try {
    for (;;)
      if (TX.queue.length) jobs.push(...(await transcribeQueue()));
      else if (jobs.length) {
        const j = jobs;
        jobs = [];
        if (await faHave()) await alignText(j);
        else if (TX.fa) {
          TX.fa = false; // the browser has cleared it away
          UI.notice('字幕對時模型不在了，字幕時間維持估算。可以重新加裝');
        }
      } else break;
  } finally {
    TX.queue = [];
    TX.running = false;
    TX.done = TX.total = 0;
    if (!S.busy) UI.done();
    UI.update();
  }
}
// → what was transcribed, for alignText; nothing when the user has cancelled or the GPU has failed: that can be done later
async function transcribeQueue() {
  // exact times follow, so the pieces can be long; not after the GPU has failed on such a one
  const long = !TX.short && (await faHave());
  let Q,
    jobs = [];
  try {
    Q = await getQwen();
  } catch (e) {
    TX.queue = [];
    if (e.message !== CANCELLED) UI.notice('無法載入轉錄模型：' + e.message + (await sizeTip(e.size)), true);
    return [];
  }
  const lang = asrLang();
  // cancelText empties the queue; blocks asked for after that are simply next
  while (TX.queue.length) {
    const id = TX.queue.shift(),
      b = S.blocks.find(x => x.id === id),
      doc = S.docNo;
    if (!b || !S.src) continue;
    TX.cur = id;
    const { signal } = (TX.ac = new AbortController());
    UI.update();
    const t0 = ms0(),
      a = b.s,
      z = b.e,
      L = {
        at: new Date().toLocaleString(),
        kind: 'mc',
        model: Q.id,
        dev: Q.ep,
        audioSec: +(z - a).toFixed(1),
        loadSec: Q.loadSec
      };
    try {
      const r = await transcribeRange(
        Q,
        S.src,
        a,
        z,
        lang,
        signal,
        f => {
          const next = TX.queue.map(i => S.blocks.find(x => x.id === i)).reduce((s, x) => s + (x ? x.e - x.s : 0), 0);
          UI.progress(
            (TX.done + f) / TX.total,
            `轉錄 MC ${TX.done + 1} / ${TX.total}：${fmt(a)}–${fmt(z)}，約還要 ${fmtD(asrTime((z - a) * (1 - f) + next, Q))}`
          );
        },
        long
      );
      if (S.docNo !== doc) throw new Error(CANCELLED); // another show was opened
      docText(a, z, {
        lang: r.lang || lang,
        auto: lang === 'auto',
        at: Date.now(),
        ...(long && { long }),
        lines: r.lines
      });
      jobs.push({ s: a, e: z, long });
      L.inferSec = +((ms0() - t0) / 1000).toFixed(1);
      L.chars = r.lines.reduce((s, l) => s + l.t.length, 0);
      L.reruns = r.reruns;
      L.long = long;
      L.lang = r.lang;
    } catch (e) {
      L.err = String(e.message).slice(0, 200);
      if (e.gpu) {
        dropQwen();
        TX.short = true;
        TX.queue = [];
        jobs = [];
      }
      if (e.message === CANCELLED || signal.aborted) jobs = [];
      else
        UI.notice(
          `轉錄失敗${e.gpu ? '，已停止（再按一次會重新載入模型並繼續）' : ''}：` +
            (e.gpu ? (await gpuWhy(e, t0)) + (await sizeTip(Q.size)) : e.message),
          true
        );
    }
    PERF.lyr.push(L);
    perfSave();
    TX.done++;
    TX.cur = null;
    UI.update();
  }
  return jobs;
}
function cancelText() {
  TX.queue = [];
  stopJob(TX.ac);
  stopJob(TX.lyric);
  UI.update();
}
// song: b.lyric from the seconds a–z of the block
async function lyricSnippet(b, a, z) {
  if (TX.running || TX.lyric) return void UI.lyric(TX.lyric ? '正在辨識另一首' : '講話轉錄中，完成後再辨識歌詞');
  const { signal } = (TX.lyric = new AbortController()),
    doc = S.docNo,
    src = S.src,
    t0 = ms0(),
    L = { at: new Date().toLocaleString(), kind: 'lyric', audioSec: +(z - a).toFixed(1) };
  UI.lyric('載入模型中…');
  try {
    const Q = await getQwen();
    L.dev = Q.ep;
    L.model = Q.id;
    L.size = Q.size;
    UI.lyric(`辨識 ${fmt(a)} – ${fmt(z)} 中…`);
    const r = await transcribeRange(Q, src, a, z, asrLang(), signal),
      lyric = r.lines.map(l => l.t).join(' ') || '（沒有辨識出文字）';
    L.inferSec = +((ms0() - t0) / 1000).toFixed(1);
    L.chars = lyric.length;
    if (S.docNo !== doc) return false;
    docPatch(b.id, { lyric, lyricAt: Date.now() });
    return true;
  } catch (e) {
    L.err = String(e.message).slice(0, 200);
    if (e.gpu) dropQwen();
    if (S.docNo === doc)
      UI.lyric(
        e.message === CANCELLED
          ? '已取消'
          : '辨識失敗：' + (e.gpu ? await gpuWhy(e, t0) : e.message) + (await sizeTip(e.gpu ? L.size : e.size))
      );
  } finally {
    TX.lyric = null;
    PERF.lyr.push(L);
    perfSave();
    UI.done();
  }
  return false;
}
