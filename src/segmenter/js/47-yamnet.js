/* YAMNet (Google, Apache-2.0) as ONNX: log-mel patches computed here exactly as upstream features.py does; model file checked by SHA-256 */
const YAM = {
  url: 'https://huggingface.co/audiojs/yamnet/resolve/32997c946aaca3ebca95148c657838b28fe0d794/yamnet.fp16.onnx',
  sha: '0a1f3b050ebfdfa651e78fb12714c3c1fe750ceebd58529818a1ddddec515688'
};
const ORT_URL = LOCAL
  ? '/node_modules/ort130/dist/ort.webgpu.min.mjs'
  : 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.30.0/dist/ort.webgpu.min.mjs';
let ORTP = null;
/* The release HTML carries ONNX Runtime inline (#ortJs: the webgpu bundle, #ortWasm: its wasm, gzipped), so analysis works offline */
const gunzip = async b =>
  new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer());
async function ortInline() {
  const js = document.getElementById('ortJs');
  if (!js) return import(ORT_URL);
  const u = URL.createObjectURL(new Blob([await embBytes('ortJs')], { type: 'text/javascript' })),
    ort = await import(u); // u stays: with several threads ONNX Runtime starts each of them from it
  ort.env.wasm.wasmBinary = await gunzip(await embBytes('ortWasm'));
  return ort;
}
function ortLib() {
  if (!ORTP)
    ORTP = ortInline().catch(e => {
      ORTP = null;
      throw new Error('無法載入 ONNX Runtime（' + e.message + '）');
    });
  return ORTP;
}
/* The GPU can go away under the page: its driver starts over, or the laptop slept. After that this copy of ONNX Runtime never runs
   anything on the GPU again, and loading a model into it can freeze the page (both measured). So everything made with it is
   forgotten, and the next use starts a fresh copy, which works. */
let gpuLostAt = -1; // when it last happened
const GPUDEVS = new WeakSet(); // devices that are watched
async function watchGPU() {
  const p = ORTP,
    dev = await (await p)?.env.webgpu?.device;
  if (!dev?.lost || GPUDEVS.has(dev)) return;
  GPUDEVS.add(dev);
  const { reason, message } = await dev.lost;
  gpuLostAt = ms0();
  perr(`GPU lost: ${reason} ${message}`);
  if (ORTP !== p) return;
  ORTP = null;
  for (const k in FRONT) delete FRONT[k];
  QWQ = null;
}
// was it lost since then? The browser says so a moment after the run that failed
const gpuGone = async since => (await sleep(200), gpuLostAt > since);
// what the user is told about something that failed on the GPU
const gpuWhy = async (e, since) => ((await gpuGone(since)) ? 'GPU 中斷了（驅動程式重新啟動，或電腦休眠過）' : e.message);
const sha256 = async b =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', b)), x => x.toString(16).padStart(2, '0')).join('');
async function fetchModel(url, label, sha) {
  let cache = null;
  try {
    cache = await caches.open('seg-models');
  } catch (_) {}
  if (cache)
    try {
      const r = await cache.match(url);
      if (r) {
        const b = new Uint8Array(await r.arrayBuffer());
        if (!sha || !crypto.subtle || (await sha256(b)) === sha) return b;
      }
    } catch (_) {}
  const res = await fetch(url);
  if (!res.ok) throw new Error('模型下載失敗（HTTP ' + res.status + '），請確認網路後再試一次');
  const total = +res.headers.get('content-length') || 0,
    rd = res.body.getReader(),
    parts = [];
  let got = 0;
  for (;;) {
    const { done, value } = await rd.read();
    if (done) break;
    parts.push(value);
    got += value.length;
    if (total)
      UI.progress(
        got / total,
        `${label}：下載模型 ${(got / 1e6).toFixed(1)} / ${(total / 1e6).toFixed(1)} MB（之後會快取）`
      );
  }
  const b = new Uint8Array(got);
  let o = 0;
  for (const q of parts) {
    b.set(q, o);
    o += q.length;
  }
  if (sha && crypto.subtle && (await sha256(b)) !== sha) throw new Error('模型檔驗證失敗（下載不完整或內容不符）');
  PERF.dl = PERF.dl || {};
  PERF.dl[label] = +(got / 1e6).toFixed(1);
  if (cache)
    try {
      await cache.put(url, new Response(b));
    } catch (_) {}
  return b;
}
function ymFactory() {
  const W = 400,
    STEP = 160,
    NF = 512,
    B = 64,
    mel = f => 1127 * Math.log(1 + f / 700),
    lo = mel(125),
    hi = mel(7500),
    edge = i => lo + ((hi - lo) * i) / (B + 1),
    fb = [];
  for (let m = 0; m < B; m++) {
    const a = edge(m),
      c = edge(m + 1),
      b = edge(m + 2),
      w = new Float64Array(257);
    for (let k = 1; k < 257; k++) {
      const z = mel((k * SR) / NF);
      w[k] = Math.max(0, Math.min((z - a) / (c - a), (b - z) / (b - c)));
    }
    let k0 = 1;
    while (k0 < 256 && !w[k0]) k0++;
    let k1 = 256;
    while (k1 > k0 && !w[k1]) k1--;
    fb.push({ k0, w: w.slice(k0, k1 + 1) });
  }
  const hw = Float64Array.from({ length: W }, (_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / W)),
    rv = new Uint16Array(NF),
    ct = new Float64Array(NF / 2),
    st = new Float64Array(NF / 2);
  for (let i = 0; i < NF; i++) {
    let j = 0,
      x = i;
    for (let b = 0; b < 9; b++) {
      j = (j << 1) | (x & 1);
      x >>= 1;
    }
    rv[i] = j;
  }
  for (let i = 0; i < NF / 2; i++) {
    ct[i] = Math.cos((2 * Math.PI * i) / NF);
    st[i] = -Math.sin((2 * Math.PI * i) / NF);
  }
  const re = new Float64Array(NF),
    im = new Float64Array(NF),
    mag = new Float64Array(257);
  function patch(x, off, out, o) {
    for (let t = 0; t < 96; t++) {
      const at = off + t * STEP;
      for (let n = 0; n < NF; n++) {
        re[n] = n < W && at + n < x.length ? x[at + n] * hw[n] : 0;
        im[n] = 0;
      }
      for (let i = 0; i < NF; i++) {
        const j = rv[i];
        if (i < j) {
          const q = re[i];
          re[i] = re[j];
          re[j] = q;
        }
      }
      for (let size = 2; size <= NF; size *= 2) {
        const half = size / 2,
          step = NF / size;
        for (let i = 0; i < NF; i += size)
          for (let j = 0; j < half; j++) {
            const k = j * step,
              a = i + j,
              b = a + half,
              tr = re[b] * ct[k] - im[b] * st[k],
              ti = re[b] * st[k] + im[b] * ct[k];
            re[b] = re[a] - tr;
            im[b] = im[a] - ti;
            re[a] += tr;
            im[a] += ti;
          }
      }
      for (let k = 0; k < 257; k++) mag[k] = Math.sqrt(re[k] * re[k] + im[k] * im[k]);
      for (let m = 0; m < B; m++) {
        const { k0, w } = fb[m];
        let s = 0;
        for (let k = 0; k < w.length; k++) s += w[k] * mag[k0 + k];
        out[o + t * B + m] = Math.log(s + 0.001);
      }
    }
  }
  return { patch };
}
const YM = ymFactory();
function ymInline(auds) {
  const per = auds.map(x => Math.max(1, Math.floor((x.length - 15600) / 15360) + 1)),
    tot = per.reduce((a, b) => a + b, 0),
    data = new Float32Array(tot * 6144);
  let p = 0;
  auds.forEach((x, i) => {
    for (let k = 0; k < per[i]; k++) {
      YM.patch(x, k * 15360, data, p * 6144);
      p++;
    }
  });
  return { data, per };
}
let ymW = null,
  ymSeq = 0;
