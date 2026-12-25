// Readers for what the app exports, written from the formats' own rules and not from the app's code,
// and random shows to export. Used by export.test.mjs and timecode.test.mjs.

// frames per second as editing programs count them: "29.97" is 30000/1001
export const realFps = f => ({ 23.976: 24000 / 1001, 29.97: 30000 / 1001, 59.94: 60000 / 1001 })[f] || f;

/* SMPTE timecode → frame number. Non-drop counts round(fps) frames per second. Drop-frame (the ; before the frames) leaves out
   frame numbers 00 and 01 (00–03 at 59.94) at the start of every minute that is not a multiple of ten. */
export function framesOf(label, fps) {
  const m = /^(\d\d):(\d\d):(\d\d)([:;])(\d\d)$/.exec(label);
  if (!m) throw new Error('not a timecode: ' + label);
  const [h, mi, s, f] = [m[1], m[2], m[3], m[5]].map(Number),
    nom = Math.round(fps),
    drop = m[4] === ';' ? (nom === 60 ? 4 : 2) : 0;
  if (mi > 59 || s > 59 || f >= nom) throw new Error('impossible timecode: ' + label);
  if (drop && s === 0 && mi % 10 && f < drop) throw new Error('this drop-frame timecode does not exist: ' + label);
  const mins = h * 60 + mi;
  return (mins * 60 + s) * nom + f - drop * (mins - Math.floor(mins / 10));
}

const clock = (t, sep) => {
  const m = new RegExp(`^(\\d+):(\\d\\d):(\\d\\d)\\${sep}(\\d\\d\\d)$`).exec(t);
  if (!m) throw new Error('not a time: ' + t);
  return +m[1] * 3600 + +m[2] * 60 + +m[3] + +m[4] / 1000;
};
// SubRip: number, times, text, blank line
export function readSrt(text) {
  if (!text.trim()) return [];
  return text.replace(/\n$/, '').split('\n\n').map((c, i) => {
    const l = c.split('\n'),
      t = /^(\S+) --> (\S+)$/.exec(l[1]);
    if (l[0] !== String(i + 1) || !t || l.length < 3 || l.slice(2).some(x => !x.trim())) throw new Error('bad SRT cue ' + (i + 1) + ': ' + JSON.stringify(c));
    return { s: clock(t[1], ','), e: clock(t[2], ','), text: l.slice(2).join('\n') };
  });
}
export function readVtt(text) {
  const [head, ...cues] = text.replace(/\n+$/, '').split('\n\n');
  if (head !== 'WEBVTT') throw new Error('WebVTT starts with WEBVTT');
  return cues.filter(Boolean).map(c => {
    const l = c.split('\n'),
      t = /^(\S+) --> (\S+)$/.exec(l[0]),
      body = l.slice(1).join('\n');
    if (!t || !body || /-->/.test(body) || /<|&(?!amp;|lt;|gt;)/.test(body)) throw new Error('bad WebVTT cue: ' + JSON.stringify(c));
    return { s: clock(t[1], '.'), e: clock(t[2], '.'), text: body.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&') };
  });
}
// RFC 4180: fields in quotes may hold commas, line breaks and doubled quotes
export function readCsv(text) {
  const rows = [[]];
  let f = '', q = false, i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  for (; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') (f += '"'), i++;
      else if (c === '"') q = false;
      else f += c;
    } else if (c === '"' && f === '') q = true;
    else if (c === '"') throw new Error('quote inside an unquoted CSV field');
    else if (c === ',') (rows.at(-1).push(f), (f = ''));
    else if (c === '\r' && text[i + 1] === '\n') (rows.at(-1).push(f), (f = ''), rows.push([]), i++);
    else f += c;
  }
  if (q) throw new Error('CSV ends inside quotes');
  rows.at(-1).push(f);
  return rows;
}
/* CMX3600 as DaVinci Resolve writes timeline markers: an event line (source in/out, record in/out) and a note line
   " |C:colour |M:name |D:frames" */
