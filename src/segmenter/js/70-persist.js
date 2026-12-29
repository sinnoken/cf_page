/* ---------- persistence ---------- */
const QF = ['sp', 'si', 'mu', 'cr', 'ton', 'nov'];
const b64e = u => {
    let s = '';
    for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192));
    return btoa(s);
  },
  b64d = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
/* the curves as they are stored: whole numbers. Kept per set of curves, because every edit stores the show; the waveform is not,
   it fills in while the user looks around */
const QCUR = new WeakMap();
function storedCurves(c) {
  let q = QCUR.get(c);
  if (!q) {
    q = { n: c.n, db: Array.from(c.db, v => Math.round(v)), env: undefined };
    for (const f of QF) q[f] = Array.from(c[f], v => Math.round(v * 100));
    QCUR.set(c, q);
  }
  return {
    ...q,
    env: S.env ? b64e(Uint8Array.from(S.env, v => (isNaN(v) ? 0 : clamp(Math.round((v + 80) * 3), 1, 255)))) : undefined
  };
}
function project() {
  return {
    v: 2,
    app: '演出分段器',
    file: S.file ? { name: S.file.name, size: S.file.size } : S.projFile || null,
    dur: S.dur,
    // seconds between the start of the sound and 0:00 (left out when none): the times above and below count from 0:00
    shift: S.shift || undefined,
    // the channel the analysis listened to (left out for the first, which is nearly always)
    chan: (S.src ? S.src.chan : S.chan) || undefined,
    fps: S.fps,
    mode: S.mode,
    blocks: blocksOut(),
    parts: S.parts,
    pn: S.pn || {},
    // what the user decided: parts confirmed, parts set by hand, the number of songs and parts asked for
    pok: S.pok || {},
    pm: S.partsManual || undefined,
    ask: askOut(),
    cur: S.cur && storedCurves(S.cur),
    saved: new Date().toISOString()
  };
}
/* a project as read from a file or the browser, checked before anything on screen changes. Small flaws are repaired: refusing a
   saved show would end in it being analysed again and overwritten. Only one that cannot be a show at all throws. */
function readProject(p) {
  const num = v => typeof v === 'number' && isFinite(v);
  if (!Array.isArray(p?.blocks)) throw new Error('不是演出分段器的專案檔');
  if (p.blocks.some(b => !b || !Object.hasOwn(TYPES, b.type) || !num(b.s) || !num(b.e)))
    throw new Error('段落資料不完整');
  const B = p.blocks
    .map(b => {
      const o = { ...b, name: String(b.name ?? ''), conf: num(b.conf) ? b.conf : 1 };
      if (o.text)
        o.text = {
          ...o.text,
          s: num(o.text.s) ? o.text.s : b.s,
          e: num(o.text.e) ? o.text.e : b.e,
          lines: (Array.isArray(o.text.lines) ? o.text.lines : []).filter(
            l => num(l?.s) && num(l.e) && typeof l.t === 'string'
          ),
          r: (Array.isArray(o.text.r) ? o.text.r : []).filter(r => num(r?.s) && num(r.e) && r.e > r.s)
        };
      return o;
    })
    .sort((a, b) => a.s - b.s);
  B.forEach((x, i) => i + 1 < B.length && (x.e = Math.min(x.e, B[i + 1].s)));
  const blocks = B.filter(b => b.e > b.s),
    c = p.cur;
  if (!blocks.length) throw new Error('裡面沒有段落');
  return {
    ...p,
    blocks,
    dur: num(p.dur) && p.dur > 0 ? p.dur : blocks.at(-1).e,
    shift: num(p.shift) ? p.shift : 0,
    chan: num(p.chan) ? p.chan : 0,
    fps: num(p.fps) && p.fps > 0 ? p.fps : 0,
    parts: (Array.isArray(p.parts) ? p.parts : []).filter(num),
    pn: Object.fromEntries(Object.entries(p.pn || {}).filter(([, v]) => typeof v === 'string')),
    pok: Object.fromEntries(Object.entries(p.pok || {}).filter(([, v]) => v)),
    cur: num(c?.n) && Array.isArray(c.db) && QF.every(f => !c[f] || Array.isArray(c[f])) ? c : null
  };
}
/* the same show on the time base of the open file: a video whose sound starts late, or the sound taken out of it, count
   differently. Every time moves along; the curves (whole seconds) cannot and have to be analysed again */
