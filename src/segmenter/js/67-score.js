/* ---------- answer key: parse a set list, score a segmentation against it (pure; only needs the show length S.dur) ---------- */
const TMAP = {
  歌: 'song',
  歌曲: 'song',
  song: 'song',
  s: 'song',
  講話: 'talk',
  串場: 'talk',
  mc: 'talk',
  talk: 'talk',
  t: 'talk',
  掌聲: 'crowd',
  觀眾: 'crowd',
  歡呼: 'crowd',
  crowd: 'crowd',
  c: 'crowd',
  安靜: 'quiet',
  quiet: 'quiet',
  q: 'quiet'
};
function parseGT(text) {
  const out = [];
  for (let line of text.split(/\r?\n/)) {
    line = line
      .replace(/^﻿/, '')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .trim();
    if (!line) continue;
    let t,
      ty,
      name = '';
    if (line.includes(',') && !/^\d+(?::\d+){0,2}(?:\.\d+)?\s/.test(line)) {
      const f = [...line.matchAll(/"((?:[^"]|"")*)"|([^,]+)|(?<=,)(?=,|$)/g)].map(m =>
        (m[1] ?? m[2] ?? '').replace(/""/g, '"').trim()
      );
      ty = TMAP[f[0]] || TMAP[(f[0] || '').toLowerCase()];
      t = parseT(f[3] || '');
      name = f[2] || '';
    } else {
      const m = line.match(/^(\d+(?::\d+){0,2}(?:\.\d+)?)\s+(\S+)(?:\s+(.*))?$/);
      if (!m) continue;
      t = parseT(m[1]);
      ty = TMAP[m[2]] || TMAP[m[2].toLowerCase()];
      name = m[3] || '';
      // an English type word with more text after it may be the start of a title ("Talk to me", "Song for you"):
      // it is a label only in lower case, and "song …" keeps every word (the type is song either way); MC is always a label
      if (name && /^[a-z]+$/i.test(m[2]) && !/^mc$/i.test(m[2]) && (ty === 'song' || m[2] !== m[2].toLowerCase())) ty = null;
      // a YouTube-style set list ("00:04:12 song title / artist"): every line is a song start; intros/SE are not songs
      if (!ty) {
        name = (m[2] + ' ' + (m[3] || '')).trim();
        ty = 'song';
      }
    }
    if (isNaN(t) || !ty) continue;
    const opt = ty === 'song' && /\b(intro|overture|opening|se)\b|^(intro|se)$/i.test(name);
    out.push(opt ? { s: t, type: ty, name, opt } : { s: t, type: ty, name });
  }
  out.sort((a, b) => a.s - b.s);
  const o = [];
  for (const b of out) {
    const p = o[o.length - 1];
    if (p && p.type === b.type && b.type !== 'song') continue;
    o.push(b);
  }
  o.forEach((b, i) => (b.e = i < o.length - 1 ? o[i + 1].s : S.dur));
  return o;
}
/* pair true cuts G with predicted cuts P (closest pairs first, each used once, at most tol seconds apart) */
function matchCuts(G, P, tol) {
  const pr = [];
  G.forEach((g, i) =>
    P.forEach((p, j) => {
      const d = Math.abs(p.t - g.t);
      if (d <= tol) pr.push([d, i, j]);
    })
  );
  pr.sort((a, b) => a[0] - b[0]);
  const ug = new Set(),
    up = new Set(),
    hits = [];
  for (const [d, i, j] of pr) {
    if (ug.has(i) || up.has(j)) continue;
    ug.add(i);
    up.add(j);
    hits.push(d);
  }
  return { hits, miss: G.filter((_, i) => !ug.has(i)), extra: P.filter((_, j) => !up.has(j)) };
}
// F2 of a matchCuts result: a missed change costs four times an extra one
function cutF2(m, G, P) {
  return 4 * G.length + P.length ? (5 * m.hits.length) / (4 * G.length + P.length) : 1;
}
// set-list lines like SE / INTRO are optional: a cut there is neither required nor counted as extra
function score(pred, gt) {
  const songOnly = gt.every(b => b.type === 'song');
  if (songOnly) return scoreStarts(pred, gt);
  gt = gt.filter(b => !b.opt);
  const bd = B => B.slice(1).map((b, i) => ({ t: b.s, from: B[i].type, to: b.type })),
    P = bd(pred),
    G = bd(gt);
  const m2 = matchCuts(G, P, 2),
    m5 = matchCuts(G, P, 5),
    f1 = m => cutF2(m, G, P);
  const n = Math.ceil(S.dur),
    lab = B => {
      const a = new Array(n).fill('');
      for (const b of B) for (let s = Math.max(0, Math.floor(b.s)); s < Math.min(n, Math.ceil(b.e)); s++) a[s] = b.type;
      return a;
    },
    A = lab(pred),
    T = lab(gt);
  let ok = 0,
    okS = 0;
  for (let s = 0; s < n; s++) {
    if (A[s] === T[s]) ok++;
    if ((A[s] === 'song') === (T[s] === 'song')) okS++;
  }
  const sp = pred.filter(b => b.type === 'song').length,
    sg = gt.filter(b => b.type === 'song').length;
  const r = {
    songsPred: sp,
    songsTrue: sg,
    f1_2: f1(m2),
    f1_5: f1(m5),
    hits: m2.hits.length,
    miss: m2.miss,
    extra: m2.extra,
    mae: m2.hits.length ? m2.hits.reduce((a, b) => a + b, 0) / m2.hits.length : 0,
    acc: ok / n,
    accSong: okS / n,
    nTrue: G.length,
    nPred: P.length
  };
  r.total = 0.5 * r.f1_2 + 0.2 * r.f1_5 + 0.3 * r.acc - 0.03 * Math.max(0, sg - sp) - 0.01 * Math.max(0, sp - sg);
  return r;
}
/* a set list only says where each song starts (chapter times are rounded and sometimes sit on the MC before the song), so compare song starts at ±5 s and ±15 s, and nothing per second */
function scoreStarts(pred, gt) {
  const O = gt.filter(b => b.opt).map(b => b.s),
    G = gt.filter(b => !b.opt).map(b => ({ t: b.s, from: '', to: 'song' })),
    near = (t, A) => A.reduce((m, x) => Math.min(m, Math.abs(x - t)), 1e9);
  const P = pred
    .filter(b => b.type === 'song')
    .map(b => ({ t: b.s, from: '', to: 'song' }))
    .filter(
      p =>
        !(
          near(p.t, O) <= 15 &&
          near(p.t, O) <
            near(
              p.t,
              G.map(g => g.t)
            )
        )
    );
  const a = matchCuts(G, P, 5),
    b = matchCuts(G, P, 15),
    f1 = m => cutF2(m, G, P),
    sp = P.length,
    sg = G.length;
  const r = {
    songOnly: true,
    songsPred: sp,
    songsTrue: sg,
    f1_2: f1(a),
    f1_5: f1(b),
    hits: a.hits.length,
    hits15: b.hits.length,
    miss: b.miss,
    extra: b.extra,
    mae: a.hits.length ? a.hits.reduce((x, y) => x + y, 0) / a.hits.length : 0,
    acc: null,
    accSong: null,
    nTrue: sg,
    nPred: sp
  };
  r.total = 0.6 * r.f1_2 + 0.4 * r.f1_5 - 0.03 * Math.max(0, sg - sp) - 0.01 * Math.max(0, sp - sg);
  return r;
}
