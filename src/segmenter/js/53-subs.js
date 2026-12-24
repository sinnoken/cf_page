/* ---------- subs: transcript sentences → subtitle cues (Netflix Timed Text Style Guide numbers, BBC line breaks) ----------
   Pure layout, no DOM except reading the embedded BudouX models (<script type="application/json" id="budoux-ja|budoux-zht">).
   Line breaks fall only between phrases: BudouX phrases for ja / zh / yue, whitespace words otherwise.
   The phrase parser below is a short re-implementation of BudouX's Parser (github.com/google/budoux, Apache-2.0,
   Copyright 2021 Google LLC): score = 2·Σ feature weights − Σ all weights, break before a character when score > 0. */
const SUB_MAXC = { zh: 16, yue: 16, ja: 13, ko: 16, en: 42, other: 42 },
  SUB_CJK = { zh: 1, yue: 1, ja: 1, ko: 1 },
  SUB_CLAUSE = /[，、,；;：:。．！？!?]\s*$/, // a previous phrase ending like this lets a full-ish line end the cue
  SUB_PUNCT_END = /[，、,；;：:。．！？!?…」』）)]\s*$/, // a line ending here is a good break
  SUB_CLOSE = /^[。，、！？」』）),.!?；;：:…]$/, // never starts a line
  SUB_OPEN = /^[「『（(“‘《〈【]$/; // never ends a line
let SUBM = null; // name → parsed model, or null when not available
function subSetModels(m) {
  SUBM = {};
  for (const k of ['ja', 'zht']) SUBM[k] = m && m[k] ? subModel(m[k]) : null;
}
function subModel(raw) {
  const g = {};
  let tot = 0;
  for (const [k, v] of Object.entries(raw)) {
    g[k] = new Map(Object.entries(v));
    for (const x of g[k].values()) tot += x;
  }
  return { g, tot };
}
const SUB_WM = new WeakMap(); // raw model object → parsed, for models passed in per call
function subModelOf(raw) {
  if (!raw) return null;
  if (!SUB_WM.has(raw)) SUB_WM.set(raw, subModel(raw));
  return SUB_WM.get(raw);
}
function subGetModel(k) {
  if (!SUBM) SUBM = {};
  if (!(k in SUBM)) {
    SUBM[k] = null;
    try {
      const el = typeof document !== 'undefined' && document.getElementById('budoux-' + k);
      if (el) SUBM[k] = subModel(JSON.parse(el.textContent));
    } catch (_) {}
  }
  return SUBM[k];
}
// BudouX boundaries for an array of characters: indices i where a phrase starts (i > 0)
function subBudoux(M, c) {
  const out = [],
    G = M.g,
    w = (n, k) => (G[n] && G[n].get(k)) || 0;
  for (let i = 1; i < c.length; i++) {
    let s = 0;
    if (i > 2) s += w('UW1', c[i - 3]) + w('TW1', c[i - 3] + c[i - 2] + c[i - 1]);
    if (i > 1) s += w('UW2', c[i - 2]) + w('BW1', c[i - 2] + c[i - 1]) + w('TW2', c[i - 2] + c[i - 1] + c[i]);
    s += w('UW3', c[i - 1]) + w('UW4', c[i]) + w('BW2', c[i - 1] + c[i]);
    if (i + 1 < c.length) s += w('UW5', c[i + 1]) + w('BW3', c[i] + c[i + 1]) + w('TW3', c[i - 1] + c[i] + c[i + 1]);
    if (i + 2 < c.length) s += w('UW6', c[i + 2]) + w('TW4', c[i] + c[i + 1] + c[i + 2]);
    if (2 * s - M.tot > 0) out.push(i);
  }
  return out;
}
function subLang(lang, text) {
  const l = String(lang || '')
    .trim()
    .toLowerCase();
  const map = {
    zh: 'zh',
    chinese: 'zh',
    'zh-tw': 'zh',
    'zh-cn': 'zh',
    'zh-hant': 'zh',
    'zh-hans': 'zh',
    mandarin: 'zh',
    ja: 'ja',
    japanese: 'ja',
    en: 'en',
    english: 'en',
    ko: 'ko',
    korean: 'ko',
    yue: 'yue',
    cantonese: 'yue',
    'zh-hk': 'yue'
  };
  if (map[l]) return map[l];
  const t = String(text || '');
  if (/[぀-ヿｦ-ﾟ]/.test(t)) return 'ja';
  if (/[가-힯ᄀ-ᇿ㄰-㆏]/.test(t)) return 'ko';
  if (/[㐀-鿿豈-﫿]/.test(t)) return 'zh';
  return l && l !== 'auto' ? 'other' : /[a-z]/i.test(t) ? 'en' : 'other';
}
// display width: CJK languages count half-width characters (Latin, digits, ASCII punctuation, spaces) as ½
const subCW = (ch, cjk) => (cjk && ch.codePointAt(0) < 0x1100 ? 0.5 : 1);
function subWidth(str, L) {
  const cjk = !!SUB_CJK[L];
  let w = 0;
  for (const ch of String(str)) w += subCW(ch, cjk);
  return w;
}
const subAlnum = ch => /^[A-Za-z0-9À-ɏ'’]$/.test(ch || '');
// phrase start indices (into the character array c), always beginning with 0
function subCuts(c, L, models) {
  if (!c.length) return [];
  let cuts;
  if (SUB_CJK[L] && L !== 'ko') {
    const k = L === 'ja' ? 'ja' : 'zht',
      M = models ? subModelOf(models[k]) : subGetModel(k);
    // without a model: every character is a phrase (Latin words stay whole below)
    cuts = M ? subBudoux(M, c) : c.map((_, i) => i).slice(1);
    // never inside a Latin word or number, never before closing / after opening punctuation, never before a space
    cuts = cuts.filter(
      i =>
        !(subAlnum(c[i - 1]) && subAlnum(c[i])) && !SUB_CLOSE.test(c[i]) && !SUB_OPEN.test(c[i - 1]) && !/\s/.test(c[i])
    );
    // a space between words is a break too (after the space)
    for (let i = 1; i < c.length; i++) if (/\s/.test(c[i - 1]) && !/\s/.test(c[i]) && !cuts.includes(i)) cuts.push(i);
    cuts.sort((a, b) => a - b);
  } else {
    cuts = [];
    for (let i = 1; i < c.length; i++) if (/\s/.test(c[i - 1]) && !/\s/.test(c[i])) cuts.push(i);
  }
  return [0, ...cuts];
}
function subPhrases(text, L, models) {
  const c = Array.from(String(text || '')),
    cuts = subCuts(c, L, models);
  return cuts.map((a, j) => c.slice(a, j + 1 < cuts.length ? cuts[j + 1] : c.length).join(''));
}
// per-character start/end times: from word/char timing l.w when present, else proportional to width within [s, e]
function subCharTimes(l, c, L) {
  const n = c.length,
    cjk = !!SUB_CJK[L],
    st = new Array(n).fill(null),
    en = new Array(n).fill(null),
    wd = c.map(ch => subCW(ch, cjk));
  if (Array.isArray(l.w) && l.w.length) {
    let cur = 0;
    for (const x of l.w) {
      const t = Array.from(String(x.t || '').replace(/\s+/g, ''));
      if (!t.length || !(x.e >= x.s)) continue;
      let k = -1;
      for (let i = cur; i + t.length <= n && k < 0; i++) {
        let m = true;
        for (let j = 0; j < t.length && m; j++) m = c[i + j] === t[j];
        if (m) k = i;
      }
      if (k < 0) continue;
      for (let j = 0; j < t.length; j++) {
        st[k + j] = x.s + ((x.e - x.s) * j) / t.length;
        en[k + j] = x.s + ((x.e - x.s) * (j + 1)) / t.length;
      }
      cur = k + t.length;
    }
  }
  // punctuation has no sound: it takes the end of the character before it (an opening bracket, the start of the one
  // after), so a pause that follows is not counted as speech
  if (Array.isArray(l.w)) {
    const p = ch => /[\p{P}\p{S}\s]/u.test(ch);
    for (let i = 1; i < n; i++) if (st[i] == null && en[i - 1] != null && p(c[i]) && !SUB_OPEN.test(c[i])) st[i] = en[i] = en[i - 1];
    for (let i = n - 2; i >= 0; i--) if (st[i] == null && st[i + 1] != null && SUB_OPEN.test(c[i])) st[i] = en[i] = st[i + 1];
  }
  // fill runs without timing proportionally between the neighbouring known times (or the sentence ends)
  for (let i = 0; i < n;) {
    if (st[i] != null) {
      i++;
      continue;
    }
    let j = i;
    while (j < n && st[j] == null) j++;
    const a = i ? en[i - 1] : l.s,
      b = j < n ? st[j] : l.e,
      tot = wd.slice(i, j).reduce((x, y) => x + y, 0) || 1;
    let acc = 0;
    for (let k = i; k < j; k++) {
      st[k] = a + ((b - a) * acc) / tot;
      acc += wd[k];
      en[k] = a + ((b - a) * acc) / tot;
    }
    i = j;
  }
  return { st, en };
}
/* Lay out characters c[a..b) whose allowed break points are `cuts` into at most maxLines lines of maxChars width.
   Returns the lines (trimmed) or null when they do not fit. One line when it fits; two lines break at the phrase
   boundary that keeps the top line no longer than the bottom, with the smallest difference, preferring a break
   after punctuation. */
function subLayout(c, a, b, cuts, L, o) {
  const W = (x, y) => subWidth(c.slice(x, y).join('').trim(), L),
    S = (x, y) => c.slice(x, y).join('').trim();
  if (W(a, b) <= o.maxChars) return [S(a, b)];
  if (o.maxLines < 2) return null;
  const inner = cuts.filter(k => k > a && k < b);
  if (o.maxLines > 2) {
    // greedy fill for 3+ lines
    const out = [];
    let x = a;
    while (x < b) {
      let y = null;
      for (const k of inner) if (k > x && W(x, k) <= o.maxChars) y = k;
      if (W(x, b) <= o.maxChars) y = b;
      if (y == null) return null;
      out.push(S(x, y));
      x = y;
    }
    return out.length <= o.maxLines ? out : null;
  }
  let best = null;
  for (let k0 of inner) {
    let k = k0;
    // closing punctuation moves up to the line before; an opening bracket moves down to the next line
    while (k < b && (SUB_CLOSE.test(c[k]) || /\s/.test(c[k]))) k++;
    while (k > a && SUB_OPEN.test(c[k - 1])) k--;
    if (k <= a || k >= b) continue;
    const t = W(a, k),
      u = W(k, b);
    if (t > o.maxChars || u > o.maxChars) continue;
    const cost = Math.abs(t - u) + (t > u ? o.maxChars : 0) - (SUB_PUNCT_END.test(S(a, k)) ? 0.3 * o.maxChars : 0);
    if (!best || cost < best.cost) best = { cost, k };
  }
  return best ? [S(a, best.k), S(best.k, b)] : null;
}
function subCues(lines, lang, opts, models) {
  const o = Object.assign({ fps: 30, maxLines: 2, minDur: 5 / 6, maxDur: 7, chainGap: 0.5, gapFrames: 2, pause: 0.5 }, opts || {});
  const gap = o.gapFrames / o.fps,
    r3 = x => Math.round(x * 1000) / 1000,
    all = [];
  (lines || []).forEach((l, li) => {
    const text = String((l && l.t) || '');
    if (!text.trim() || !(l.e >= l.s)) return;
    const L = subLang(lang, text),
      lo = Object.assign({}, o, { maxChars: (opts && opts.maxChars) || SUB_MAXC[L] }),
      c = Array.from(text),
      cuts = subCuts(c, L, models),
      { st, en } = subCharTimes(l, c, L);
    // a phrase wider than a line is split by characters (last resort)
    const ph = [];
    cuts.forEach((a, j) => {
      const b = j + 1 < cuts.length ? cuts[j + 1] : c.length;
      let x = a;
      for (let k = a; k < b; k++)
        if (
          k > x &&
          subWidth(
            c
              .slice(x, k + 1)
              .join('')
              .trim(),
            L
          ) > lo.maxChars
        ) {
          ph.push(x);
          x = k;
        }
      ph.push(x);
    });
    const bound = [...ph, c.length],
      // time span of characters [a, b), ignoring surrounding spaces
      span = (a, b) => {
        while (a < b && /\s/.test(c[a])) a++;
        while (b > a && /\s/.test(c[b - 1])) b--;
        return a < b ? [st[a], en[b - 1]] : null;
      },
      mk = (a, b) => {
        const t = subLayout(c, a, b, ph, L, lo),
          sp = span(a, b);
        return t && sp ? { s: sp[0], e: sp[1], lines: t, a, b } : null;
      };
    const cues = [];
    let a = 0,
      cur = null; // layout of c[a .. current phrase)
    for (let j = 0; j < ph.length; j++) {
      const p0 = bound[j],
        p1 = bound[j + 1];
      if (p0 > a) {
        // the line in use is full-ish and the text so far ends a clause: end the cue here
        const lastW = cur ? subWidth(cur.lines[cur.lines.length - 1], L) : 0,
          fullish = lastW >= 0.7 * lo.maxChars && SUB_CLAUSE.test(c.slice(a, p0).join('')),
          // with word timing, a pause of half a second or more also ends it
          pause = Array.isArray(l.w) && st[p0] - en[p0 - 1] >= o.pause,
          cand = fullish || pause ? null : mk(a, p1);
        if (!cand || cand.e - cand.s > lo.maxDur) {
          cues.push(cur);
          a = p0;
          cur = mk(a, p1);
        } else cur = cand;
      } else cur = mk(a, p1);
    }
    cues.push(mk(a, c.length));
    for (const q of cues)
      if (q) {
        q.li = li;
        q.mk = mk;
        q.maxDur = lo.maxDur;
        if (l.flag) q.flag = 1;
        all.push(q);
      }
  });
  all.sort((x, y) => x.s - y.s);
  // (a) minimum duration: extend into the free time before the next cue, else merge with a neighbour of the same sentence
  for (let i = 0; i < all.length; i++) {
    const q = all[i],
      nx = all[i + 1];
    if (q.e - q.s >= o.minDur) continue;
    q.e = Math.max(q.e, Math.min(q.s + o.minDur, nx ? nx.s - gap : Infinity));
    if (q.e - q.s >= o.minDur) continue;
    for (const [x, y] of [
      [q, nx],
      [all[i - 1], q]
    ]) {
      if (!x || !y || x.li !== y.li || x.b !== y.a) continue;
      const m = x.mk(x.a, y.b);
      if (!m || m.e - m.s > x.maxDur) continue;
      Object.assign(x, { lines: m.lines, b: y.b, e: Math.max(m.e, y.e) });
      all.splice(all.indexOf(y), 1);
      i = Math.max(-1, all.indexOf(x) - 1); // re-check the merged cue
      break;
    }
  }
  // (b) chaining, (c) rounding and no overlaps
  const out = all.map(q => {
    const r = { s: q.s, e: Math.min(q.e, q.s + q.maxDur), text: q.lines.join('\n') };
    if (q.flag) r.flag = 1;
    r.li = q.li;
    return r;
  });
  for (let i = 0; i < out.length; i++) {
    const q = out[i],
      nx = out[i + 1];
    q.s = r3(q.s);
    if (nx && nx.s - q.e < o.chainGap) q.e = nx.s - gap;
    q.e = r3(q.e);
    if (nx && q.e > r3(nx.s)) q.e = r3(nx.s);
    if (q.e < q.s) {
      // the next cue starts before this one ends its first frames (overlapping input): push it back
      q.e = q.s;
      if (nx && nx.s < q.e) nx.s = q.e;
    }
  }
  return out;
}
