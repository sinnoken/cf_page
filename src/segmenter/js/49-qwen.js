/* Qwen3-ASR-0.6B (Alibaba Qwen, Apache-2.0), ONNX layout v2 by jiangzhuo9357 (q4f16, WebGPU with shader-f16).
   Pure pipeline: log-mel → encoder → prompt embeddings → greedy decode → text. No DOM here (the CLI and tests load it too). */
const QW = {
  repo: 'https://huggingface.co/jiangzhuo9357/Qwen3-ASR-0.6B-ONNX/resolve/4a01b95fafe2c9e3af77e33c18bbb7de349c62f6/', // pinned revision
  files: [
    ['encoder.fp16.onnx', 376261247],
    ['decoder_weights.q4f16.data', 344670208],
    ['embed_tokens.int8.bin', 155582464],
    ['vocab.json', 2776833],
    ['embed_scales.f32.bin', 607744],
    ['decoder_step.q4f16.onnx', 350380],
    ['decoder_init.q4f16.onnx', 348427],
    ['prompt_config.json', 2578]
  ], // the 128×201 Slaney mel filterbank (mel_filters.json) is built into the page

  H: 1024,
  V: 151936
};
QW.total = QW.files.reduce((s, f) => s + f[1], 0);
// half floats as Uint16 bits
const f2h = (() => {
  const f = new Float32Array(1),
    u = new Uint32Array(f.buffer);
  return x => {
    f[0] = x;
    const b = u[0],
      s = (b >>> 16) & 0x8000,
      e = (b >>> 23) & 0xff,
      m = b & 0x7fffff;
    if (e === 0xff) return s | 0x7c00 | (m ? 0x200 : 0);
    const E = e - 127 + 15;
    if (E >= 0x1f) return s | 0x7c00;
    if (E <= 0) {
      if (E < -10) return s;
      const mm = (m | 0x800000) >> (1 - E);
      return s | ((mm + 0x1000) >> 13);
    }
    return s | (E << 10) | ((m + 0x1000) >> 13);
  };
})();
const h2f = h => {
  const s = h & 0x8000 ? -1 : 1,
    e = (h >> 10) & 0x1f,
    m = h & 0x3ff;
  if (e === 0) return s * m * 5.960464477539063e-8;
  if (e === 31) return m ? NaN : s * Infinity;
  return s * (1 + m / 1024) * Math.pow(2, e - 15);
};
// Whisper-compatible log-mel, 128 bins: periodic Hann 400, hop 160, centred with reflect padding, last frame dropped
let QW_TAB = null;
function qwMel(pcm, filt) {
  const N = 400,
    K = 201,
    hop = 160;
  if (!QW_TAB) {
    const c = new Float32Array(K * N),
      s = new Float32Array(K * N),
      w = new Float32Array(N);
    for (let n = 0; n < N; n++) w[n] = 0.5 - 0.5 * Math.cos((2 * Math.PI * n) / N);
    for (let k = 0; k < K; k++)
      for (let n = 0; n < N; n++) {
        const a = (2 * Math.PI * k * n) / N;
        c[k * N + n] = Math.cos(a) * w[n];
        s[k * N + n] = -Math.sin(a) * w[n];
      }
    QW_TAB = { c, s };
  }
  const { c, s } = QW_TAB,
    L = pcm.length,
    T = Math.floor(L / hop),
    pad = N / 2,
    x = new Float32Array(L + 2 * pad);
  x.set(pcm, pad);
  for (let i = 1; i <= pad; i++) {
    x[pad - i] = pcm[Math.min(L - 1, i)] || 0;
    x[pad + L - 1 + i] = pcm[Math.max(0, L - 1 - i)] || 0;
  }
  const out = new Float32Array(128 * T),
    p = new Float32Array(K);
  let mx = -Infinity;
  for (let t = 0; t < T; t++) {
    const o = t * hop;
    for (let k = 0; k < K; k++) {
      let re = 0,
        im = 0;
      const r = k * N;
      for (let n = 0; n < N; n++) {
        const v = x[o + n];
        re += v * c[r + n];
        im += v * s[r + n];
      }
      p[k] = re * re + im * im;
    }
    for (let m = 0; m < 128; m++) {
      let a = 0;
      const r = m * K;
      for (let k = 0; k < K; k++) a += filt[r + k] * p[k];
      const v = Math.log10(Math.max(a, 1e-10));
      out[m * T + t] = v;
      if (v > mx) mx = v;
    }
  }
  for (let i = 0; i < out.length; i++) out[i] = (Math.max(out[i], mx - 8) + 4) / 4;
  return { data: out, T };
}
const qwTokens = T => {
  const cv = t => Math.floor((t + 1) / 2);
  return cv(cv(cv(T % 100))) + 13 * Math.floor(T / 100);
};
// GPT-2 byte-level BPE: token string → bytes
const QW_BYTE = (() => {
  const bs = [];
  for (let i = 33; i <= 126; i++) bs.push(i);
  for (let i = 161; i <= 172; i++) bs.push(i);
  for (let i = 174; i <= 255; i++) bs.push(i);
  const cs = bs.slice();
  let n = 0;
  for (let b = 0; b < 256; b++)
    if (!bs.includes(b)) {
      bs.push(b);
      cs.push(256 + n++);
    }
  const m = new Map();
  bs.forEach((b, i) => m.set(String.fromCharCode(cs[i]), b));
  return m;
})();
function qwDecode(Q, ids) {
  const bytes = [];
  for (const id of ids) {
    if (id >= 151643) continue;
    const t = Q.inv[id];
    if (t == null) continue;
    for (const ch of t) {
      const b = QW_BYTE.get(ch);
      if (b != null) bytes.push(b);
    }
  }
  return new TextDecoder().decode(new Uint8Array(bytes));
}
const qwJSON = b => JSON.parse(new TextDecoder().decode(b));
// get(name) → Uint8Array; ort: the onnxruntime-web (or -node) module; ep: execution provider
// mel: Float32Array(128×201), or null to read mel_filters.json through get
async function qwLoad(get, ort, ep = 'webgpu', mel = null) {
  const pc = qwJSON(await get('prompt_config.json')),
    voc = qwJSON(await get('vocab.json')),
    inv = [];
  for (const [t, i] of Object.entries(voc)) inv[i] = t;
  const filt = mel || Float32Array.from(qwJSON(await get('mel_filters.json')).data.flat()),
    sc = await get('embed_scales.f32.bin'),
    scales = new Float32Array(sc.buffer, sc.byteOffset, sc.byteLength / 4),
    et = await get('embed_tokens.int8.bin'),
    emb = new Int8Array(et.buffer, et.byteOffset, et.byteLength),
    w = await get('decoder_weights.q4f16.data'),
    gpu = ep === 'webgpu',
    kvOut = gpu ? { preferredOutputLocation: { present_keys: 'gpu-buffer', present_values: 'gpu-buffer' } } : {},
    ext = { externalData: [{ path: 'decoder_weights.q4f16.data', data: w }] },
    o = { executionProviders: [ep] };
  const enc = await ort.InferenceSession.create(await get('encoder.fp16.onnx'), o);
  const init = await ort.InferenceSession.create(await get('decoder_init.q4f16.onnx'), { ...o, ...ext, ...kvOut });
  const step = await ort.InferenceSession.create(await get('decoder_step.q4f16.onnx'), { ...o, ...ext, ...kvOut });
  return { ort, pc, filt, scales, emb, inv, enc, init, step, gpu };
}
function qwEmbedRow(Q, id, dst, off) {
  const H = QW.H,
    s = Q.scales[id],
    b = id * H;
  for (let j = 0; j < H; j++) dst[off + j] = f2h(Q.emb[b + j] * s);
}
// tail repetition: the last p tokens repeated r times (p ≤ 12)
function qwRepeats(ids) {
  const n = ids.length;
  for (let p = 1; p <= 12; p++) {
    const r = p === 1 ? 12 : p <= 3 ? 6 : 4;
    if (n < p * r) continue;
    let ok = true;
    for (let k = 1; k < r && ok; k++)
      for (let j = 0; j < p && ok; j++) if (ids[n - 1 - j] !== ids[n - 1 - j - k * p]) ok = false;
    if (ok) return p * (r - 1);
  }
  return 0;
}
// pcm: mono 16 kHz Float32Array (≤ ~30 s); lang: 'ja' | 'zh' | 'en' | … | null (auto)
// opt.maxNew overrides the generation limit (a rerun of a piece that hit it)
async function qwRun(Q, pcm, lang, sig, opt = {}) {
  const { ort, pc } = Q,
    P = pc.prompt,
    H = QW.H,
    mel = qwMel(pcm, Q.filt),
    A = qwTokens(mel.T);
  if (mel.T < 10) return { text: '', finish: 'short', tokens: 0 };
  const ef = await Q.enc.run({ mel: new ort.Tensor('float32', mel.data, [1, 128, mel.T]) }),
    af = ef.audio_features,
    afd = af.data,
    nA = af.dims[1];
  const langIds = (lang && pc.language_prefix_ids[lang]) || [],
    ids = [...P.prefix_ids, ...new Array(nA).fill(P.audio_pad_id), ...P.suffix_ids, ...langIds],
    S = ids.length,
    x = new Uint16Array(S * H);
  for (let i = 0; i < S; i++) {
    const at = i - P.prefix_ids.length;
    if (at >= 0 && at < nA) for (let j = 0; j < H; j++) x[i * H + j] = f2h(afd[at * H + j]);
    else qwEmbedRow(Q, ids[i], x, i * H);
  }
  af.dispose?.();
  const pos = new BigInt64Array(S);
  for (let i = 0; i < S; i++) pos[i] = BigInt(i);
  let r = await Q.init.run({
    input_embeds: new ort.Tensor('float16', x, [1, S, H]),
    position_ids: new ort.Tensor('int64', pos, [1, S])
  });
  const out = [],
    maxNew = opt.maxNew || Q.maxNew || Math.min(P.max_new_tokens * 2, 48 + Math.ceil((pcm.length / 16000) * 12)),
    e1 = new Uint16Array(H);
  let finish = 'max',
    cut = 0;
  for (let k = 0; k < maxNew; k++) {
    sig?.throwIfAborted();
    const lg = r.logits.data;
    let best = 0,
      bv = -Infinity;
    for (let v = 0; v < lg.length; v++) {
      const f = typeof lg[v] === 'number' && !(lg instanceof Uint16Array) ? lg[v] : h2f(lg[v]);
      if (f > bv) {
        bv = f;
        best = v;
      }
    }
    r.logits.dispose?.();
    if (P.eos_ids.includes(best)) {
      finish = 'eos';
      break;
    }
    out.push(best);
    if ((cut = qwRepeats(out))) {
      out.length -= cut;
      finish = 'rep';
      break;
    }
    qwEmbedRow(Q, best, e1, 0);
    const pk = r.present_keys,
      pv = r.present_values;
    r = await Q.step.run({
      input_embeds: new ort.Tensor('float16', e1, [1, 1, H]),
      position_ids: new ort.Tensor('int64', BigInt64Array.of(BigInt(S + k)), [1, 1]),
      past_keys: pk,
      past_values: pv
    });
    pk.dispose?.();
    pv.dispose?.();
  }
  if (finish !== 'eos') r.logits?.dispose?.();
  r.present_keys?.dispose?.();
  r.present_values?.dispose?.();
  let body = out,
    detected = lang;
  if (!langIds.length) {
    const a = out.indexOf(P.asr_text_id);
    if (a >= 0) {
      detected = qwDecode(Q, out.slice(0, a))
        .replace(/^language\s*/, '')
        .trim();
      body = out.slice(a + 1);
    }
  }
  return { text: qwDecode(Q, body).trim(), finish, tokens: out.length, lang: detected, maxNew };
}
/* cut a stretch into 6–20 s pieces at the quietest pauses (20 ms frames), skipping near-silent pieces */
function qwPieces(pcm, sr = 16000) {
  const F = sr / 50,
    n = Math.floor(pcm.length / F),
    db = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let j = i * F; j < (i + 1) * F; j++) s += pcm[j] * pcm[j];
    db[i] = 10 * Math.log10(s / F + 1e-10);
  }
  const sm = db.map((_, i) => {
    let s = 0,
      c = 0;
    for (let j = Math.max(0, i - 2); j <= Math.min(n - 1, i + 2); j++) ((s += db[j]), c++);
    return s / c;
  });
  const srt = Array.from(sm).sort((a, b) => a - b),
    p10 = srt[Math.floor(n * 0.1)] ?? -100,
    p50 = srt[Math.floor(n * 0.5)] ?? -100,
    thr = p10 + 0.35 * (p50 - p10),
    out = [];
  let a = 0;
  while (a < n) {
    if (n - a <= 1000) {
      out.push([a, n]);
      break;
    }
    let cutAt = -1;
    for (let i = a + 300, run = 0; i < Math.min(n, a + 1000); i++) {
      run = sm[i] < thr ? run + 1 : 0;
      if (run >= 15) {
        let j = i;
        while (j + 1 < n && sm[j + 1] < thr && j - i < 50) j++;
        cutAt = Math.round((i - run + 1 + j) / 2);
        break;
      }
    }
    if (cutAt < 0) {
      let mv = Infinity;
      for (let i = a + 600; i < Math.min(n, a + 1000); i++) if (sm[i] < mv) ((mv = sm[i]), (cutAt = i));
    }
    out.push([a, cutAt]);
    a = cutAt;
  }
  return out
    .filter(([s, e]) => {
      let loud = 0;
      for (let i = s; i < e; i++) if (sm[i] > thr + 6) loud++;
      return loud >= 25;
    })
    .map(([s, e]) => [(s * F) / sr, (e * F) / sr]);
}
// language name from the model ('Chinese') → its prompt code ('zh'), or null
function qwCode(Q, name) {
  const n = String(name || '').toLowerCase();
  for (const [k, v] of Object.entries(Q.pc.language_names || {})) if (k === n || v.toLowerCase() === n) return k;
  return null;
}
// the quietest 20 ms point in the middle 30–70 % of a piece, in samples (to split a piece that looped)
function qwMid(pcm, sr = 16000) {
  const F = sr / 50,
    n = Math.floor(pcm.length / F);
  let best = Math.floor(pcm.length / 2),
    bv = Infinity;
  for (let i = Math.floor(n * 0.3); i < Math.ceil(n * 0.7); i++) {
    let e = 0;
    for (let j = (i - 2) * F; j < (i + 3) * F; j++) e += (pcm[j] || 0) ** 2;
    if (e < bv) ((bv = e), (best = i * F));
  }
  return best;
}
