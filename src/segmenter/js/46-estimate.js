/* ---------- environment check and time estimate ----------
   Once per opened file: GPU, the disk the file is on (seek time and sequential speed) and how fast its audio decodes.
   From these and this computer's own past runs, estimate how long each way of analysing would take. */
async function envCheck(src, f) {
  const G = PERF.env.gpu,
    E = {
      gpu:
        navigator.gpu && G && typeof G === 'object'
          ? { ok: true, f16: !!G.f16, name: [G.vendor, G.arch].filter(Boolean).join(' ') || 'WebGPU' }
          : { ok: false },
      codec: src.cfg?.codec || (src.kind === 'mp4' ? '?' : '整檔解碼'),
      sr: src.sr,
      ch: src.cfg?.numberOfChannels,
      MBperSec: +(f.size / 1e6 / src.dur).toFixed(2)
    };
  if (src.kind === 'mp4') {
    const span = Math.max(0, f.size - 4e7),
      off = () => Math.floor((0.05 + 0.9 * Math.random()) * span),
      lat = [];
    for (let k = 0; k < 6; k++) {
      const t = ms0();
      await rb(f, off(), 4096);
      lat.push(ms0() - t);
    }
    E.latMs = +pct(lat, 0.5).toFixed(1);
    const n = Math.min(f.size, 32e6),
      t = ms0();
    await rb(f, off(), n);
    E.seqMBps = Math.round(n / 1e6 / Math.max(0.001, (ms0() - t) / 1000));
    const r0 = src.st.ms,
      t1 = ms0(),
      mid = src.dur / 2,
      len = Math.min(6, src.dur);
    await readPCM(src, Math.max(0, mid - len / 2), Math.max(0, mid - len / 2) + len, async () => {});
    E.decodeX = src.raw ? 1e6 : Math.round(len / Math.max(0.001, (ms0() - t1 - (src.st.ms - r0)) / 1000)); // uncompressed: nothing to decode
    E.disk = E.latMs < 2 && E.seqMBps > 250 ? 'ssd' : E.latMs >= 4 || E.seqMBps < 250 ? 'hdd' : '?';
  } else {
    E.disk = 'mem';
    E.seqMBps = 1e6;
    E.latMs = 0;
    E.decodeX = 1e6;
  }
  return E;
}
const MSW = { gpu: { yam: 3, eat: 12 }, cpu: { yam: 20, eat: 90 } }; // ms per window: first guesses, replaced by this computer's own runs
function msPerWin(m, gpu) {
  for (let i = PERF.runs.length - 1; i >= 0; i--) {
    const r = PERF.runs[i],
      F = r.full;
    if (
      F &&
      F.windows &&
      F.windows[m] > 20 &&
      F.inferSec &&
      r.models &&
      r.models[m] &&
      (r.models[m].dev === 'webgpu') === gpu
    )
      return ((F.inferSec[m] + (F.inferSec[m + 'Spec'] || 0)) * 1000) / F.windows[m];
  }
  // the graphics built into Intel processors took 64 ms (Gen12, 2026-12-28)
  return gpu && m === 'eat' && PERF.env.gpu?.vendor === 'intel' ? 60 : MSW[gpu ? 'gpu' : 'cpu'][m];
}
/* self-calibration: how far the estimates are off on this browser, per mode: actual ÷ what the same recording would be given now, median
   of the last 5, kept within ×0.5–×3. Not ÷ what it was told then: the model's speed has been measured since and would count twice */
function estK(mode) {
  const k = PERF.runs
    .filter(
      r =>
        r.status === 'done' &&
        r.envi &&
        r.cfg?.dev === UI.cfg().dev &&
        r.cache !== 'hit' &&
        !r.recomputeOnly &&
        (mode === 'full' ? r.full : !r.full && r.probes)
    )
    .slice(-5)
    .map(r => r.totalSec / estimate(r.envi, r.file.durMin * 60, r.file.MB, true)[mode])
    .filter(isFinite)
    .sort((a, b) => a - b);
  return k.length ? Math.min(3, Math.max(0.5, k[k.length >> 1])) : 1;
}
// raw: before the correction from past runs (what the log stores)
function estimate(E, dur, MB, raw) {
  const gpu = E.gpu.ok && UI.cfg().dev === 'webgpu',
    read = MB / Math.max(1, E.seqMBps) + dur / Math.max(1, E.decodeX),
    seek = E.latMs / 1000,
    gain = E.disk === 'ssd' ? 3 : 1.3;
  const full = Math.max(read, ((dur / 4) * msPerWin('eat', gpu)) / 1000 + (dur / 4) * 0.006) + 4;
  // quick: about 13 model samples a minute (~2.5 s of audio each) plus a 0.3-s loudness snippet every 3 s and a 6-s look at ~20 dips
  const nP = (dur / 60) * 13,
    nL = dur / LOUD.step,
    quick =
      (nP * ((2.5 * E.MBperSec) / Math.max(1, E.seqMBps) + seek) +
        nL * ((0.3 * E.MBperSec) / Math.max(1, E.seqMBps) + seek) +
        20 * ((6 * E.MBperSec) / Math.max(1, E.seqMBps) + seek)) /
        gain +
      ((nP * msPerWin('yam', gpu)) / 1000) * 2 +
      3;
  return raw ? { full, quick } : { full: full * estK('full'), quick: quick * estK('quick') };
}
