/* ---------- editing ---------- */
function snap() {
  return JSON.stringify({ b: S.blocks, p: S.parts, f: S.fix || null, m: !!S.partsManual, n: S.pn || {} });
}
const pk = t => (Math.round(t * 10) / 10).toFixed(1);
function partName(k) {
  const st = k ? S.parts[k - 1] : 0;
  return (S.pn || {})[pk(st)] || `第 ${k + 1} 段`;
}
function togglePart(i) {
  const b = S.blocks[i];
  if (!b || i < 1) return;
  const had = S.parts.some(t => Math.abs(t - b.s) < 1);
  commit(
    () => {
      S.partsManual = true;
      const k = S.parts.findIndex(t => Math.abs(t - b.s) < 1);
      if (k >= 0) S.parts.splice(k, 1);
      else S.parts.push(b.s);
    },
    had ? '已移除這個分段點' : `已在 ${fmt(b.s)} 新增分段點`
  );
}
const FIX0 = () => ({ edges: [], noEdges: [], types: [] });
function rec(kind, v) {
  if (!S.busy) return;
  S.userEdited = true;
  const F = S.fix || (S.fix = FIX0());
  if (kind === 'edge') {
    F.edges = F.edges.filter(x => Math.abs(x - v.t) > 1);
    F.noEdges = F.noEdges.filter(x => Math.abs(x - v.t) > 3);
    if (v.old != null && Math.abs(v.old - v.t) > 3) {
      F.edges = F.edges.filter(x => Math.abs(x - v.old) > 1);
      F.noEdges.push(v.old);
    }
    F.edges.push(v.t);
  } else if (kind === 'noEdge') {
    F.edges = F.edges.filter(x => Math.abs(x - v) > 1);
    F.noEdges.push(v);
  } else if (kind === 'type') {
    F.types = F.types.filter(x => Math.abs(x.t - v.t) > 1);
    F.types.push(v);
  }
}
/* re-apply the user's recorded edits to freshly generated blocks */
function applyFix(B) {
  const F = S.fix;
  if (!F) return B;
  for (const x of F.noEdges) {
    const i = B.findIndex((b, k) => k && Math.abs(b.s - x) <= 4);
    if (i > 0) {
      const a = B[i - 1],
        b = B[i];
      a.e = b.e;
      if (b.type === 'song') a.type = 'song';
      if (!a.name) a.name = b.name;
      B.splice(i, 1);
    }
  }
  for (const t of F.edges) {
    const i = B.findIndex((b, k) => k && Math.abs(b.s - t) <= 4);
    if (i > 0 && t > B[i - 1].s + 0.5 && t < B[i].e - 0.5) {
      B[i - 1].e = t;
      B[i].s = t;
      B[i].conf = 1;
      continue;
    }
    const j = B.findIndex(b => t > b.s + 0.5 && t < b.e - 0.5);
    if (j >= 0) {
      const b = B[j];
      B.splice(j + 1, 0, { id: S.nid++, type: b.type, s: t, e: b.e, name: '', conf: 1 });
      b.e = t;
    }
  }
  for (const { t, type } of F.types) {
    const j = B.findIndex(b => t >= b.s && t < b.e);
    if (j >= 0) B[j].type = type;
  }
  return B;
}
function commit(fn, msg) {
  S.undo.push(snap());
  if (S.undo.length > 100) S.undo.shift();
  S.redo = [];
  fn();
  after();
  if (msg) toast(typeof msg === 'function' ? msg() : msg, false, { label: '復原', fn: undo });
}
function restore(js) {
  const o = JSON.parse(js);
  S.blocks = o.b;
  S.parts = o.p;
  S.fix = o.f || null;
  S.partsManual = o.m;
  S.pn = o.n || {};
  after();
}
function undo() {
  if (!S.undo.length) return toast('沒有可以復原的動作');
  S.redo.push(snap());
  restore(S.undo.pop());
}
function redo() {
  if (!S.redo.length) return;
  S.undo.push(snap());
  restore(S.redo.pop());
}
function after() {
  S.parts = [...new Set(S.parts.map(t => Math.round(t * 10) / 10))]
    .filter(t => t > 0 && t < S.dur)
    .sort((a, b) => a - b);
  save();
  renderAll();
}
function blockAt(t) {
  return S.blocks.findIndex(b => t >= b.s && t < b.e);
}
function splitAt(t) {
  const i = blockAt(t);
  if (i < 0) return;
  const b = S.blocks[i];
  if (t - b.s < 1 || b.e - t < 1) return toast('離段落邊界太近');
  commit(
    () => {
      const nb = { id: S.nid++, type: b.type, s: Math.round(t * 10) / 10, e: b.e, name: '', conf: 1 };
      if (b.text) nb.text = { ...b.text, lines: b.text.lines.filter(l => l.s >= nb.s - 0.5) };
      S.blocks.splice(i + 1, 0, nb);
      b.e = nb.s;
      S.selId = nb.id;
      rec('edge', { t: nb.s });
    },
    `已在 ${fmtP(t)} 切開`
  );
}
function mergeNext(i) {
  if (i < 0 || i >= S.blocks.length - 1) return;
  commit(() => {
    const a = S.blocks[i],
      b = S.blocks[i + 1];
    a.e = b.e;
    if (!a.name) a.name = b.name;
    rec('noEdge', b.s);
    if (b.type === 'song') a.type = 'song';
    if (b.lyric && !a.lyric) a.lyric = b.lyric;
    if (a.text || b.text) {
      const A = a.text || { s: b.text.s, e: b.text.s, lines: [] },
        B = b.text || { s: A.e, e: A.e, lines: [] };
      a.text = { ...A, s: Math.min(A.s, B.s), e: Math.max(A.e, B.e), lines: [...A.lines, ...B.lines] };
      if (!a.text.lines.length || !b.text || !A.lines.length) a.text.e = A.e; // only one side was transcribed
    }
    S.blocks.splice(i + 1, 1);
    S.selId = a.id;
  }, '已合併段落');
}
function moveEdge(i, t) {
  const a = S.blocks[i - 1],
    b = S.blocks[i];
  t = Math.round(clamp(t, a.s + 1, b.e - 1) * 10) / 10;
  const old = b.s;
  S.parts = S.parts.map(x => (Math.abs(x - old) < 0.6 ? t : x));
  if (S.pn && S.pn[pk(old)] != null) {
    S.pn[pk(t)] = S.pn[pk(old)];
    delete S.pn[pk(old)];
  }
  a.e = t;
  b.s = t;
  b.conf = 1;
}
function setEdge(i, t) {
  if (i < 1 || i >= S.blocks.length) return;
  S.edge = i;
  const old = S.blocks[i].s;
  commit(
    () => {
      moveEdge(i, t);
      rec('edge', { t: S.blocks[i].s, old });
    },
    () =>
      `接點移到 ${fmtP(S.blocks[i].s)}（${S.blocks[i].s - old >= 0 ? '+' : ''}${(S.blocks[i].s - old).toFixed(1)} 秒）`
  );
}
function nudgeEdge(i, dt) {
  if (i < 1 || i >= S.blocks.length) return;
  setEdge(i, S.blocks[i].s + dt);
}
function hearEdge(i) {
  if (i < 1 || i >= S.blocks.length) return;
  seek(S.blocks[i].s - 3);
  vid.play().catch(() => {});
}
function seek(t) {
  if (vid.src) {
    vid.currentTime = clamp(t, 0, S.dur);
  }
}
function select(i, go) {
  S.sel = i;
  S.selId = i >= 0 && S.blocks[i] ? S.blocks[i].id : null;
  if (i >= 0) {
    const b = S.blocks[i];
    if (go) seek(b.s);
    const v = S.view;
    if ((!centered() && b.s < v.t0) || b.e > v.t0 + v.span) {
      if (b.e - b.s < v.span) v.t0 = clamp(b.s - v.span * 0.1, 0, Math.max(0, S.dur - v.span));
      else v.t0 = clamp(b.s, 0, Math.max(0, S.dur - v.span));
    }
  }
  renderAll();
}
function labelOf(i) {
  const b = S.blocks[i];
  if (b.type !== 'song') return b.name || TYPES[b.type];
  let k = 0;
  for (let j = 0; j <= i; j++) if (S.blocks[j].type === 'song') k++;
  return `第 ${k} 首${b.name ? '　' + b.name : ''}`;
}
function songTitle(i, k) {
  const b = S.blocks[i];
  return b.name || `第 ${k} 首`;
}
