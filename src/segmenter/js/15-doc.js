/* ---------- the show's segments: the only place that changes them ----------
   S.blocks, S.text, S.parts (part starts), S.pn (part names), S.fix, S.base, S.partsManual, S.undo, S.redo and S.nid are
   assigned here and nowhere else (test/boundaries.test.mjs checks). Everybody else reads S and calls:
     docEdit(fn, msg)      one user edit: undo step, fn(), then save and redraw. The ops below are for use inside fn
     docGenerated(blocks…) new blocks from the analysis or the rules (no undo step)
     docBegin … docDone / docStopped   around an analysis: one undo step back to the show before it
     docPatch(id, o)       facts about one block that are not an undo step (lyric, checked)
     docText, docTimes, docLine   a transcribed range, its times, a corrected sentence: not undo steps, and no undo touches them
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
// segments the user has cut, joined, moved or retyped (hand): they stay as they are when the show is cut again
const handCount = () => S.blocks.filter(b => b.hand).length;
const pk = t => (Math.round(t * 10) / 10).toFixed(1); // a part's name is kept under its start time
/* ----- whole documents ----- */
function docReset({ names = false, fix = null } = {}) {
  S.blocks = [];
  S.base = [];
  S.parts = [];
  if (names) {
    S.pn = {};
    S.pok = {};
    S.text = { ranges: [], lines: [] };
    S.docNo++;
  }
  S.fix = fix;
  S.partsManual = false;
  S.undo = [];
  S.redo = [];
  S.sel = S.edge = -1;
}
function docLoad(p) {
  docReset({ names: true });
  S.blocks = p.blocks || [];
  const ids = new Set(); // every block needs an id of its own: edits find it by id
  for (const b of S.blocks) {
    if (!Number.isInteger(b.id) || ids.has(b.id))
      b.id = 1 + Math.max(0, ...ids, ...S.blocks.map(x => (Number.isInteger(x.id) ? x.id : 0)));
    ids.add(b.id);
  }
  S.text = p.v >= 2 ? textIn(S.blocks) : textV1(S.blocks);
  for (const b of S.blocks) delete b.text;
  S.parts = p.parts || [];
  S.pn = p.pn || {};
  S.pok = p.pok || {};
  S.partsManual = !!p.pm;
  S.nid = Math.max(1, ...S.blocks.map(b => b.id + 1));
}
// blocks made by the rules; names, lyrics and ids carry over from the old ones where they overlap, and what the user has made by
// hand stays. refix: while an analysis runs, with the edits made meanwhile on top
function docGenerated(gen, { refix = false, parts } = {}) {
  gen = keepHand(gen, refix ? S.base : S.blocks);
  if (refix) gen = applyFix(gen);
  carry(gen, S.blocks, S.base); // after the edits: a retyped or split block then finds its old self
  S.blocks = gen;
  if (!S.partsManual) S.parts = parts(S.blocks);
  else
    S.parts.forEach((t, k) => {
      // the user's stay, on the junction they were on if that has moved a little
      const b = S.blocks.reduce((x, y) => (Math.abs(y.s - t) < Math.abs(x.s - t) ? y : x), S.blocks[0]);
      if (!b?.s || Math.abs(b.s - t) > 3 || Math.abs(b.s - t) < 0.05 || S.parts.includes(b.s)) return;
      movePartName(t, b.s);
      S.parts[k] = b.s;
    });
}
// found out from the curves of a show saved before SEs were told apart. One with a name was looked at by the user
function docFindSe() {
  for (const b of S.blocks)
    if (b.type === 'song' && b.se == null) {
      if (isSeName(b.name)) b.se = 1;
      else if (!b.name && hardTag(b, S.cur, S.mode) === 'SE？') b.se = 2;
    }
}
/* an analysis starts from nothing on screen. What the user made before stays in S.base (carry takes names from it) and in the
   snapshot this returns; part points set by hand stay */
