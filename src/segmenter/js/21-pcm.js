/* ---------- uncompressed sound in MOV/MP4 ----------
   Cameras and recorders (Sony XAVC S, Panasonic, Fuji, Nikon, anything set to "LPCM") store the sound as plain numbers. mp4box does
   not count such a track as sound, and it makes one object per audio frame (3 GB for ten minutes), so these tracks are hidden from
   it and read here: the description (stsd), the table (stts, stsc, stco/co64, stsz) and the numbers themselves. What comes out has
   the shape of a compressed track (src.sm) and a stand-in for the decoder, so that reading, holes and cut-off files work as for AAC. */
const UNCOMPRESSED = [
  'sowt',
  'twos',
  'in24',
  'in32',
  'fl32',
  'fl64',
  'lpcm',
  'ipcm',
  'fpcm',
  'raw ',
  'NONE',
  'ulaw',
  'alaw'
];
const four = (u, a) => String.fromCharCode(u[a], u[a + 1], u[a + 2], u[a + 3]);
/* every sound track of a moov, in the order of the file: { at: where the word "trak" stands, id, fmt, ts, len, elst, stsd, stts, … }
   (the boxes as [start, end) of their content) */
function soundTraks(u) {
  const dv = new DataView(u.buffer, u.byteOffset, u.byteLength),
    L = [],
    into = (a, b, want, cb) => boxes(u, a, b, (ty, s, e) => (want === '*' || ty === want) && cb(s, e, ty));
  into(0, u.length, 'moov', (ms, me) =>
    into(ms, me, 'trak', (s, e) => {
      const T = { at: s - 4 };
      into(s, e, 'tkhd', x => (T.id = dv.getUint32(x + (u[x] ? 20 : 12))));
      into(s, e, 'edts', (a, b) => into(a, b, 'elst', (x, y) => (T.elst = [x, y])));
      into(s, e, 'mdia', (a, b) => {
        into(a, b, 'hdlr', x => (T.hdlr = four(u, x + 8)));
        into(a, b, 'mdhd', x => {
          T.ts = dv.getUint32(x + (u[x] ? 20 : 12));
          T.len = u[x] ? Number(dv.getBigUint64(x + 24)) : dv.getUint32(x + 16);
        });
        into(a, b, 'minf', (x, y) => into(x, y, 'stbl', (p, q) => into(p, q, '*', (g, h, ty) => (T[ty] = [g, h]))));
      });
      if (T.hdlr !== 'soun' || !T.stsd || T.stsd[1] - T.stsd[0] < 16) return;
      T.fmt = four(u, T.stsd[0] + 12);
      L.push(T);
    })
  );
  return L;
}
// rate and channels of a description of version 2 (any codec), else null
function soundV2(u, T) {
  if (!T) return null;
  const dv = new DataView(u.buffer, u.byteOffset, u.byteLength),
    a = T.stsd[0] + 8;
  return T.fmt !== 'ipcm' && T.fmt !== 'fpcm' && a + 72 <= T.stsd[1] && dv.getUint16(a + 16) === 2
    ? { rate: dv.getFloat64(a + 40), ch: dv.getUint32(a + 48) }
    : null;
}
/* How the numbers are stored: { rate, ch, bits, float, be }, or { bad: why } for a kind that is not read here.
   QuickTime has three versions of the description; in version 2 the real values stand behind the old header. Byte order: the name
   says it (sowt little, twos big), or `enda` inside `wave` (in24, in32, fl32, fl64), or the flags (lpcm), or `pcmC` (ipcm, fpcm). */
