/* ---------- text panel: model card, captions, the 文字 section, line editing, the batch box ---------- */
/* the model card: GPU check, download or folder; resolves when the model files are in place */
// fa: with the one for subtitle times ticked
function modelCard(fa) {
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
    const have = new Set(), // what is stored already
      size = () => dlg.querySelector('[name=asrSize]:checked').value,
      all = () => mdlFiles(size(), $('#asrFa').checked),
      left = () => all().filter(([n]) => !have.has(n)),
      look = async () => {
        for (const s of Object.keys(QW)) for (const f of mdlFiles(s, true)) if (await mdlHave([f])) have.add(f[0]);
      };
    await look();
    const now = await mdlUse(),
      use = now && !fa ? Object.keys(QW).find(s => s !== now) : now || mdlPick(); // from the settings: to add the other one
    for (const r of dlg.querySelectorAll('[name=asrSize]')) r.checked = r.value === use;
    $('#asrFa').checked = fa || !now || have.has(FA.file[0]);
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
        const r = await f();
        if (r.size) {
          if (QWQ && QWQ.size !== r.size) await dropQwen();
          mdlPick(r.size);
          TX.short = false;
        }
        res(r);
        dlg.close();
      } catch (e) {
        $('#asrErr').textContent = e.message;
        lock(false);
        await look();
        show();
      } finally {
        TX.fetching = false;
        renderModel();
      }
    };
    $('#asrDl').onclick = () =>
      run(async () => {
        const s = size(),
          L = left();
        await qwDownload(L, prog, sig);
        return { size: L.some(f => f !== FA.file) ? s : null, fa: L.includes(FA.file) };
      });
    $('#asrDirIn').onchange = e => {
      const files = [...e.target.files];
      e.target.value = ''; // so the same choice can be made again
      if (files.length) run(() => qwFromFolder(files, prog, sig, size()));
    };
    const sh = $('#asrSys');
    if (!$('#asrSh').value) sh.value = /Windows/.test(navigator.userAgent) ? 'win' : 'mac'; // the first time
    const show = () => {
      const L = left(),
        gb = (mdlSize(L) / 1e9).toFixed(2) + ' GB',
        dir = QW[size()].name;
      for (const s of Object.keys(QW))
        $('#asrOwn' + s.replace('.', '')).textContent = QW[s].files.every(([n]) => have.has(n)) ? '（已安裝）' : '';
      $('#asrFaOwn').textContent = have.has(FA.file[0]) ? '（已安裝）' : '';
      $('#asrSize').textContent = L.length ? `還要下載約 ${gb}，存在這個瀏覽器的本機空間` : '選的都已經安裝了';
      $('#asrDlS').textContent = L.length ? `需要連線一次，約 ${gb}` : '沒有要下載的';
      if (!$('#asrDirIn').disabled) $('#asrDl').disabled = !L.length;
      // what is missing; when nothing is, everything, for another computer
      $('#asrSh').value = qwScript(sh.value, L.length ? L : all(), dir);
      $('#asrDirN').textContent = dir;
      $('#asrRepo').href = QW[size()].repo.replace('/resolve/', '/tree/').replace(/\/$/, '');
      $('#asrHow').textContent =
        sh.value === 'win'
          ? '按開始鍵，輸入 PowerShell 打開，貼上後按 Enter。'
          : '打開「終端機」（Terminal），貼上後按 Enter。';
    };
    sh.onchange = $('#asrFa').onchange = show;
    for (const r of dlg.querySelectorAll('[name=asrSize]')) r.onchange = show;
    show();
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
// the settings: which models are here, how much room each takes, which size is in use, and a way to be rid of them
let mdlHtml = '';
async function renderModel() {
  const use = await mdlUse(),
    rows = [];
  let got = 0; // of a size that is not complete
  for (const s of Object.keys(QW)) {
    const ok = await mdlHave(QW[s].files),
      n = QWMEM && ok ? QW[s].total : await qwStored(QW[s].files);
    if (!n) continue;
    if (!ok) got = n;
    rows.push(
      `<div class="row sm"><span>轉錄 ${s}B：${(n / 1e9).toFixed(2)} GB${ok ? '' : '，只下載到一半'}${s === use ? '，<b>使用中</b>' : ''}</span>` +
        (ok && s !== use ? `<button type="button" class="ghost sm" data-use="${s}">改用 ${s}B</button>` : '') +
        `<button type="button" class="ghost sm" data-del="${s}" aria-label="刪除轉錄 ${s}B">刪除</button></div>`
    );
  }
  const fa = await faHave(),
    f = QWMEM && fa ? FA.file[1] : await qwStored([FA.file]);
  if (f)
    rows.push(
      `<div class="row sm"><span>字幕對時：${(f / 1e9).toFixed(2)} GB${fa ? '' : '，只下載到一半'}</span>` +
        `<button type="button" class="ghost sm" data-del="fa" aria-label="刪除字幕對時">刪除</button></div>`
    );
  if (QWMEM) rows.push('<p class="note">這個瀏覽器不能存檔，關掉分頁後要再選一次資料夾。</p>');
  const html = rows.join('') || '<span class="sm mute">還沒有安裝轉錄模型</span>';
  if (mdlHtml !== html) $('#mdlList').innerHTML = mdlHtml = html; // not under a finger for nothing
  $('#mdl0B').hidden = !!use && fa; // the first screen
  $('#mdl0B').textContent = use ? '加裝字幕對時模型' : got ? '繼續安裝轉錄模型' : '安裝轉錄模型';
  $('#mdl0T').innerHTML = use
    ? `<span class="ok">✓</span> 轉錄模型 ${use}B 已安裝${fa ? '，字幕對時模型已安裝' : ''}`
    : got
      ? '轉錄模型只下載到一半'
      : '';
  TX.fa = fa && !!use; // for the button in the export tab: it needs the word list of the other one
  UI.update();
}
$('#mdl0B').onclick = $('#mdlAdd').onclick = e => {
  if (TX.running || TX.lyric || TX.fetching || QWP) return toast('正在轉錄，完成後才能安裝模型');
  return modelCard(e?.currentTarget?.id === 'mdl0B').then(
    async r =>
      toast(
        [r.size && `轉錄模型 ${r.size}B`, r.fa && '字幕對時模型'].filter(Boolean).join('和') +
          '已安裝' +
          (!(await faHave())
            ? '，沒有裝字幕對時'
            : textUntimed().length
              ? '。已經轉錄的文字，到「匯出」的「MC 文字」按「對準字幕時間」'
              : '')
      ),
    () => {} // closed without one
  );
};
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
$('#mdlList').onclick = async e => {
  const { use, del } = e.target.closest('button')?.dataset || {};
  if (!use && !del) return;
  if (S.busy || TX.running || TX.lyric || TX.fetching || QWP) return toast('正在分析或轉錄，完成後才能更換或刪除模型');
  if (use) {
    mdlPick(use);
    TX.short = false;
    await dropQwen();
    toast(`之後用 ${use}B 轉錄。已經轉錄的文字不會變`);
    return renderModel();
  }
  const files = del === 'fa' ? [FA.file] : QW[del].files,
    gb = (await qwStored(files)) / 1e9,
    name = del === 'fa' ? '字幕對時模型' : `轉錄模型 ${del}B`;
  if (!confirm(`刪除${name}（${gb.toFixed(2)} GB）？\n已轉錄的文字和存檔都會留著，要再用時得重新下載。`)) return;
  try {
    if (del !== 'fa') await dropQwen();
    TX.short = false;
    await qwForget(files);
    toast(`已刪除${name}`);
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
