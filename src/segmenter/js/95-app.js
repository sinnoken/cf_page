/* ---------- file open / tabs / keys ---------- */
/* environment check, once per opened file: GPU, the disk the file is on (seek time and sequential speed) and how fast its audio decodes.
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
    E.decodeX = Math.round(len / Math.max(0.001, (ms0() - t1 - (src.st.ms - r0)) / 1000));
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
  return MSW[gpu ? 'gpu' : 'cpu'][m];
}
/* self-calibration: how far the last estimates on this browser were off, per mode (actual ÷ estimated, median of the last 5, kept within ×0.5–×3) */
function estK(mode) {
  const k = PERF.runs
    .filter(
      r =>
        r.status === 'done' &&
        r.est &&
        r.cache !== 'hit' &&
        !r.recomputeOnly &&
        (mode === 'full' ? r.full : !r.full && r.probes)
    )
    .slice(-5)
    .map(r => r.totalSec / r.est[mode])
    .filter(isFinite)
    .sort((a, b) => a - b);
  return k.length ? Math.min(3, Math.max(0.5, k[k.length >> 1])) : 1;
}
function estimate(E, dur, MB, raw) {
  const gpu = E.gpu.ok && $('#cDev').value === 'webgpu',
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
function fmtD(x) {
  return x < 60 ? Math.round(x) + ' 秒' : (x / 60).toFixed(x < 600 ? 1 : 0) + ' 分鐘';
}
function renderEnv() {
  const E = S.envi,
    el = $('#envBox');
  if (!E) {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  const est = estimate(E, S.src.dur, S.file.size / 1e6);
  const dk = { ssd: '像是 SSD', hdd: '像是傳統硬碟', mem: '已整檔解碼到記憶體', '?': '無法判斷' }[E.disk];
  el.innerHTML = `<b>環境</b>　GPU：${E.gpu.ok ? esc(E.gpu.name) + (E.gpu.f16 ? '（支援 fp16）' : '（不支援 fp16）') : '無法使用（會用 CPU）'}　
    儲存：${dk}${E.disk !== 'mem' ? `（隨機讀取 ${E.latMs} ms、連續 ${E.seqMBps} MB/s）` : ''}　音訊：${esc(E.codec)} ${E.sr || ''} Hz${E.decodeX < 1e5 ? `，解碼 ${E.decodeX}× 即時` : ''}<br>
    <b>這支影片預估</b>　快速約 ${fmtD(est.quick)}　完整約 ${fmtD(est.full)}${PERF.runs.some(r => r.full) ? '' : '（模型速度先用估計值）'}`;
  $('#modeNote').textContent =
    `快速約 ${fmtD(est.quick)}、完整約 ${fmtD(est.full)}；分析過的影片再開都只要重算，不到 1 秒。`;
  // audio chopped into tiny pieces between big video chunks: any reading drags the video along, so extracting the audio once pays off
  const L = S.src.layout,
    frag = L && L.audioRunSec < 0.25 && L.gapKB >= 32 && S.file.size > 2e8;
  if (frag && !S.fragTold) {
    S.fragTold = 1;
    toast('這支影片的聲音切得很碎，建議先抽出聲音再分析（設定裡有指令）');
  }
  $('#fragTip').hidden = !frag;
  if (frag) {
    const nm = S.file.name,
      out = nm.replace(/\.[^.]+$/, '') + '_音訊.m4a',
      cmd = `ffmpeg -i "${nm}" -vn -c:a copy "${out}"`;
    $('#fragCmd').textContent = cmd;
    $('#fragWhy').textContent =
      `這支影片的聲音每 ${L.audioRunSec} 秒就夾著約 ${L.gapKB} KB 的畫面，兩種模式都得讀進大半個檔（${(S.file.size / 1e9).toFixed(1)} GB）。先抽出聲音（約 ${fmtD(S.file.size / 1e6 / Math.max(1, S.envi.seqMBps) + 3)}，只做一次），之後開那個檔分析只要幾十秒：`;
  }
}
$('#fragCopy').addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText($('#fragCmd').textContent);
    toast('已複製指令');
  } catch (_) {
    toast($('#fragCmd').textContent, true);
  }
});
// a file already analysed in full is reopened from that result (instant and the most accurate); otherwise the chosen mode runs
async function startAuto() {
  try {
    if ($('#cMode').value !== 'full' && S.key) {
      const c = await idb.get(S.key + '|F:eat');
      if (c && c.FM) {
        $('#cMode').value = 'full';
        applyMode();
        toast('這支影片做過完整分析，直接用那份結果重算');
      }
    }
  } catch (e) {
    perr('startAuto cache check: ' + e.message);
  }
  renderEnv();
  return runAnalysis();
}
async function openFile(f) {
  if (S.busy) return toast('分析進行中，請先取消');
  S.fragTold = 0;
  S.file = f;
  S.key = f.name + '|' + f.size;
  $('#fname').textContent = f.name;
  $('#empty').hidden = true;
  $('#work').hidden = false;
  document.body.classList.add('app');
  $('#cfgBtns').hidden = false;
  if (vid.src) URL.revokeObjectURL(vid.src);
  vid.src = URL.createObjectURL(f);
  setProg(0, '讀取檔案結構…');
  let src;
  try {
    src = await openMP4(f);
    if (!src) {
      setProg(0.02, '解碼音訊中（非 MP4 格式會比較慢）…');
      src = await openDecoded(f);
    }
  } catch (e) {
    hideProg();
    toast(e.message, true);
    return;
  }
  S.envi = null;
  try {
    setProg(0.5, '檢測環境（GPU、硬碟、音訊解碼）…');
    S.envi = await envCheck(src, f);
    PERF.env.lastFile = S.envi;
    perfSave();
  } catch (e) {
    perr('env check: ' + e.message);
  }
  hideProg();
  S.src = src;
  S.dur = src.dur;
  S.env = new Float32Array(Math.ceil(src.dur * 10)).fill(NaN);
  if (src.fps) S.fps = snapFps(src.fps);
  S.vw = src.w || 1920;
  S.vh = src.h || 1080;
  $('#xFps').value = String(S.fps);
  S.view = { t0: 0, span: Math.min(S.dur, 900) };
  const same = S.projFile && S.projFile.size === f.size && S.blocks.length;
  if (same) {
    S.projFile = null;
    save();
    renderAll();
    toast('已對應到載入的專案檔');
    return;
  }
  S.blocks = [];
  S.parts = [];
  S.pn = {};
  S.cur = null;
  S.P = null;
  S.FM = null;
  S.sel = -1;
  S.mode = '';
  showMode();
  renderAll();
  const sv = loadSaved(S.key);
  if (sv && sv.blocks && sv.blocks.length) {
    $('#resumeTxt').textContent = `找到這支影片上次的分析結果（${new Date(sv.saved).toLocaleString()}）。`;
    $('#resume').hidden = false;
    $('#bResume').onclick = () => {
      $('#resume').hidden = true;
      applyProject(sv);
      renderAll();
    };
    $('#bFresh').onclick = () => startAuto();
    renderEnv();
  } else startAuto();
}
$('#pick').addEventListener('change', e => {
  const f = e.target.files[0];
  if (f) openFile(f);
  e.target.value = '';
});
$('#pickProj').addEventListener('change', async e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (!f) return;
  try {
    const p = JSON.parse(await f.text());
    if (!p.blocks) throw new Error('不是演出分段器的專案檔');
    applyProject(p);
    if (S.file && p.file && p.file.size === S.file.size) {
      S.projFile = null;
      save();
    }
    $('#empty').hidden = true;
    $('#work').hidden = false;
    document.body.classList.add('app');
    $('#cfgBtns').hidden = false;
    if (!S.file)
      $('#fname').textContent = (p.file?.name || '專案') + '（尚未開啟影片，開啟同一支影片即可預覽與辨識歌詞）';
    renderAll();
    toast('已載入專案檔');
  } catch (err) {
    toast('無法載入：' + err.message, true);
  }
});
const drop = $('#drop');
['dragenter', 'dragover'].forEach(t =>
  document.addEventListener(t, e => {
    e.preventDefault();
    drop.classList.add('on');
  })
);
['dragleave', 'drop'].forEach(t =>
  document.addEventListener(t, e => {
    e.preventDefault();
    drop.classList.remove('on');
  })
);
document.addEventListener('drop', e => {
  const f = e.dataTransfer?.files?.[0];
  if (f) openFile(f);
});
/* control console: settings, tuning and the performance log in one floating window (dragged by its title row, resized from the corner, remembered) */
const CON = $('#console');
function conGeo() {
  try {
    const g = JSON.parse(localStorage.getItem('seg:con') || 'null');
    if (g) {
      CON.style.left = Math.min(Math.max(0, g.x), innerWidth - 200) + 'px';
      CON.style.top = Math.min(Math.max(0, g.y), innerHeight - 80) + 'px';
      CON.style.right = 'auto';
      CON.style.width = g.w + 'px';
      CON.style.height = g.h + 'px';
    }
  } catch (_) {}
}
function conFit() {
  const r = CON.getBoundingClientRect();
  if (r.bottom > innerHeight - 8) CON.style.height = Math.max(240, innerHeight - 8 - r.top) + 'px';
  if (r.right > innerWidth - 8 && CON.style.left) CON.style.left = Math.max(0, innerWidth - 8 - r.width) + 'px';
}
function conSave() {
  const r = CON.getBoundingClientRect();
  try {
    localStorage.setItem('seg:con', JSON.stringify({ x: r.left, y: r.top, w: r.width, h: r.height }));
  } catch (_) {}
}
function conTab(k) {
  $$('#console .ctabs button').forEach(x => x.setAttribute('aria-selected', x.dataset.ctab === k));
  $$('[data-cpane]').forEach(p => (p.hidden = p.dataset.cpane !== k));
  $$('.acts .icon').forEach(x => x.setAttribute('aria-pressed', !CON.hidden && x.dataset.con === k));
  if (k === 'tune') {
    loadGT();
    renderPrm();
    ensureP().then(() => {
      renderPrm();
      if (S.gt && S.blocks.length) showScore();
    });
  }
  if (k === 'perf') renderPerf();
  if (k === 'cfg') {
    renderPrm();
    if (S.envi) renderEnv();
  }
}
function conOpen(k) {
  const was = CON.hidden;
  if (!was && $(`#console .ctabs [data-ctab=${k}]`).getAttribute('aria-selected') === 'true') {
    CON.hidden = true;
    conTab(k);
    return;
  }
  if (was) {
    conOpen.from = document.activeElement;
    CON.hidden = false;
    conGeo();
    conFit();
  }
  conTab(k);
  $(`#console .ctabs [data-ctab=${k}]`).focus();
  $$('.acts .icon').forEach(b => b.setAttribute('aria-expanded', !CON.hidden));
}
// one icon: opens the console on the tab used last, or closes it
$('.acts .icon').onclick = () =>
  CON.hidden
    ? conOpen([...$$('#console .ctabs button')].find(x => x.getAttribute('aria-selected') === 'true').dataset.ctab)
    : $('#conClose').click();