function docBegin() {
  const before = S.blocks.length ? docSnap() : null,
    { blocks, parts, partsManual, selId, edgeId } = S;
  docReset({ fix: FIX0() });
  Object.assign(S, { base: blocks, selId, edgeId }); // the blocks that come back keep their ids
  S.era++;
  if (partsManual) {
    S.parts = parts;
    S.partsManual = true;
  }
  return before;
}
// done: the steps made on half-finished blocks are in the result already (applyFix); undo goes back to the show before
function docDone(before) {
  S.fix = null;
  S.base = [];
  S.era++;
  S.undo = before ? [before] : [];
  S.redo = [];
}
// cancelled or failed: back to the show before, if there was one; what was edited meanwhile is a redo away
function docStopped(before) {
  const edited = S.undo.length > 0;
  S.fix = null;
  S.base = [];
  S.era++;
  if (!before) return;
  const half = docSnap();
  docRestore(before);
  S.undo = [];
  S.redo = edited ? [half] : [];
}
/* ----- undo ----- */
// with the selection: undo goes back to where the edit was made
function docSnap() {
  const { blocks: b, parts: p, selId, edgeId } = S;
  return JSON.stringify({ b, p, f: S.fix || null, m: !!S.partsManual, n: S.pn || {}, k: S.pok || {}, selId, edgeId });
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
  const o = JSON.parse(js),
    now = new Map(S.blocks.map(b => [b.id, b]));
  for (const b of o.b) {
    const c = now.get(b.id); // a lyric recognised since is not an undo step
    if (c?.lyricAt > (b.lyricAt || 0)) Object.assign(b, { lyric: c.lyric, lyricAt: c.lyricAt });
  }
  S.blocks = o.b;
  S.parts = o.p;
  S.fix = o.f || null;
  S.partsManual = o.m;
  S.pn = o.n || {};
  S.pok = o.k || {};
  S.selId = o.selId;
  S.edgeId = o.edgeId;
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
/* ----- the transcript ----- */
const midOf = l => (l.s + l.e) / 2,
  byMid = (a, b) => midOf(a) - midOf(b),
  common = (a, b) => Math.min(a.e, b.e) - Math.max(a.s, b.s),
  // the same moment written twice
  twice = (a, b) => common(a, b) > 0.5 * Math.min(a.e - a.s, b.e - b.s);
// first line whose middle is at t or later
function lineAt(t) {
  const L = S.text.lines;
  let lo = 0,
    hi = L.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (midOf(L[m]) < t) lo = m + 1;
    else hi = m;
  }
  return lo;
}
const textOf = b => S.text.lines.slice(lineAt(b.s), lineAt(b.e));
// r replaces what the ranges said about its stretch
function rangeAdd(R, r) {
  const o = [];
  for (const x of R) {
    if (common(x, r) <= 0) {
      o.push(x);
      continue;
    }
    if (x.s < r.s) o.push({ ...x, e: r.s });
    if (x.e > r.e) o.push({ ...x, s: r.e });
  }
  return [...o, r].sort((a, b) => a.s - b.s);
}
// a–z was transcribed: sentences the user corrected stay, the others in that stretch are replaced; a new sentence is left out
// when corrected ones already cover most of it
function docText(a, z, { lines, ...how }) {
  const keep = S.text.lines.filter(l => l.edited || midOf(l) < a || midOf(l) >= z),
    mine = keep.filter(l => l.edited);
  S.text = {
    ranges: rangeAdd(S.text.ranges, { s: a, e: z, ...how }),
    lines: [
      ...keep,
      ...lines.filter(l => mine.reduce((s, m) => s + Math.max(0, common(m, l)), 0) <= 0.5 * (l.e - l.s))
    ].sort(byMid)
  };
  UI.save();
}
// a–z got exact times (al): [sentence, { s, e, w }] …; a sentence that is gone since then is left out
function docTimes(a, z, list) {
  const r = { s: a, e: z };
  S.text.ranges = S.text.ranges.map(x => (common(x, r) > 0.5 * (x.e - x.s) ? { ...x, al: 1 } : x));
  const have = new Set(S.text.lines);
  for (const [l, t] of list) if (have.has(l)) Object.assign(l, t);
  S.text.lines.sort(byMid);
  UI.save();
}
function docLine(l, text) {
  // the block was transcribed again while the sentence was being corrected: the user's version replaces the new one
  if (!S.text.lines.includes(l)) S.text.lines = [...S.text.lines.filter(x => x.edited || !twice(x, l)), l].sort(byMid);
  l.t = text;
  l.edited = 1;
  delete l.flag;
  UI.save();
}
/* in a file each block carries its part of the transcript, the way versions up to 2026-12-24b wrote it (they can still read it);
   r: the exact ranges */