const ymPend = new Map();
function ymWorker() {
  if (ymW !== null) return ymW;
  try {
    const src = `const SR=${SR};const YM=(${ymFactory.toString()})();onmessage=e=>{const{id,auds}=e.data;const per=auds.map(x=>Math.max(1,Math.floor((x.length-15600)/15360)+1)),tot=per.reduce((a,b)=>a+b,0),data=new Float32Array(tot*6144);let p=0;auds.forEach((x,i)=>{for(let k=0;k<per[i];k++){YM.patch(x,k*15360,data,p*6144);p++}});postMessage({id,data,per},[data.buffer])}`;
    ymW = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    ymW.onmessage = e => {
      const q = ymPend.get(e.data.id);
      if (q) {
        ymPend.delete(e.data.id);
        q.res(e.data);
      }
    };
    ymW.onerror = e => {
      console.warn('ym worker', e.message);
      ymW = false;
      for (const [id, q] of ymPend) {
        ymPend.delete(id);
        q.res(ymInline(q.auds));
      }
    };
  } catch (_) {
    ymW = false;
  }
  return ymW;
}
function ymPatches(auds) {
  const w = ymWorker();
  if (!w) return Promise.resolve(ymInline(auds));
  return new Promise(res => {
    const id = ++ymSeq;
    ymPend.set(id, { res, auds });
    w.postMessage({ id, auds });
  });
}
async function ymFront(fs, auds) {
  const ort = await ortLib(),
    per = auds.map(x => Math.max(1, Math.floor((x.length - 15600) / 15360) + 1)),
    pos = [];
  let p = 0;
  auds.forEach((x, i) => {
    pos.push(p);
    p += per[i];
  });
  const data = new Float32Array(p * 6144),
    groups = new Map();
  auds.forEach((x, i) => {
    const L = Math.max(x.length, 15600);
    if (!groups.has(L)) groups.set(L, []);
    groups.get(L).push(i);
  });
  for (const [L, ix] of groups) {
    const inp = new Float32Array(ix.length * L);
    ix.forEach((i, j) => inp.set(auds[i].subarray(0, L), j * L));
    const o = (await fs.run({ wave: new ort.Tensor('float32', inp, [ix.length, L]) })).frames,
      F = o.dims[1],
      d = o.data;
    ix.forEach((i, j) => {
      for (let k = 0; k < per[i]; k++)
        data.set(d.subarray((j * F + k * 96) * 64, (j * F + k * 96 + 96) * 64), (pos[i] + k) * 6144);
    });
  }
  return { data, per };
}
function f32to16(a) {
  const o = new Uint16Array(a.length),
    f = new Float32Array(1),
    u = new Uint32Array(f.buffer);
  for (let i = 0; i < a.length; i++) {
    f[0] = a[i];
    const x = u[0],
      sg = (x >>> 16) & 0x8000;
    let e = ((x >>> 23) & 0xff) - 112,
      m = x & 0x7fffff;
    o[i] = e <= 0 ? sg : e >= 31 ? sg | 0x7c00 : sg | (e << 10) | (m >>> 13);
  }
  return o;
}
function f16to32(h) {
  const o = new Float32Array(h.length);
  for (let i = 0; i < h.length; i++) {
    const x = h[i],
      sg = x & 0x8000 ? -1 : 1,
      e = (x >> 10) & 31,
      m = x & 1023;
    o[i] = e === 0 ? sg * m * 2 ** -24 : e === 31 ? (m ? NaN : sg * Infinity) : sg * (1 + m / 1024) * 2 ** (e - 15);
  }
  return o;
}
async function loadYAM(dev) {
  const t0 = ms0(),
    ort = await ortLib();
  try {
    ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.min(4, navigator.hardwareConcurrency || 1) : 1;
  } catch (_) {}
  const bytes = LOCAL
    ? new Uint8Array(
        await (
          await fetch(
            new URLSearchParams(location.search).has('yamreal') ? '/media/yamnet.fp16.onnx' : '/media/yam_dummy.onnx'
          )
        ).arrayBuffer()
      )
    : document.getElementById('yamModel')
      ? await modelBytes('yamModel')
      : await fetchModel(YAM.url, '聲音分類（YAMNet）', YAM.sha);
  const make = d => ort.InferenceSession.create(bytes, { executionProviders: [d] });
  let sess = await tryDevices(dev, make, 'YAMNet', [
      ['webgpu', 'onnx'],
      ['wasm', 'onnx']
    ]),
    onCpu = PERF.last.dev !== 'webgpu';
  const inN = sess.inputNames[0],
    outN = sess.outputNames.includes('scores') ? 'scores' : sess.outputNames[0],
    G = { sp: [0, 1, 2, 3], si: [24, 25, 29, 31], mu: [132], cr: [61, 62, 64, 58, 65] };
  let f16 = false,
    front = null;
  if (!onCpu || FORCEFRONT)
    try {
      front = await frontSess('yam');
    } catch (e) {
      perr('YAMNet GPU frontend: ' + e.message);
    }
  const tf = t =>
    t.type === 'float16' ? (t.data instanceof Uint16Array ? f16to32(t.data) : Float32Array.from(t.data)) : t.data;
  const runB = async (data, n) => {
    const feed = {
      [inN]: f16 ? new ort.Tensor('float16', f32to16(data), [n, 96, 64]) : new ort.Tensor('float32', data, [n, 96, 64])
    };
    const o = await sess.run(feed);
    return tf(o[outN]);
  };
  return {
    len: 1.935,
    get front() {
      return !!front;
    },
    async run(auds) {
      let fp = null;
      if (front)
        try {
          fp = await ymFront(front, auds);
        } catch (e) {
          perr('YAMNet GPU frontend run: ' + e.message);
          front = null;
        }
      const { data, per } = fp || (await ymPatches(auds)),
        tot = per.reduce((a, b) => a + b, 0);
      const sc = new Float32Array(tot * 521);
      for (let i = 0; i < tot; i += 64) {
        const n = Math.min(64, tot - i),
          d = data.slice(i * 6144, (i + n) * 6144);
        let r;
        try {
          r = await runB(d, n);
        } catch (e) {
          if (!f16 && /expected: \(tensor\(float16\)\)/.test(e.message)) f16 = true;
          else {
            if (onCpu || (await gpuGone(t0))) throw e;
            perr('YAMNet GPU run: ' + e.message);
            onCpu = true;
            sess = await make('wasm');
            UI.notice('YAMNet 在 GPU 上執行失敗，改用 CPU', true);
          }
          r = await runB(d, n);
        }
        sc.set(r.subarray(0, n * 521), i * 521);
      }
      let p = 0;
      return auds.map((_, i) => {
        const v = new Float32Array(521);
        for (let k = 0; k < per[i]; k++) for (let j = 0; j < 521; j++) v[j] += sc[(p + k) * 521 + j] / per[i];
        p += per[i];
        const mx = a => a.reduce((m, j) => Math.max(m, v[j]), 0);
        return { sp: mx(G.sp), si: mx(G.si), mu: mx(G.mu), cr: mx(G.cr), vec: v };
      });
    }
  };
}
