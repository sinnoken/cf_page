/* ---------- text panel: model card, captions, the 文字 section, line editing, the batch box ---------- */
/* the model card: GPU check, download or folder; resolves when the model files are in place */
function modelCard() {
  const dlg = $('#asrDlg'),
    lock = v => {
      for (const id of ['asrDl', 'asrDirIn']) $('#' + id).disabled = v;
      $('#asrDir').classList.toggle('off', v);
    };
  return new Promise(async (res, rej) => {
    const g = await gpuF16();
    $('#asrGpu').innerHTML = g.ok
      ? `<span class="ok">✓</span> GPU：${esc(g.name || '可用')}（支援 f16）`
      : `<span class="unc"><i>▲</i></span> ${esc(g.why)}。轉錄需要支援 f16 的 GPU，請改用 Chrome 或 Edge。`;
    lock(!g.ok && !QWCPU);
    let q = '';
    try {
      const e = await navigator.storage.estimate();
      q = `可用空間：約 ${Math.round((e.quota - e.usage) / 1e9)} GB`;
    } catch (_) {}
    $('#asrSpace').textContent = q;
    $('#asrProg').hidden = true;
    $('#asrErr').textContent = '';
    const add = (await qwHave()) && !(await faHave()), // only the one for subtitle times is missing
      files = () => (add ? [FA.file] : mdlFiles($('#asrFa').checked));
    $('#asrH').textContent = add ? '加裝字幕對時模型' : '轉錄需要先載入模型';
    if (add) $('#asrFa').checked = true;
    $('#asrFa').disabled = add;
    const prog = (b, n, all) => {
      $('#asrProg').hidden = false;
      $('#asrBar').style.width = ((100 * b) / all).toFixed(1) + '%';
      $('#asrProgT').textContent = `${n}　${Math.round(b / 1e6)} / ${Math.round(all / 1e6)} MB`;
    };
    const ac = new AbortController(),
      sig = ac.signal;
    const run = async f => {
      lock(true);
      TX.fetching = true;
      try {
        await f();
        res();
        dlg.close();
      } catch (e) {
        $('#asrErr').textContent = e.message;
        lock(false);
      } finally {
        TX.fetching = false;
        renderModel();
      }
    };
    $('#asrDl').onclick = () => run(() => qwDownload(files(), prog, sig));
    $('#asrDirIn').onchange = e => {
      const files = [...e.target.files];
      e.target.value = ''; // so the same choice can be made again
      if (files.length) run(() => qwFromFolder(files, prog, sig, add));
    };
    const sh = $('#asrSys');
    if (!$('#asrSh').value) sh.value = /Windows/.test(navigator.userAgent) ? 'win' : 'mac'; // the first time
    $('#asrFa').onchange = () => {
      const gb = (mdlSize(files()) / 1e9).toFixed(2) + ' GB';
      $('#asrSize').textContent = `大小：約 ${gb}，存在這個瀏覽器的本機空間`;
      $('#asrDlS').textContent = `需要連線一次，約 ${gb}`;
      sh.onchange();
    };
    (sh.onchange = () => {
      $('#asrSh').value = qwScript(sh.value, files());
      $('#asrHow').textContent =
        sh.value === 'win'
          ? '按開始鍵，輸入 PowerShell 打開，貼上後按 Enter。'
          : '打開「終端機」（Terminal），貼上後按 Enter。';
    })();
    $('#asrFa').onchange();
    $('#asrShCopy').onclick = async () => {
      try {
        await navigator.clipboard.writeText($('#asrSh').value);
        toast('已複製腳本');
      } catch (_) {
        $('#asrSh').select();
        toast('請按 Ctrl+C 複製');
      }
    };
    $('#asrClose').onclick = () => dlg.close();
    // closed by the button, Esc or when done: a download that is still running stops
    dlg.onclose = () => {
      stopJob(ac);
      rej(new Error(CANCELLED));
    };
    dlg.showModal();
  });
}
// the settings: how much room the model takes, and a way to be rid of it
async function renderModel() {
  const n = await qwStored(QW.files),
    f = await qwStored([FA.file]),
    have = n >= QW.total,
    fa = f >= FA.file[1];
  $('#mdl0B').hidden = have && fa; // the first screen
  $('#mdl0B').textContent = have ? '加裝字幕對時模型' : n ? '繼續安裝轉錄模型' : '安裝轉錄模型';
  $('#mdl0T').innerHTML = have
    ? `<span class="ok">✓</span> 轉錄模型已安裝${fa ? '，字幕對時模型已安裝' : ''}`
    : n
      ? '轉錄模型只下載到一半'
      : '';
  $('#mdlRow').hidden = !(n + f);
  $('#mdlAdd').hidden = !have || fa;
  TX.fa = fa || (await faHave()); // for the button in the export tab
  UI.update();
  $('#mdlSize').textContent =
    `${have ? '已下載' : '只下載到一半'}${fa ? '，含字幕對時' : ''}，占 ${((n + f) / 1e9).toFixed(2)} GB`;
}
$('#mdl0B').onclick = $('#mdlAdd').onclick = () =>
  modelCard().then(
    async () =>
      toast(
        !(await faHave())
          ? '轉錄模型已安裝，沒有裝字幕對時'
          : textUntimed().length
            ? '字幕對時模型已安裝。已經轉錄的文字，到「匯出」的「MC 文字」按「對準字幕時間」'
            : '轉錄和字幕對時模型已安裝'
      ),
    () => {} // closed without one
  );