function blocksOut() {
  const B = S.blocks.map(b => ({ ...b })),
    at = t =>
      Math.max(
        0,
        B.findLastIndex(b => b.s <= t)
      ),
    put = (i, k, v) => ((B[i].text ||= { s: B[i].s, e: B[i].s, lang: 'auto', lines: [], r: [] })[k].push(v), B[i].text);
  if (!B.length) return B;
  for (const l of S.text.lines) put(at(midOf(l)), 'lines', l);
  for (const r of S.text.ranges)
    for (let i = at(r.s); i < B.length && (B[i].s < r.e || i === at(r.s)); i++) {
      const s = i === at(r.s) ? r.s : B[i].s,
        e = i + 1 < B.length ? Math.min(r.e, B[i + 1].s) : r.e;
      if (e <= s) continue;
      const t = put(i, 'r', { ...r, s, e });
      if (t.r.length === 1) Object.assign(t, { ...r, s, e });
      t.e = e;
    }
  return B;
}
function textIn(B) {
  const T = { ranges: [], lines: [] };
  for (const { text } of B) {
    for (const r of text?.r || []) T.ranges = rangeAdd(T.ranges, r);
    T.lines.push(...(text?.lines || []));
  }
  T.lines.sort(byMid);
  return T;
}
/* Files up to 2026-12-24b: each block had its own copy, longer than the block after a split or a moved edge, and showed the
   sentences within a second of it. Taken over is what was on screen, each sentence once: the corrected one, else the newer. */