function rebase(p, src) {
  const d = (src.shift || 0) - (p.shift || 0),
    // made while listening to another channel (before 2026-12-25 always the first, even when it was silent): the curves and the
    // waveform show that channel, the segments and the transcript are still the user's
    heard = (p.chan || 0) !== (src.chan || 0) || undefined;
  if (Math.abs(d) < 0.02) return heard ? { ...p, chan: src.chan || 0, cur: null, heard } : p;
  const r = t => Math.round((t + d) * 1000) / 1000,
    r1 = t => Math.round((t + d) * 10) / 10, // cuts and parts are kept to a tenth
    mv = x => ({ ...x, s: r(x.s), e: r(x.e) }),
    blocks = p.blocks
      .map(b => {
        const o = { ...b, s: r1(b.s), e: r1(b.e) };
        if (b.text)
          o.text = {
            ...mv(b.text),
            lines: b.text.lines.map(l => ({ ...mv(l), ...(l.w ? { w: l.w.map(mv) } : {}) })),
            r: b.text.r.map(mv)
          };
        return o;
      })
      .filter(b => b.e > 0);
  blocks[0].s = 0;
  blocks.at(-1).e = src.dur;
  return {
    ...p,
    blocks,
    dur: src.dur,
    shift: src.shift,
    chan: src.chan || 0,
    heard,
    parts: p.parts.map(r1),
    pn: Object.fromEntries(Object.entries(p.pn).map(([k, v]) => [+k ? pk(r(+k)) : k, v])),
    pok: Object.fromEntries(Object.keys(p.pok).map(k => [pk(r(+k)), 1])),
    cur: null,
    moved: d
  };
}
const movedNote = p =>
  (p.moved
    ? `。這支影片的聲音從 ${(S.shift || 0).toFixed(1)} 秒開始，時間已對齊畫面${S.cur ? '' : '；要調參數或重算請先重新分析'}`
    : '') + (p.heard && !S.cur ? '。上次分析聽的是另一個聲道（幾乎沒有聲音），曲線和波形已清掉，請重新分析' : '');
// p: from readProject
function applyProject(p) {
  cancelText();
  SAVED.lost = false; // another show
  S.dur = p.dur;
  S.shift = p.shift || 0;
  S.chan = p.chan || 0;
  S.fps = p.fps || S.fps;
  setFps(S.fps);
  S.mode = p.mode || '';
  docLoad(p);
  forgetAnalysis(); // ensureP finds this one's
  S.projFile = null;
  if (p.cur) {
    const c = { n: p.cur.n, db: Float32Array.from(p.cur.db) };
    if (p.cur.env)
      try {
        const u = b64d(p.cur.env);
        S.env = Float32Array.from(u, x => (x ? x / 3 - 80 : NaN));
      } catch (_) {}
    for (const f of QF) if (p.cur[f]) c[f] = Float32Array.from(p.cur[f], v => v / 100);
    S.cur = c;
  } else S.cur = null;
  docFindSe();
  askIn(p.ask);
  showMode();
  if (!S.view.span || S.view.t0 + S.view.span > S.dur + 1) S.view = { t0: 0, span: Math.min(S.dur, 900) };
}
/* The browser gives a page about 5 MB here and a two-hour show takes 0.3 MB of it, nearly all curves: after some 17 shows
   nothing more could be saved. So when it is full, the show saved longest ago gives up its curves. Its segments, names and
   text stay; the curves come back from the stored analysis when it is opened again (curvesBack). False: nothing left to drop. */
