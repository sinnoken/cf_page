/* ---------- text: MC transcription and lyric snippets with Qwen3-ASR (on demand, GPU only) ----------
   The model (~0.88 GB) is fetched once from Hugging Face or copied from a local folder into the browser's
   IndexedDB, in 64 MB pieces (OPFS is refused on file:// pages); after that it loads with no network. Results live on the blocks (b.text, b.lyric). */
const QWLOCAL = LOCAL && new URLSearchParams(location.search).has('qwlocal'),
  QWCPU =
    (LOCAL || new URLSearchParams(location.search).has('hooks')) && new URLSearchParams(location.search).has('asrcpu'); // tests: no GPU here
let QWQ = null, // loaded model
  QWP = null, // loading promise
  QWMEM = null; // picked files kept for this session when IndexedDB refuses: name → File
const TX = { queue: [], cur: null, abort: false, done: 0, total: 0 }; // batch state
const asrLang = () => {
  try {
    return localStorage.getItem('seg:asrLang') || 'auto';
  } catch (_) {
    return 'auto';
  }
};
const QW_CH = 64 << 20;
let QWDB = null;
function qwDB() {
  return (QWDB ||= new Promise((res, rej) => {
    const q = indexedDB.open('seg-qwen', 1);
    q.onupgradeneeded = () => q.result.createObjectStore('f');
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error);
    q.onblocked = () => rej(new Error('資料庫被另一個分頁占用'));
  }).catch(e => {
    QWDB = null;
    throw e;
  }));
}
async function qwTx(mode, f) {
  const db = await qwDB();
  return new Promise((res, rej) => {
    const tx = db.transaction('f', mode);
    let out;
    const q = f(tx.objectStore('f'));
    if (q) q.onsuccess = () => (out = q.result);
    tx.oncomplete = () => res(out);
    tx.onerror = tx.onabort = () => rej(tx.error || new Error('資料庫寫入失敗'));
  });
}
const qwMeta = n => qwTx('readonly', st => st.get(n + '#meta'));
const qwPut = (n, i, blob) => qwTx('readwrite', st => st.put(blob, n + '#' + i));
const qwDone = (n, size) => qwTx('readwrite', st => st.put({ size, n: Math.ceil(size / QW_CH) }, n + '#meta'));
async function qwHave() {
  if (QWLOCAL || QWMEM) return true;
  try {
    for (const [n, size] of QW.files) if ((await qwMeta(n))?.size !== size) return false;
    return true;
  } catch (_) {
    return false;
  }
}
// read a whole file in 64 MB slices (one huge read can fail on large files)
async function readAll(f) {
  const u = new Uint8Array(f.size),
    C = 64 << 20;
  for (let o = 0; o < f.size; o += C) u.set(new Uint8Array(await f.slice(o, Math.min(f.size, o + C)).arrayBuffer()), o);
  return u;
}
// the browser refused to read a picked file: say why it usually happens and what to do
function fileErr(e, where) {
  if (
    !/SecurityError|NotReadableError|NotFoundError/.test(e?.name || '') &&
    !/unsafe|could not be read/i.test(e?.message || '')
  )
    return e;
  return new Error(
    `瀏覽器拒絕讀取${where}。常見原因：檔案在 iCloud／OneDrive 等雲端資料夾、還沒下載到本機；選取後檔案又被移動或修改；或選的資料夾裡檔案太多。` +
      '請把模型檔放到一個本機的新資料夾（例如「下載」裡），只選那個資料夾或直接選那 10 個檔案；也可以改用「從 Hugging Face 下載」。'
  );
}
async function qwGet(n) {
  if (QWLOCAL) return new Uint8Array(await (await fetch('/media/qwen/' + n)).arrayBuffer());
  try {
    if (QWMEM) return await readAll(QWMEM[n]);
    const m = await qwMeta(n),
      u = new Uint8Array(m.size);
    for (let i = 0; i < m.n; i++) {
      const bl = await qwTx('readonly', st => st.get(n + '#' + i));
      if (!bl) throw new Error(`瀏覽器裡的模型檔 ${n} 不完整，請重新載入模型`);
      u.set(new Uint8Array(await bl.arrayBuffer()), i * QW_CH);
    }
    return u;
  } catch (e) {
    throw fileErr(e, QWMEM ? '模型檔 ' + n : '瀏覽器裡存的模型檔 ' + n);
  }
}
async function gpuF16() {
  try {
    const a = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
    if (!a) return { ok: false, why: '這個瀏覽器沒有可用的 GPU（WebGPU）' };
    const info = a.info || {},
      name = [info.vendor, info.description || info.architecture].filter(Boolean).join(' ');
    if (!a.features.has('shader-f16')) return { ok: false, name, why: 'GPU 不支援 f16 運算（shader-f16）' };
    return { ok: true, name };
  } catch (e) {
    return { ok: false, why: 'GPU 檢查失敗：' + e.message };
  }
}
// download into IndexedDB, file by file, in 64 MB pieces (never the whole model in memory)
async function qwDownload(onProg) {
  let base = 0;
  for (const [n, size] of QW.files) {
    if ((await qwMeta(n))?.size === size) {
      base += size;
      onProg(base, n);
      continue;
    }
    const res = await fetch(QW.repo + n);
    if (!res.ok) throw new Error(`下載 ${n} 失敗（HTTP ${res.status}）`);
    const rd = res.body.getReader();
    let got = 0,
      i = 0,
      buf = [],
      bl = 0;
    const flush = async () => {
      await qwPut(n, i++, new Blob(buf));
      buf = [];
      bl = 0;
    };
    for (;;) {
      if (TX.abort) {
        rd.cancel().catch(() => {});
        throw new Error('已取消');
      }
      const { done, value } = await rd.read();
      if (done) break;
      let v = value;
      while (v.length) {
        const take = Math.min(v.length, QW_CH - bl);
        buf.push(v.slice(0, take));
        bl += take;
        got += take;
        v = v.subarray(take);
        if (bl === QW_CH) await flush();
      }
      onProg(base + got, n);
    }
    if (bl) await flush();
    if (got !== size) throw new Error(`${n} 大小不對（${got} / ${size}）`);
    await qwDone(n, size);
    base += size;
  }
  try {
    await navigator.storage.persist?.();
  } catch (_) {}
}
// picked files: check names and sizes, then copy into IndexedDB (or keep the File objects for this session)
async function qwFromFolder(list, onProg) {
  const by = {};
  for (const f of list) if (QW.files.some(([n]) => n === f.name)) by[f.name] = f;
  const miss = QW.files.filter(([n, size]) => !by[n] || by[n].size !== size).map(([n]) => n);
  if (miss.length)
    throw new Error('缺少或大小不對：' + miss.join('、') + '。請選含有這 8 個模型檔的資料夾，或直接選這些檔案。');
  try {
    await qwDB();
  } catch (e) {
    console.warn('IndexedDB unavailable, keeping the picked files for this session', e);
    QWMEM = by;
    return;
  }
  let base = 0;
  for (const [n, size] of QW.files) {
    if ((await qwMeta(n))?.size !== size)
      try {
        for (let o = 0, i = 0; o < size; o += QW_CH, i++) {
          if (TX.abort) throw new Error('已取消');
          // read it here: a stored slice of a File would still point at the picked file
          await qwPut(n, i, new Blob([await by[n].slice(o, Math.min(size, o + QW_CH)).arrayBuffer()]));
          onProg(base + Math.min(size, o + QW_CH), n);
        }
        await qwDone(n, size);
      } catch (e) {
        throw fileErr(e, '模型檔 ' + n);
      }
    base += size;
    onProg(base, n);
  }
  try {
    await navigator.storage.persist?.();
  } catch (_) {}
}
/* the model card: GPU check, download or folder; resolves when the model files are in place */
function modelCard() {
  const dlg = $('#asrDlg'),
    lock = v => {
      for (const id of ['asrDl', 'asrDirIn', 'asrFilesIn']) $('#' + id).disabled = v;
      for (const id of ['asrDir', 'asrFiles']) $('#' + id).classList.toggle('off', v);
    };
  return new Promise(async (res, rej) => {
    const g = await gpuF16();
    $('#asrGpu').innerHTML = g.ok
      ? `<span class="ok">✓</span> GPU：${esc(g.name || '可用')}（支援 f16）`
      : `<span class="unc"><i>▲</i></span> ${esc(g.why)}。轉錄需要支援 f16 的 GPU，請改用 Chrome 或 Edge。`;
    lock(!g.ok && !QWCPU);
    let q = '';
    try {
      const e = await navigator.storage.estimate();
      q = `可用空間：約 ${Math.round((e.quota - e.usage) / 1e9)} GB`;
    } catch (_) {}
    $('#asrSpace').textContent = q;
    $('#asrProg').hidden = true;
    $('#asrErr').textContent = '';
    const prog = (b, n) => {
      $('#asrProg').hidden = false;
      $('#asrBar').style.width = ((100 * b) / QW.total).toFixed(1) + '%';
      $('#asrProgT').textContent = `${n}　${Math.round(b / 1e6)} / ${Math.round(QW.total / 1e6)} MB`;
    };
    const run = async f => {
      lock(true);
      TX.abort = false;
      try {
        await f();
        dlg.close();
        res();
      } catch (e) {
        $('#asrErr').textContent = e.message;
        lock(false);
      }
    };
    $('#asrDl').onclick = () => run(() => qwDownload(prog));
    $('#asrDirIn').onchange = $('#asrFilesIn').onchange = e => run(() => qwFromFolder([...e.target.files], prog));
    $('#asrClose').onclick = () => {
      TX.abort = true;
      dlg.close();
    };
    dlg.onclose = () => rej(new Error('已取消'));
    dlg.showModal();
  });
}
async function getQwen() {
  if (QWQ) return QWQ;
  if (QWP) return QWP;
  if (!(await qwHave())) await modelCard();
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
const LANG_ZH = {
    chinese: '中文',
    japanese: '日文',
    english: '英文',
    korean: '韓文',
    cantonese: '粵語',
    zh: '中文',
    ja: '日文',
    en: '英文',
    ko: '韓文',
    yue: '粵語'
  },
  langName = l => LANG_ZH[String(l || '').toLowerCase()] || l || '';
const langChip = b => (b.text?.lang ? ' · ' + esc(langName(b.text.lang)) + (b.text.auto ? '（自動偵測）' : '') : '');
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
  if (S.busy) return toast('分析完成後才能轉錄');
  if (!S.src) return toast('請先開啟這支影片');
  for (const id of ids) if (!TX.queue.includes(id) && TX.cur !== id) TX.queue.push(id);
  TX.total = TX.queue.length + (TX.cur != null ? 1 : 0) + TX.done;
  renderAll();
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
    renderAll();
    if (e.message !== '已取消') toast('無法載入轉錄模型：' + e.message, true);
    return;
  }
  const lang = asrLang();
  while (TX.queue.length && !TX.abort) {
    const id = TX.queue.shift(),
      b = S.blocks.find(x => x.id === id);
    if (!b) continue;
    TX.cur = id;
    renderAll();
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
      b.text = { s: a, e: z, lang: r.lang || lang, auto: lang === 'auto', at: Date.now(), lines: r.lines };
      L.inferSec = +((ms0() - t0) / 1000).toFixed(1);
      L.chars = r.lines.reduce((s, l) => s + l.t.length, 0);
      L.reruns = r.reruns;
      L.lang = r.lang;
      save();
    } catch (e) {
      L.err = String(e.message).slice(0, 200);
      if (e.message !== '已取消') toast('轉錄失敗：' + e.message, true);
    }
    PERF.lyr.push(L);
    perfSave();
    TX.done++;
    TX.cur = null;
    capsUpdate();
    renderAll();
  }
  TX.queue = [];
  TX.running = false;
  TX.done = TX.total = 0;
  UI.done();
  renderAll();
}
function cancelText() {
  TX.abort = true;
  TX.queue = [];
  renderAll();
}
// song: a lyric snippet (middle 30 s, from the play head, or the whole song) → b.lyric
async function lyricSnippet(i, how) {
  const b = S.blocks[i];
  if (!b || !S.src) return toast('請先開啟這支影片');
  if (S.busy) return toast('分析完成後才能辨識');
  let a, z;
  if (how === 'all') ((a = b.s), (z = b.e));
  else if (how === 'here') ((a = clamp(vid.currentTime, b.s, b.e)), (z = Math.min(b.e, a + 30)));
  else ((a = Math.max(b.s, (b.s + b.e) / 2 - 15)), (z = Math.min(b.e, a + 30)));
  if (z - a < 3) return toast('可辨識的範圍太短');
  const out = $('#lyrOut');
  if (out) {
    out.hidden = false;
    out.textContent = '載入模型中…';
  }
  const t0 = ms0(),
    L = { at: new Date().toLocaleString(), kind: 'lyric', model: 'qwen3-asr-0.6b', audioSec: +(z - a).toFixed(1) };
  try {
    const Q = await getQwen();
    L.dev = Q.ep;
    if ($('#lyrOut')) $('#lyrOut').textContent = `辨識 ${fmt(a)} – ${fmt(z)} 中…`;
    TX.abort = false;
    const r = await transcribeRange(Q, a, z, asrLang());
    L.inferSec = +((ms0() - t0) / 1000).toFixed(1);
    b.lyric = r.lines.map(l => l.t).join(' ') || '（沒有辨識出文字）';
    L.chars = b.lyric.length;
    save();
  } catch (e) {
    L.err = String(e.message).slice(0, 200);
    if ($('#lyrOut')) $('#lyrOut').textContent = e.message === '已取消' ? '' : '辨識失敗：' + e.message;
  }
  PERF.lyr.push(L);
  perfSave();
  UI.done();
  if (S.sel === i) renderSel();
}
/* captions on the video: every talk line as a WebVTT track */
let capSig = '',
  capUrl = null;
