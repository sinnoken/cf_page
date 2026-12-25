/* ---------- performance log (local only; user copies it back to Claude) ---------- */
const VER = '2026-12-25c';
// the log survives version updates (the time estimates calibrate on it); PERF_FMT changes only when its shape changes
const PERF_FMT = 1;
const PERF = (() => {
  try {
    const o = JSON.parse(localStorage.getItem('seg:perf') || 'null');
    if (o && o.fmt === PERF_FMT) return ((o.v = VER), o);
  } catch (_) {}
  return { fmt: PERF_FMT, v: VER, runs: [], lyr: [], loads: [], errors: [], env: {} };
})();
let renderPerf = null; // draws the log in the console; 95-app sets it
function perfSave() {
  for (const k of ['runs', 'lyr', 'loads']) if (PERF[k].length > 15) PERF[k] = PERF[k].slice(-15);
  if (PERF.errors.length > 30) PERF.errors = PERF.errors.slice(-30);
  try {
    localStorage.setItem('seg:perf', JSON.stringify(PERF));
  } catch (_) {}
  renderPerf?.();
}
function perr(m) {
  PERF.errors.push(new Date().toLocaleString() + ' ' + String(m).slice(0, 300));
  perfSave();
}
addEventListener('error', e => perr('error: ' + (e.message || e.type)));
addEventListener('unhandledrejection', e => perr('rejection: ' + (e.reason?.message || e.reason)));
(async () => {
  const E = PERF.env;
  E.ua = navigator.userAgent;
  E.cores = navigator.hardwareConcurrency;
  E.memGB = navigator.deviceMemory || null;
  E.isolated = self.crossOriginIsolated;
  E.webgpu = !!navigator.gpu;
  E.page = location.protocol;
  if (navigator.gpu) {
    try {
      const ad = await navigator.gpu.requestAdapter();
      if (ad) {
        const i = ad.info || {};
        E.gpu = { vendor: i.vendor, arch: i.architecture, desc: i.description, f16: ad.features.has('shader-f16') };
      } else E.gpu = 'no adapter';
    } catch (e) {
      E.gpu = 'error ' + e.message;
    }
  }
  perfSave();
})();
const ms0 = () => performance.now();
// a GPU that is listed but hands out no device freezes ONNX Runtime and the page with it (measured): ask it here first
async function gpuGives() {
  try {
    (await (await navigator.gpu.requestAdapter()).requestDevice()).destroy();
    return true;
  } catch (e) {
    perr('GPU: ' + e.message);
    return false;
  }
}
async function tryDevices(dev, fn, what, list) {
  const L = (
    list || [
      ['webgpu', 'fp16'],
      ['webgpu', 'fp32'],
      ['wasm', 'q8']
    ]
  ).filter(([d]) => d !== 'webgpu' || (dev === 'webgpu' && navigator.gpu));
  let err;
  for (const [d, t] of L) {
    const t0 = ms0();
    try {
      if (d === 'webgpu' && !(await gpuGives())) throw new Error('the GPU gives no device');
      const r = await fn(d, t);
      if (d === 'webgpu') watchGPU();
      PERF.loads.push({
        what,
        dev: d,
        dtype: t,
        ok: true,
        sec: +((ms0() - t0) / 1000).toFixed(1),
        at: new Date().toLocaleString()
      });
      PERF.last = { dev: d, dtype: t };
      perfSave();
      if (dev === 'webgpu' && d !== 'webgpu') UI.notice('這台電腦的 GPU 無法使用，改用 CPU（會慢很多）', true);
      return r;
    } catch (e) {
      err = e;
      if (d === 'webgpu') watchGPU(); // was it lost while the model was loading?
      console.warn('model load failed', d, t, e);
      PERF.loads.push({
        what,
        dev: d,
        dtype: t,
        ok: false,
        sec: +((ms0() - t0) / 1000).toFixed(1),
        err: String(e.message || e).slice(0, 200)
      });
      perfSave();
    }
  }
  throw err;
}
