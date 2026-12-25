/* EfficientAT mn10_as (Schmid et al. 2022, MIT; MobileNetV3 distilled from PaSST, AudioSet mAP .471), exported to ONNX fp16 and embedded in this file.
   Its log-mel frontend is reimplemented here and checked against the PyTorch one (max error 3e-5). */
function eatFactory() {
  const NF = 1024,
    W = 800,
    HOP = 320,
    B = 128,
    SRx = 32000,
    half = NF / 2,
    mel = f => 1127 * Math.log(1 + f / 700),
    ml = mel(0),
    mh = mel(15000),
    dm = (mh - ml) / (B + 1);
  const fb = [];
  for (let b = 0; b < B; b++) {
    const l = ml + b * dm,
      c = l + dm,
      r = c + dm,
      w = new Float32Array(half + 1);
    let a = -1,
      z = -1;
    for (let i = 0; i < half; i++) {
      const m = mel((i * SRx) / NF);
      const v = Math.max(0, Math.min((m - l) / (c - l), (r - m) / (r - c)));
      if (m > l && m < r && v > 0) {
        w[i] = v;
        if (a < 0) a = i;
        z = i;
      }
    }
    fb.push({ w, a, z });
  }
  const win = new Float64Array(NF);
  for (let i = 0; i < W; i++) win[i + (NF - W) / 2] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (W - 1));
  const rev = new Uint16Array(NF);
  for (let i = 0; i < NF; i++) {
    let j = 0,
      x = i;
    for (let b = 0; b < 10; b++) {
      j = (j << 1) | (x & 1);
      x >>= 1;
    }
    rev[i] = j;
  }
  const ct = new Float64Array(half),
    st = new Float64Array(half);
  for (let i = 0; i < half; i++) {
    ct[i] = Math.cos((2 * Math.PI * i) / NF);
    st[i] = -Math.sin((2 * Math.PI * i) / NF);
  }
  const re = new Float64Array(NF),
    im = new Float64Array(NF),
    pw = new Float64Array(half + 1);
  function fft() {
    for (let i = 0; i < NF; i++) {
      const j = rev[i];
      if (i < j) {
        let t = re[i];
        re[i] = re[j];
        re[j] = t;
        t = im[i];
        im[i] = im[j];
        im[j] = t;
      }
    }
    for (let s = 2; s <= NF; s <<= 1) {
      const h = s >> 1,
        k = NF / s;
      for (let i = 0; i < NF; i += s)
        for (let j = 0; j < h; j++) {
          const c = ct[j * k],
            d = st[j * k],
            a = i + j,
            b = a + h,
            xr = re[b] * c - im[b] * d,
            xi = re[b] * d + im[b] * c;
          re[b] = re[a] - xr;
          im[b] = im[a] - xi;
          re[a] += xr;
          im[a] += xi;
        }
    }
  }
  // same as EfficientAT AugmentMelSTFT in eval mode: pre-emphasis, centred STFT (reflect pad), Kaldi mel 0-15 kHz, ln(x+1e-5), (x+4.5)/5
  function spec(x) {
    const n = x.length - 1,
      y = new Float32Array(n);
    for (let i = 0; i < n; i++) y[i] = x[i + 1] - 0.97 * x[i];
    const nF = Math.floor(n / HOP) + 1,
      out = new Float32Array(nF * B),
      at = i => {
        if (i < 0) i = -i;
        if (i >= n) i = 2 * (n - 1) - i;
        return y[Math.max(0, Math.min(n - 1, i))];
      };
    for (let f = 0; f < nF; f++) {
      const c = f * HOP - half;
      for (let i = 0; i < NF; i++) {
        const v = win[i];
        re[i] = v ? at(c + i) * v : 0;
        im[i] = 0;
      }
      fft();
      for (let i = 0; i <= half; i++) pw[i] = re[i] * re[i] + im[i] * im[i];
      for (let b = 0; b < B; b++) {
        const q = fb[b];
        let s = 0;
        for (let i = q.a; i <= q.z; i++) s += q.w[i] * pw[i];
        out[b * nF + f] = (Math.log(s + 1e-5) + 4.5) / 5;
      }
    }
    return { data: out, nF };
  }
  return { spec };
}
const EATG = { sp: [0, 1, 2, 4, 5], si: [27, 28, 32, 33, 34, 36], mu: [137], cr: [67, 66, 69, 63, 70] };
let eaW = null,
  eaSeq = 0,
  EAI = null;
const eaPend = new Map();
function eaInline(x) {
  return (EAI || (EAI = eatFactory())).spec(x);
}
function eaSpec(x) {
  if (eaW === null) {
    try {
      const src = `const EA=(${eatFactory.toString()})();onmessage=e=>{const{id,x}=e.data;const r=EA.spec(x);postMessage({id,data:r.data,nF:r.nF},[r.data.buffer])}`;
      eaW = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
      eaW.onmessage = e => {
        const q = eaPend.get(e.data.id);
        if (q) {
          eaPend.delete(e.data.id);
          q.res(e.data);
        }
      };
      eaW.onerror = e => {
        console.warn('eat worker', e.message);
        eaW = false;
        for (const [id, q] of eaPend) {
          eaPend.delete(id);
          q.res(eaInline(q.x));
        }
      };
    } catch (_) {
      eaW = false;
    }
  }
  if (!eaW) return Promise.resolve(eaInline(x));
  return new Promise(res => {
    const id = ++eaSeq;
    eaPend.set(id, { res, x });
    eaW.postMessage({ id, x });
  });
}
function eaWin(sp, f0) {
  const nF = sp.nF,
    o = new Float32Array(128000);
  for (let b = 0; b < 128; b++) {
    const a = b * nF + f0,
      row = sp.data.subarray(a, Math.min(b * nF + nF, a + 1000));
    o.set(row, b * 1000);
    if (row.length < 1000) o.fill(row.length ? row[row.length - 1] : -1.4, b * 1000 + row.length, b * 1000 + 1000);
  }
  return o;
}
/* GPU frontends: the spectrograms as ONNX graphs (DFT as a convolution, mel as a matrix product), so on a GPU the CPU only decodes.
   Each matches the CPU version above (EfficientAT 5e-5, YAMNet 1.4e-5); the 48 kHz variant also does 48→32 kHz with the same filter as Rs2. */
