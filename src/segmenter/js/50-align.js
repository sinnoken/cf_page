/* ---------- align: when each character of a transcript is said, with Qwen3-ForcedAligner-0.6B (Alibaba Qwen, Apache-2.0) ----------
   It hears a stretch together with its text and answers all times at once, in steps of 80 ms. The ONNX file (q4) is valoomba's
   conversion; the word list is the one of Qwen3-ASR. Optional: without it the times are estimated from the lengths (toLines).
   No DOM here. */
const FA = {
  // name here, size, SHA-256, where it comes from, its name there
  file: [
    'forced_aligner.q4.onnx',
    1048397349,
    '59b528896d70b34e57838e160d16d5f7cfc02d86c7c6ad46cdc57c25c15497b7',
    'https://huggingface.co/valoomba/Qwen3-ForcedAligner-0.6B-ONNX/resolve/261c9ed100c1b18a4a1fbc488e05625dc9a4ae5c/onnx/model_q4.onnx',
    'model_q4.onnx'
  ],
  TIME: 151705, // <timestamp>: the answer stands at these
  STEP: 0.08,
  V: 5000 // possible answers
};
// what gets a time: each CJK character or kana, each word of other scripts → [text, index in t]
function faUnits(t) {
  return Array.from(t.matchAll(/[\u2e80-\u{3ffff}]|(?:(?![\u2e80-\u{3ffff}])[\p{L}\p{N}\p{M}'])+/gu), m => [
    m[0],
    m.index
  ]).filter(([x]) => /[\p{L}\p{N}]/u.test(x));
}
// text → token ids. In Qwen's word list the ids are in the order the pairs are joined, so no separate list of joins is needed
function faEncode(voc, text) {
  const ids = [];
  for (const m of text
    .normalize('NFC')
    .matchAll(/'(?:s|t|re|ve|m|ll|d)|[^\r\n\p{L}\p{N}]?\p{L}+|\p{N}|[^\p{L}\p{N}]+/giu)) {
    const p = Array.from(new TextEncoder().encode(m[0]), b => QW_CHAR[b]);
    for (;;) {
      let at = -1,
        best = Infinity;
      for (let i = 0; i + 1 < p.length; i++) {
        const r = voc[p[i] + p[i + 1]];
        if (r < best) ((best = r), (at = i));
      }
      if (at < 0) break;
      p.splice(at, 2, p[at] + p[at + 1]);
    }
    for (const x of p) ids.push(voc[x]);
  }
  return ids;
}
const QW_CHAR = []; // byte → its character in the word list
for (const [c, b] of QW_BYTE) QW_CHAR[b] = c;
// times must not run backwards: keep the longest run that does not, and spread the others between their neighbours
function faOrder(v) {
  const n = v.length,
    len = new Array(n).fill(1),
    from = new Array(n).fill(-1);
  let z = 0;
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < i; j++) if (v[j] <= v[i] && len[j] + 1 > len[i]) ((len[i] = len[j] + 1), (from[i] = j));
    if (len[i] > len[z]) z = i;
  }
  const keep = [];
  for (let i = n ? z : -1; i >= 0; i = from[i]) keep.unshift(i);
  const out = v.slice();
  for (let k = 0; k <= keep.length; k++) {
    const a = k ? keep[k - 1] : -1,
      b = k < keep.length ? keep[k] : n;
    for (let i = a + 1; i < b; i++) out[i] = a < 0 ? v[b] : b === n ? v[a] : v[a] + ((v[b] - v[a]) * (i - a)) / (b - a);
  }
  return { t: out, kept: n ? keep.length / n : 0 };
}
async function faLoad(get, ort, ep, mel) {
  const voc = qwJSON(await get('vocab.json')),
    s = await ort.InferenceSession.create(await get(FA.file[0]), { executionProviders: [ep] });
  return { ort, voc, filt: mel, s, ep };
}
// how many places a sound of T frames takes in the text
const faPads = T => {
  const h = x => Math.floor((x - 1) / 2) + 1,
    r = T % 100;
  return (r ? h(h(h(r))) : 0) + Math.floor(T / 100) * 13;
};
// pcm: mono 16 kHz, at most some minutes → { u: [[text, index, start, end] …], kept }: seconds in pcm; kept: share of times in order
async function faRun(A, pcm, text) {
  const { ort } = A,
    U = faUnits(text),
    mel = qwMel(pcm, A.filt),
    T = mel.T;
  if (!U.length || T < 10) return { u: [], kept: 0 };
  const ids = [151669, ...new Array(faPads(T)).fill(151676), 151670];
  for (const [x] of U) ids.push(...faEncode(A.voc, x), FA.TIME, FA.TIME);
  const n = ids.length,
    r = await A.s.run({
      input_ids: new ort.Tensor('int64', BigInt64Array.from(ids, BigInt), [1, n]),
      attention_mask: new ort.Tensor('int64', new BigInt64Array(n).fill(1n), [1, n]),
      input_features: new ort.Tensor('float32', mel.data, [1, 128, T]),
      feature_attention_mask: new ort.Tensor('int32', new Int32Array(T).fill(1), [1, T])
    }),
    lg = r.logits.data,
    v = [];
  for (let i = 0; i < n; i++) if (ids[i] === FA.TIME) v.push(qwArgmax(lg.subarray(i * FA.V, (i + 1) * FA.V)) * FA.STEP);
  qwFree(r.logits);
  const { t, kept } = faOrder(v),
    end = pcm.length / 16000;
  return { u: U.map(([x, i], k) => [x, i, Math.min(t[2 * k], end), Math.min(t[2 * k + 1], end)]), kept };
}
/* the sentences of one piece (texts, joined by line ends) and its times → for each sentence { s, e, w }; one of only marks goes to
   the end of the one before, or is null when there is none.
   a: where the piece starts. w: the times inside the sentence, up to four characters together, for the subtitles (subCharTimes) */
function faLines(texts, u, a) {
  const r = x => Math.round((a + x) * 100) / 100;
  let o = 0,
    k = 0,
    was = null;
  return texts.map(t => {
    const z = o + t.length,
      w = [];
    let end = -1; // index after the last group
    for (; k < u.length && u[k][1] < z; k++) {
      const [x, i, s, e] = u[k],
        g = w.at(-1);
      if (g && i === end && g.t.length + x.length <= 4 && s - g.e <= 0.1) ((g.t += x), (g.e = Math.max(g.e, e)));
      else w.push({ t: x, s, e });
      end = i + x.length;
    }
    o = z + 1;
    if (!w.length) return was && { s: was.e, e: was.e + 0.1 };
    for (const g of w) ((g.s = r(g.s)), (g.e = r(g.e)));
    return (was = { s: w[0].s, e: Math.max(w.at(-1).e, w[0].s + 0.1), w });
  });
}