function textV1(B) {
  const T = { ranges: [], lines: [] },
    late = [];
  let seen = []; // [line, when it was transcribed]
  const same = (o, l) => (o.s === l.s && o.t === l.t) || twice(o, l),
    add = (l, at) => {
      const D = seen.filter(([o]) => same(o, l)),
        wins = D.every(([o, oat]) => (!!l.edited === !!o.edited ? at > oat : l.edited));
      if (!wins) return;
      seen = seen.filter(x => !D.includes(x));
      seen.push([l, at]);
    };
  for (const b of [...B].sort((x, y) => (x.text?.at || 0) - (y.text?.at || 0))) {
    const t = b.text;
    if (!t) continue;
    const s = Math.max(t.s, b.s),
      e = Math.min(t.e, b.e);
    if (e > s) T.ranges = rangeAdd(T.ranges, { s, e, lang: t.lang || 'auto', auto: t.auto, at: t.at });
    for (const l of t.lines || [])
      if (l.e > b.s - 1 && l.s < b.e + 1) {
        if (midOf(l) >= b.s && midOf(l) < b.e) add({ ...l }, t.at || 0);
        else {
          // its middle is in a neighbour: it goes there if that is talk too, else (it would be hidden) it is moved in here
          const n = B.find(x => midOf(l) >= x.s && midOf(l) < x.e);
          late.push([l, n?.type === 'talk' ? null : b, t.at || 0]);
        }
      }
  }
  // unless the neighbour has it already
  for (const [l, b, at] of late) {
    if (seen.some(([o]) => same(o, l))) continue;
    const s = b ? clamp(l.s, b.s, b.e - 0.2) : l.s,
      e = b ? clamp(l.e, s + 0.2, b.e) : l.e;
    add({ ...l, s, e }, at);
  }
  T.lines = seen.map(([l]) => l).sort(byMid);
  return T;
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
  b.se = 0; // said by the user: not guessed at again
  b.hand = 1;
  rec('type', { t: (b.s + b.e) / 2, type });
}
function opName(i, name) {
  const b = S.blocks[i];
  b.name = name.trim();
  if (b.type === 'song' && isSeName(b.name)) b.se = 1;
}
// 1: entrance music, not a song. 0: what its type says, looked at
function opSe(i, se) {
  S.blocks[i].se = se;
}
// the set list onto the songs, in order
function opSongNames(L) {
  // a line "SE" goes to entrance music, wherever the list has it; the songs take the others one by one
  let k = 0;
  for (const b of S.blocks) {
    if (b.type !== 'song' || k >= L.length) continue;
    if (b.se) {
      if (isSeName(L[k])) Object.assign(b, { name: L[k++], se: 1 });
      continue;
    }
    while (isSeName(L[k])) k++;
    if (k < L.length) b.name = L[k++];
  }
}
function opConfirm(i) {
  const b = S.blocks[i];
  b.conf = Math.max(b.conf ?? 1, 1);
  b.rev = true;
  if (b.se === 2)
    b.se = 1; // looked at, and left as it is
  else if (b.se == null && hardOf(b)) b.se = 0;
  if (partAt(b.s) >= 0) opPartOk(partAt(b.s));
}
// the segment it begins with stays as well: cutting again must not move the junction away from under the part
function partKept(t) {
  (S.pok ||= {})[pk(t)] = 1;
  const b = S.blocks.find(b => b.s && Math.abs(b.s - t) < 0.06);
  if (b) b.hand = 1;
}
function opPartOk(k) {
  S.partsManual = true;
  partKept(S.parts[k]);
}
function opSplit(i, t) {
  const b = S.blocks[i],
    nb = { id: docId(), type: b.type, s: Math.round(t * 10) / 10, e: b.e, name: '', conf: 1 };
  if (b.se != null) nb.se = b.se;
  b.hand = nb.hand = 1;
  S.blocks.splice(i + 1, 0, nb);
  b.e = nb.s;
  S.sel = i + 1;
  rec('edge', { t: nb.s });
}
function opMerge(i) {
  const a = S.blocks[i],
    b = S.blocks[i + 1];
  a.e = b.e;
  a.hand = 1;
  if (!a.name) a.name = b.name;
  rec('noEdge', b.s);
  // entrance music joined to a song is part of the song; joined to a pause it stays what it is
  if (a.type === 'song' && b.type === 'song') a.se = isSong(a) || isSong(b) ? 0 : a.se;
  else if (b.type === 'song') a.se = b.se;
  if (a.se == null) delete a.se;
  if (b.type === 'song') a.type = 'song';
  if (b.lyric && !a.lyric) a.lyric = b.lyric; // without its lyricAt: undoing the merge takes it away again
  S.blocks.splice(i + 1, 1);
  S.sel = i;
}
// a part's name goes along when its start moves
function movePartName(old, t) {
  const a = pk(old),
    b = pk(t);
  if (a === b) return;
  for (const m of [S.pn, S.pok])
    if (m?.[a] != null) {
      m[b] = m[a];
      delete m[a];
    }
}
// the part that starts at t, give or take: its index, or -1
function partAt(t) {
  const d = S.parts.map(x => Math.abs(x - t)),
    k = d.indexOf(Math.min(...d));
  return d[k] < 0.6 ? k : -1;
}
// the junction before block i; also used live while dragging. A part that starts there moves along (own: its index, -1 for none.
// A drag says so itself: it takes only the part that was there when it began, not one it passes or comes to lie on)
function opEdge(i, t, own = partAt(S.blocks[i].s)) {
  const a = S.blocks[i - 1],
    b = S.blocks[i];
  t = Math.round(clamp(t, a.s + 1, b.e - 1) * 10) / 10;
  if (own >= 0) {
    movePartName(S.parts[own], t);
    S.parts[own] = t;
  }
  a.e = t;
  b.s = t;
  b.conf = 1;
  a.hand = b.hand = 1;
}
function opParts(list) {
  S.partsManual = true;
  for (const t of list) if (!S.parts.includes(t)) partKept(t); // put there by the user
  S.parts = list;
}
// back to what the rules say
function opForgetHand() {
  for (const b of S.blocks) delete b.hand;
  S.partsManual = false;
}
function opPartsAuto(list) {
  S.partsManual = false;
  S.pok = {};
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
  if (name && k) opPartOk(k - 1);
  if (name && name !== `第 ${k + 1} 組`) S.pn[pk(st)] = name;
  else delete S.pn[pk(st)];
}
// a drag changes the blocks live, then becomes one undo step
function docDragEnd(snap, part) {
  docStep(snap);
  if (part != null) opPartOk(part);
  docChanged();
}
/* ----- carrying things over to newly generated blocks ----- */
// the segments made by hand (H) as they are, and what the rules say (gen) around them
function keepHand(gen, H) {
  const end = gen.at(-1)?.e ?? 0;
  H = H.filter(h => h.hand && h.e <= end + 1).sort((a, b) => a.s - b.s); // a running analysis has not come to the others yet
  if (!H.length) return gen;
  const out = H.map(h => ({ ...h, kept: true }));
  for (const g of gen) {
    let s = g.s,
      first = true;
    for (const h of [...H, { s: Infinity, e: Infinity }]) {
      if (h.e <= s) continue;
      const e = Math.min(g.e, h.s);
      if (e - s > 0.05) {
        out.push({
          ...g,
          id: first ? g.id : docId(),
          s,
          e,
          conf: s === g.s ? g.conf : 1,
          bit: e - s < g.e - g.s && e - s < (g.type === 'song' ? PRM.minSong : 8)
        });
        first = false;
      }
      s = Math.max(s, h.e);
      if (s >= g.e) break;
    }
  }
  out.sort((a, b) => a.s - b.s);
  // a few seconds left over beside one: to the neighbour that the rules made, else to the one before. The rest of a song that is
  // too short to be one goes to a song only
  for (let i = 0; i < out.length; i++) {
    const { bit, ...b } = out[i];
    out[i] = b;
    const p = out[i - 1],
      n = out[i + 1];
    if (!bit || out.length < 2) continue;
    if (b.e - b.s >= 8 && ![p, n].some(x => x && !x.hand && isSong(x))) continue;
    if (n && !n.hand && !n.bit && (!p || p.hand)) n.s = b.s;
    else if (p) p.e = b.e;
    else n.s = b.s;
    out.splice(i--, 1);
  }
  return out;
}
// each new block takes over the old one it overlaps most: its id, name, lyric and, if the cut is where it was, the check mark.
// The longest overlaps choose first: when two songs were one block for a while, its name belongs to the longer one.
// sources: first the blocks on screen, then for those that found nothing the blocks from before the analysis
function carry(gen, ...sources) {
  const used = new Set(),
    left = new Set(gen);
  for (const t of gen)
    if (t.kept) {
      delete t.kept;
      left.delete(t); // the same one, with all it has
      used.add(t.id);
    }
  for (const old of sources) {
    const pairs = [];
    for (const t of left)
      for (const o of old) {
        const ov = common(o, t);
        if (o.type === t.type && ov > 0.5 * Math.min(o.e - o.s, t.e - t.s)) pairs.push({ ov, o, t });
      }
    for (const { o, t } of pairs.sort((a, b) => b.ov - a.ov)) {
      if (!left.has(t) || used.has(o.id)) continue;
      left.delete(t);
      used.add(o.id);
      t.id = o.id;
      if (o.name) t.name = o.name;
      if (o.se === 0 || o.se === 1) t.se = o.se;
      if (o.lyric) Object.assign(t, { lyric: o.lyric, lyricAt: o.lyricAt });
      if (o.rev && Math.abs(o.s - t.s) < 0.1) Object.assign(t, { rev: true, conf: o.conf });
    }
  }
}
// re-apply the user's recorded edits to freshly generated blocks
const nearestCut = (B, t) =>
  B.reduce((k, b, i) => {
    const d = Math.abs(b.s - t);
    return i && d <= 4 && (k < 0 || d < Math.abs(B[k].s - t)) ? i : k;
  }, -1);
