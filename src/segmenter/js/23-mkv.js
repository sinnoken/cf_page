/* ---------- Matroska and WebM (MKV, MKA, WebM) ----------
   The sound lies in small blocks, between those of the picture, and nothing in the file lists them all. So the file is gone through
   once when it is opened and the table is made here; after that it is read piece by piece like an MP4. Decoding the whole file
   instead takes 1.4 GB for an hour of stereo, twice over, and no browser does it for two hours.
   Returns null for what this does not read (no Matroska, sound that was packed a second time): the whole-file decoder may. */
const MKV = {
  head: 0x1a45dfa3,
  segment: 0x18538067,
  info: 0x1549a966,
  tracks: 0x1654ae6b,
  cluster: 0x1f43b675,
  time: 0xe7,
  simple: 0xa3,
  group: 0xa0,
  block: 0xa1
};
// a number of 1 to 8 bytes, the first of which says how many: [value, bytes, is it all ones: "not known"]
function vint(u, p) {
  const n = Math.clz32(u[p]) - 23;
  let v = u[p] & (0xff >> n),
    ones = v === 0xff >> n;
  for (let k = 1; k < n; k++) {
    v = v * 256 + u[p + k];
    ones = ones && u[p + k] === 0xff;
  }
  return [v, n, ones];
}
// the element at p: [its name, where its content starts, how long that is (Infinity: not written, as in live recordings)]; null: there is none
function ebml(u, p) {
  const n = Math.clz32(u[p]) - 23;
  if (!(n <= 4)) return null;
  let id = 0;
  for (let k = 0; k < n; k++) id = id * 256 + u[p + k];
  const [len, m, open] = vint(u, p + n);
  return m <= 8 ? [id, p + n + m, open ? Infinity : len] : null;
}
// every element from a to b: cb(name, start, end, u)
function kids(u, a, b, cb) {
  while (a < b) {
    const x = ebml(u, a);
    if (!x || x[1] + x[2] > b) break;
    cb(x[0], x[1], x[1] + x[2], u);
    a = x[1] + x[2];
  }
}
const ebmlInt = (u, a, b) => {
  let v = 0;
  for (; a < b; a++) v = v * 256 + u[a];
  return v;
};
const ebmlFloat = (u, a, b) => {
  const dv = new DataView(u.buffer, u.byteOffset + a, b - a);
  return b - a === 4 ? dv.getFloat32(0) : b - a === 8 ? dv.getFloat64(0) : 0;
};
/* a TrackEntry: { no, type (1 picture, 2 sound), codec, priv, each (seconds per frame, when it says), rate, ch, bits, w, h, odd (packed
   or encrypted once more, or AAC of 2005 without its description: not read here) } */
function mkvTrack(u, a, b) {
  const T = { rate: 8000, ch: 1, bits: 0 }; // the format's own defaults
  kids(u, a, b, (id, s, e) => {
    if (id === 0xd7) T.no = ebmlInt(u, s, e);
    else if (id === 0x83) T.type = ebmlInt(u, s, e);
    else if (id === 0x86) T.codec = String.fromCharCode(...u.subarray(s, e)).replace(/\0+$/, '');
    else if (id === 0x63a2) T.priv = u.slice(s, e);
    else if (id === 0x23e383) T.each = ebmlInt(u, s, e) / 1e9;
    else if (id === 0x6d80) T.odd = true;
    else if (id === 0xe1 || id === 0xe0)
      kids(u, s, e, (i, x, y) => {
        if (i === 0xb5) T.rate = ebmlFloat(u, x, y) || T.rate;
        else if (i === 0x9f) T.ch = ebmlInt(u, x, y);
        else if (i === 0x6264) T.bits = ebmlInt(u, x, y);
        else if (i === 0xb0) T.w = ebmlInt(u, x, y);
        else if (i === 0xba) T.h = ebmlInt(u, x, y);
      });
  });
  if (/^A_AAC/.test(T.codec) && !T.priv) T.odd = true;
  return T;
}
/* How a sound track is decoded: { cfg, raw?, len }, len being the samples in one packet (0: not the same for all, or not known).
   null: this browser cannot. */
