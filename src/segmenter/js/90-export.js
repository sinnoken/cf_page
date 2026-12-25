/* ---------- export ---------- */
function scopes() {
  const p = [0, ...S.parts, S.dur],
    o = [{ a: 0, b: S.dur, l: '整場' }];
  if (S.parts.length)
    for (let i = 0; i < p.length - 1; i++)
      o.push({ a: p[i], b: p[i + 1], l: `${partName(i)}（${fmt(p[i])}–${fmt(p[i + 1])}）` });
  return o;
}
function items(a, b, talk) {
  const o = [];
  let k = 0;
  S.blocks.forEach((x, i) => {
    if (x.type === 'song') k++;
    if (x.e <= a + 1 || x.s >= b - 1) return;
    if (x.type === 'song') o.push({ t: Math.max(a, x.s), e: Math.min(b, x.e), n: songTitle(i, k), k: 'song' });
    else if (x.type === 'talk' && talk)
      o.push({ t: Math.max(a, x.s), e: Math.min(b, x.e), n: x.name || 'MC', k: 'talk' });
  });
  return o;
}
function ytText(a, b, talk, warn) {
  let it = items(a, b, talk).map(x => ({ t: x.t - a, n: x.n, k: x.k }));
  if (!it.length || it[0].t >= 10) it.unshift({ t: 0, n: '開場', k: 'x' });
  else it[0].t = 0;
  const o = [];
  for (const x of it) {
    const p = o[o.length - 1];
    if (p && x.t - p.t < 10) {
      if (p.k === 'talk' && p.t > 0) {
        o.pop();
        o.push(x);
      }
      continue;
    }
    o.push(x);
  }
  while (o.length > 1 && b - a - o[o.length - 1].t < 10) o.pop();
  if (o.length < 3) warn.push('YouTube 至少需要 3 個章節才會顯示');
  const long = b - a >= 3600;
  return o.map(x => `${long ? fmtH(x.t) : fmt(x.t)} ${x.n}`).join('\n');
}
function fmtP(t) {
  t = Math.max(0, Math.round(t * 10) / 10);
  const w = Math.floor(t),
    d = Math.round((t - w) * 10);
  return fmt(w) + '.' + d;
}
function fmtH(t) {
  t = Math.round(t);
  return `${Math.floor(t / 3600)}:${pad(Math.floor((t % 3600) / 60))}:${pad(t % 60)}`;
}
// frames per second as editing programs count them: 29.97 is 30000/1001, so a mark three hours in still lands on its frame
const realFps = fps => ({ 23.976: 24000 / 1001, 29.97: 30000 / 1001, 59.94: 60000 / 1001 })[fps] || fps,
  frameAt = (t, fps) => Math.round(t * realFps(fps));