function embBytes(id, local) {
  if (LOCAL)
    return fetch(local)
      .then(r => r.arrayBuffer())
      .then(b => new Uint8Array(b));
  const el = document.getElementById(id);
  // hosted copy: big blocks are files next to the page (models/*.bin)
  if (el?.dataset.src)
    return fetch(new URL(el.dataset.src, location.href)).then(r => {
      if (!r.ok) throw new Error(`無法下載 ${el.dataset.src}（HTTP ${r.status}），請確認網路後再試一次`);
      return r.arrayBuffer().then(b => new Uint8Array(b));
    });
  const t = el ? el.textContent.replace(/\s+/g, '') : '';
  if (!t) return Promise.reject(new Error('這個版本沒有內建 ' + id));
  const s = atob(t),
    u = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) u[i] = s.charCodeAt(i);
  return Promise.resolve(u);
}
const FRONT = {},
  FORCEFRONT = LOCAL && new URLSearchParams(location.search).has('gpufront');
function frontSess(name) {
  return (
    FRONT[name] ||
    (FRONT[name] = (async () => {
      const ort = await ortLib(),
        b = await embBytes(
          'front_' + name,
          '/models/' + { eat32: 'eat_front32', eat48: 'eat_front48', yam: 'yam_front' }[name] + '.onnx'
        );
      return ort.InferenceSession.create(b, { executionProviders: [FORCEFRONT ? 'wasm' : 'webgpu'] });
    })().catch(e => {
      delete FRONT[name];
      throw e;
    }))
  );
}
/* a classifier's file, kept once it is here: the hosted page fetches it, and without this every analysis fetched it again,
   so a page left open could not load its model any more when the network was gone */
const MODELB = {};
function modelBytes(id, local) {
  return (MODELB[id] ||= embBytes(id, local).catch(e => {
    delete MODELB[id];
    throw e;
  }));
}
function eatBytes() {
  return modelBytes('eatModel', '/models/eat_mn10.fp16.onnx');
}
async function loadEAT(dev) {
  const t0 = ms0(),
    ort = await ortLib();
  try {
    ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
  } catch (_) {}
  const bytes = await eatBytes(),
    G = EATG;
  let sess = await tryDevices(
      dev,
      d => ort.InferenceSession.create(bytes, { executionProviders: [d] }),
      'EfficientAT',
      [
        ['webgpu', 'onnx'],
        ['wasm', 'onnx']
      ]
    ),
    onCpu = PERF.last && PERF.last.dev !== 'webgpu';
  let front = null;
  const raw = S.src && S.src.sr === 48000;
  if (!onCpu || FORCEFRONT)
    try {
      front = await frontSess(raw ? 'eat48' : 'eat32');
    } catch (e) {
      perr('EfficientAT GPU frontend: ' + e.message);
    }
  const rate = front && raw ? 48000 : 32000,
    ortT = ort.Tensor;
  const f32 = d => (d instanceof Float32Array ? d : Float32Array.from(d)),
    spec = async x => {
      if (front)
        try {
          const R = await front.run({ wave: new ortT('float32', x, [1, x.length]) }),
            o = R.spec_out,
            q = { data: f32(o.data), nF: o.dims[2] };
          return q;
        } catch (e) {
          perr('EfficientAT GPU frontend run: ' + e.message);
          if (rate !== 32000) throw e;
          front = null;
        }
      return eaSpec(x);
    };
  const runW = async (wins, sig) => {
    const out = [];
    for (let i = 0; i < wins.length; i += 8) {
      sig?.throwIfAborted();
      const n = Math.min(8, wins.length - i),
        d = new Float32Array(n * 128000);
      for (let k = 0; k < n; k++) d.set(wins[i + k], k * 128000);
      const feed = { mel: new ort.Tensor('float32', d, [n, 1, 128, 1000]) };
      let r;
      try {
        r = await sess.run(feed);
      } catch (e) {
        if (onCpu || (await gpuGone(t0))) throw e;
        perr('EfficientAT GPU run: ' + e.message);
        onCpu = true;
        sess = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] });
        UI.notice('EfficientAT 在 GPU 上執行失敗，改用 CPU', true);
        r = await sess.run(feed);
      }
      const p = r.prob.data;
      for (let k = 0; k < n; k++) {
        const v = Float32Array.from(p.subarray(k * 527, (k + 1) * 527)),
          mx = a => a.reduce((m, j) => Math.max(m, v[j]), 0);
        out.push({
          sp: mx(G.sp),
          si: mx(G.si),
          mu: mx(G.mu),
          cr: mx(G.cr),
          vec: v
        });
      }
    }
    return out;
  };
  // full mode computes the spectrogram of each stretch at sr2 (spec), then hands 10-s windows of it to runW
  return { len: 10, sr2: rate, front: !!front, runW, spec };
}