function vttTime(t) {
  const ms = Math.round(t * 1000),
    h = Math.floor(ms / 3600000),
    m = Math.floor(ms / 60000) % 60,
    s = Math.floor(ms / 1000) % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
}
function allLines(a = 0, z = Infinity) {
  const o = [];
  for (const b of S.blocks) if (b.type === 'talk') for (const l of textOf(b)) if (l.s >= a - 0.5 && l.s < z) o.push(l);
  return o.sort((x, y) => x.s - y.s);
}
/* subtitle cues: each talk block's sentences laid out by 53-subs (Netflix line lengths, two lines,
   BudouX breaks, minimum duration, 2-frame chaining at the video's frame rate). The video captions and
   the SRT/VTT export use the same cues. */
const capFps = () => +$('#xFps')?.value || +S.fps || 30; // the export tab's frame rate
function allCues(a = 0, z = Infinity) {
  const fps = capFps(),
    o = [];
  for (const b of S.blocks)
    if (b.type === 'talk') {
      const L = textOf(b);
      if (L.length)
        for (const c of subCues(L, b.text.lang || 'auto', { fps })) if (c.s >= a - 0.5 && c.s < z) o.push(c);
    }
  return o.sort((x, y) => x.s - y.s);
}
function vttText(a, z) {
  return (
    'WEBVTT\n\n' +
    allCues(a, z)
      .map(c => `${vttTime(c.s)} --> ${vttTime(c.e)}\n${c.text}\n`)
      .join('\n')
  );
}
function srtText(a, z) {
  return allCues(a, z)
    .map((c, i) => `${i + 1}\n${vttTime(c.s).replace('.', ',')} --> ${vttTime(c.e).replace('.', ',')}\n${c.text}\n`)
    .join('\n');
}
function txtText(a, z) {
  const o = [(S.file?.name || S.projFile?.name || '') + (S.dur ? '　' + fmt(S.dur) : ''), ''];
  let k = 0,
    m = 0;
  S.blocks.forEach(b => {
    if (b.type === 'song') k++;
    if (b.e <= a || b.s >= z) return;
    if (b.type === 'song') o.push(`—— 第 ${k} 首${b.name ? '：' + b.name : ''} ——`);
    else if (b.type === 'talk') {
      m++;
      const L = textOf(b);
      o.push(`[${fmt(b.s)}] ${b.name || 'MC ' + m}${L.length ? '' : '　（尚未轉錄）'}`);
      for (const l of L) o.push(l.t);
      o.push('');
    }
  });
  return o.join('\n').replace(/\n{3,}/g, '\n\n');
}
function capsUpdate() {
  const L = allLines(),
    sig = capFps() + ':' + L.length + ':' + L.reduce((s, l) => s + l.t.length + l.s, 0);
  if (sig === capSig) return;
  capSig = sig;
  vid.querySelectorAll('track').forEach(t => t.remove());
  if (capUrl) URL.revokeObjectURL(capUrl);
  capUrl = null;
  if (!L.length) return;
  capUrl = URL.createObjectURL(new Blob([vttText(0, Infinity)], { type: 'text/vtt' }));
  const tr = document.createElement('track');
  Object.assign(tr, { kind: 'subtitles', label: 'MC 文字', srclang: 'und', src: capUrl, default: true });
  vid.appendChild(tr);
  tr.track.mode = 'showing';
}
/* the "文字" section of the selection panel */
function textSection(i) {
  const b = S.blocks[i];
  if (b.type === 'song') {
    const has = b.lyric && !/^（/.test(b.lyric);
    return `<section class="txt" aria-label="文字"><div class="row"><h4>文字</h4><span class="chip">歌詞片段</span></div>
  <div class="row"><button data-a="lyr">辨識中段 30 秒</button><button class="ghost" data-a="lyrHere">從播放位置起 30 秒</button><button class="ghost" data-a="lyrAll">整首</button></div>
  <div id="lyrOut" class="out"${b.lyric ? '' : ' hidden'}>${esc(b.lyric || '')}</div>
  ${has ? `<div class="row"><a class="btn ghost" target="_blank" rel="noopener" href="https://www.google.com/search?q=${encodeURIComponent(b.lyric.replace(/\s+/g, ' ').slice(0, 38) + ' 歌詞')}">用這段歌詞搜尋歌名</a></div>` : ''}
  <p class="note">和 MC 用同一個模型。現場收音的歌詞常只對一半，通常足夠搜尋出歌名。</p></section>`;
  }
  if (b.type !== 'talk') return '';
  const st = textState(b),
    L = textOf(b),
    chip = {
      none: '<span class="chip">尚未轉錄</span>',
      run: '<span class="chip">轉錄中…</span>',
      wait: '<span class="chip">排隊中</span>',
      ok: `<span class="chip ok">已轉錄${langChip(b)}</span>`,
      flag: `<span class="chip ok">已轉錄${langChip(b)}</span>`,
      stale: `<span class="chip warn">有 ${Math.round(textGap(b))} 秒還沒轉錄</span>`
    }[st],
    btn =
      st === 'run' || st === 'wait'
        ? '<button class="ghost" data-a="txCancel">取消</button>'
        : `<button${st === 'none' ? '' : ' class="ghost"'} data-a="txThis">${st === 'none' ? '轉錄這段' : '重新轉錄'}</button>${L.length ? '<button class="ghost" data-a="txCopy">複製全文</button>' : ''}`;
  return `<section class="txt" aria-label="文字"><div class="row"><h4>文字</h4>${chip}<span class="sp"></span>${btn}</div>
  ${
    L.length
      ? `<ol class="lines">${L.map(
          (l, k) =>
            `<li data-k="${b.text.lines.indexOf(l)}"><button class="lt" data-a="txSeek" data-t="${l.s}" aria-label="跳到 ${fmt(l.s)}">${fmt(l.s)}</button>${l.flag ? '<span class="unc" title="可能漏字或重複"><i>▲</i></span>' : '<span class="fl"></span>'}<span class="lx" contenteditable="plaintext-only" spellcheck="false">${esc(l.t)}</span></li>`
        ).join('')}</ol><p class="note">點時間跳到那一句；點文字可直接修改，改過的句子會保留。▲ 可能漏字或重複。</p>`
      : st === 'none'
        ? `<p class="note">只轉錄這一段（${fmt(b.e - b.s)}）。全部 MC 一次轉錄：「匯出」分頁。</p>`
        : ''
  }</section>`;
}
// highlight the line being played
vid.addEventListener('timeupdate', () => {
  const t = vid.currentTime;
  $$('#sel .lines li').forEach(li => {
    const l = S.blocks[S.sel]?.text?.lines[+li.dataset.k];
    li.classList.toggle('now', !!l && t >= l.s && t < l.e);
  });
});
// edits to a line
$('#sel').addEventListener('focusout', e => {
  const x = e.target.closest?.('.lx');
  if (!x) return;
  const b = S.blocks[S.sel],
    l = b?.text?.lines[+x.closest('li').dataset.k];
  if (!l) return;
  const v = x.textContent.replace(/\s+/g, ' ').trim();
  if (v === l.t) return;
  l.t = v;
  l.edited = 1;
  delete l.flag;
  save();
  capsUpdate();
  renderList();
});
$('#sel').addEventListener('keydown', e => {
  if (e.target.closest?.('.lx') && e.key === 'Enter') {
    e.preventDefault();
    e.target.blur();
  }
});
/* the batch box in the export tab */
function renderTextBox() {
  const T = S.blocks.filter(b => b.type === 'talk'),
    sec = T.reduce((s, b) => s + b.e - b.s, 0),
    todo = T.filter(b => ['none', 'stale'].includes(textState(b))),
    tsec = todo.reduce((s, b) => s + b.e - b.s, 0),
    run = TX.running;
  $('#mcInfo').textContent = !T.length
    ? '沒有判成講話的段落。'
    : `${T.length} 段講話，共 ${fmt(sec)}。` +
      (todo.length
        ? `${T.length - todo.length ? `已完成 ${T.length - todo.length} 段，` : ''}剩 ${todo.length} 段（${fmt(tsec)}）。`
        : '全部轉錄完成。');
  $('#mcGo').hidden = run || !todo.length;
  $('#mcGo').textContent = todo.length === T.length ? `轉錄全部 ${T.length} 段` : `轉錄剩下 ${todo.length} 段`;
  $('#mcGo').disabled = S.busy;
  $('#mcCancel').hidden = !run;
  $('#mcRun').textContent = run ? `轉錄中：第 ${TX.done + 1} / ${TX.total} 段` : S.busy ? '分析完成後才能轉錄。' : '';
}
$('#mcGo').onclick = () =>
  transcribe(S.blocks.filter(b => b.type === 'talk' && ['none', 'stale'].includes(textState(b))).map(b => b.id));
$('#mcCancel').onclick = cancelText;
$('#mcLang').value = asrLang();
$('#mcLang').onchange = e => {
  try {
    localStorage.setItem('seg:asrLang', e.target.value);
  } catch (_) {}
};