function makeRoom(keep) {
  let old = null;
  for (const k of Array.from({ length: localStorage.length }, (_, i) => localStorage.key(i))) {
    if (k === keep || !/^seg:.*\|\d+$/.test(k)) continue;
    try {
      const p = JSON.parse(localStorage.getItem(k));
      if (p?.cur && Array.isArray(p.blocks) && (!old || String(p.saved) < String(old.p.saved))) old = { k, p };
    } catch (_) {} // not a show
  }
  if (!old) return false;
  localStorage.setItem(old.k, JSON.stringify({ ...old.p, cur: null }));
  return true;
}
function store(k, v) {
  for (;;)
    try {
      localStorage.setItem(k, v);
      SAVED.full = false;
      return;
    } catch (e) {
      if (!/quota/i.test(e.name) || SAVED.full) throw e;
      SAVED.full = !makeRoom(k); // nothing left to drop: not looked for again at every edit
    }
}
// a saved show that gave up its curves: build them again from its stored analysis, if the browser still has it
async function curvesBack() {
  const doc = S.docNo,
    P = await ensureP();
  if (!P || S.docNo !== doc || S.busy || S.cur) return;
  useCurves(P);
  UI.update();
}
const SAVED = {
  lost: false, // the show on screen has edits that are stored nowhere: the browser refused, or it is a project file without its video
  told: false, // the user was told that the browser refuses
  full: false // the browser's storage is full and no older show has curves left to give up
};
function save() {
  if (!S.blocks.length || S.busy) return;
  if (!S.key) return void (SAVED.lost = true);
  try {
    store('seg:' + S.key, JSON.stringify(project()));
    SAVED.lost = false;
  } catch (e) {
    SAVED.lost = true;
    perr('save: ' + e.message);
    if (!SAVED.told) {
      SAVED.told = true;
      toast('無法儲存編輯（瀏覽器儲存空間不足或被停用）。離開前請到「匯出」分頁下載專案檔', true);
    }
  }
}
/* closing or reloading the tab would lose something: an analysis, a transcription or a model download that is running, or edits
   stored nowhere. Then the browser asks first; in every other case it must not */
const leaveLoses = () => S.busy || TX.running || !!TX.lyric || TX.fetching || SAVED.lost;
addEventListener('beforeunload', e => {
  document.activeElement?.blur?.(); // a name or sentence that is still being typed is stored now
  if (!leaveLoses()) return;
  e.preventDefault();
  e.returnValue = true; // older browsers ask only for this
});
// opening something else would drop edits that are stored nowhere
const mayDrop = () =>
  !SAVED.lost ||
  confirm(
    '目前這一場改過的內容還沒存起來，打開別的就會不見。\n\n按「取消」可以先到「匯出」分頁下載專案檔。要直接打開嗎？'
  );
// the transcript as an older version stored it, kept once beside the show before it is saved in the new form
function keepV1(k, p) {
  const T = p.v >= 2 ? [] : p.blocks.filter(b => b.text).map(({ s, e, text }) => ({ s, e, text }));
  try {
    if (T.length && !localStorage.getItem('segv1:' + k)) localStorage.setItem('segv1:' + k, JSON.stringify(T));
  } catch (_) {} // no room: the show itself matters more
}
function loadSaved(k) {
  try {
    const s = localStorage.getItem('seg:' + k);
    return s ? JSON.parse(s) : null;
  } catch (e) {
    return null;
  }
}
/* the chip names the result on screen in the same words as the settings (快速／完整); when the setting no longer matches it, a button offers to re-run */
function showMode() {
  const m = $('#mode'),
    sw = $('#modeSw'),
    full = !!S.mode && S.mode.startsWith('F:'),
    mdl = full ? modeName(S.mode).replace(/^完整分析（|）$/g, '') : MN[S.mode] || '簡易';
  m.hidden = !S.mode;
  m.textContent = S.mode ? (full ? '完整分析' : '快速分析') + '（' + mdl + '）' : '';
  const want = $('#cMode').value,
    diff = !!S.mode && !S.busy && (want === 'full') !== full;
  sw.hidden = !diff;
  if (diff) sw.textContent = `設定是「${want === 'full' ? '完整' : '快速'}」：重新分析`;
}
