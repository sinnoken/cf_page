/* ---------- transcription: talk blocks → sentences with times, lyric snippets. Reports through UI, no page access ---------- */
const TX = { queue: [], cur: null, abort: false, done: 0, total: 0 }; // batch state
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
    UI.progress(0, '載入轉錄模型…（約 0.9 GB，第一次較久）');
    const ep = QWCPU ? 'wasm' : 'webgpu';
    if (ep === 'webgpu' && !(await gpuF16()).ok) throw new Error('轉錄需要支援 f16 的 GPU');
    const m = embBytes('qwMel', '/models/qwen_mel_filters.f32').then(
        u => new Float32Array(u.buffer, u.byteOffset, u.byteLength / 4)
      ),
      Q = await qwLoad(qwGet, ort, ep, await m);
    Q.loadSec = +((ms0() - t0) / 1000).toFixed(1);
    Q.ep = ep;
    return (QWQ = Q);
  })();
  try {
    return await QWP;
  } finally {
    QWP = null;
    if (!S.busy && !TX.cur) UI.done();
  }
}
/* text → lines with times: sentences spread over the piece by length; Chinese to Taiwan Traditional */
let CC_TW = null,
  CC_HK = null;
function toTrad(t, lang) {
  const L = String(lang || '').toLowerCase();
  if (!window.OpenCC || /^(ja|japanese|en|english|ko|korean)/.test(L)) return t;
  if (/[぀-ヿ]/.test(t)) return t; // kana: Japanese, leave it
  if (/^(yue|cantonese)/.test(L)) return (CC_HK ||= OpenCC.Converter({ from: 'cn', to: 'hk' }))(t);
  if (/^(zh|chinese)/.test(L) || !L || L === 'auto') return (CC_TW ||= OpenCC.Converter({ from: 'cn', to: 'twp' }))(t);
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
// one range of a block → lines
/* one range of a block → lines. The language is detected on the first clean piece and then kept for the
   rest of the range (a known language goes into the prompt, which the model's README recommends).
   A piece that hit the length limit runs again with twice the limit; one that looped is split at its
   quietest point and each half runs on its own. */
async function transcribeRange(Q, a, z, lang, onPiece) {
  const pcm = await getRange(a, z),
    P = qwPieces(pcm),
    lines = [],
    sig = {
      throwIfAborted() {
        if (TX.abort) throw new Error('已取消');
      }
    };
  let code = lang === 'auto' ? null : lang,
    det = null,
    k = 0,
    reruns = 0;
  const run = async (x, opt) => {
    abortSig.throwIfAborted();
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
    const txt = toTrad(r.text, code || r.lang),
      cps = txt.length / Math.max(0.5, e - s),
      bad = r.finish !== 'eos' || cps > 14 || (e - s > 8 && txt.length < 2);
    if (txt) lines.push(...toLines(txt, a + s, a + e, bad));
    onPiece?.(++k / P.length);
  }
  return { lines, lang: code || det, reruns };
}
const textOf = b => (b.text?.lines || []).filter(l => l.e > b.s - 1 && l.s < b.e + 1);
const firstLine = b => textOf(b)[0]?.t || '';
function textGap(b) {
  // seconds of the block not covered by its transcription (after a type change, a moved edge or a merge)
  if (!b.text) return 0;
  return Math.max(0, b.text.s - b.s) + Math.max(0, b.e - b.text.e);
}
function textState(b) {
  if (TX.cur === b.id) return 'run';
  if (TX.queue.includes(b.id)) return 'wait';
  if (!b.text) return 'none';
  if (textGap(b) > 2) return 'stale';
  return textOf(b).some(l => l.flag) ? 'flag' : 'ok';
}
/* the batch: talk blocks in order, one at a time; the analysis has the GPU first */
async function transcribe(ids) {
  if (S.busy) return UI.notice('分析完成後才能轉錄');
  if (!S.src) return UI.notice('請先開啟這支影片');
  for (const id of ids) if (!TX.queue.includes(id) && TX.cur !== id) TX.queue.push(id);
  TX.total = TX.queue.length + (TX.cur != null ? 1 : 0) + TX.done;
  UI.update();
  if (TX.cur != null || TX.running) return;
  TX.running = true;
  TX.abort = false;
  let Q;
  try {
    Q = await getQwen();
  } catch (e) {
    TX.queue = [];
    TX.running = false;
    TX.done = TX.total = 0;
    UI.done();
    UI.update();
    if (e.message !== '已取消') UI.notice('無法載入轉錄模型：' + e.message, true);
    return;
  }
  const lang = asrLang();
  while (TX.queue.length && !TX.abort) {
    const id = TX.queue.shift(),
      b = S.blocks.find(x => x.id === id);
    if (!b) continue;
    TX.cur = id;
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
      const r = await transcribeRange(Q, a, z, lang, f =>
        UI.progress((TX.done + f) / TX.total, `轉錄 MC ${TX.done + 1} / ${TX.total}：${fmt(a)}–${fmt(z)}`)
      );
      docPatch(id, { text: { s: a, e: z, lang: r.lang || lang, auto: lang === 'auto', at: Date.now(), lines: r.lines } });
      L.inferSec = +((ms0() - t0) / 1000).toFixed(1);
      L.chars = r.lines.reduce((s, l) => s + l.t.length, 0);
      L.reruns = r.reruns;
      L.lang = r.lang;
    } catch (e) {
      L.err = String(e.message).slice(0, 200);
      if (e.message !== '已取消') UI.notice('轉錄失敗：' + e.message, true);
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
  TX.abort = true;
  TX.queue = [];
  UI.update();
}
// song: b.lyric from the seconds a–z of the block
async function lyricSnippet(b, a, z) {
  const t0 = ms0(),
    L = { at: new Date().toLocaleString(), kind: 'lyric', model: 'qwen3-asr-0.6b', audioSec: +(z - a).toFixed(1) };
  UI.lyric('載入模型中…');
  try {
    const Q = await getQwen();
    L.dev = Q.ep;
    UI.lyric(`辨識 ${fmt(a)} – ${fmt(z)} 中…`);
    TX.abort = false;
    const r = await transcribeRange(Q, a, z, asrLang()),
      lyric = r.lines.map(l => l.t).join(' ') || '（沒有辨識出文字）';
    L.inferSec = +((ms0() - t0) / 1000).toFixed(1);
    L.chars = lyric.length;
    docPatch(b.id, { lyric });
    return true;
  } catch (e) {
    L.err = String(e.message).slice(0, 200);
    UI.lyric(e.message === '已取消' ? '' : '辨識失敗：' + e.message);
  } finally {
    PERF.lyr.push(L);
    perfSave();
    UI.done();
  }
  return false;
}