renderModel();
// the commands in the guide
for (const b of $$('.cmd button'))
  b.onclick = async () => {
    try {
      await navigator.clipboard.writeText(b.previousElementSibling.textContent);
      toast('已複製，把檔名換成你的');
    } catch (_) {
      window.getSelection().selectAllChildren(b.previousElementSibling);
      toast('請按 Ctrl+C 複製');
    }
  };
// the guide on the first screen stays as it was left
try {
  $('#flow').open = localStorage.getItem('seg:flow') !== '0';
} catch (_) {}
$('#flow').ontoggle = () => {
  try {
    localStorage.setItem('seg:flow', $('#flow').open ? '1' : '0');
  } catch (_) {}
};
$('#mdlDel').onclick = async () => {
  if (S.busy || TX.running || TX.lyric || TX.fetching || QWP) return toast('正在分析或轉錄，完成後才能刪除模型');
  const gb = (await qwStored(mdlFiles(true))) / 1e9;
  if (!confirm(`刪除轉錄模型（${gb.toFixed(2)} GB）？\n已轉錄的文字和存檔都會留著，下次轉錄時要再下載一次。`)) return;
  try {
    dropQwen();
    await qwForget();
    toast('已刪除轉錄模型');
  } catch (e) {
    toast('刪除失敗：' + e.message, true);
  }
  await renderModel();
};
const LANG_ZH = {
    chinese: '中文',
    japanese: '日文',
    english: '英文',
    korean: '韓文',
    cantonese: '粵語',
    zh: '中文',
    ja: '日文',
    en: '英文',
    ko: '韓文',
    yue: '粵語'
  },
  langName = l => LANG_ZH[String(l || '').toLowerCase()] || l || '';
const langChip = b => {
  const { lang, auto } = textHow(b);
  return lang ? ' · ' + esc(langName(lang)) + (auto ? '（自動偵測）' : '') : '';
};
/* captions on the video: every talk line as a WebVTT track */
let capSig = '',
  capUrl = null;
