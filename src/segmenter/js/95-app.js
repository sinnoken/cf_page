/* ---------- file open / tabs / keys ---------- */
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
    const { name, base, ext } = shellName(S.file),
      cmd = `ffmpeg -i "${name}" -vn -c:a copy "${base}_音訊.${/^\.(mkv|webm)$/.test(ext) ? 'mka' : S.src.raw ? 'mov' : 'm4a'}"`; // .m4a holds no Opus and nothing uncompressed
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
  const doc = S.docNo;
  try {
    if ($('#cMode').value !== 'full' && S.key) {
      const c = await idb.get(S.key + '|F:eat');
      if (S.docNo !== doc) return; // another file was opened meanwhile
      if (c && c.FM && cacheFits(c, S.src)) {
        $('#cMode').value = 'full';
        toast('這支影片做過完整分析，直接用那份結果重算');
      }
    }
  } catch (e) {
    perr('startAuto cache check: ' + e.message);
  }
  renderEnv();
  return runAnalysis();
}
const showWork = on => {
  $('#empty').hidden = on;
  $('#work').hidden = !on;
  document.body.classList.toggle('app', on);
  $('#cfgBtns').hidden = !on;
};
/* Opening reads the file into locals; the show on screen, its key and its audio change together at the end, or not at all.
   openNo tells a slow file that another one was opened, or that opening was cancelled. */
let openNo = 0;
function openEnd() {
  S.opening = false;
  hideProg();
  if (!S.file && !S.blocks.length) showWork(false);
}
function cancelOpen() {
  openNo++;
  openEnd();
}
async function openFile(f) {
  if (S.busy) return toast('分析進行中，請先取消');
  if (/\.json$/i.test(f.name)) return openProject(f);
  const no = ++openNo;
  S.opening = true;
  showWork(true);
  setProg(0, `讀取 ${f.name}…`);
  let src,
    envi = null;
  try {
    src = await openSound(
      f,
      () => no === openNo && setProg(0.02, '解碼音訊中（這種格式要整個解開，會比較慢）…'),
      x => {
        if (no !== openNo) throw new DOMException('another file was opened', 'AbortError');
        setProg(0.5 * x, `讀取 ${f.name}…`);
      }
    );
    if (no !== openNo) return;
  } catch (e) {
    if (no !== openNo) return;
    openEnd();
    // a message that ends in an ffmpeg line: it can be copied, and stays long enough for that
    return toast(
      e.message,
      true,
      e.cmd && {
        label: '複製指令',
        ms: 30000,
        fn: () =>
          navigator.clipboard.writeText(e.cmd).then(
            () => toast('已複製指令'),
            () => toast(e.cmd, true)
          )
      }
    );
  }
  try {
    setProg(0.5, '檢測環境（GPU、硬碟、音訊解碼）…');
    envi = await envCheck(src, f);
  } catch (e) {
    perr('env check: ' + e.message);
  }
  if (no !== openNo) return;
  showFile(f, src, envi);
}
// two recordings of the same show: the video and its extracted audio differ in size but not in length
// (how long the sound is: where it starts can differ too)
const sameLength = (a, b) => Math.abs(a.dur - (a.shift || 0) - (b.dur - (b.shift || 0))) < 2;
/* does a project belong to this file? Yes when the size is the same. When only the length is, it may be its extracted sound, or
   the next part of a recording that the camera cut into equal pieces: the user has to say */
