/* ---------- the show's segments: the only place that changes them ----------
   S.blocks, S.parts (part starts), S.pn (part names), S.fix, S.partsManual, S.undo, S.redo and S.nid are
   assigned here and nowhere else (test/boundaries.test.mjs checks). Everybody else reads S and calls:
     docEdit(fn, msg)      one user edit: undo step, fn(), then save and redraw. The ops below are for use inside fn
     docGenerated(blocks…) new blocks from the analysis or the rules (no undo step)
     docPatch(id, o, how)  facts about one block that are not an undo step (transcript, lyric, checked)
     docReset / docLoad    another file, a saved project */
function docChanged() {
  S.parts = [...new Set(S.parts.map(t => Math.round(t * 10) / 10))]
    .filter(t => t > 0 && t < S.dur)
    .sort((a, b) => a - b);
  UI.save();
  UI.update();
}
const docId = () => S.nid++;
const FIX0 = () => ({ edges: [], noEdges: [], types: [] });
const pk = t => (Math.round(t * 10) / 10).toFixed(1); // a part's name is kept under its start time
function docSelect(i) {
  S.sel = i;
  S.selId = i >= 0 && S.blocks[i] ? S.blocks[i].id : null;
}
// after blocks changed under the selection
function docSyncSel() {
  if (S.selId != null) {
    S.sel = S.blocks.findIndex(b => b.id === S.selId);
    if (S.sel < 0) S.selId = null;
  } else if (S.sel >= S.blocks.length) S.sel = -1;
}
/* ----- whole documents ----- */
function docReset({ names = false, fix = null } = {}) {
  S.blocks = [];
  S.parts = [];
  if (names) {
    S.pn = {};
    S.docNo++;
  }
  S.fix = fix;
  S.partsManual = false;
  S.undo = [];
  S.redo = [];
  docSelect(-1);
}
function docLoad(p) {
  docReset({ names: true });
  S.blocks = p.blocks || [];
  const ids = new Set(); // every block needs an id of its own: edits find it by id
  for (const b of S.blocks) {
    if (!Number.isInteger(b.id) || ids.has(b.id)) b.id = 1 + Math.max(0, ...ids, ...S.blocks.map(x => (Number.isInteger(x.id) ? x.id : 0)));
    ids.add(b.id);
  }
  S.parts = p.parts || [];
  S.pn = p.pn || {};
  S.nid = Math.max(1, ...S.blocks.map(b => b.id + 1));
}
// blocks made by the rules; names, transcripts and ids carry over from the old ones where they overlap (keep), and the
// edits made while the analysis was running are applied again (refix)
function docGenerated(gen, { keep = true, refix = false, parts } = {}) {
  if (refix) gen = applyFix(gen);
  if (keep) carry(S.blocks, gen); // after the edits: a retyped or split block then finds its old self
  S.blocks = gen;
  if (!S.partsManual) S.parts = parts(S.blocks);
}
// the analysis is over: later edits need no replaying
function docEndLive() {
  S.fix = null;
}
/* ----- undo ----- */
function docSnap() {
  return JSON.stringify({ b: S.blocks, p: S.parts, f: S.fix || null, m: !!S.partsManual, n: S.pn || {} });
}
function docStep(snap) {
  S.undo.push(snap);
  if (S.undo.length > 100) S.undo.shift();
  S.redo = [];
}
function docEdit(fn, msg) {
  docStep(docSnap());
  fn();
  docChanged();
  if (msg) UI.edited(typeof msg === 'function' ? msg() : msg);
}
function docRestore(js) {
  const o = JSON.parse(js);
  S.blocks = o.b;
  S.parts = o.p;
  S.fix = o.f || null;
  S.partsManual = o.m;
  S.pn = o.n || {};
  docChanged();
}
function undo() {
  if (!S.undo.length) return UI.notice('沒有可以復原的動作');
  S.redo.push(docSnap());
  docRestore(S.undo.pop());
}
function redo() {
  if (!S.redo.length) return;
  S.undo.push(docSnap());
  docRestore(S.redo.pop());
}
/* ----- one block, no undo step: found again by id, because an undo or a merge may have replaced it meanwhile ----- */
function docPatch(id, o) {
  const b = S.blocks.find(x => x.id === id);
  if (!b) return null;
  Object.assign(b, o);
  UI.save();
  return b;
}
// a corrected sentence. l: the line as it was drawn; an undo may have replaced it with a copy meanwhile
function docLine(l, text) {
  for (const b of S.blocks) {
    const L = b.text?.lines || [],
      x = L.includes(l) ? l : L.find(y => y.s === l.s && y.t === l.t);
    if (!x) continue;
    x.t = text;
    x.edited = 1;
    delete x.flag;
  }
  UI.save();
}
/* ----- operations, inside docEdit ----- */
// edits made while the analysis runs are written down, so they can be applied to every newer version of the blocks
function rec(kind, v) {
  if (!S.busy) return;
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
function opType(i, type) {
  const b = S.blocks[i];
  b.type = type;
  rec('type', { t: (b.s + b.e) / 2, type });
}
function opName(i, name) {
  S.blocks[i].name = name.trim();
}
// the set list onto the songs, in order
function opSongNames(L) {
  let k = 0;
  for (const b of S.blocks) if (b.type === 'song' && k < L.length) b.name = L[k++];
}
function opConfirm(i) {
  const b = S.blocks[i];
  b.conf = Math.max(b.conf ?? 1, 1);
  b.rev = true;
}
function opSplit(i, t) {
  const b = S.blocks[i],
    nb = { id: docId(), type: b.type, s: Math.round(t * 10) / 10, e: b.e, name: '', conf: 1 };
  if (b.text) nb.text = { ...b.text, lines: b.text.lines.filter(l => l.s >= nb.s - 0.5) };
  S.blocks.splice(i + 1, 0, nb);
  b.e = nb.s;
  docSelect(i + 1);
  rec('edge', { t: nb.s });
}
function opMerge(i) {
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
  docSelect(i);
}
// a part's name goes along when its start moves
function movePartName(old, t) {
  const a = pk(old),
    b = pk(t);
  if (a === b || !S.pn || S.pn[a] == null) return;
  S.pn[b] = S.pn[a];
  delete S.pn[a];
}
// the junction before block i; also used live while dragging. A part that starts there moves along
function opEdge(i, t) {
  const a = S.blocks[i - 1],
    b = S.blocks[i],
    old = b.s;
  t = Math.round(clamp(t, a.s + 1, b.e - 1) * 10) / 10;
  S.parts = S.parts.map(x => (Math.abs(x - old) < 0.6 ? t : x));
  movePartName(old, t);
  a.e = t;
  b.s = t;
  b.conf = 1;
}
function opParts(list) {
  S.partsManual = true;
  S.parts = list;
}
function opPartsAuto(list) {
  S.partsManual = false;
  S.parts = list;
}
function opPartMove(k, t) {
  t = Math.round(clamp(t, 1, S.dur - 1) * 10) / 10;
  if (S.parts.some((x, j) => j !== k && Math.abs(x - t) < 0.05)) return; // never onto another part
  movePartName(S.parts[k], t);
  S.parts[k] = t;
}
function opPartName(k, name) {
  const st = k ? S.parts[k - 1] : 0;
  S.partsManual = true;
  S.pn = S.pn || {};
  if (name && name !== `第 ${k + 1} 段`) S.pn[pk(st)] = name;
  else delete S.pn[pk(st)];
}
// a drag changes the blocks live, then becomes one undo step
function docDragEnd(snap, part) {
  docStep(snap);
  if (part) S.partsManual = true;
  docChanged();
}
/* ----- carrying things over to newly generated blocks ----- */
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
// re-apply the user's recorded edits to freshly generated blocks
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
      B.splice(j + 1, 0, { id: docId(), type: b.type, s: t, e: b.e, name: '', conf: 1 });
      b.e = t;
    }
  }
  for (const { t, type } of F.types) {
    const j = B.findIndex(b => t >= b.s && t < b.e);
    if (j >= 0) B[j].type = type;
  }
  return B;
}