function capsUpdate() {
  const L = allLines(),
    snd = UI.soundCues() ? S.blocks.map(b => [b.type[0], b.s, b.e, b.name].join()).join(';') : '',
    sig = UI.fps() + ':' + snd + ':' + L.map(l => [l.s, l.e, l.t].join()).join('\n');
  if (sig === capSig) return;
  capSig = sig;
  vid.querySelectorAll('track').forEach(t => t.remove());
  if (capUrl) URL.revokeObjectURL(capUrl);
  capUrl = null;
  if (!L.length && !snd) return;
  capUrl = URL.createObjectURL(new Blob([vttText(0, Infinity)], { type: 'text/vtt' }));
  const tr = document.createElement('track');
  Object.assign(tr, { kind: 'subtitles', label: 'MC 文字', srclang: 'und', src: capUrl, default: true });
  vid.appendChild(tr);
  tr.track.mode = 'showing';
}
function lyricStatus(m) {
  const out = $('#lyrOut');
  if (!out) return;
  out.hidden = false;
  out.textContent = m;
}
// which part of the song: the middle 30 s, 30 s from the play head, or all of it
async function recogniseLyric(i, how) {
  const b = S.blocks[i];
  if (!b || !S.src || S.opening) return toast('請先開啟這支影片');
  if (S.busy) return toast('分析完成後才能辨識');
  const a =
      how === 'all' ? b.s : how === 'here' ? clamp(vid.currentTime, b.s, b.e) : Math.max(b.s, (b.s + b.e) / 2 - 15),
    z = how === 'all' ? b.e : Math.min(b.e, a + 30);
  if (z - a < 3) return toast('可辨識的範圍太短');
  if (!(await lyricSnippet(b, a, z))) return;
  if (S.sel === i) renderSel();
  renderExp();
}
let selLines = [], // the sentences in the panel, as drawn
  selDoc = 0; // and the show they are of
