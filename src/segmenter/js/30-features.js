/* ---------- features: rms (10 Hz), flatness + chroma (2 Hz) ---------- */
const N = 4096,
  rev = new Uint16Array(N),
  cosT = new Float64Array(N / 2),
  sinT = new Float64Array(N / 2),
  hann = new Float64Array(N);
for (let i = 0; i < N; i++) {
  let j = 0,
    x = i;
  for (let b = 0; b < 12; b++) {
    j = (j << 1) | (x & 1);
    x >>= 1;
  }
  rev[i] = j;
  hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / (N - 1));
}
for (let i = 0; i < N / 2; i++) {
  cosT[i] = Math.cos((2 * Math.PI * i) / N);
  sinT[i] = -Math.sin((2 * Math.PI * i) / N);
}
const RE = new Float64Array(N),
  IM = new Float64Array(N),
  kLo = Math.round((100 * N) / SR),
  kHi = Math.round((5000 * N) / SR),
  CLS = new Int8Array(N / 2).fill(-1);
for (let k = Math.round((80 * N) / SR); k <= kHi; k++) {
  const f = (k * SR) / N;
  CLS[k] = ((Math.round(12 * Math.log2(f / 440) + 69) % 12) + 12) % 12;
}
function fft() {
  for (let i = 0; i < N; i++) {
    const j = rev[i];
    if (i < j) {
      let t = RE[i];
      RE[i] = RE[j];
      RE[j] = t;
      t = IM[i];
      IM[i] = IM[j];
      IM[j] = t;
    }
  }
  for (let size = 2; size <= N; size *= 2) {
    const half = size / 2,
      step = N / size;
    for (let i = 0; i < N; i += size)
      for (let j = 0; j < half; j++) {
        const k = j * step,
          a = i + j,
          b = a + half,
          tr = RE[b] * cosT[k] - IM[b] * sinT[k],
          ti = RE[b] * sinT[k] + IM[b] * cosT[k];
        RE[b] = RE[a] - tr;
        IM[b] = IM[a] - ti;
        RE[a] += tr;
        IM[a] += ti;
      }
  }
}
class Feat {
  constructor() {
    this.b = new Float32Array(0);
    this.rms = [];
    this.flat = [];
    this.chr = [];
  }
  push(x) {
    const b = new Float32Array(this.b.length + x.length);
    b.set(this.b);
    b.set(x, this.b.length);
    let o = 0;
    while (b.length - o >= 8000) {
      this.block(b.subarray(o, o + 8000));
      o += 8000;
    }
    this.b = b.slice(o);
  }
  block(x) {
    for (let r = 0; r < 5; r++) {
      let s = 0;
      for (let k = r * 1600; k < (r + 1) * 1600; k++) s += x[k] * x[k];
      this.rms.push(Math.sqrt(s / 1600));
    }
    for (let k = 0; k < N; k++) {
      RE[k] = x[1952 + k] * hann[k];
      IM[k] = 0;
    }
    fft();
    let lg = 0,
      ar = 0;
    const c = new Float64Array(12);
    for (let k = kLo; k <= kHi; k++) {
      const p = RE[k] * RE[k] + IM[k] * IM[k] + 1e-12;
      lg += Math.log(p);
      ar += p;
      if (CLS[k] >= 0) c[CLS[k]] += Math.sqrt(p);
    }
    const nb = kHi - kLo + 1;
    this.flat.push(ar > 1e-6 * nb ? Math.exp(lg / nb) / (ar / nb) : 1);
    let nn = 0;
    for (const v of c) nn += v * v;
    nn = Math.sqrt(nn) || 1;
    for (let i = 0; i < 12; i++) this.chr.push(ar > 1e-6 * nb ? c[i] / nn : 0);
  }
}
