/* ---------- parts (第 1 組、第 2 組…): one group's whole set, or a section between the big breaks of a solo show ----------
   Pure: from the blocks and the settings alone, so why a part starts where it does is worked out again when it is shown.
   Reviewed 2026-12-29 on two shows with six real changes of group: the length of a break alone does not tell a change of group from
   a talk (53–227 s against 80–140 s); a break far longer than the others of the same show, or one followed by entrance music, does.
   The constants are judgement; doubling or halving them left the clear breaks where they were. */
const PT = {
  se: 90, // a stretch of music shorter than this beside a break belongs to it: entrance music, a jingle
  min: 20, // seconds without music that make a break
  crowd: 0.5, // applause counts half: quick and full mode disagree on it most
  def: 60, // the usual break, in a show with fewer than three
  music: 1, // what entrance music after a break adds
  song: -2.5, // a part that starts between two songs: only when nothing better is near
  floor: -2,
  clear: 2, // a break this many times the usual one is clear; with entrance music 1.5 times is enough
  clearSE: 1.5,
  anchor: 5, // clear breaks come first, the wished length second
  k: 10 // how much a part outside the wished length costs
};
// the places a part can start: between two songs, or with the music after a break
function partPlaces(B) {
  const quietAt = i => B[i] && B[i].type !== 'song',
    song = B.map((b, i) => isSong(b) && (b.se === 0 || !(b.e - b.s < PT.se && (quietAt(i - 1) || quietAt(i + 1))))),
    last = song.lastIndexOf(true),
    out = [];
  for (let i = song.indexOf(true) + 1; i > 0 && i <= last; i++) {
    if (song[i]) {
      out.push({ t: B[i].s, non: 0 });
      continue;
    }
    let non = 0,
      music = 0,
      se = null;
    const len = { talk: 0, quiet: 0, crowd: 0 };
    for (; !song[i]; i++) {
      const b = B[i],
        L = b.e - b.s;
      if (b.type === 'song') {
        music++;
        if (non >= PT.min) se ??= b.s;
      } else {
        len[b.type] += L;
        non += b.type === 'crowd' ? PT.crowd * L : L;
      }
    }
    if (music !== 1) se = null;
    if (!non) {
      out.push({ t: B[i].s, non }); // entrance music straight after a song: no break
      continue;
    }
    out.push({ t: se ?? B[i].s, non, len, se: se != null });
  }
  return out;
}
// the same with what speaks for each: q, clear, and why in words
function partRated(B) {
  const P = partPlaces(B),
    long = P.map(p => p.non)
      .filter(x => x >= PT.min)
      .sort((a, b) => a - b),
    m = long.length >> 1,
    med = long.length < 3 ? PT.def : long.length % 2 ? long[m] : (long[m - 1] + long[m]) / 2,
    usual = clamp(med, 30, 120);
  for (const p of P) {
    p.clear = p.non >= (p.se ? PT.clearSE : PT.clear) * Math.max(30, med);
    p.q = p.non ? Math.max(PT.floor, Math.log(Math.max(p.non, 1) / usual)) + (p.se ? PT.music : 0) : PT.song;
    if (p.clear) p.q += PT.anchor;
    const kind = p.len && Object.keys(p.len).reduce((x, y) => (p.len[y] > p.len[x] ? y : x));
    p.why = kind
      ? `前面有${TYPES[kind]} ${fmtL(p.len[kind])}${p.se ? '，接著是進場音樂' : ''}`
      : '前面沒有空檔，照長度建議';
  }
  return P;
}
// how the parts would be laid out: [{ t, clear, why }]. partial: the analysis is not at the end yet
function partPlan(B, C, dur, partial) {
  const lo = C.pmin * 60,
    hi = Math.max(C.pmax, C.pmin + 1) * 60,
    want = partial ? 0 : C.parts || 0;
  if (want === 1 || (!want && dur <= hi)) return [];
  const P = partRated(B);
  const mean = want ? dur / want : (lo + hi) / 2,
    a = want ? 0.7 * mean : lo,
    z = want ? 1.3 * mean : hi,
    // free inside the wished length, but for a slight pull to its middle: equal places are otherwise a toss-up
    cost = (L, end) =>
      (L < a ? (end && partial ? 0 : PT.k * ((a - L) / a) ** 2) : L > z ? PT.k * ((L - z) / z) ** 2 : 0) +
      0.05 * ((L - mean) / mean) ** 2,
    T = [0, ...P.map(p => p.t), dur],
    n = T.length,
    M = want ? Math.min(want - 1, P.length) : 0,
    best = Array.from({ length: n }, () => new Float64Array(M + 1).fill(-Infinity)),
    from = Array.from({ length: n }, () => new Int32Array(M + 1).fill(-1));
  best[0][0] = 0;
  for (let j = 1; j < n; j++) {
    const end = j === n - 1,
      q = end ? 0 : P[j - 1].q,
      step = want && !end ? 1 : 0;
    for (let i = 0; i < j; i++) {
      const c = q - cost(T[j] - T[i], end);
      for (let k = step; k <= M; k++)
        if (best[i][k - step] + c > best[j][k]) {
          best[j][k] = best[i][k - step] + c;
          from[j][k] = i;
        }
    }
  }
  const out = [];
  for (let j = from[n - 1][M], k = M; j > 0; j = from[j][k], want && k--) out.unshift(P[j - 1]);
  return out;
}
function planParts(B, C, end, partial) {
  return partPlan(B, C, end ?? S.dur, partial).map(p => p.t);
}
/* what speaks for the part that starts at t, whatever the settings are now; undefined for one the user put there, or where there is
   neither a break nor a change of song. Asked for on every redraw, so it is kept until the blocks change */
