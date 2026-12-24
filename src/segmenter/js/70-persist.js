/* ---------- persistence ---------- */
const QF = ['sp', 'si', 'mu', 'cr', 'ton', 'nov'];
const b64e = u => {
    let s = '';
    for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode.apply(null, u.subarray(i, i + 8192));
    return btoa(s);
  },
  b64d = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));
function project() {
  const c = S.cur,
    cur = c
      ? {
          n: c.n,
          db: Array.from(c.db, v => Math.round(v)),
          env: S.env
            ? b64e(Uint8Array.from(S.env, v => (isNaN(v) ? 0 : clamp(Math.round((v + 80) * 3), 1, 255))))
            : undefined
        }
      : null;
  if (c) for (const f of QF) cur[f] = Array.from(c[f], v => Math.round(v * 100));
  return {
    v: 2,
    app: '演出分段器',
    file: S.file ? { name: S.file.name, size: S.file.size } : S.projFile || null,
    dur: S.dur,
    fps: S.fps,
    mode: S.mode,
    blocks: blocksOut(),
    parts: S.parts,
    pn: S.pn || {},
    cur,
    saved: new Date().toISOString()
  };
}
/* a project as read from a file or the browser, checked before anything on screen changes. Small flaws are repaired: refusing a
   saved show would end in it being analysed again and overwritten. Only one that cannot be a show at all throws. */
function readProject(p) {
  const num = v => typeof v === 'number' && isFinite(v);
  if (!Array.isArray(p?.blocks)) throw new Error('不是演出分段器的專案檔');
  if (p.blocks.some(b => !b || !Object.hasOwn(TYPES, b.type) || !num(b.s) || !num(b.e))) throw new Error('段落資料不完整');
  const B = p.blocks
    .map(b => {
      const o = { ...b, name: String(b.name ?? ''), conf: num(b.conf) ? b.conf : 1 };
      if (o.text)
        o.text = {
          ...o.text,
          s: num(o.text.s) ? o.text.s : b.s,
          e: num(o.text.e) ? o.text.e : b.e,
          lines: (Array.isArray(o.text.lines) ? o.text.lines : []).filter(l => num(l?.s) && num(l.e) && typeof l.t === 'string'),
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
    fps: num(p.fps) && p.fps > 0 ? p.fps : 0,
    parts: (Array.isArray(p.parts) ? p.parts : []).filter(num),
    pn: Object.fromEntries(Object.entries(p.pn || {}).filter(([, v]) => typeof v === 'string')),
    cur: num(c?.n) && Array.isArray(c.db) && QF.every(f => !c[f] || Array.isArray(c[f])) ? c : null
  };
}
// p: from readProject
function applyProject(p) {
  cancelText();
  S.dur = p.dur;
  S.fps = p.fps || S.fps;
  setFps(S.fps);
  S.mode = p.mode || '';
  docLoad(p);
  S.P = S.FM = null; // of the show before; ensureP finds this one's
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
  S.frontier = null;
  showMode();
  if (!S.view.span || S.view.t0 + S.view.span > S.dur + 1) S.view = { t0: 0, span: Math.min(S.dur, 900) };
}
function save() {
  if (!S.key || !S.blocks.length || S.busy) return;
  try {
    localStorage.setItem('seg:' + S.key, JSON.stringify(project()));
  } catch (e) {
    perr('save: ' + e.message);
    if (!save.warned) {
      save.warned = 1;
      toast('無法儲存編輯（瀏覽器儲存空間不足或被停用），請用「匯出專案檔」', true);
    }
  }
}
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