function pcmFormat(u, T) {
  const dv = new DataView(u.buffer, u.byteOffset, u.byteLength),
    a = T.stsd[0] + 8,
    end = Math.min(T.stsd[1], a + dv.getUint32(a)),
    fmt = T.fmt,
    iso = fmt === 'ipcm' || fmt === 'fpcm',
    ver = iso ? 0 : dv.getUint16(a + 16),
    P = {
      rate: dv.getUint32(a + 32) / 65536,
      ch: dv.getUint16(a + 24),
      bits: dv.getUint16(a + 26),
      float: fmt[0] === 'f',
      be: true
    };
  let p = a + 36 + (ver === 1 ? 16 : 0),
    flags = 0,
    enda = 0,
    pcmC = null;
  if (ver === 2) {
    P.v2 = true;
    P.rate = dv.getFloat64(a + 40);
    P.ch = dv.getUint32(a + 48);
    P.bits = dv.getUint32(a + 56);
    flags = dv.getUint32(a + 60);
    p = a + 72;
  }
  const walk = (s, e) =>
    boxes(u, s, e, (ty, x, y) => {
      if (ty === 'wave') walk(x, y);
      else if (ty === 'enda') enda = dv.getUint16(x);
      else if (ty === 'pcmC') pcmC = [u[x + 4], u[x + 5]];
    });
  walk(p, end);
  if (fmt === 'sowt') P.be = false;
  else if (fmt === 'lpcm') {
    P.float = !!(flags & 1);
    P.be = !!(flags & 2);
    if (flags & 32) return { bad: '各聲道分開存放' };
  } else if (iso) {
    if (!pcmC) return { bad: '缺少格式說明' };
    P.be = !(pcmC[0] & 1);
    P.bits = pcmC[1];
  } else if (/^(in|fl)\d\d$/.test(fmt)) {
    // in24, in32, fl32, fl64: the name says how wide
    P.be = enda !== 1;
    P.bits = +fmt.slice(2);
  } else if (fmt !== 'twos') return { bad: `${fmt.trim()} ${P.bits} 位元` }; // 8-bit, µ-law and the like: old telephone and game formats
  if (!P.bits || !(P.float ? [32, 64] : [16, 24, 32]).includes(P.bits))
    return { bad: fmt.trim() + (P.bits ? ` ${P.bits} 位元` : '') };
  if (!(P.rate >= 1000) || !P.ch) return { bad: '取樣率或聲道數不明' };
  return P;
}
/* The table of an uncompressed track as pieces of at most a quarter of a second: { offset, size, cts, duration, hole? }, times in the
   track's own units. Read as ffmpeg reads it: when stts is one run of length 1, a sample is one frame (whatever stsz says: old
   QuickTime writes 1 there). Otherwise a sample is a packet: its bytes from stsz, its time from stts; when it lasts longer than
   its frames, sound is missing after it. */
