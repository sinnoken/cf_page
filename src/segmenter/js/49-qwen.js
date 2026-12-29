/* Qwen3-ASR (Alibaba Qwen, Apache-2.0) in its two sizes, ONNX layout v2 by jiangzhuo9357 (q4f16, WebGPU with shader-f16).
   Pure pipeline: log-mel → encoder → prompt embeddings → greedy decode → text. No DOM here. */
// a file: name it is stored under, size, SHA-256, where it comes from, its name there and in a folder
const qwSize = (size, H, rev, files) => {
  const name = `Qwen3-ASR-${size}B`,
    repo = `https://huggingface.co/jiangzhuo9357/${name}-ONNX/resolve/${rev}/`,
    pre = size === '0.6' ? '' : size + '/'; // the files of the first size have always been stored under their bare names
  return {
    size,
    name,
    id: name.toLowerCase(),
    repo,
    pre,
    H, // width of the embeddings
    files: files.map(([n, bytes, sha]) => [pre + n, bytes, sha, repo + n, n]),
    total: files.reduce((s, f) => s + f[1], 0)
  };
};
// the 128×201 Slaney mel filterbank (mel_filters.json) is built into the page. Both have 151,936 tokens, and the same word list
const QW = {
  0.6: qwSize('0.6', 1024, '4a01b95fafe2c9e3af77e33c18bbb7de349c62f6', [
    ['encoder.fp16.onnx', 376261247, 'af2a517a3d873a401ec9f64a81711e3d780fc8b085fd36f9366f9ac17a54411b'],
    ['decoder_weights.q4f16.data', 344670208, '898d0c82aad4cae494a4241639c73f9c8e79486fea3b4bac918883397b8f0bcc'],
    ['embed_tokens.int8.bin', 155582464, '9ec07c97a15cb9defb675656edeed0370bc3e7b2c478d1eefe6f948fc6516513'],
    ['vocab.json', 2776833, 'ca10d7e9fb3ed18575dd1e277a2579c16d108e32f27439684afa0e10b1440910'],
    ['embed_scales.f32.bin', 607744, 'acce138a5f06f1233faa4a8a359903b3c303efc0ce37818ad8cf0f9be11fc9b3'],
    ['decoder_step.q4f16.onnx', 350380, '27f4588874d1e50a539aed8de424107a8b934a1a5b13368c3a36b467ffcf2024'],
    ['decoder_init.q4f16.onnx', 348427, '328a14a46d7284bb6dc5242bc9f6029b013a6f2c42579f9e72dadbaa96ba511d'],
    ['prompt_config.json', 2578, '282e0cba43d48f0799c665e2687bea950cbb090bc1def85578d6cdf369c08970']
  ]),
  1.7: qwSize('1.7', 2048, 'fcc238dfdc95cdcccaa9a7e2c7f5abc2f94f44a7', [
    ['encoder.fp16.onnx', 639098881, '05be4287756a0ced2da6b12cc41ebb79614e41c4363120a18deffebfd7658281'],
    ['decoder_weights.q4f16.data', 994869248, 'cba56e70640c232f56aca33fb540d2a931a5c832848c9a53dc8adfc87b4d5186'],
    ['embed_tokens.int8.bin', 311164928, 'aae6843861877411c99999f37dd6767a14cd1384d14e4ec9a94ca473c4cdc8b4'],
    ['vocab.json', 2776833, 'ca10d7e9fb3ed18575dd1e277a2579c16d108e32f27439684afa0e10b1440910'],
    ['embed_scales.f32.bin', 607744, '043e444f62ed1494b0be68b00d06b237a535ac2f6c42ff2d18aea238dddefe3f'],
    ['decoder_step.q4f16.onnx', 350828, '91d7a2196f632cba12d963ed33da10748fa525962115f88443c31573e8c7e6f3'],
    ['decoder_init.q4f16.onnx', 348875, '5dce64943cae837e7725ab5cd6db445c8afcc071a4cf6b3267006d3c157c6e53'],
    ['prompt_config.json', 2578, '95ee1df705db5dde4a06afa75db3a6cf1d1f6a8171edf3b20b44c9281a7728e2']
  ])
};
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
    return s | ((E << 10) + ((m + 0x1000) >> 13)); // +: rounding up may carry into the exponent
  };
})();
// Whisper-compatible log-mel, 128 bins: periodic Hann 400, hop 160, centred with reflect padding, last frame dropped.
// The 400-point DFT is done as 16 interleaved 25-point ones that are then combined, and the filterbank skips its zeros.
let QW_TAB = null;
function qwMelTables(filt) {
  if (QW_TAB?.filt === filt) return QW_TAB;
  const N = 400,
    K = 201,
    win = new Float64Array(N),
    cos = new Float64Array(N),
    sin = new Float64Array(N),
    c25 = new Float64Array(13 * 25),
    s25 = new Float64Array(13 * 25),
    lo = new Uint8Array(128),
    hi = new Uint8Array(128);
  for (let n = 0; n < N; n++) {
    const a = (2 * Math.PI * n) / N;
    win[n] = 0.5 - 0.5 * Math.cos(a);
    cos[n] = Math.cos(a);
    sin[n] = -Math.sin(a);
  }
  for (let k = 0; k < 13; k++)
    for (let n = 0; n < 25; n++) {
      c25[k * 25 + n] = cos[(k * n * 16) % N];
      s25[k * 25 + n] = sin[(k * n * 16) % N];
    }
  for (let m = 0; m < 128; m++) {
    let a = 0,
      b = K;
    while (a < b && !filt[m * K + a]) a++;
    while (b > a && !filt[m * K + b - 1]) b--;
    lo[m] = a;
    hi[m] = b;
  }
  return (QW_TAB = { filt, win, cos, sin, c25, s25, lo, hi });
}
// power spectrum (bins 0–200) of x[o … o+400) under the window, into p
function qwPower(x, o, p, T, re, im) {
  const { win, cos, sin, c25, s25 } = T;
  for (let r = 0; r < 16; r++)
    for (let k = 0; k < 13; k++) {
      let a = 0,
        b = 0;
      for (let n = 0, i = r, j = k * 25; n < 25; n++, i += 16, j++) {
        const v = x[o + i] * win[i];
        a += v * c25[j];
        b += v * s25[j];
      }
      re[r * 25 + k] = a;
      im[r * 25 + k] = b;
      if (k) {
        re[r * 25 + 25 - k] = a; // real input: the other half mirrors
        im[r * 25 + 25 - k] = -b;
      }
    }
  for (let k = 0, q = 0; k <= 200; k++) {
    let a = 0,
      b = 0;
    for (let r = 0, i = q, w = 0; r < 16; r++, i += 25) {
      a += re[i] * cos[w] - im[i] * sin[w];
      b += re[i] * sin[w] + im[i] * cos[w];
      w += k;
      if (w >= 400) w -= 400;
    }
    p[k] = a * a + b * b;
    if (++q === 25) q = 0;
  }
}
function qwMel(pcm, filt) {
  const K = 201,
    hop = 160,
    L = pcm.length,
    T = Math.floor(L / hop),
    pad = 200,
    x = new Float32Array(L + 2 * pad),
    tab = qwMelTables(filt),
    { lo, hi } = tab;
  x.set(pcm, pad);
  for (let i = 1; i <= pad; i++) {
    x[pad - i] = pcm[Math.min(L - 1, i)] || 0;
    x[pad + L - 1 + i] = pcm[Math.max(0, L - 1 - i)] || 0;
  }
  const out = new Float32Array(128 * T),
    p = new Float64Array(K),
    re = new Float64Array(400),
    im = new Float64Array(400);
  let mx = -Infinity;
  for (let t = 0; t < T; t++) {
    qwPower(x, t * hop, p, tab, re, im);
    for (let m = 0; m < 128; m++) {
      let a = 0;
      for (let k = lo[m], r = m * K; k < hi[m]; k++) a += filt[r + k] * p[k];
      const v = Math.log10(Math.max(a, 1e-10));
      out[m * T + t] = v;
      if (v > mx) mx = v;
    }
  }
  for (let i = 0; i < out.length; i++) out[i] = (Math.max(out[i], mx - 8) + 4) / 4;
  return { data: out, T };
}
// index of the largest logit. Half floats compare as integers (sign and magnitude), so 150,000 of them need no conversion
function qwArgmax(lg) {
  let best = 0;
  if (lg.BYTES_PER_ELEMENT !== 2) {
    for (let v = 1, bv = lg[0]; v < lg.length; v++) if (lg[v] > bv) bv = lg[(best = v)];
    return best;
  }
  const u = new Uint16Array(lg.buffer, lg.byteOffset, lg.length); // Float16Array or raw bits, depending on the browser
  let bk = -0x8000;
  for (let v = 0; v < u.length; v++) {
    const h = u[v],
      k = h < 0x8000 ? h : 0x8000 - h;
    if (k > bk && k <= 0x7c00) {
      bk = k; // above 0x7c00: NaN
      best = v;
    }
  }
  return best;
}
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
// the file has ' Current' and ' time' where the model was trained with 'system' and 'user' (Qwen's own chat template)
function qwPrompt(pc) {
  const is = { 9125: 8948, 882: 872 };
  pc.prompt.prefix_ids = pc.prompt.prefix_ids.map(i => is[i] || i);
  return pc;
}
// get(name) → Uint8Array; ort: the onnxruntime-web (or -node) module; ep: execution provider
// mel: Float32Array(128×201), or null to read mel_filters.json through get
async function qwLoad(get, ort, ep = 'webgpu', mel = null, H = 1024) {
  const pc = qwPrompt(qwJSON(await get('prompt_config.json'))),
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
  const L = [];
  try {
    L.push(await ort.InferenceSession.create(await get('encoder.fp16.onnx'), o));
    for (const n of ['decoder_init', 'decoder_step'])
      L.push(await ort.InferenceSession.create(await get(n + '.q4f16.onnx'), { ...o, ...ext, ...kvOut }));
  } catch (e) {
    // too little memory, most likely: leave it free for the smaller size
    for (const s of L) await s.release?.()?.catch?.(() => {});
    throw e;
  }
  const [enc, init, step] = L;
  return { ort, pc, H, filt, scales, emb, inv, enc, init, step, gpu };
}
function qwEmbedRow(Q, id, dst, off) {
  const H = Q.H,
    s = Q.scales[id],
    b = id * H;
  for (let j = 0; j < H; j++) dst[off + j] = f2h(Q.emb[b + j] * s);
}
// tail repetition: the last p tokens repeated r times (a sentence of up to 60 tokens: three times)
function qwRepeats(ids) {
  const n = ids.length;
  for (let p = 1; p <= 60; p++) {
    const r = p === 1 ? 12 : p <= 3 ? 6 : p <= 12 ? 4 : 3;
    if (n < p * r) continue;
    let ok = true;
    for (let k = 1; k < r && ok; k++)
      for (let j = 0; j < p && ok; j++) if (ids[n - 1 - j] !== ids[n - 1 - j - k * p]) ok = false;
    if (ok) return p * (r - 1);
  }
  return 0;
}
// pcm: mono 16 kHz Float32Array (≤ 60 s); lang: 'ja' | 'zh' | 'en' | … | null (auto)
// opt.maxNew overrides the generation limit (a rerun of a piece that hit it)
// A failure inside the model is marked (e.gpu): its sessions may be unusable afterwards
async function qwRun(Q, pcm, lang, sig, opt) {
  const held = {}; // the last result, freed however this ends
  try {
    return await qwRun1(Q, pcm, lang, sig, opt || {}, held);
  } catch (e) {
    if (e?.message === CANCELLED) throw e;
    throw Object.assign(new Error(String(e?.message || e)), { gpu: true });
  } finally {
    for (const k of ['logits', 'present_keys', 'present_values']) qwFree(held.r?.[k]);
  }
}
function qwFree(t) {
  try {
    t?.dispose?.();
  } catch (_) {} // already freed
}
async function qwRun1(Q, pcm, lang, sig, opt, held) {
  const { ort, pc } = Q,
    P = pc.prompt,
    H = Q.H,
    mel = qwMel(pcm, Q.filt);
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
  qwFree(af);
  const pos = new BigInt64Array(S);
  for (let i = 0; i < S; i++) pos[i] = BigInt(i);
  let r = (held.r = await Q.init.run({
    input_embeds: new ort.Tensor('float16', x, [1, S, H]),
    position_ids: new ort.Tensor('int64', pos, [1, S])
  }));
  const out = [],
    maxNew = opt.maxNew || Q.maxNew || 48 + Math.ceil((pcm.length / 16000) * 12),
    e1 = new Uint16Array(H);
  let finish = 'max',
    cut = 0;
  for (let k = 0; k < maxNew; k++) {
    sig?.throwIfAborted();
    const best = qwArgmax(r.logits.data);
    qwFree(r.logits);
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
    r = held.r = await Q.step.run({
      input_embeds: new ort.Tensor('float16', e1, [1, 1, H]),
      position_ids: new ort.Tensor('int64', BigInt64Array.of(BigInt(S + k)), [1, 1]),
      past_keys: pk,
      past_values: pv
    });
    qwFree(pk);
    qwFree(pv);
  }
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
/* cut a stretch at pauses (20 ms frames), skipping near-silent pieces. long: pieces of 30–60 s, cut at the longest pause: the
   model hears more at once, which it is made for, so there are fewer mistakes and a name is written the same way throughout; but
   times estimated from the text get far too rough, so only where FA works them out. Otherwise 6–20 s, at the first pause.
   Known text is cut again the same way for its times (alignText): a change here needs a new kind of cut, not a changed one */
function qwPieces(pcm, long = false, sr = 16000) {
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
    max = long ? 3000 : 1000,
    out = [];
  let a = 0;
  while (a < n) {
    if (n - a <= max) {
      out.push([a, n]);
      break;
    }
    let cutAt = -1;
    if (long)
      for (let i = a + 1500, run = 0, best = 14; i < Math.min(n, a + max); i++) {
        run = sm[i] < thr ? run + 1 : 0;
        if (run > best) ((best = run), (cutAt = i - (run >> 1)));
      }
    else
      for (let i = a + 300, run = 0; i < Math.min(n, a + max); i++) {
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
      for (let i = a + (long ? 1500 : 600); i < Math.min(n, a + max); i++) if (sm[i] < mv) ((mv = sm[i]), (cutAt = i));
    }
    out.push([a, cutAt]);
    a = cutAt;
  }
  return out
    .filter(([s, e]) => {
      let loud = 0,
        up = 0; // about as loud as the rest: over steady loud music, speech hardly stands out
      for (let i = s; i < e; i++) ((loud += sm[i] > thr + 6), (up += sm[i] > Math.max(p50 - 12, -50)));
      return loud >= 25 || up > (e - s) / 2;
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
