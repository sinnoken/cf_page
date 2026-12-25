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
    if (b.type === 'talk') for (const c of talkCues(b, fps)) if (c.s >= a - 0.5 && c.s < z) o.push(c);
  o.sort((x, y) => x.s - y.s);
  keepApart(o, 2 / fps);
  return UI.soundCues() ? withSounds(o, a, z, fps) : o;
}
/* the subtitles of one talk. Laying them out is the slow part (60 ms for the talks of a two-hour show), so they are kept until
   something they are made from changes */
const CUES = new Map(); // block id → { key, cues }
function talkCues(b, fps) {
  const L = textOf(b),
    lang = textHow(b).lang || 'auto',
    key = JSON.stringify([fps, lang, L.map(l => [l.s, l.e, l.t, l.flag, l.w])]);
  let c = CUES.get(b.id);
  if (c?.key !== key) {
    if (CUES.size > 2000) CUES.clear(); // of blocks and shows long gone
    CUES.set(b.id, (c = { key, cues: L.length ? subCues(L, lang, { fps }) : [] }));
  }
  return c.cues.map(q => ({ ...q })); // keepApart moves the ends
}
// 53-subs spaces the subtitles of one block; the last one of a block can still reach into the next block's first
function keepApart(o, gap) {
  for (let i = 0; i + 1 < o.length; i++) {
    const q = o[i],
      n = o[i + 1];
    if (q.e <= n.s - gap + 0.002) continue;
    if (n.s - q.s < 0.2 && n.e > q.s) n.s = (q.s + n.e) / 2; // they start together: half the time each
    q.e = Math.max(q.s + 0.05, n.s - gap);
  }
}
/* for viewers: 4 s of ♪ title ♪ where a song starts and ［掌聲］ where the audience does, never over a spoken line */
function withSounds(talk, a, z, fps) {
  const gap = 2 / fps,
    o = [...talk];
  for (const b of S.blocks) {
    if ((b.type !== 'song' && b.type !== 'crowd') || b.e <= a || b.s >= z) continue;
    const before = talk.filter(c => c.s < b.s + 0.01 && c.e > b.s - gap).at(-1),
      s = before ? before.e + gap : b.s,
      next = talk.find(c => c.s >= s - 0.002),
      e = Math.min(s + 4, b.e, next ? next.s - gap : Infinity);
    if (e - s < 5 / 6) continue; // too short to read
    const t = b.type === 'crowd' ? '［掌聲］' : `♪ ${b.name || '音樂'} ♪`;
    o.push(...subCues([{ s, e, t }], 'auto', { fps }));
  }
  return o.sort((x, y) => x.s - y.s);
}
/* for editing: every segment as one subtitle over its whole length, so its ends are the places to cut */
function segSrt(a = 0, z = Infinity) {
  let k = 0;
  const o = [];
  for (const b of S.blocks) {
    if (b.type === 'song') k++;
    if (b.e <= a || b.s >= z) continue;
    const n = b.name ? ' ' + b.name : '',
      t = {
        song: `［音樂］第 ${k} 首${n}`,
        talk: `［講話］${b.name}`,
        crowd: `［觀眾］${b.name}`,
        quiet: `［安靜］${Math.round(b.e - b.s)} 秒${n}`
      }[b.type];
    o.push({ s: b.s, e: b.e, text: t });
  }
  return srtOf(o);
}
function vttText(a, z) {
  return (
    'WEBVTT\n\n' +
    allCues(a, z)
      .map(
        c =>
          `${vttTime(c.s)} --> ${vttTime(c.e)}\n${c.text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}\n`
      )
      .join('\n')
  );
}
const srtText = (a, z) => srtOf(allCues(a, z));
function srtOf(cues) {
  return cues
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