$$('#console .ctabs button').forEach(b => (b.onclick = () => conTab(b.dataset.ctab)));
$('#conClose').onclick = () => {
  CON.hidden = true;
  $$('.acts .icon').forEach(b => b.setAttribute('aria-expanded', 'false'));
  if (conOpen.from && conOpen.from.focus) conOpen.from.focus();
  conTab([...$$('#console .ctabs button')].find(x => x.getAttribute('aria-selected') === 'true').dataset.ctab);
};
CON.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    e.stopPropagation();
    $('#conClose').click();
  }
});
{
  let d = null;
  $('#console .fhead').addEventListener('pointerdown', e => {
    if (e.target.closest('button')) return;
    const r = CON.getBoundingClientRect();
    d = { dx: e.clientX - r.left, dy: e.clientY - r.top };
    CON.style.right = 'auto';
    e.currentTarget.setPointerCapture(e.pointerId);
  });
  $('#console .fhead').addEventListener('pointermove', e => {
    if (!d) return;
    CON.style.left = clamp(e.clientX - d.dx, 0, innerWidth - 120) + 'px';
    CON.style.top = clamp(e.clientY - d.dy, 0, innerHeight - 40) + 'px';
  });
  $('#console .fhead').addEventListener('pointerup', () => {
    if (d) {
      d = null;
      conFit();
      conSave();
    }
  });
  addEventListener('resize', () => {
    if (!CON.hidden) conFit();
  });
  new ResizeObserver(() => {
    if (!CON.hidden) conSave();
  }).observe(CON);
}
$$('.tabs button').forEach(
  b =>
    (b.onclick = () => {
      $$('.tabs button').forEach(x => x.setAttribute('aria-selected', x === b));
      $$('[data-pane]').forEach(p => (p.hidden = p.dataset.pane !== b.dataset.tab));
    })
);
$('#bCancel').onclick = () => {
  S.abort = true;
};
$('#bReseg').onclick = () => {
  if (S.busy) return toast('分析完成後才能重切');
  if (!S.cur) return toast('需要先分析過影片');
  if (S.blocks.some(b => b.name) && !S.confirmReseg) {
    S.confirmReseg = true;
    return toast('重新切歌會清掉已填的歌名，再按一次確定', true);
  }
  S.confirmReseg = false;
  resegment();
  toast('已用新設定重新切歌');
};
$('#bParts').onclick = () => {
  if (!S.blocks.length) return;
  commit(() => {
    S.partsManual = false;
    S.parts = planParts(S.blocks, cfg());
  });
  toast('已重排分段點');
};
$('#bRerun').onclick = () => {
  if (!S.src) return toast('請先開啟影片');
  runAnalysis();
};
/* keyboard: typing fields, the console and keyboard-focused controls keep their own keys; single-letter shortcuts can be switched off (speech input) */
let keysOn = true;
try {
  keysOn = localStorage.getItem('seg:keys') !== '0';
} catch (_) {}
$('#cKeys').checked = keysOn;
$('#cKeys').addEventListener('change', e => {
  keysOn = e.target.checked;
  try {
    localStorage.setItem('seg:keys', keysOn ? '1' : '0');
  } catch (_) {}
});
// a button clicked with the mouse gives focus back, so Space/Enter/arrows keep driving the editor
document.addEventListener('click', e => {
  const b = e.target.closest('button,[role=tab]');
  if (b && e.detail > 0 && !b.closest('#console')) b.blur();
});
document.addEventListener('keydown', e => {
  if (e.target.closest('input,textarea,select,#console')) return;
  const k = e.key;
  if (
    e.target.closest('button,summary,a,[role=tab],video') &&
    [' ', 'Enter', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(k)
  )
    return;
  if (!keysOn && k.length === 1 && /[a-z0-9\[\]]/i.test(k) && !e.ctrlKey && !e.metaKey) return;
  if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'z') {
    e.preventDefault();
    e.shiftKey ? redo() : undo();
    return;
  }
  if ((e.ctrlKey || e.metaKey) && k.toLowerCase() === 'y') {
    e.preventDefault();
    redo();
    return;
  }
  if (!S.blocks.length) return;
  if (k === ' ') {
    e.preventDefault();
    vid.paused ? vid.play().catch(() => {}) : vid.pause();
  } else if ((k === 'ArrowLeft' || k === 'ArrowRight') && S.edge > 0 && S.edge < S.blocks.length) {
    e.preventDefault();
    nudgeEdge(S.edge, (k === 'ArrowLeft' ? -1 : 1) * (e.altKey ? 0.1 : e.shiftKey ? 2 : 0.5));
  } else if (k === 'ArrowLeft' || k === 'ArrowRight') {
    e.preventDefault();
    seek(vid.currentTime + (k === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 30 : 5));
  } else if (k === 'Escape') {
    S.edge = -1;
    renderAll();
  } else if (k === 'n' || k === 'N') gotoUnc(e.shiftKey ? -1 : 1);
  else if ((k === 'p' || k === 'P') && S.edge > 0) hearEdge(S.edge);
  else if (k === 'Enter' && !e.target.closest('button,a')) {
    e.preventDefault();
    okNext();
  } else if (k === 'ArrowUp' || k === 'ArrowDown') {
    e.preventDefault();
    stepEdge(k === 'ArrowUp' ? -1 : 1);
  } else if (k >= '1' && k <= '4' && !e.ctrlKey && !e.metaKey && !e.altKey) {
    const i = S.edge > 0 ? S.edge : S.sel;
    if (i >= 0) setType(i, Object.keys(TYPES)[+k - 1]);
  } else if (k === 'f' || k === 'F') followNext();
  else if (k === 'b' || k === 'B') {
    const i = S.edge > 0 ? S.edge : S.sel;
    if (i > 0) togglePart(i);
  } else if (k === 'q' || k === 'Q') mergeBack();
  else if (k === 'e' || k === 'E') mergeFwd();
  else if ((k === 'i' || k === 'I') && S.edge > 0) setEdge(S.edge, vid.currentTime);
  else if ((k === 'i' || k === 'I') && S.sel > 0) setEdge(S.sel, vid.currentTime);
  else if ((k === 'o' || k === 'O') && S.sel >= 0 && S.sel < S.blocks.length - 1) setEdge(S.sel + 1, vid.currentTime);
  else if (k === 's' || k === 'S') splitHere();
  else if ((k === 'Delete' || k === 'Backspace') && (S.edge > 0 || S.sel > 0)) mergeBack();
  else if (k === '[' || k === ']') {
    S.edge = -1;
    select(clamp(S.sel + (k === '[' ? -1 : 1), 0, S.blocks.length - 1), true);
  }
});
function perfText() {
  const E = PERF.env,
    o = [
      '# 演出分段器 效能報告 ' + VER,
      '## 環境',
      JSON.stringify(E),
      '## 模型下載（MB） ' + JSON.stringify(PERF.dl || {}),
      '## 模型載入'
    ];
  for (const x of PERF.loads) o.push(JSON.stringify(x));
  o.push('## 分析');
  for (const x of PERF.runs) o.push(JSON.stringify(x));
  o.push('## 歌詞辨識');
  for (const x of PERF.lyr) o.push(JSON.stringify(x));
  if (PERF.selftest) o.push('## 自我檢查', JSON.stringify(PERF.selftest));
  o.push('## 錯誤');
  for (const x of PERF.errors) o.push(x);
  return o.join('\n');
}
window.renderPerf = () => {
  const r = PERF.runs[PERF.runs.length - 1],
    E = PERF.env,
    g = E.gpu && typeof E.gpu === 'object' ? [E.gpu.vendor, E.gpu.arch].filter(Boolean).join(' ') : E.gpu || '無';
  $('#perfSum').innerHTML =
    `<div class="kv"><span class="mute sm">GPU</span><span>${esc(g || '未知')}${E.gpu?.f16 ? '（支援 fp16）' : ''}</span><span class="mute sm">CPU 核心</span><span>${E.cores ?? '?'}</span>
  <span class="mute sm">上次分析</span><span>${r ? esc(`${r.status === 'done' ? '完成' : r.status}｜${r.mode && r.mode.startsWith('F:') ? '完整' : MN[r.mode] || '簡易'}｜${r.model ? r.model.dev : ''}${r.probes ? '｜抽樣 ' + r.probes + ' 處（全長的 ' + r.coveragePct + '%）' : ''}｜${r.file.durMin} 分鐘影片用了 ${(r.totalSec / 60).toFixed(1)} 分鐘｜約 ${r.speedX} 倍速`) : '尚無紀錄'}</span>
  ${
    r && r.io
      ? `<span class="mute sm">儲存裝置</span><span>${esc(r.io.guess)}｜同時讀取 ${r.io.parallel} 個｜測速（每秒處理幾個點）${esc(
          Object.entries(r.io.probesPerSec || {})
            .map(([k, v]) => k + ' 個同時→' + v)
            .join('、')
        )}</span>`
      : ''
  }
  ${r && r.msPerProbe ? `<span class="mute sm">每個抽樣點</span><span>${r.msPerProbe} ms（讀取解碼 ${r.decodeSec} 秒、AI ${r.inferSec} 秒）</span>` : ''}</div>`;
  $('#perfOut').value = perfText();
};
$('#perfCopy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(perfText());
    toast('已複製，貼回對話給 Claude 即可');
  } catch (e) {
    $('#perfOut').select();
    toast('請按 Ctrl+C 複製');
  }
};
$('#perfDl').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([perfText()], { type: 'text/plain;charset=utf-8' }));
  a.download = '演出分段器_效能報告.txt';
  document.body.appendChild(a);
  a.click();
  a.remove();
};
$('#perfClr').onclick = () => {
  PERF.runs = [];
  PERF.lyr = [];
  PERF.loads = [];
  PERF.errors = [];
  PERF.dl = {};
  perfSave();
  toast('已清除效能紀錄');
};
renderPerf();
const TMAP = {
  歌: 'song',
  歌曲: 'song',
  song: 'song',
  s: 'song',
  講話: 'talk',
  串場: 'talk',
  mc: 'talk',
  talk: 'talk',
  t: 'talk',
  掌聲: 'crowd',
  觀眾: 'crowd',
  歡呼: 'crowd',
  crowd: 'crowd',
  c: 'crowd',
  安靜: 'quiet',
  quiet: 'quiet',
  q: 'quiet'
};
function parseGT(text) {
  const out = [];
  for (let line of text.split(/\r?\n/)) {
    line = line
      .replace(/^﻿/, '')
      .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
      .trim();
    if (!line) continue;
    let t,
      ty,
      name = '';
    if (line.includes(',') && !/^\d+(?::\d+){0,2}(?:\.\d+)?\s/.test(line)) {
      const f = [...line.matchAll(/"((?:[^"]|"")*)"|([^,]+)|(?<=,)(?=,|$)/g)].map(m =>
        (m[1] ?? m[2] ?? '').replace(/""/g, '"').trim()
      );
      ty = TMAP[f[0]] || TMAP[(f[0] || '').toLowerCase()];
      t = parseT(f[3] || '');
      name = f[2] || '';
    } else {
      const m = line.match(/^(\d+(?::\d+){0,2}(?:\.\d+)?)\s+(\S+)(?:\s+(.*))?$/);
      if (!m) continue;
      t = parseT(m[1]);
      ty = TMAP[m[2]] || TMAP[m[2].toLowerCase()];
      name = m[3] || '';
      // an English type word with more text after it may be the start of a title ("Talk to me", "Song for you"):
      // it is a label only in lower case, and "song …" keeps every word (the type is song either way); MC is always a label
      if (name && /^[a-z]+$/i.test(m[2]) && !/^mc$/i.test(m[2]) && (ty === 'song' || m[2] !== m[2].toLowerCase())) ty = null;
      // a YouTube-style set list ("00:04:12 song title / artist"): every line is a song start; intros/SE are not songs
      if (!ty) {
        name = (m[2] + ' ' + (m[3] || '')).trim();
        ty = 'song';
      }
    }
    if (isNaN(t) || !ty) continue;
    const opt = ty === 'song' && /\b(intro|overture|opening|se)\b|^(intro|se)$/i.test(name);
    out.push(opt ? { s: t, type: ty, name, opt } : { s: t, type: ty, name });
  }
  out.sort((a, b) => a.s - b.s);
  const o = [];
  for (const b of out) {
    const p = o[o.length - 1];
    if (p && p.type === b.type && b.type !== 'song') continue;
    o.push(b);
  }
  o.forEach((b, i) => (b.e = i < o.length - 1 ? o[i + 1].s : S.dur));
  return o;
}
/* pair true cuts G with predicted cuts P (closest pairs first, each used once, at most tol seconds apart) */
function matchCuts(G, P, tol) {
  const pr = [];
  G.forEach((g, i) =>
    P.forEach((p, j) => {
      const d = Math.abs(p.t - g.t);
      if (d <= tol) pr.push([d, i, j]);
    })
  );
  pr.sort((a, b) => a[0] - b[0]);
  const ug = new Set(),
    up = new Set(),
    hits = [];
  for (const [d, i, j] of pr) {
    if (ug.has(i) || up.has(j)) continue;
    ug.add(i);
    up.add(j);
    hits.push(d);
  }
  return { hits, miss: G.filter((_, i) => !ug.has(i)), extra: P.filter((_, j) => !up.has(j)) };
}
// F2 of a matchCuts result: a missed change costs four times an extra one
function cutF2(m, G, P) {
  return 4 * G.length + P.length ? (5 * m.hits.length) / (4 * G.length + P.length) : 1;
}
// set-list lines like SE / INTRO are optional: a cut there is neither required nor counted as extra
function score(pred, gt) {
  const songOnly = gt.every(b => b.type === 'song');
  if (songOnly) return scoreStarts(pred, gt);
  gt = gt.filter(b => !b.opt);
  const bd = B => B.slice(1).map((b, i) => ({ t: b.s, from: B[i].type, to: b.type })),
    P = bd(pred),
    G = bd(gt);
  const m2 = matchCuts(G, P, 2),
    m5 = matchCuts(G, P, 5),
    f1 = m => cutF2(m, G, P);
  const n = Math.ceil(S.dur),
    lab = B => {
      const a = new Array(n).fill('');
      for (const b of B) for (let s = Math.max(0, Math.floor(b.s)); s < Math.min(n, Math.ceil(b.e)); s++) a[s] = b.type;
      return a;
    },
    A = lab(pred),
    T = lab(gt);
  let ok = 0,
    okS = 0;
  for (let s = 0; s < n; s++) {
    if (A[s] === T[s]) ok++;
    if ((A[s] === 'song') === (T[s] === 'song')) okS++;
  }
  const sp = pred.filter(b => b.type === 'song').length,
    sg = gt.filter(b => b.type === 'song').length;
  const r = {
    songsPred: sp,
    songsTrue: sg,
    f1_2: f1(m2),
    f1_5: f1(m5),
    hits: m2.hits.length,
    miss: m2.miss,
    extra: m2.extra,
    mae: m2.hits.length ? m2.hits.reduce((a, b) => a + b, 0) / m2.hits.length : 0,
    acc: ok / n,
    accSong: okS / n,
    nTrue: G.length,
    nPred: P.length
  };
  r.total = 0.5 * r.f1_2 + 0.2 * r.f1_5 + 0.3 * r.acc - 0.03 * Math.max(0, sg - sp) - 0.01 * Math.max(0, sp - sg);
  return r;
}
const TN = { song: '歌', talk: '講話', crowd: '觀眾', quiet: '安靜' };
function gtKey() {
  return 'seg:gt:' + S.key;
}
function loadGT() {
  try {
    $('#gtText').value = localStorage.getItem(gtKey()) || '';
  } catch (_) {}
  S.gt = $('#gtText').value.trim() ? parseGT($('#gtText').value) : null;
}
$('#gtText').addEventListener('input', () => {
  try {
    localStorage.setItem(gtKey(), $('#gtText').value);
  } catch (_) {}
  S.gt = $('#gtText').value.trim() ? parseGT($('#gtText').value) : null;
  draw();
});
$('#gtFromBlocks').onclick = () => {
  if (!S.blocks.length) return;
  $('#gtText').value = S.blocks.map(b => `${fmtP(b.s)} ${TN[b.type]}${b.name ? ' ' + b.name : ''}`).join('\n');
  $('#gtText').dispatchEvent(new Event('input'));
  toast('已把目前段落填入正解，請修正後再評分');
};
/* a set list only says where each song starts (chapter times are rounded and sometimes sit on the MC before the song), so compare song starts at ±5 s and ±15 s, and nothing per second */
function scoreStarts(pred, gt) {
  const O = gt.filter(b => b.opt).map(b => b.s),
    G = gt.filter(b => !b.opt).map(b => ({ t: b.s, from: '', to: 'song' })),
    near = (t, A) => A.reduce((m, x) => Math.min(m, Math.abs(x - t)), 1e9);
  const P = pred
    .filter(b => b.type === 'song')
    .map(b => ({ t: b.s, from: '', to: 'song' }))
    .filter(
      p =>
        !(
          near(p.t, O) <= 15 &&
          near(p.t, O) <
            near(
              p.t,
              G.map(g => g.t)
            )
        )
    );
  const a = matchCuts(G, P, 5),
    b = matchCuts(G, P, 15),
    f1 = m => cutF2(m, G, P),
    sp = P.length,
    sg = G.length;
  const r = {
    songOnly: true,
    songsPred: sp,
    songsTrue: sg,
    f1_2: f1(a),
    f1_5: f1(b),
    hits: a.hits.length,
    hits15: b.hits.length,
    miss: b.miss,
    extra: b.extra,
    mae: a.hits.length ? a.hits.reduce((x, y) => x + y, 0) / a.hits.length : 0,
    acc: null,
    accSong: null,
    nTrue: sg,
    nPred: sp
  };
  r.total = 0.6 * r.f1_2 + 0.4 * r.f1_5 - 0.03 * Math.max(0, sg - sp) - 0.01 * Math.max(0, sp - sg);
  return r;
}
function showScore() {
  const el = $('#scoreOut');
  if (!S.gt || !S.gt.length) {
    el.innerHTML = '<p class="note">貼上正解後按「評分」。</p>';
    return null;
  }
  const r = score(S.blocks, S.gt),
    pc = x => (x * 100).toFixed(0) + '%';
  const dd = x => (r.songOnly ? '歌開始' : `${TN[x.from]}→${TN[x.to]}`),
    errs = [
      ...r.miss.map(x => ({ t: x.t, k: '漏抓', d: dd(x) })),
      ...r.extra.map(x => ({ t: x.t, k: '多抓', d: dd(x) }))
    ].sort((a, b) => a.t - b.t);
  el.innerHTML = `<div class="kv"><span class="mute sm">總分</span><b>${(r.total * 100).toFixed(1)}</b><span class="mute sm">歌曲數</span><span>${r.songsPred}（正解 ${r.songsTrue}）</span>
  ${
    r.songOnly
      ? `<span class="mute sm">歌曲開始（±5 秒）</span><span>對 ${r.hits}／正解 ${r.nTrue}　F2 ${pc(r.f1_2)}　平均誤差 ${r.mae.toFixed(1)} 秒</span><span class="mute sm">歌曲開始（±15 秒）</span><span>對 ${r.hits15}　F2 ${pc(r.f1_5)}</span>
  <span class="mute sm">說明</span><span>正解只有歌曲開始時間（歌單），所以只比對歌從哪裡開始，不比講話、觀眾聲。F2 偏重漏切：漏一個換歌點的扣分是多切一個的四倍。</span>`
      : `<span class="mute sm">接點（±2 秒）</span><span>對 ${r.hits}／正解 ${r.nTrue}　F2 ${pc(r.f1_2)}　平均誤差 ${r.mae.toFixed(1)} 秒</span><span class="mute sm">接點（±5 秒）</span><span>F2 ${pc(r.f1_5)}</span>
  <span class="mute sm">逐秒類型</span><span>${pc(r.acc)}（只看「是不是歌」：${pc(r.accSong)}）</span>`
  }</div>
  ${
    errs.length
      ? `<div class="row sm">${errs
          .slice(0, 30)
          .map(e => `<button class="ghost" data-jt="${e.t}">${fmt(e.t)} ${e.k} ${e.d}</button>`)
          .join('')}${errs.length > 30 ? `<span class="mute">…還有 ${errs.length - 30} 處</span>` : ''}</div>`
      : `<p class="note">${r.songOnly ? '每首歌的開始都在 ±15 秒內。' : '所有接點都在 ±2 秒內。'}</p>`
  }`;
  return r;
}
$('#scoreOut').addEventListener('click', e => {
  const b = e.target.closest('[data-jt]');
  if (!b) return;
  const t = +b.dataset.jt;
  setView(t - 20, 40);
  seek(t - 3);
});
$('#gtScore').onclick = () => {
  loadGT();
  if (!S.gt || !S.gt.length) return toast('正解格式看不懂，請參考範例');
  showScore();
  draw();
};
function renderPrm() {
  const row = ([k, l, d, mn, mx, st]) =>
    `<tr><td title="${esc(PRM_HELP[k] || '')}">${l}</td><td class="n"><input type="number" aria-label="${esc(l)}" data-k="${k}" min="${mn}" max="${mx}" step="${st}" value="${PRM[k]}" style="width:6.5em;min-height:36px"${PRM[k] !== d ? ' class="chg"' : ''}></td><td class="n mute">${d}</td></tr>`;
  $('#prmRows').innerHTML = PRM_DEF.filter(x => PRM_BASIC.includes(x[0]))
    .sort((a, b) => PRM_BASIC.indexOf(a[0]) - PRM_BASIC.indexOf(b[0]))
    .map(row)
    .join('');
  $('#prmRowsAdv').innerHTML = PRM_DEF.filter(x => !PRM_BASIC.includes(x[0]))
    .map(row)
    .join('');
  $('#tuP').textContent = S.P
    ? `已儲存分析結果（${modeName(S.mode)}），調參不需要再讀影片。`
    : '還沒有抽樣資料：先分析一次影片，或開啟分析過的影片。';
  const nC = PRM_DEF.filter(([k]) => PRM[k] !== PRM0[k]).length;
  $('#prmChg').textContent = nC ? `（改過 ${nC} 個）` : '';
}
let rtT = 0;
const prmChange = e => {
  const k = e.target.dataset.k;
  if (!k) return;
  const v = +e.target.value;
  if (isNaN(v)) return renderPrm();
  PRM[k] = v;
  savePrm();
  e.target.classList.toggle('chg', v !== PRM0[k]);
  clearTimeout(rtT);
  rtT = setTimeout(() => retune('已用新參數重算'), 150);
};
$('#prmRows').addEventListener('change', prmChange);
$('#prmRowsAdv').addEventListener('change', prmChange);
async function retune(msg) {
  if (S.busy) return toast('分析完成後才能調參');
  let P = await ensureP();
  if (P && S.FM) P = S.P = fuseP(S.FM);
  if (!P) return toast('沒有儲存的分析結果，請先分析一次');
  commit(() => {
    if (!S.cur || S.cur.fromP !== P) {
      S.cur = buildCurvesP(P, S.dur);
      S.cur.fromP = P;
    }
    const C = cfg(),
      gen = decide(S.cur, C);
    carry(S.blocks, gen);
    S.blocks = gen;
    if (!S.partsManual) S.parts = planParts(S.blocks, C);
  }, msg);
  if (S.gt) showScore();
  renderPrm();
}
// one reset and one copy for every setting: analysis (mode, GPU/CPU, re-read), song count, part lengths and the decision parameters
const CFG_DEF = () => ({
  cMode: navigator.gpu ? 'full' : 'quick',
  cDev: navigator.gpu ? 'webgpu' : 'wasm',
  cSongs: '',
  cMin: '20',
  cMax: '30'
});
$('#tuReset').onclick = () => {
  PRM = { ...PRM0 };
  savePrm();
  const D = CFG_DEF();
  for (const [id, v] of Object.entries(D)) {
    const el = $('#' + id);
    el.value = v;
    el.dispatchEvent(new Event('change'));
  }
  $('#cFresh').checked = false;
  applyMode();
  renderPrm();
  if (S.src) retune('已全部恢復預設');
  else toast('已全部恢復預設');
};
$('#tuCopy').onclick = async () => {
  const D = CFG_DEF(),
    o = {};
  for (const id of Object.keys(D)) if ($('#' + id).value !== D[id]) o[id] = $('#' + id).value;
  for (const [k, v] of Object.entries(PRM)) if (v !== PRM0[k]) o[k] = v;
  const t = JSON.stringify(o, null, 1);
  try {
    await navigator.clipboard.writeText(t);
    toast(Object.keys(o).length ? '已複製有改過的設定' : '沒有改過的設定');
  } catch (_) {
    toast(t, true);
  }
};
$('#tuAuto').onclick = async () => {
  if (S.busy) return toast('分析完成後才能調參');
  loadGT();
  if (!S.gt || !S.gt.length) return toast('請先貼上正解');
  const P = await ensureP();
  if (!P) return toast('沒有儲存的分析結果，請先分析一次');
  if (!S.cur || S.cur.fromP !== P) {
    S.cur = buildCurvesP(P, S.dur);
    S.cur.fromP = P;
  }
  const C = cfg(),
    old = { ...PRM },
    ev = q => {
      const keep = PRM;
      PRM = q;
      try {
        return score(decide(S.cur, C), S.gt);
      } finally {
        PRM = keep;
      }
    };
  // a set list of song starts says nothing about talk: tuning the talk settings on it would only switch talk detection off
  const songOnlyGT = S.gt.every(b => b.type === 'song'),
    TALK_PRM = ['tsp', 'talkRunMin'];
  let cur = { ...PRM },
    best = ev(cur),
    n = 0;
  const start = best.total,
    out = $('#tuOut');
  $('#tuAuto').disabled = true;
  try {
    for (let round = 0; round < 3; round++) {
      let improved = false;
      for (const [k, l, d, mn, mx, st] of PRM_DEF.filter(
        x => PRM_BASIC.includes(x[0]) && !(songOnlyGT && TALK_PRM.includes(x[0]))
      )) {
        for (const m of [-3, -2, -1, 1, 2, 3]) {
          const v = +clamp(cur[k] + m * st, mn, mx).toFixed(4);
          if (v === cur[k]) continue;
          const q = { ...cur, [k]: v },
            r = ev(q);
          n++;
          if (r.total > best.total + 1e-6) {
            best = r;
            cur = q;
            improved = true;
          }
          if (n % 12 === 0) {
            out.innerHTML = `<p class="note">搜尋中… 已試 ${n} 組，目前最佳 ${(best.total * 100).toFixed(1)} 分</p>`;
            await sleep(0);
          }
        }
      }
      if (!improved) break;
    }
    const diff = PRM_DEF.filter(([k]) => cur[k] !== old[k]);
    out.innerHTML = `<p class="note">${songOnlyGT ? '正解只有歌的開始，講話相關的設定不調。' : ''}試了 ${n} 組：${(start * 100).toFixed(1)} → <b>${(best.total * 100).toFixed(1)}</b> 分。${diff.length ? '改變的參數：' + diff.map(([k, l]) => `${l} ${old[k]}→${cur[k]}`).join('、') : '目前的參數已經是最好的。'}</p>${diff.length ? '<div class="row"><button id="tuApply">套用</button><button class="ghost" id="tuDrop">不要</button></div>' : ''}`;
    if (diff.length) {
      $('#tuApply').onclick = () => {
        PRM = cur;
        savePrm();
        renderPrm();
        out.innerHTML = '';
        retune('已套用自動找到的參數');
      };
      $('#tuDrop').onclick = () => {
        out.innerHTML = '';
      };
    }
  } finally {
    $('#tuAuto').disabled = false;
  }
};
const CFG_IDS = ['cMode', 'cDev', 'cMin', 'cMax'];
/* two modes: quick = YAMNet sampling + a loudness scan; full = EfficientAT over the whole file (retired options: docs/候選模型與參考.md) */
function applyMode() {
  if (S.envi) renderEnv();
}
$('#cMode').addEventListener('change', () => {
  applyMode();
  showMode();
});
$('#modeSw').addEventListener('click', () => {
  if (!S.busy) $('#bRerun').click();
});
try {
  const o = JSON.parse(localStorage.getItem('seg:cfg') || '{}');
  for (const id of CFG_IDS) if (o[id] != null && o[id] !== '') $('#' + id).value = o[id];
} catch (_) {}
if (!navigator.gpu && $('#cDev').value === 'webgpu') $('#cDev').value = 'wasm';
if (!['quick', 'full'].includes($('#cMode').value)) $('#cMode').value = 'quick';
// first visit with a GPU: full analysis (about a minute for 2 h, clearly more accurate)
try {
  if (!localStorage.getItem('seg:cfg') && navigator.gpu) $('#cMode').value = 'full';
} catch (_) {}
applyMode();
CFG_IDS.forEach(id =>
  $('#' + id).addEventListener('change', () => {
    try {
      const o = {};
      CFG_IDS.forEach(i => (o[i] = $('#' + i).value));
      localStorage.setItem('seg:cfg', JSON.stringify(o));
    } catch (_) {}
  })
);
renderPrm();
renderAll();