let RATED = { key: '' };
function partNote(t) {
  const key = S.docNo + (S.busy ? 'b' : '') + S.blocks.map(b => b.type[0] + b.s + (b.se ?? '')).join(),
    ok = !!S.pok?.[pk(t)];
  if (RATED.key !== key) RATED = { key, list: S.busy ? [] : partRated(S.blocks) };
  const p = RATED.list.find(p => Math.abs(p.t - t) < 1);
  return p || ok ? { clear: !!p?.clear, why: p?.why || '', ok, ask: !ok && !p.clear } : undefined;
}
/* ---------- segments that are hard to tell apart ----------
   Entrance music is music that nobody sings to: found by the rules, it is not counted as a song (b.se = 2) until the user says it is
   one. The others keep their type and this only says what else they may be. Measured 2026-12-29 on two shows:
   entrance music has no singing at all (0.00 on average), the least sung of 44 songs 0.07 (full mode); in quick mode the loudest
   tenth of the seconds tells them apart (0.00 against 0.02). Real talks have a music score of up to 0.17; mixed with music from
   as loud as the voice down to 18 dB below it, 0.41 and more. */
const HARD = { min: 15, sing: 0.03, singTop: 0.01, speech: 0.3, music: 0.3 };
// what a segment may be instead, or ''. Without a model (basic) the scores are only a guess from the sound's shape
function hardTag(b, c, mode) {
  if (!c?.si || !c.sp || !c.mu || mode.endsWith('basic') || b.e - b.s < HARD.min) return '';
  const sorted = a =>
      Array.from(a.subarray(Math.floor(b.s) + 2, Math.ceil(b.e) - 2))
        .filter(x => !isNaN(x))
        .sort((x, y) => x - y),
    mean = L => L.reduce((x, y) => x + y, 0) / L.length,
    sing = sorted(c.si);
  if (sing.length < 5) return '';
  if (b.type === 'talk') return mean(sorted(c.mu)) > HARD.music ? '有音樂' : '';
  if (b.type !== 'song') return '';
  if (mode.startsWith('F:') ? mean(sing) >= HARD.sing : sing[Math.floor(sing.length * 0.9)] >= HARD.singTop) return '';
  return mean(sorted(c.sp)) > HARD.speech ? '講話？' : 'SE？';
}
const HARDWHY = {
  有音樂: '講話時一直有音樂，可能是有配樂的 MC，或有旁白的過場影片',
  '講話？': '有音樂、有人說話，但沒有人在唱，可能是有配樂的 MC 或過場影片',
  'SE？': '有音樂但沒有人在唱，先當成 SE／過場，不算一首歌'
};
// null once the user has said what it is
function hardNote(b) {
  if (S.busy || b.se === 0 || b.se === 1) return null;
  const tag = b.se ? 'SE？' : hardTag(b, S.cur, S.mode);
  return tag && (b.se || tag !== 'SE？') ? { tag, why: HARDWHY[tag] } : null;
}
// asked for on every redraw: kept until the segment or the curves change
const HARDS = new WeakMap();
function hardOf(b) {
  const key = [b.type, b.s, b.e, b.se, S.busy, S.mode].join('|'),
    old = HARDS.get(b);
  if (old && old.key === key && old.cur === S.cur) return old.note;
  const note = hardNote(b);
  HARDS.set(b, { key, cur: S.cur, note });
  return note;
}