export function readEdl(text, fps) {
  const [title, fcm, blank, ...rest] = text.split('\n'),
    drop = fcm === 'FCM: DROP FRAME';
  if (!/^TITLE: \S/.test(title) || (!drop && fcm !== 'FCM: NON-DROP FRAME') || blank !== '') throw new Error('bad EDL heading');
  const ev = [];
  for (let i = 0; i < rest.length; i++) {
    if (!rest[i]) continue;
    const m = /^(\d{3})  001      V     C        (\S{11}) (\S{11}) (\S{11}) (\S{11})  $/.exec(rest[i]),
      n = /^ \|C:(\w+) \|M:([^|]*) \|D:(\d+)$/.exec(rest[++i] || '');
    if (!m || !n) throw new Error('bad EDL event: ' + JSON.stringify(rest.slice(i - 1, i + 1)));
    if ([2, 3, 4, 5].some(k => (m[k][8] === ';') !== drop)) throw new Error('timecode style does not match the FCM line: ' + m[0]);
    ev.push({ no: +m[1], in: framesOf(m[4], fps), out: framesOf(m[5], fps), srcIn: m[2], recIn: m[4], srcOut: m[3], recOut: m[5], color: n[1], name: n[2], frames: +n[3] });
  }
  return { title: title.slice(7), drop, ev };
}
/* XML: tags balance, attributes are quoted, no bare & or <. Returns every element as { tag, at: attributes (unescaped) } */
export function readXml(text) {
  const un = s => {
      if (/&(?!(?:amp|lt|gt|quot|apos);)/.test(s) || s.includes('<')) throw new Error('bare & or < in ' + JSON.stringify(s));
      return s.replace(/&(amp|lt|gt|quot|apos);/g, (_, k) => ({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })[k]);
    },
    all = [],
    open = [];
  let i = 0;
  const body = text.replace(/^<\?xml [^?]*\?>\n/, '').replace(/^<!DOCTYPE \w+>\n/, '');
  while (i < body.length) {
    const lt = body.indexOf('<', i);
    if (lt < 0) { un(body.slice(i)); break; }
    un(body.slice(i, lt));
    const m = /^<(\/?)([\w-]+)((?:\s+[\w-]+="[^"<]*")*)\s*(\/?)>/.exec(body.slice(lt));
    if (!m) throw new Error('bad tag at ' + JSON.stringify(body.slice(lt, lt + 60)));
    if (m[1]) {
      if (open.pop() !== m[2]) throw new Error('closing tag out of place: ' + m[2]);
    } else {
      const at = {};
      for (const a of m[3].matchAll(/([\w-]+)="([^"]*)"/g)) at[a[1]] = un(a[2]);
      all.push({ tag: m[2], at });
      if (!m[4]) open.push(m[2]);
    }
    i = lt + m[0].length;
  }
  if (open.length) throw new Error('unclosed: ' + open.join());
  return all;
}
// FCPXML rational time "n/ds" or "ns" → [n, d]
export const ratio = s => {
  const m = /^(\d+)(?:\/(\d+))?s$/.exec(s);
  if (!m) throw new Error('not a rational time: ' + s);
  return [+m[1], +(m[2] || 1)];
};

/* ---- random shows ---- */
export function rng(seed) {
  let a = seed >>> 0;
  const r = () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  r.int = (a, b) => a + Math.floor(r() * (b - a + 1));
  r.pick = L => L[Math.floor(r() * L.length)];
  return r;
}
export const NAMES = ['', '', 'Opening', '夜に駆ける', '小幸運（Live）', 'A, B & C', 'He said "hi"', "Rock'n'Roll", '<b>bold</b>', 'a|b', '100% 純', 'tab\there', '  spaces  ', '=SUM(A1)', '愛 / 恨', 'É-ñ ♪'];
const r1 = t => Math.round(t * 10) / 10;
/* a show the way the app holds one: blocks from 0 to the end without gaps, times to a tenth of a second,
   some named, some parts starting at a block */
export function randomShow(seed, dur) {
  const r = rng(seed),
    blocks = [];
  let t = 0;
  while (t < dur) {
    const type = r.pick(['song', 'song', 'song', 'talk', 'talk', 'crowd', 'quiet']),
      len = type === 'song' ? r.int(15, 4200) / 10 + (r() < 0.5 ? 200 : 0) : r.int(15, 1500) / 10;
    let e = r1(t + len);
    if (dur - e < 3) e = dur;
    const b = { id: blocks.length + 1, type, s: t, e, name: r.pick(NAMES).trim(), conf: r() < 0.3 ? r.int(40, 99) / 100 : 1 };
    if (type === 'song' && r() < 0.2) b.lyric = r.pick(['啦啦啦', 'la, "la"\nla', '<3 & more']);
    blocks.push(b);
    t = e;
  }
  const starts = blocks.slice(1).map(b => b.s).filter(s => s > 60 && s < dur - 60),
    parts = starts.filter(() => r() < 3 / Math.max(3, starts.length)),
    pn = {};
  if (parts.length && r() < 0.5) pn[parts[0].toFixed(1)] = '下半場 <2>';
  return { blocks, parts, pn, dur };
}
