/* ---------- text output: WebVTT, SRT, transcript (pure text from the blocks) ---------- */
function vttTime(t) {
  const ms = Math.round(t * 1000),
    h = Math.floor(ms / 3600000),
    m = Math.floor(ms / 60000) % 60,
    s = Math.floor(ms / 1000) % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`;
}
function allLines(a = 0, z = Infinity) {
  const o = [];
  for (const b of S.blocks) if (b.type === 'talk') for (const l of textOf(b)) if (l.s >= a - 0.5 && l.s < z) o.push(l);
  return o.sort((x, y) => x.s - y.s);
}
/* subtitle cues: each talk block's sentences laid out by 53-subs (Netflix line lengths, two lines,
   BudouX breaks, minimum duration, 2-frame chaining at the video's frame rate). The video captions and
   the SRT/VTT export use the same cues. */
function allCues(a = 0, z = Infinity) {
  const fps = UI.fps(), // the export tab's frame rate
    o = [];
  for (const b of S.blocks)
    if (b.type === 'talk') {
      const L = textOf(b);
      if (L.length)
        for (const c of subCues(L, b.text.lang || 'auto', { fps })) if (c.s >= a - 0.5 && c.s < z) o.push(c);
    }
  return o.sort((x, y) => x.s - y.s);
}
function vttText(a, z) {
  return (
    'WEBVTT\n\n' +
    allCues(a, z)
      .map(c => `${vttTime(c.s)} --> ${vttTime(c.e)}\n${c.text}\n`)
      .join('\n')
  );
}
function srtText(a, z) {
  return allCues(a, z)
    .map((c, i) => `${i + 1}\n${vttTime(c.s).replace('.', ',')} --> ${vttTime(c.e).replace('.', ',')}\n${c.text}\n`)
    .join('\n');
}
function txtText(a, z) {
  const o = [(S.file?.name || S.projFile?.name || '') + (S.dur ? '　' + fmt(S.dur) : ''), ''];
  let k = 0,
    m = 0;
  S.blocks.forEach(b => {
    if (b.type === 'song') k++;
    if (b.e <= a || b.s >= z) return;
    if (b.type === 'song') o.push(`—— 第 ${k} 首${b.name ? '：' + b.name : ''} ——`);
    else if (b.type === 'talk') {
      m++;
      const L = textOf(b);
      o.push(`[${fmt(b.s)}] ${b.name || 'MC ' + m}${L.length ? '' : '　（尚未轉錄）'}`);
      for (const l of L) o.push(l.t);
      o.push('');
    }
  });
  return o.join('\n').replace(/\n{3,}/g, '\n\n');
}