function pcmTable(u, T, P) {
  const dv = new DataView(u.buffer, u.byteOffset, u.byteLength),
    n32 = (b, k) => dv.getUint32(b[0] + k),
    co = T.co64 || T.stco;
  if (!T.stts || !T.stsc || !co || !T.stsz) return [];
  const runs = []; // [how many samples, how long each]
  for (let k = 0, n = n32(T.stts, 4); k < n; k++) runs.push([n32(T.stts, 8 + 8 * k), n32(T.stts, 12 + 8 * k)]);
  const frame = (P.bits >> 3) * P.ch,
    sizes = n32(T.stsz, 4) ? null : T.stsz[0] + 12, // a size for each sample, else all alike
    B = (runs.length === 1 && runs[0][1] === 1) || n32(T.stsz, 4) === 1 ? frame : n32(T.stsz, 4);
  if (!runs.length || (!sizes && B % frame)) return [];
  const total = n32(T.stsz, 8),
    chunks = n32(co, 4),
    sm = [];
  let t = 0,
    ri = 0,
    left = runs[0][0], // samples left in this stts run
    k = 0, // samples done
    hole = 0;
  for (let e = 0, ne = n32(T.stsc, 4); e < ne; e++) {
    const c0 = n32(T.stsc, 8 + 12 * e),
      c1 = e + 1 < ne ? n32(T.stsc, 8 + 12 * (e + 1)) : chunks + 1,
      each = n32(T.stsc, 12 + 12 * e);
    for (let c = c0; c < c1 && c <= chunks; c++) {
      let offset = T.co64 ? Number(dv.getBigUint64(co[0] + 8 * c)) : n32(co, 4 + 4 * c);
      for (let n = Math.min(each, total - k); n > 0; ) {
        while (!left && ri + 1 < runs.length) left = runs[++ri][0];
        if (!left) return sm; // stts has no time for the rest
        const len = runs[ri][1],
          one = sizes ? dv.getUint32(sizes + 4 * k) : B,
          real = (one / frame / P.rate) * T.ts, // how long the sound of one sample is
          m = sizes || Math.abs(len - real) > 0.5 ? 1 : Math.min(n, left, Math.max(1, Math.floor(T.ts / 4 / len))),
          x = { offset, size: one * m, cts: t, duration: Math.round(real * m) };
        if (hole) x.hole = 1;
        hole = len - real > T.ts / 10;
        sm.push(x);
        offset += x.size;
        t += len * m;
        k += m;
        n -= m;
        left -= m;
      }
    }
  }
  return sm;
}
// one channel of interleaved numbers as floats: only the channel that is listened to is converted
function pcmPlane(u, P, c, m) {
  const B = P.bits >> 3,
    step = B * P.ch,
    le = !P.be,
    dv = new DataView(u.buffer, u.byteOffset, u.byteLength),
    n = m.length;
  let p = c * B;
  if (P.float) for (let k = 0; k < n; k++, p += step) m[k] = B === 4 ? dv.getFloat32(p, le) : dv.getFloat64(p, le);
  else if (B === 2) for (let k = 0; k < n; k++, p += step) m[k] = dv.getInt16(p, le) / 32768;
  else if (B === 4) for (let k = 0; k < n; k++, p += step) m[k] = dv.getInt32(p, le) / 2147483648;
  else if (le)
    for (let k = 0; k < n; k++, p += step) m[k] = (((u[p] | (u[p + 1] << 8) | (u[p + 2] << 16)) << 8) >> 8) / 8388608;
  else
    for (let k = 0; k < n; k++, p += step) m[k] = ((((u[p] << 16) | (u[p + 1] << 8) | u[p + 2]) << 8) >> 8) / 8388608;
}
/* in place of an AudioDecoder (see getDec): a "packet" is a piece of the table, what comes out looks like AudioData */
function pcmDecoder(src) {
  const P = src.raw,
    o = { h: null, err: null };
  return {
    o,
    state: 'configured',
    decode({ timestamp, data }) {
      const n = Math.floor(data.length / ((P.bits >> 3) * P.ch));
      o.h?.({
        numberOfFrames: n,
        numberOfChannels: P.ch,
        sampleRate: P.rate,
        timestamp,
        copyTo: (m, { planeIndex }) => pcmPlane(data, P, planeIndex, m),
        close() {}
      });
    },
    async flush() {},
    close() {}
  };
}
/* what openMP4 needs of an uncompressed track: { sm, ts, cfg, raw, full, edits }; throws when it is a kind that cannot be read */
function pcmTrack(u, T, fragmented, f, how) {
  const P = pcmFormat(u, T),
    no = why =>
      needsFfmpeg(
        f,
        `這個檔案的聲音是未壓縮的 ${T.fmt.trim()}，但${why}，這裡讀不了。可以${how === 'keep' ? '只把音軌轉成 AAC、影片不重新編碼' : '先轉成 AAC'}`,
        how
      );
  if (['raw ', 'NONE', 'ulaw', 'alaw'].includes(T.fmt)) throw noCodec(f, T.fmt.trim(), how === 'keep'); // old telephone and game formats
  if (P.bad) throw no(`是少見的存法（${P.bad}）`);
  /* What the description says about width and rate is often not what was written: version 1 says 16 bits for in24 and fl32, a
     version 2 entry has placeholders in the old fields, ffmpeg 6 calls 24-bit ipcm 32-bit, and the old rate field ends at 65535.
     The table knows: the size of a frame when stsz gives one, and with one frame per sample the track's time base is the rate. */
  const dv = new DataView(u.buffer, u.byteOffset, u.byteLength),
    wide = T.stsz ? dv.getUint32(T.stsz[0] + 4) / P.ch : 0,
    perFrame = T.stts && dv.getUint32(T.stts[0] + 4) === 1 && dv.getUint32(T.stts[0] + 12) === 1;
  if ((P.float ? [4, 8] : [2, 3, 4]).includes(wide)) P.bits = wide * 8;
  if (perFrame && !P.v2) P.rate = T.ts;
  const sm = pcmTable(u, T, P);
  if (!sm.length && !fragmented && T.stsz && !dv.getUint32(T.stsz[0] + 8)) throw new Error('這個檔案的音軌是空的');
  if (!sm.length) throw no(fragmented ? '存成一小段一小段' : '取樣表的寫法很少見');
  const entries = [];
  if (T.elst)
    for (
      let k = 0, v = u[T.elst[0]], p = T.elst[0] + 8, n = dv.getUint32(T.elst[0] + 4);
      k < n && p + (v ? 20 : 12) <= T.elst[1];
      k++, p += v ? 20 : 12
    )
      entries.push(
        v
          ? { segment_duration: Number(dv.getBigUint64(p)), media_time: Number(dv.getBigInt64(p + 8)) }
          : { segment_duration: dv.getUint32(p), media_time: dv.getInt32(p + 4) }
      );
  return {
    sm,
    ts: T.ts,
    raw: P,
    full: T.len / T.ts,
    edits: { edts: { elst: { entries } } },
    cfg: { codec: 'pcm', sampleRate: P.rate, numberOfChannels: P.ch }
  };
}