const tc = (t, fps, df, hour) => tcOf(frameAt(t, fps), fps, df, hour);
function tcOf(f, fps, df, hour) {
  const nom = Math.round(fps);
  if (df) {
    const d = fps > 40 ? 4 : 2,
      fpm = nom * 60 - d,
      fp10 = fpm * 10 + d,
      D = Math.floor(f / fp10),
      M = f % fp10;
    f += 9 * d * D + (M > d ? d * Math.floor((M - d) / fpm) : 0);
  }
  const fr = f % nom,
    s = Math.floor(f / nom) % 60,
    m = Math.floor(f / (nom * 60)) % 60,
    h = Math.floor(f / (nom * 3600)) + (hour ? 1 : 0);
  return `${pad(h)}:${pad(m)}:${pad(s)}${df ? ';' : ':'}${pad(fr)}`;
}
function edl(a, b, talk, fps, df, hour) {
  const name = (S.file?.name || S.projFile?.name || 'concert').replace(/\.[^.]+$/, '');
  const ev = [];
  let n = 1;
  const add = (t, len, colr, lbl) => {
    const f = frameAt(t - a, fps), // the event is one frame long, whatever the rounding
      i1 = tcOf(f, fps, df, hour),
      i2 = tcOf(f + 1, fps, df, hour),
      num = String(n++).padStart(3, '0');
    ev.push(
      `${num}  001      V     C        ${i1} ${i2} ${i1} ${i2}  \n |C:${colr} |M:${lbl.replace(/\|/g, '/')} |D:${Math.max(1, frameAt(len, fps))}`
    );
  };
  const marks = [
    ...items(a, b, talk).map(x => ({
      t: x.t,
      len: x.e - x.t,
      c: x.k === 'song' ? 'ResolveColorBlue' : 'ResolveColorGreen',
      n: x.n
    })),
    ...S.parts
      .filter(t => t > a && t < b)
      .map(t => ({ t, len: 1 / fps, c: 'ResolveColorRed', n: partName(S.parts.indexOf(t) + 1) }))
  ].sort((x, y) => x.t - y.t);
  for (const m of marks) add(m.t, m.len, m.c, m.n);
  return `TITLE: ${name}\nFCM: ${df ? 'DROP FRAME' : 'NON-DROP FRAME'}\n\n${ev.join('\n\n')}\n`;
}
function fcp(a, b, talk, fps) {
  const FD = {
    23.976: [1001, 24000],
    24: [100, 2400],
    25: [100, 2500],
    29.97: [1001, 30000],
    30: [100, 3000],
    50: [100, 5000],
    59.94: [1001, 60000],
    60: [100, 6000]
  }[fps] || [100, Math.round(fps * 100)];
  const R = t => `${frameAt(t, fps) * FD[0]}/${FD[1]}s`,
    x = s => esc(s).replace(/'/g, '&apos;'),
    nm = S.file?.name || S.projFile?.name || 'concert.mp4',
    dur = b - a;
  const mk = items(a, b, talk)
    .map(i =>
      i.k === 'song'
        ? `<chapter-marker start="${R(i.t)}" duration="${FD[0]}/${FD[1]}s" value="${x(i.n)}" posterOffset="0s"/>`
        : `<marker start="${R(i.t)}" duration="${FD[0]}/${FD[1]}s" value="${x(i.n)}"/>`
    )
    .join('\n          ');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE fcpxml>\n<fcpxml version="1.9">\n  <resources>\n    <format id="r1" frameDuration="${FD[0]}/${FD[1]}s" width="${S.vw}" height="${S.vh}"/>\n    <asset id="r2" name="${x(nm)}" start="0s" duration="${R(S.dur)}" hasVideo="1" hasAudio="1" format="r1">\n      <media-rep kind="original-media" src="file:///${encodeURIComponent(nm)}"/>\n    </asset>\n  </resources>\n  <library>\n    <event name="演出分段">\n      <project name="${x(nm.replace(/\.[^.]+$/, ''))}">\n        <sequence format="r1" duration="${R(dur)}" tcStart="0s" tcFormat="NDF">\n          <spine>\n            <asset-clip ref="r2" offset="0s" name="${x(nm)}" start="${R(a)}" duration="${R(dur)}" format="r1" tcFormat="NDF">\n          ${mk}\n            </asset-clip>\n          </spine>\n        </sequence>\n      </project>\n    </event>\n  </library>\n</fcpxml>\n`;
}
/* plain lines for the Resolve marker script: start, duration (seconds), Resolve colour, name, note */
function rsv(a, b, talk) {
  const cl = x =>
      String(x ?? '')
        .replace(/[\t\r\n]+/g, ' ')
        .trim(),
    o = ['#演出分段器 標記 v1'];
  let k = 0;
  S.blocks.forEach((x, i) => {
    if (x.type === 'song') k++;
    if (x.e <= a + 1 || x.s >= b - 1) return;
    const s0 = Math.max(a, x.s) - a,
      d = Math.min(b, x.e) - Math.max(a, x.s);
    if (x.type === 'song') {
      const unc = i > 0 && S.blocks[i - 1].type === 'song' && x.conf < 0.6;
      o.push(
        [
          s0.toFixed(2),
          d.toFixed(2),
          unc ? 'Yellow' : 'Blue',
          cl(songTitle(i, k)),
          cl(
            (unc ? '接點不確定（信心 ' + Math.round(x.conf * 100) + '%）' : '') +
              (x.lyric ? ' 歌詞：' + x.lyric.slice(0, 80) : '')
          )
        ].join('\t')
      );
    } else if (x.type === 'talk' && talk)
      o.push([s0.toFixed(2), d.toFixed(2), 'Green', cl(x.name || 'MC'), ''].join('\t'));
  });
  S.parts
    .filter(t => t > a && t < b)
    .forEach(t => o.push([(t - a).toFixed(2), '0', 'Red', cl(partName(S.parts.indexOf(t) + 1)), ''].join('\t')));
  return o.join('\n');
}
function csv(a, b, fps) {
  const q = s => `"${String(s).replace(/"/g, '""')}"`,
    r = [['類型', '歌曲編號', '名稱', '開始', '結束', '長度', '開始時間碼', '信心', '歌詞片段'].map(q).join(',')];
  let k = 0;
  S.blocks.forEach(x => {
    if (x.type === 'song') k++;
    if (x.e <= a + 1 || x.s >= b - 1) return;
    const s = Math.max(a, x.s) - a,
      e = Math.min(b, x.e) - a;
    r.push(
      [
        TYPES[x.type],
        x.type === 'song' ? k : '',
        x.name,
        fmt(s),
        fmt(e),
        fmt(e - s),
        tc(s, fps, false, false),
        x.type === 'song' ? Math.round(x.conf * 100) + '%' : '',
        x.lyric || ''
      ]
        .map(q)
        .join(',')
    );
  });
  S.parts
    .filter(t => t > a && t < b)
    .forEach(t =>
      r.push(
        [
          q(partName(S.parts.indexOf(t) + 1)),
          '',
          '',
          q(fmt(t - a)),
          '',
          '',
          q(tc(t - a, fps, false, false)),
          '',
          ''
        ].join(',')
      )
    );
  return '﻿' + r.join('\r\n');
}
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
function renderExp() {
  const sc = scopes(),
    sel = $('#xScope'),
    old = sel.value;
  sel.innerHTML = sc.map((s, i) => `<option value="${i}">${esc(s.l)}</option>`).join('');
  sel.value = old && +old < sc.length ? old : '0';
  const s = sc[+sel.value],
    f = $('#xFmt').value,
    fps = +$('#xFps').value || S.fps || 30,
    df = $('#xDf').checked && (fps === 29.97 || fps === 59.94),
    talk = $('#xTalk').checked,
    w = [];
  $('#xDf').disabled = !(fps === 29.97 || fps === 59.94);
  // only the fields and the note that matter for the chosen format
  // srt/vtt keep the frame rate (2-frame gaps between subtitles) but not the timecode options
  $$('[data-pane=exp] .xtc').forEach(
    l => (l.hidden = !(TCF[f] || []).includes(l.querySelector('input,select').id))
  );
  $('#xNote').textContent =
    {
      yt: '選某一個分段時，時間從該分段開頭算起。',
      edl: 'Resolve：時間軸按右鍵 › 時間軸 › 匯入 › 時間軸標記。',
      fcp: 'Final Cut Pro：檔案 › 匯入 › XML（實驗性）。',
      rsv: 'Resolve：執行 Workspace › Scripts › 演出分段器_標記，貼上這裡的內容（從時間軸開頭算起）。',
      csv: 'Premiere Pro 不能直接匯入標記，可用這份表格對照。',
      txt: '照演出順序排，每段 MC 標時間，歌曲位置插入歌名（填了歌單才有）。適合拿去摘要或翻譯。',
      srt: '只有 MC 的字幕，時間對齊原影片（不受範圍起點影響）。照 Netflix 字幕規則排版：每行中文 16、日文 13、英文 42 字以內，最多兩行，用上面的影格率補齊字幕間隔。可上傳到 YouTube。',
      vtt: '只有 MC 的字幕，時間對齊原影片（不受範圍起點影響）。排版規則同 SRT，也是影片上顯示的字幕。',
      seg: '給剪輯用：每段音樂、講話、觀眾、安靜各一條，從頭顯示到尾，頭尾就是剪接點。Resolve：匯入後拖到另一條字幕軌，對齊時間軸開頭；剪完把這條軌刪掉。時間對齊原影片，所以請先放字幕再剪。'
    }[f] || '';
  $$('[data-pane=exp] .xtk').forEach(l => (l.hidden = ['txt', 'srt', 'vtt', 'seg'].includes(f)));
  $$('[data-pane=exp] .xsn').forEach(l => (l.hidden = !['srt', 'vtt'].includes(f)));
  const base =
    (S.file?.name || S.projFile?.name || 'concert').replace(/\.[^.]+$/, '') +
    (sc.length > 1 && +sel.value ? `_part${sel.value}` : '');
  let t = '',
    ext = 'txt',
    mime = 'text/plain';
  if (!S.blocks.length) t = '';
  else if (f === 'yt') t = ytText(s.a, s.b, talk, w);
  else if (f === 'edl') {
    t = edl(s.a, s.b, talk, fps, df, $('#x1h').checked);
    ext = 'edl';
  } else if (f === 'fcp') {
    t = fcp(s.a, s.b, talk, fps);
    ext = 'fcpxml';
    mime = 'application/xml';
  } else if (f === 'csv') {
    t = csv(s.a, s.b, fps);
    ext = 'csv';
    mime = 'text/csv';
  } else if (f === 'rsv') {
    t = rsv(s.a, s.b, talk);
    ext = 'txt';
  } else if (f === 'txt') {
    t = txtText(s.a, s.b);
    if (!allLines(s.a, s.b).length) w.push('還沒有 MC 文字：先按上面的「轉錄」');
  } else if (f === 'srt' || f === 'vtt') {
    t = f === 'srt' ? srtText(s.a, s.b) : vttText(s.a, s.b);
    ext = f;
    mime = f === 'vtt' ? 'text/vtt' : 'application/x-subrip';
    if (!allLines(s.a, s.b).length) w.push('還沒有 MC 文字：先按上面的「轉錄」');
  } else if (f === 'seg') {
    t = segSrt(s.a, s.b);
    ext = 'srt';
    mime = 'application/x-subrip';
  } else {
    t = JSON.stringify(project());
    ext = 'json';
    mime = 'application/json';
  }
  $('#xOut').value = f === 'json' ? '（專案檔包含分析曲線，請直接下載。之後可用「載入專案檔」打開。）' : t;
  if (S.busy) w.unshift('分析尚未完成，接點之後還會再調整');
  $('#xWarn').textContent = w.join('；');
  expCache = {
    text: t,
    name: `${base}${f === 'yt' ? '_chapters' : ['txt', 'srt', 'vtt'].includes(f) ? '_mc' : f === 'seg' ? '_segments' : ''}.${ext}`,
    mime
  };
}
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
