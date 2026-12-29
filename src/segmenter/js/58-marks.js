/* ---------- what the user takes along: chapters, markers, tables ----------
   Text from the blocks for YouTube, DaVinci Resolve, Final Cut Pro and spreadsheets (subtitles and the transcript: 54-textout). */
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
    if (isSong(x)) k++;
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
  const long = b - a >= 3600,
    L = [];
  // above the first chapter of each part its name, without a time: YouTube only reads the lines that start with one
  let last = -1;
  for (const x of o) {
    const k = S.parts.filter(p => p <= x.t + a + 0.5).length;
    if (S.parts.some(p => p > a && p < b) && k !== last) L.push(...(L.length ? [''] : []), partName(k));
    last = k;
    L.push(`${long ? fmtH(x.t) : fmt(x.t)} ${x.n}`);
  }
  return L.join('\n');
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
  return `TITLE: ${baseName()}\nFCM: ${df ? 'DROP FRAME' : 'NON-DROP FRAME'}\n\n${ev.join('\n\n')}\n`;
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
    if (isSong(x)) k++;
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
    if (isSong(x)) k++;
    if (x.e <= a + 1 || x.s >= b - 1) return;
    const s = Math.max(a, x.s) - a,
      e = Math.min(b, x.e) - a;
    r.push(
      [
        x.type === 'song' && !isSong(x) ? 'SE' : TYPES[x.type],
        isSong(x) ? k : '',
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
// the recording's name without its ending
const baseName = () => (S.file?.name || S.projFile?.name || 'concert').replace(/\.[^.]+$/, '');
/* every format of the export tab except the project file (that is project()). [a, b): the stretch; part: 0 for the whole show.
   → the text, the name and type of its file, and what the user should know about it */
function exportText(f, { a, b }, { fps, df, hour, talk, part, info = '' }) {
  const warn = [],
    out = (tail, mime, text) => ({ text, name: baseName() + (part ? `_part${part}` : '') + tail, mime, warn });
  if (!S.blocks.length) return out('.txt', 'text/plain', '');
  if (['txt', 'ai', 'srt', 'vtt'].includes(f) && !allLines(a, b).length)
    warn.push('還沒有 MC 文字：先按上面的「轉錄」');
  if (f === 'yt') return out('_chapters.txt', 'text/plain', ytText(a, b, talk, warn));
  if (f === 'edl') return out('.edl', 'text/plain', edl(a, b, talk, fps, df, hour));
  if (f === 'fcp') return out('.fcpxml', 'application/xml', fcp(a, b, talk, fps));
  if (f === 'csv') return out('.csv', 'text/csv', csv(a, b, fps));
  if (f === 'rsv') return out('.txt', 'text/plain', rsv(a, b, talk));
  if (f === 'txt') return out('_mc.txt', 'text/plain', txtText(a, b));
  const todo = S.blocks.filter(x => x.type === 'talk' && x.e > a && x.s < b && !textOf(x).length).length;
  if (f === 'ai' && todo && !warn.length) warn.push(`還有 ${todo} 段講話沒轉錄，不在裡面`);
  if (f === 'ai') return out('_mc_ai.txt', 'text/plain', aiText(a, b, info));
  if (f === 'srt') return out('_mc.srt', 'application/x-subrip', srtText(a, b));
  if (f === 'vtt') return out('_mc.vtt', 'text/vtt', vttText(a, b));
  if (f === 'seg') return out('_segments.srt', 'application/x-subrip', segSrt(a, b));
  throw new Error('unknown format ' + f);
}
