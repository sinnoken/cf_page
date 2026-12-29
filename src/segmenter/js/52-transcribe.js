/* ---------- transcription: talk blocks → sentences with times, lyric snippets. Reports through UI, no page access ---------- */
// batch state. ac: stops the block being transcribed; lyric: the same for a lyric run (the two take turns: they share the model)
const TX = { queue: [], cur: null, ac: null, lyric: null, running: false, fetching: false, done: 0, total: 0 }; // fetching: the model is being downloaded or copied
const asrLang = () => {
  try {
    return localStorage.getItem('seg:asrLang') || 'auto';
  } catch (_) {
    return 'auto';
  }
};
async function getQwen() {
  if (QWQ) return QWQ;
  if (QWP) return QWP;
  if (!(await qwHave())) await UI.model();
  QWP = (async () => {
    const t0 = ms0(),
      ort = await ortLib();
    UI.progress(0, '載入轉錄模型…（約 0.88 GB，第一次較久）');
    const ep = QWCPU ? 'wasm' : 'webgpu';
    if (ep === 'webgpu' && !(await gpuF16()).ok) throw new Error('轉錄需要支援 f16 的 GPU');
    const m = embBytes('qwMel', '/models/qwen_mel_filters.f32').then(
        u => new Float32Array(u.buffer, u.byteOffset, u.byteLength / 4)
      ),
      Q = await qwLoad(qwGet, ort, ep, await m).finally(() => ep === 'webgpu' && watchGPU());
    Q.loadSec = +((ms0() - t0) / 1000).toFixed(1);
    Q.ep = ep;
    return (QWQ = Q);
  })();
  try {
    return await QWP;
  } finally {
    QWP = null;
    if (!S.busy && !TX.running) UI.done();
  }
}
// the model failed while running: the next try loads it again
function dropQwen() {
  const Q = QWQ;
  QWQ = null;
  for (const s of [Q?.enc, Q?.init, Q?.step])
    try {
      s?.release?.()?.catch?.(() => {});
    } catch (_) {}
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
async function transcribeRange(Q, src, a, z, lang, sig, onPiece) {
  const pcm = await getRange(src, a, z, sig),
    P = qwPieces(pcm),
    lines = [];
  let code = lang === 'auto' ? null : lang,
    det = null,
    k = 0,
    reruns = 0;
  const run = async (x, opt) => {
    sig.throwIfAborted();
    return qwRun(Q, x, code, sig, opt);
  };
  for (const [s, e] of P) {
    const x = pcm.subarray(Math.round(s * SR), Math.round(e * SR));
    let r = await run(x);
    // a locked language that yields nothing on a loud piece: try once more letting the model detect it
    if (code && lang === 'auto' && !r.text && e - s > 3) {
      const c = code;
      code = null;
      r = await run(x);
      code = c;
      reruns++;
    }
    if (r.finish === 'max') {
      const r2 = await run(x, { maxNew: r.maxNew * 2 });
      reruns++;
      if (r2.finish === 'eos' || r2.text.length > r.text.length) r = r2;
    } else if (r.finish === 'rep' && e - s >= 6) {
      const m = qwMid(x),
        h1 = await run(x.subarray(0, m)),
        h2 = await run(x.subarray(m));
      reruns += 2;
      const both = [h1.text, h2.text].filter(Boolean).join(' ');
      if (both.length >= r.text.length)
        r = { ...r, text: both, finish: h1.finish === 'eos' && h2.finish === 'eos' ? 'eos' : 'rep' };
    }
    if (!code && lang === 'auto' && r.finish === 'eos' && r.text) code = qwCode(Q, r.lang);
    det = det || r.lang;
    const txt = toTrad(r.text, r.lang || code),
      cps = txt.length / Math.max(0.5, e - s),
      bad = r.finish !== 'eos' || cps > 14 || (e - s > 8 && txt.length < 2);
    if (txt) lines.push(...toLines(txt, a + s, a + e, bad));
    onPiece?.(++k / P.length);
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
function asrTime(sec, dev) {
  const L = PERF.lyr.filter(l => l.kind === 'mc' && l.dev === dev && l.inferSec),
    sum = k => L.reduce((s, l) => s + l[k], 0);
  return L.length ? (sec * sum('inferSec')) / sum('audioSec') : sec / 2;
}
/* the batch: talk blocks in order, one at a time; the analysis has the GPU first */
async function transcribe(ids) {
  if (S.busy) return UI.notice('分析完成後才能轉錄');
  if (!S.src || S.opening) return UI.notice('請先開啟這支影片');
  if (TX.lyric) return UI.notice('正在辨識歌詞，完成後再轉錄');
  for (const id of ids) if (!TX.queue.includes(id) && TX.cur !== id) TX.queue.push(id);
  TX.total = TX.queue.length + (TX.cur != null ? 1 : 0) + TX.done;
  UI.update();
  if (TX.running) return;
  TX.running = true;
  let Q;
  try {
    Q = await getQwen();
  } catch (e) {
    TX.queue = [];
    TX.running = false;
    TX.done = TX.total = 0;
    UI.done();
    UI.update();
    if (e.message !== CANCELLED) UI.notice('無法載入轉錄模型：' + e.message, true);
    return;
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
        model: 'qwen3-asr-0.6b',
        dev: Q.ep,
        audioSec: +(z - a).toFixed(1),
        loadSec: Q.loadSec
      };
    try {
      const r = await transcribeRange(Q, S.src, a, z, lang, signal, f => {
        const next = TX.queue.map(i => S.blocks.find(x => x.id === i)).reduce((s, x) => s + (x ? x.e - x.s : 0), 0);
        UI.progress(
          (TX.done + f) / TX.total,
          `轉錄 MC ${TX.done + 1} / ${TX.total}：${fmt(a)}–${fmt(z)}，約還要 ${fmtD(asrTime((z - a) * (1 - f) + next, Q.ep))}`
        );
      });
      if (S.docNo !== doc) throw new Error(CANCELLED); // another show was opened
      docText(a, z, { lang: r.lang || lang, auto: lang === 'auto', at: Date.now(), lines: r.lines });
      L.inferSec = +((ms0() - t0) / 1000).toFixed(1);
      L.chars = r.lines.reduce((s, l) => s + l.t.length, 0);
      L.reruns = r.reruns;
      L.lang = r.lang;
    } catch (e) {
      L.err = String(e.message).slice(0, 200);
      if (e.gpu) {
        dropQwen();
        TX.queue = [];
      }
      if (e.message !== CANCELLED)
        UI.notice(
          `轉錄失敗${e.gpu ? '，已停止（再按一次會重新載入模型並繼續）' : ''}：` +
            (e.gpu ? await gpuWhy(e, t0) : e.message),
          true
        );
    }
    PERF.lyr.push(L);
    perfSave();
    TX.done++;
    TX.cur = null;
    UI.update();
  }
  TX.queue = [];
  TX.running = false;
  TX.done = TX.total = 0;
  UI.done();
  UI.update();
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
    L = { at: new Date().toLocaleString(), kind: 'lyric', model: 'qwen3-asr-0.6b', audioSec: +(z - a).toFixed(1) };
  UI.lyric('載入模型中…');
  try {
    const Q = await getQwen();
    L.dev = Q.ep;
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
      UI.lyric(e.message === CANCELLED ? '已取消' : '辨識失敗：' + (e.gpu ? await gpuWhy(e, t0) : e.message));
  } finally {
    TX.lyric = null;
    PERF.lyr.push(L);
    perfSave();
    UI.done();
  }
  return false;
}