function belongs(p, name, f, src) {
  if (name?.size === f.size) return true;
  if (!sameLength(p, src)) return false;
  const has = loadSaved(f.name + '|' + f.size)?.blocks?.length;
  return confirm(
    `專案檔${name?.name ? `「${name.name}」` : ''}和影片「${f.name}」長度相同，但不是同一個檔案。它們是同一場嗎？\n\n` +
      `按「確定」：把專案的段落套用到這支影片${has ? '，取代它已有的結果' : ''}。\n按「取消」：當作不同場。`
  );
}
function showFile(f, src, envi) {
  // a project was loaded first and this is its video
  const mine = S.projWait && S.blocks.length && belongs(S, S.projFile, f, src),
    was = mine ? project() : null,
    n = Math.ceil(src.dur * 10);
  if (!mine && !mayDrop()) return openEnd();
  cancelText();
  S.fragTold = 0;
  S.file = f;
  S.key = f.name + '|' + f.size;
  askFor(S.key);
  S.src = src;
  S.envi = envi;
  if (envi) {
    PERF.env.lastFile = envi;
    perfSave();
  }
  if (vid.src) URL.revokeObjectURL(vid.src);
  vid.src = URL.createObjectURL(f);
  $('#fname').textContent = f.name;
  S.dur = src.dur;
  S.shift = src.shift || 0;
  if (!mine || S.env?.length !== n) S.env = new Float32Array(n).fill(NaN);
  if (src.fps) S.fps = snapFps(src.fps);
  S.vw = src.w || 1920;
  S.vh = src.h || 1080;
  setFps(S.fps);
  S.view = { t0: 0, span: Math.min(S.dur, 900) };
  S.projFile = null;
  S.projWait = false;
  $('#resume').hidden = true;
  openEnd();
  loadGT();
  if (mine) {
    const p = rebase(was, src);
    if (p.heard) S.env.fill(NaN); // the waveform of the other channel
    if (p.moved || p.heard) applyProject(readProject(p));
    save();
    renderEnv();
    renderAll();
    toast(['已對應到載入的專案檔' + movedNote(p), ...src.notes].join('。'), !!(p.moved || p.heard || src.notes.length));
    return;
  }
  if (src.notes.length) toast(src.notes.join('。'), true);
  docReset({ names: true });
  SAVED.lost = false; // another show
  forgetAnalysis();
  S.cur = null;
  S.mode = '';
  showMode();
  renderAll();
  const raw = loadSaved(S.key);
  if (!raw?.blocks?.length) return startAuto();
  let sv = null,
    why = '';
  try {
    sv = rebase(readProject(raw), src);
  } catch (e) {
    why = e.message;
  }
  $('#resumeTxt').textContent = sv
    ? `找到這支影片上次的分析結果（${new Date(sv.saved).toLocaleString()}）。`
    : `找到這支影片上次的分析結果，但讀不出來（${why}）。重新分析會取代它。`;
  $('#bResume').hidden = !sv;
  $('#resume').hidden = false;
  const resume = () => {
    $('#resume').hidden = true;
    keepV1(S.key, raw);
    applyProject(sv);
    renderAll();
  };
  $('#bResume').onclick = async () => {
    resume();
    const doc = S.docNo;
    if (!S.cur) await curvesBack();
    const note = movedNote(sv);
    if (note && S.docNo === doc && !S.busy) toast('已載入' + note, true);
  };
  // the last result is loaded first: the new analysis then keeps its names and transcript, and can be undone or cancelled
  $('#bFresh').onclick = () => {
    if (sv) resume();
    startAuto();
  };
  renderEnv();
}
function closeVideo() {
  if (vid.src) URL.revokeObjectURL(vid.src);
  vid.removeAttribute('src');
  vid.load();
  S.file = S.src = S.envi = S.env = null;
  S.key = '';
  $('#resume').hidden = true;
  renderEnv();
  loadGT();
}
$('#pick').addEventListener('change', e => {
  const f = e.target.files[0];
  if (f) openFile(f);
  e.target.value = '';
});
async function openProject(f) {
  if (S.busy) return toast('分析進行中，請先取消');
  if (S.opening) return toast('正在開啟影片，請稍候再載入專案檔');
  try {
    let p = readProject(JSON.parse(await f.text()));
    if (S.busy || S.opening) return toast('正在處理影片，請稍候再載入專案檔');
    if (!mayDrop()) return;
    const fits = !!S.src && belongs(p, p.file, S.file, S.src),
      closed = !!S.src && !fits;
    if (closed) closeVideo(); // another show's: it must not be saved under this video
    if (fits) p = rebase(p, S.src);
    applyProject(p);
    showWork(true);
    if (fits) {
      $('#resume').hidden = true;
      save();
    } else {
      S.projFile = p.file || null;
      S.projWait = true; // until its video is opened
      $('#fname').textContent = (p.file?.name || '專案') + '（尚未開啟影片，開啟同一支影片即可預覽與辨識歌詞）';
    }
    renderAll();
    toast(
      closed ? '已載入專案檔。它和剛才的影片不是同一場，影片已關閉' : '已載入專案檔' + movedNote(p),
      closed || !!(p.moved || p.heard)
    );
  } catch (err) {
    toast('無法載入專案檔：' + err.message, true);
  }
}
$('#pickProj').addEventListener('change', e => {
  const f = e.target.files[0];
  e.target.value = '';
  if (f) openProject(f);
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
/* a row of tabs: only the chosen one is a stop for the Tab key, the arrows go to the others */
function markTab(on) {
  for (const t of on.parentElement.children) {
    t.setAttribute('aria-selected', t === on);
    t.tabIndex = t === on ? 0 : -1;
  }
}
$$('[role=tablist]').forEach(list => {
  markTab(list.querySelector('[aria-selected=true]'));
  list.addEventListener('keydown', e => {
    const T = [...list.children],
      i = T.indexOf(e.target),
      n = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: T.length - 1 }[e.key];
    if (i < 0 || n == null) return;
    e.preventDefault();
    const t = T[(n + T.length) % T.length];
    t.focus();
    t.click();
  });
});
// the browser gives a dialog its focus, Esc and the way back; a click beside it closes it too
$('#bHelp').onclick = () => $('#helpDlg').showModal();
$('#helpClose').onclick = () => $('#helpDlg').close();
$('#helpDlg').addEventListener('click', e => {
  const r = e.currentTarget.getBoundingClientRect();
  if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) e.currentTarget.close();
});
function conTab(k) {
  markTab($(`#console .ctabs [data-ctab=${k}]`));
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
    if (!CON.hidden) renderModel();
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
    if (!e.buttons) d = null; // let go outside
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
      markTab(b);
      $$('[data-pane]').forEach(p => (p.hidden = p.dataset.pane !== b.dataset.tab));
      renderExp();
    })
);
// whatever the progress bar is about
$('#bCancel').onclick = () => {
  if (S.busy) cancelRun();
  else if (S.opening) cancelOpen();
  else cancelText();
};
$('#bReseg').onclick = () => {
  if (S.busy) return toast('分析完成後才能重算');
  if (!S.cur) return toast('需要先分析過影片');
  resegment('已用新設定重算，對得上的歌名已保留');
};
$('#bAuto').onclick = () => {
  if (S.busy) return toast('分析完成後才能重算');
  if (!S.cur) return toast('需要先分析過影片');
  resegment('已清掉手動改過的接點、類型和分組點；歌名、文字都還在', null, true);
};
$('#bParts').onclick = () => {
  if (!S.blocks.length) return;
  const C = cfg();
  docEdit(() => opPartsAuto(planParts(S.blocks, C)));
  const n = S.parts.length + 1;
  toast(C.parts && n !== C.parts ? `分不出 ${C.parts} 組，最多 ${n} 組` : `已恢復自動分組：${n} 組`);
};
$('#bRerun').onclick = () => {
  if (!S.src || S.opening) return toast('請先開啟影片');
  if (TX.running) return toast('正在轉錄，請先取消或等它完成');
  if (TX.lyric) return toast('正在辨識歌詞，請等它完成');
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
  if (!b || !e.detail || b.closest('#console')) return;
  b.blur();
  // its panel was drawn again by the click: the button in its place has the focus now
  if (!b.isConnected && document.activeElement?.tagName === 'BUTTON') document.activeElement.blur();
});
// an input method is using this key (choosing characters)
function composing(e) {
  return e.isComposing || e.keyCode === 229;
}
/* the keys, by what they are called without Shift. Most act on the junction being checked, else on the selected block */
const atKey = () => (S.edge > 0 ? S.edge : S.sel),
  keyType = n => atKey() >= 0 && setType(atKey(), Object.keys(TYPES)[n - 1]),
  keyArrow = (dir, e) =>
    S.edge > 0
      ? nudgeEdge(S.edge, dir * (e.altKey ? 0.1 : e.shiftKey ? 2 : 0.5))
      : seek(vid.currentTime + dir * (e.shiftKey ? 30 : 5)),
  keyStep = dir => {
    S.edge = -1;
    select(clamp(S.sel + dir, 0, S.blocks.length - 1), true);
  };