/* the "文字" section of the selection panel */
function textSection(i) {
  const b = S.blocks[i];
  if (b.type === 'song') {
    const has = b.lyric && !/^（/.test(b.lyric);
    return `<section class="txt" aria-label="文字"><div class="row"><h3>文字</h3><span class="chip">歌詞片段</span></div>
  <div class="row"><button data-a="lyr">辨識中段 30 秒</button><button class="ghost" data-a="lyrHere">從播放位置起 30 秒</button><button class="ghost" data-a="lyrAll">整首</button></div>
  <div id="lyrOut" class="out"${b.lyric ? '' : ' hidden'}>${esc(b.lyric || '')}</div>
  ${has ? `<div class="row"><a class="btn ghost" target="_blank" rel="noopener" href="https://www.google.com/search?q=${encodeURIComponent(b.lyric.replace(/\s+/g, ' ').slice(0, 38) + ' 歌詞')}">用這段歌詞搜尋歌名</a></div>` : ''}
  <p class="note">和 MC 用同一個模型。現場收音的歌詞常只對一半，通常足夠搜尋出歌名。</p></section>`;
  }
  if (b.type !== 'talk') return '';
  const st = textState(b),
    L = textOf(b),
    chip = {
      none: '<span class="chip">尚未轉錄</span>',
      run: '<span class="chip">轉錄中…</span>',
      wait: '<span class="chip">排隊中</span>',
      ok: `<span class="chip ok">已轉錄${langChip(b)}</span>`,
      flag: `<span class="chip ok">已轉錄${langChip(b)}</span>`,
      stale: `<span class="chip warn">有 ${Math.round(textGap(b))} 秒還沒轉錄</span>`
    }[st],
    btn =
      st === 'run' || st === 'wait'
        ? '<button class="ghost" data-a="txCancel">取消</button>'
        : `<button${st === 'none' ? '' : ' class="ghost"'} data-a="txThis">${st === 'none' ? '轉錄這段' : '重新轉錄'}</button>${L.length ? '<button class="ghost" data-a="txCopy">複製全文</button>' : ''}`;
  selLines = L;
  selDoc = S.docNo;
  return `<section class="txt" aria-label="文字"><div class="row"><h3>文字</h3>${chip}<span class="sp"></span>${btn}</div>
  ${
    L.length
      ? `<ol class="lines">${L.map(
          (l, k) =>
            `<li data-k="${k}"><button class="lt" data-a="txSeek" data-t="${l.s}" aria-label="跳到 ${fmt(l.s)}">${fmt(l.s)}</button>${l.flag ? '<span class="unc" title="可能漏字或重複"><i>▲</i></span>' : '<span class="fl"></span>'}<span class="lx" role="textbox" aria-label="${fmt(l.s)} 的句子" contenteditable="plaintext-only" spellcheck="false">${esc(l.t)}</span></li>`
        ).join('')}</ol><p class="note">點時間跳到那一句；點文字可直接修改，改過的句子會保留。▲ 可能漏字或重複。</p>`
      : st === 'none'
        ? `<p class="note">只轉錄這一段（${fmtL(b.e - b.s)}）。全部 MC 一次轉錄：「匯出」分頁。</p>`
        : ''
  }</section>`;
}
// highlight the line being played
vid.addEventListener('timeupdate', () => {
  const t = vid.currentTime;
  $$('#sel .lines li').forEach(li => {
    const l = selLines[+li.dataset.k];
    li.classList.toggle('now', !!l && t >= l.s && t < l.e);
  });
});
// edits to a line; from the first key on it is the user's, so a transcription that ends meanwhile leaves it alone
$('#sel').addEventListener('input', e => {
  const l = selLines[+e.target.closest?.('li')?.dataset.k];
  if (l && e.target.closest('.lx')) l.edited = 1;
});
$('#sel').addEventListener('focusout', e => {
  const x = e.target.closest?.('.lx');
  if (!x) return;
  settleSoon();
  const li = x.closest('li'),
    l = selLines[+li.dataset.k],
    v = x.textContent.replace(/\s+/g, ' ').trim();
  if (!l || v === l.t || selDoc !== S.docNo) return;
  docLine(l, v);
  li.querySelector('.unc')?.replaceWith(Object.assign(document.createElement('span'), { className: 'fl' }));
  capsUpdate();
  renderExp();
  renderList();
});
$('#sel').addEventListener('keydown', e => {
  if (e.target.closest?.('.lx') && e.key === 'Enter' && !composing(e)) {
    e.preventDefault();
    e.target.blur();
  }
});
/* the batch box in the export tab */
function renderTextBox() {
  const T = S.blocks.filter(b => b.type === 'talk'),
    sec = T.reduce((s, b) => s + b.e - b.s, 0),
    todo = T.filter(b => ['none', 'stale'].includes(textState(b))),
    tsec = todo.reduce((s, b) => s + b.e - b.s, 0),
    run = TX.running;
  $('#mcInfo').textContent = !T.length
    ? '沒有判成講話的段落。'
    : `${T.length} 段講話，共 ${fmtL(sec)}。` +
      (todo.length
        ? `${T.length - todo.length ? `已完成 ${T.length - todo.length} 段，` : ''}剩 ${todo.length} 段（${fmtL(tsec)}）。`
        : '全部轉錄完成。');
  $('#mcGo').hidden = run || !todo.length;
  $('#mcGo').textContent = todo.length === T.length ? `轉錄全部 ${T.length} 段` : `轉錄剩下 ${todo.length} 段`;
  $('#mcGo').disabled = S.busy;
  const est = TX.fa && !run ? textUntimed() : [];
  $('#mcTime').hidden = !est.length;
  $('#mcTime').disabled = S.busy || !S.src;
  $('#mcTime').textContent = `對準字幕時間（${fmtL(est.reduce((s, r) => s + r.e - r.s, 0))}）`;
  $('#mcCancel').hidden = !run;
  $('#mcAi').hidden = run || !T.some(b => textOf(b).length);
  $('#mcRun').textContent = run
    ? TX.aligning
      ? '文字已完成，正在對準字幕時間。'
      : `轉錄中：第 ${TX.done + 1} / ${TX.total} 段`
    : S.busy
      ? '分析完成後才能轉錄。'
      : '';
}
$('#mcGo').onclick = () =>
  transcribe(S.blocks.filter(b => b.type === 'talk' && ['none', 'stale'].includes(textState(b))).map(b => b.id));
$('#mcCancel').onclick = cancelText;
$('#mcTime').onclick = alignRest;
$('#mcLang').value = asrLang();
$('#mcLang').onchange = e => {
  try {
    localStorage.setItem('seg:asrLang', e.target.value);
  } catch (_) {}
};