async function mkvSound(T) {
  const pcm = /^A_PCM\/(INT|FLOAT)\/(LIT|BIG|IEEE)$/.exec(T.codec);
  if (pcm) {
    const raw = { rate: T.rate, ch: T.ch, bits: T.bits, float: pcm[1] === 'FLOAT', be: pcm[2] === 'BIG' };
    return (raw.float ? [32, 64] : [16, 24, 32]).includes(raw.bits)
      ? { raw, len: 0, cfg: { codec: 'pcm', sampleRate: raw.rate, numberOfChannels: raw.ch } }
      : null;
  }
  const name = mkvName(T.codec);
  if (!name) return null;
  const cfg = await pickCodec(name, T.priv, T.rate, T.ch),
    p = T.priv;
  let len = 0;
  if (name === 'mp4a') len = 1024;
  // FLAC: the smallest and the largest block, from the description at its start
  else if (name === 'flac' && p?.length > 12 && p[8] === p[10] && p[9] === p[11]) len = p[8] * 256 + p[9];
  else if (T.each) len = Math.round(T.each * T.rate);
  return cfg && { cfg, len };
}
// what the browser's decoder calls it; '' for the ones no browser knows (AC-3, DTS, Apple Lossless, …)
const mkvName = codec =>
  codec.startsWith('A_AAC')
    ? 'mp4a'
    : { A_OPUS: 'opus', A_VORBIS: 'vorbis', A_FLAC: 'flac', 'A_MPEG/L3': 'mp3' }[codec] || '';
/* The packets in a block that starts at s and ends at e: [[start, length], …]. Several may share one block ("lacing"); their sizes
   then stand in front: written out (Xiph), all alike, or as the difference to the one before (EBML). */
function mkvFrames(u, s, e, how) {
  if (!how) return [[s, e - s]];
  const n = u[s++] + 1,
    size = [];
  if (how === 2) for (let k = 1; k < n; k++) size.push((e - s) / n);
  else if (how === 1)
    for (let k = 1; k < n; k++) {
      let v = 0;
      do v += u[s];
      while (u[s++] === 255);
      size.push(v);
    }
  else
    for (let k = 1; k < n; k++) {
      const [v, m] = vint(u, s);
      size.push(k === 1 ? v : size[k - 2] + v - (2 ** (7 * m - 1) - 1));
      s += m;
    }
  size.push(e - s - size.reduce((a, b) => a + b, 0));
  return size.map(z => [(s += z) - z, z]);
}
/* What a sound track's packets become in the table: { offset, size, cts, duration }, in samples. A block's time is rounded to a
   millisecond; counting on from the packet before is exact, and is used as long as the two agree. When the length of a packet is
   not known (0), the blocks' times are all there is: see mkvLengths. */
