/* ---------- the export tab ---------- */
// the frame rate of this show; a rate that is not in the list is added to it
function setFps(f) {
  const el = $('#xFps'),
    v = String(f);
  if (![...el.options].some(o => o.value === v)) el.add(new Option(v, v));
  el.value = v;
}
// the timecode fields each format uses; the others need none
const TCF = { edl: ['xFps', 'xDf', 'x1h'], fcp: ['xFps'], csv: ['xFps'], srt: ['xFps'], vtt: ['xFps'] };
let expCache = { text: '', name: '', mime: '' };
// made only while the tab is open: the subtitles of a two-hour show take 60 ms, and every edit comes by here
function renderExp() {
  if ($('[data-pane="exp"]').hidden) return;
  const sc = scopes(),
    sel = $('#xScope'),
    old = sel.value;
  sel.innerHTML = sc.map((s, i) => `<option value="${i}">${esc(s.l)}</option>`).join('');
  sel.value = old && +old < sc.length ? old : '0';
  const s = sc[+sel.value],
    f = $('#xFmt').value,
    fps = UI.fps(),
    df = $('#xDf').checked && (fps === 29.97 || fps === 59.94),
    part = +sel.value;
  $('#xDf').disabled = !(fps === 29.97 || fps === 59.94);
  // only the fields and the note that matter for the chosen format
  // srt/vtt keep the frame rate (2-frame gaps between subtitles) but not the timecode options
  $$('[data-pane=exp] .xtc').forEach(l => (l.hidden = !(TCF[f] || []).includes(l.querySelector('input,select').id)));
  $('#xNote').textContent =
    {
      yt: '整場會在每組前面列出組名（在「段落」裡可以改成團名），組名沒有時間碼，不影響章節。選某一組時，時間從那組開頭算起。',
      edl: 'Resolve：時間軸按右鍵 › 時間軸 › 匯入 › 時間軸標記。',
      fcp: 'Final Cut Pro：檔案 › 匯入 › XML（實驗性）。',
      rsv: 'Resolve：執行 Workspace › Scripts › 演出分段器_標記，貼上這裡的內容（從時間軸開頭算起）。',
      csv: 'Premiere Pro 不能直接匯入標記，可用這份表格對照。',
      txt: '照演出順序排，每段 MC 標時間，歌曲位置插入歌名（填了歌單才有）。適合拿去摘要或翻譯。',
      ai: '按「複製」，貼到能上網搜尋的 AI。它會先查出團名、成員名、歌名給你確認，你回覆「開始」才校正。文字太長時，範圍改選一組一組貼。',
      srt: '只有 MC 的字幕，時間對齊原影片（不受範圍起點影響）。照 Netflix 字幕規則排版：每行中文 16、日文 13、英文 42 字以內，最多兩行，用上面的影格率補齊字幕間隔。可上傳到 YouTube。',
      vtt: '只有 MC 的字幕，時間對齊原影片（不受範圍起點影響）。排版規則同 SRT，也是影片上顯示的字幕。',
      seg: '給剪輯用：每段音樂、講話、觀眾、安靜各一條，從頭顯示到尾，頭尾就是剪接點。Resolve：匯入後拖到另一條字幕軌，對齊時間軸開頭；剪完把這條軌刪掉。時間對齊原影片，所以請先放字幕再剪。'
    }[f] || '';
  $$('[data-pane=exp] .xtk').forEach(l => (l.hidden = ['txt', 'ai', 'srt', 'vtt', 'seg'].includes(f)));
  $('[data-pane=exp] .xai').hidden = f !== 'ai';
  if (f === 'ai' && document.activeElement !== $('#xInfo')) $('#xInfo').value = aiInfo();
  $$('[data-pane=exp] .xsn').forEach(l => (l.hidden = !['srt', 'vtt'].includes(f)));
  const x =
      f === 'json'
        ? {
            text: S.blocks.length ? JSON.stringify(project()) : '',
            name: `${baseName()}${part ? `_part${part}` : ''}.json`,
            mime: 'application/json',
            warn: []
          }
        : exportText(f, s, {
            fps,
            df,
            hour: $('#x1h').checked,
            talk: $('#xTalk').checked,
            part,
            info: $('#xInfo').value
          }),
    w = [...x.warn];
  $('#xOut').value = f === 'json' ? '（專案檔包含分析曲線，請直接下載。之後可用「載入專案檔」打開。）' : x.text;
  const long = [0, ...S.parts].map((t, i) => [i, ((S.parts[i] ?? S.dur) - t) / 60]).filter(([, m]) => m > cfg().pmax);
  if (
    S.parts.length &&
    long.length &&
    !cfg().parts &&
    !S.partsManual &&
    !['ai', 'txt', 'srt', 'vtt'].includes($('#xFmt').value)
  )
    w.push(long.map(([i, m]) => `${partName(i)} ${Math.round(m)} 分鐘`).join('、') + '，比希望的長度長');
  if (S.busy) w.unshift('分析尚未完成，接點之後還會再調整');
  $('#xWarn').textContent = w.join('；');
  expCache = x;
}
// what the user knows about the event, for the AI. Kept for the show it was typed for, the latest one only
let AIINFO = null;
function aiInfo(v) {
  const key = S.key || S.projFile?.name || '';
  try {
    if (v != null) localStorage.setItem('seg:aiInfo', JSON.stringify((AIINFO = { key, v })));
    AIINFO ||= JSON.parse(localStorage.getItem('seg:aiInfo') || 'null');
  } catch (_) {} // no storage: kept until the page closes
  return AIINFO?.key === key ? AIINFO.v || '' : '';
}
$('#xInfo').oninput = e => {
  aiInfo(e.target.value);
  renderExp();
};
$('#mcAi').onclick = () => {
  $('#xFmt').value = 'ai';
  renderExp();
  $('#xInfo').focus();
};
['xScope', 'xFmt', 'xFps', 'xDf', 'xTalk', 'x1h'].forEach(id => $('#' + id).addEventListener('change', renderExp));
// these also change the subtitles on the video
['xFps', 'xSound'].forEach(id => $('#' + id).addEventListener('change', () => (renderExp(), capsUpdate())));
$('#xCopy').onclick = async () => {
  try {
    await navigator.clipboard.writeText(expCache.text);
    toast('已複製');
  } catch (e) {
    $('#xOut').select();
    toast('請按 Ctrl+C 複製');
  }
};
$('#xDl').onclick = () => {
  if (!expCache.text) return;
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([expCache.text], { type: expCache.mime + ';charset=utf-8' }));
  a.download = expCache.name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  if (expCache.mime === 'application/json') SAVED.lost = false; // the edits are in the downloaded project file
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
};