const KEYS = {
  ' ': () => (vid.paused ? vid.play().catch(() => {}) : vid.pause()),
  ArrowLeft: e => keyArrow(-1, e),
  ArrowRight: e => keyArrow(1, e),
  ArrowUp: () => stepEdge(-1),
  ArrowDown: () => stepEdge(1),
  Enter: () => okNext(),
  Escape: () => {
    S.edge = -1;
    renderAll();
  },
  Delete: () => atKey() > 0 && mergeBack(),
  Backspace: () => atKey() > 0 && mergeBack(),
  1: e => e.altKey || keyType(1),
  2: e => e.altKey || keyType(2),
  3: e => e.altKey || keyType(3),
  4: e => e.altKey || keyType(4),
  '[': () => keyStep(-1),
  ']': () => keyStep(1),
  b: () => atKey() > 0 && togglePart(atKey()),
  e: () => mergeFwd(),
  f: () => followNext(),
  i: () => atKey() > 0 && setEdge(atKey(), vid.currentTime), // the start of the block
  n: e => gotoUnc(e.shiftKey ? -1 : 1),
  o: () => S.sel >= 0 && S.sel < S.blocks.length - 1 && setEdge(S.sel + 1, vid.currentTime), // its end
  p: () => S.edge > 0 && hearEdge(S.edge),
  q: () => mergeBack(),
  s: () => splitHere()
};
const KEYS_HELD = ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', '[', ']'], // go on while they are held down
  KEYS_OURS = [' ', 'Enter', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown']; // the browser would scroll, or press what has the focus
function onKey(e) {
  if (composing(e) || e.target.isContentEditable || e.target.closest('input,textarea,select,dialog,#console')) return;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  if (KEYS_OURS.includes(k) && e.target.closest('button,summary,a,[role=tab],video')) return;
  if (e.ctrlKey || e.metaKey) {
    // everything else is the browser's own (Ctrl+S, Ctrl+F…)
    if (k !== 'z' && k !== 'y') return;
    e.preventDefault();
    k === 'y' || e.shiftKey ? redo() : undo();
    return;
  }
  if (!KEYS[k] || !S.blocks.length || (!keysOn && /^[a-z0-9[\]]$/.test(k))) return;
  if (KEYS_OURS.includes(k)) e.preventDefault();
  // a key that is held down repeats about 30 times a second: what merges, cuts, retypes or confirms must not
  if (!e.repeat || KEYS_HELD.includes(k)) KEYS[k](e);
}
document.addEventListener('keydown', onKey);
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
  o.push('## 轉錄、歌詞辨識');
  for (const x of PERF.lyr) o.push(JSON.stringify(x));
  if (PERF.selftest) o.push('## 自我檢查', JSON.stringify(PERF.selftest));
  o.push('## 錯誤');
  for (const x of PERF.errors) o.push(x);
  return o.join('\n');
}
renderPerf = () => {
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
  const doc = S.docNo;
  let P = await ensureP();
  if (S.docNo !== doc || S.busy) return;
  if (P && S.FM) P = S.P = fuseP(S.FM);
  if (!P) return toast('沒有儲存的分析結果，請先分析一次');
  docEdit(() => {
    const C = cfg();
    docGenerated(decide(useCurves(P), C), { parts: B => planParts(B, C) });
  }, msg);
  if (S.gt) showScore();
  renderPrm();
}
// one reset and one copy for every setting: analysis (mode, GPU/CPU, re-read), song count, part lengths and the decision parameters
const CFG_DEF = () => ({
  cMode: navigator.gpu ? 'full' : 'quick',
  cDev: navigator.gpu ? 'webgpu' : 'wasm',
  cSongs: '',
  cParts: '',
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
  renderEnv();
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
  const doc = S.docNo,
    P = await ensureP();
  if (S.docNo !== doc || S.busy) return;
  if (!P) return toast('沒有儲存的分析結果，請先分析一次');
  useCurves(P);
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
      for (const [k, , , mn, mx, st] of PRM_DEF.filter(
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
// the analysis settings as the page has them now; the core asks for them through UI.cfg()
function cfg() {
  return {
    model: $('#cMode').value === 'full' ? 'eat' : 'yam',
    dev: $('#cDev').value,
    hop: $('#cMode').value === 'full' ? 'full' : 'std',
    fresh: $('#cFresh').checked,
    songs: parseInt($('#cSongs').value) || 0,
    parts: clamp(parseInt($('#cParts').value) || 0, 0, 99),
    tsp: PRM.tsp,
    pmin: Math.max(1, +$('#cMin').value || 20),
    pmax: Math.max(2, +$('#cMax').value || 30)
  };
}
// the two numbers that belong to one show are kept with it
const askOut = () => ({ songs: $('#cSongs').value, parts: $('#cParts').value });
function askIn(o) {
  $('#cSongs').value = parseInt(o?.songs) || '';
  $('#cParts').value = parseInt(o?.parts) || '';
}
let askKey = ''; // the show they were typed for: another file starts without
function askFor(key) {
  if (askKey && askKey !== key) askIn(null);
  askKey = key;
}
for (const id of ['cSongs', 'cParts', 'cMin', 'cMax'])
  $('#' + id).addEventListener('change', e => {
    if (S.blocks.length) save();
    if (id === 'cSongs' || !e.isTrusted || !S.blocks.length || S.busy) return;
    if (S.partsManual) toast('你改過或確認過分組點，所以沒有動；要重新分組請按「恢復自動分組」');
    else $('#bParts').click();
  });
const CFG_IDS = ['cMode', 'cDev', 'cMin', 'cMax'];
// two modes: quick = YAMNet on samples of the show plus a loudness scan; full = EfficientAT over the whole file
$('#cMode').addEventListener('change', () => {
  renderEnv();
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