function mkvTable(ts, how) {
  const sm = [],
    frame = how.raw ? (how.raw.bits >> 3) * how.raw.ch : 0;
  let next = NaN; // when the packet after the last one is due
  return {
    sm,
    // the packets of one block: where they lie, and its time in seconds
    add(from, frames, sec) {
      let t = Math.round(sec * ts);
      for (const [a, size] of frames) {
        const duration = frame ? size / frame : how.len,
          cts = duration && Math.abs(t - next) < ts / 200 ? next : t;
        sm.push({ offset: from + a, size, cts, duration });
        t = next = cts + duration;
      }
    }
  };
}
// Opus, Vorbis, MP3: a packet lasts what is usual from one block to the next. Packets that share a block all have its time so far
function mkvLengths(sm) {
  const first = [0],
    step = [];
  for (let k = 1; k < sm.length; k++) if (sm[k].cts !== sm[k - 1].cts) first.push(k);
  for (let g = 1; g < first.length && g < 2000; g++)
    step.push((sm[first[g]].cts - sm[first[g - 1]].cts) / (first[g] - first[g - 1]));
  const d = pct(step, 0.5) || 0;
  first.push(sm.length);
  for (let g = 1; g < first.length; g++)
    for (let k = first[g - 1]; k < first[g]; k++) {
      sm[k].cts += (k - first[g - 1]) * d;
      sm[k].duration = d;
    }
}
// onScan(share of the file gone through so far) may throw, to stop
async function openMKV(f, onScan) {
  if (ebml(await rb(f, 0, 12), 0)?.[0] !== MKV.head) return null;
  const NEAR = 4096; // so much from the start of an element is always in memory: more than the head of any block
  let u = new Uint8Array(0), // the part of the file in memory
    at = 0, // and where it starts
    stop = f.size,
    cut = false,
    scale = 1e6, // nanoseconds in one unit of time
    clock = 0, // the time of the cluster, in such units
    tracks = [],
    T = null, // the sound track that is read
    how = null,
    table = null,
    frames = 0; // of the picture
  for (let pos = 0; pos < stop; ) {
    if (pos < at || (pos + NEAR > at + u.length && at + u.length < f.size)) {
      onScan?.(pos / f.size);
      u = await rb(f, pos, 4e6);
      at = pos;
    }
    const x = ebml(u, pos - at);
    if (!x) {
      cut = true; // no element where one has to be: from here on the file is damaged
      break;
    }
    const [id, s, n] = x,
      end = at + s + n;
    if (id === MKV.head && table) break; // a second recording behind the first: players stop here too
    if (id === MKV.cluster && !table) {
      // the first sound: by now it is known which tracks there are. The first one that can be decoded is taken
      const L = tracks.filter(t => t.type === 2 && t.codec);
      if (tracks.length && !L.length) throw new Error('這個檔案沒有音軌');
      if (!L.length || L.some(t => t.odd)) return null;
      for (T of L) if ((how = await mkvSound(T))) break;
      if (!how)
        throw noCodec(
          f,
          mkvName(L[0].codec) || L[0].codec.replace(/^A_/, ''),
          tracks.some(t => t.type === 1)
        );
      table = mkvTable(T.rate, how);
    }
    if (id === MKV.segment || id === MKV.cluster || id === MKV.group) {
      // go in. Where they end is often not written, and it does not matter
      if (id === MKV.segment && n < Infinity) {
        stop = Math.min(stop, end);
        cut = end > f.size;
      }
      pos = at + s;
      continue;
    }
    if (n === Infinity) return null; // nothing else may leave its length open
    if (id === MKV.time) clock = ebmlInt(u, s, s + n);
    else if (id === MKV.simple || id === MKV.block) {
      const [no, m] = vint(u, s),
        p = s + m;
      if (no === T?.no)
        table.add(
          at,
          mkvFrames(u, p + 3, s + n, (u[p + 2] >> 1) & 3),
          ((clock + (((u[p] << 24) | (u[p + 1] << 16)) >> 16)) * scale) / 1e9
        );
      else if (tracks.find(t => t.no === no)?.type === 1) frames++;
    } else if (id === MKV.info)
      kids(await rb(f, at + s, n), 0, n, (i, a, b, v) => {
        if (i === 0x2ad7b1) scale = ebmlInt(v, a, b);
      });
    else if (id === MKV.tracks)
      kids(await rb(f, at + s, n), 0, n, (i, a, b, v) => {
        if (i === 0xae) tracks.push(mkvTrack(v, a, b));
      });
    pos = end;
  }
  if (!table) return null;
  const sm = table.sm;
  if (!sm.length) throw new Error('這個檔案的音軌是空的');
  if (how.raw) markHoles(sm, T.rate);
  else if (!how.len) mkvLengths(sm);
  // sound that starts late (a camera that turned the microphone on after the picture); under 0.1 s it is the encoder's own delay
  const ts = T.rate,
    first = sm[0].cts / ts,
    shift = Math.abs(first) < 0.1 ? 0 : Math.round(first * 1000) / 1000,
    z = sm[sm.length - 1],
    len = (z.cts + z.duration) / ts,
    V = tracks.find(t => t.type === 1);
  if (shift) for (const x of sm) x.cts -= first * ts;
  return soundSrc(f, sm, {
    ts,
    cfg: how.cfg,
    raw: how.raw,
    shift,
    cut,
    // the picture, as mp4box describes one: how many frames in what time
    vt: V &&
      (V.each || frames) && {
        nb_samples: V.each ? 1 : frames,
        duration: V.each || len,
        timescale: 1,
        track_width: V.w,
        track_height: V.h
      }
  });
}
