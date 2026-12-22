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
    v: 1,
    app: '演出分段器',
    file: S.file ? { name: S.file.name, size: S.file.size } : S.projFile || null,
    dur: S.dur,
    fps: S.fps,
    mode: S.mode,
    blocks: S.blocks,
    parts: S.parts,
    pn: S.pn || {},
    cur,
    saved: new Date().toISOString()
  };
}
function applyProject(p) {
  S.dur = p.dur;
  S.fps = p.fps || S.fps;
  S.mode = p.mode || '';
  S.blocks = p.blocks || [];
  S.parts = p.parts || [];
  S.pn = p.pn || {};
  S.projFile = p.file;
  S.nid = Math.max(1, ...S.blocks.map(b => b.id + 1));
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
  S.sel = -1;
  S.selId = null;
  S.fix = null;
  S.partsManual = false;
  S.frontier = null;
  S.undo = [];
  S.redo = [];
  showMode();
  if (!S.view.span || S.view.span > S.dur) S.view = { t0: 0, span: Math.min(S.dur, 900) };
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