function applyFix(B) {
  const F = S.fix;
  if (!F) return B;
  for (const x of F.noEdges) {
    const i = nearestCut(B, x);
    if (i > 0) {
      const a = B[i - 1],
        b = B[i];
      a.e = b.e;
      a.hand = 1;
      if (b.type === 'song') a.type = 'song';
      if (!a.name) a.name = b.name;
      B.splice(i, 1);
    }
  }
  for (const t of F.edges) {
    const i = nearestCut(B, t);
    if (i > 0 && t > B[i - 1].s + 0.5 && t < B[i].e - 0.5) {
      B[i - 1].e = t;
      B[i].s = t;
      B[i].conf = 1;
      B[i - 1].hand = B[i].hand = 1;
      continue;
    }
    const j = B.findIndex(b => t > b.s + 0.5 && t < b.e - 0.5);
    if (j >= 0) {
      const b = B[j];
      B.splice(j + 1, 0, { id: docId(), type: b.type, s: t, e: b.e, name: '', conf: 1, hand: 1 });
      b.e = t;
      b.hand = 1;
    }
  }
  for (const { t, type } of F.types) {
    const j = B.findIndex(b => t >= b.s && t < b.e);
    if (j >= 0) Object.assign(B[j], { type, se: 0, hand: 1 });
  }
  return B;
}
/* what things are called */
function partName(k) {
  const st = k ? S.parts[k - 1] : 0;
  return (S.pn || {})[pk(st)] || `第 ${k + 1} 組`;
}
function labelOf(i) {
  const b = S.blocks[i];
  if (b.type !== 'song') return b.name || TYPES[b.type];
  if (!isSong(b)) return b.name || 'SE';
  const k = songCount(S.blocks.slice(0, i + 1));
  return `第 ${k} 首${b.name ? '　' + b.name : ''}`;
}
function songTitle(i, k) {
  const b = S.blocks[i];
  return b.name || (isSong(b) ? `第 ${k} 首` : 'SE');
}
