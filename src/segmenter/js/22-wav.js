/* ---------- WAV and AIFF ----------
   Plain numbers behind a short header, so they are read piece by piece like a camera's uncompressed sound (21-pcm): no size limit,
   nothing kept in memory, and the full model gets its real 32 kHz instead of 16 kHz stretched. Decoding the whole file took 3 GB
   for 40 minutes of 24-bit sound. Returns null for what this does not read (ADPCM, A-law, 8-bit, …): the whole-file decoder may. */
async function openWav(f) {
  const h = await rb(f, 0, 12),
    kind = four(h, 8),
    wav = ['RIFF', 'RF64', 'BW64'].includes(four(h, 0)) && kind === 'WAVE',
    le = wav;
  if (!wav && !(four(h, 0) === 'FORM' && (kind === 'AIFF' || kind === 'AIFC'))) return null;
  let P = null,
    data = null,
    ds64 = null;
  // the chunks, in whatever order: the format, the sound, and for files over 4 GB the real sizes
  for (let pos = 12; pos + 8 <= f.size && !(P && data); ) {
    const c = await rb(f, pos, 8),
      ty = four(c, 0);
    let size = new DataView(c.buffer).getUint32(4, le),
      a = pos + 8;
    if (ty === 'ds64') ds64 = new DataView((await rb(f, a, 24)).buffer);
    else if (ty === 'fmt ' || ty === 'COMM') {
      P = (wav ? wavFormat : aiffFormat)(await rb(f, a, Math.min(size, 40)), kind);
      if (!P) return null;
    } else if (ty === 'data' || ty === 'SSND') {
      if (!wav) {
        const skip = 8 + new DataView((await rb(f, a, 4)).buffer).getUint32(0);
        a += skip;
        size -= skip;
      } else if (size === 0xffffffff && ds64) size = Number(ds64.getBigUint64(8, true));
      // a recorder that was cut off never wrote the size, and over 4 GB the field is too small for it: the sound goes to the end of the file
      if (size <= 0 || size === 0xffffffff || (!ds64 && f.size > 0xffffffff)) size = f.size - a;
      data = [a, size];
    }
    pos = a + size + (size & 1);
  }
  if (!P || !data) return null;
  const frame = (P.bits >> 3) * P.ch,
    frames = Math.floor(data[1] / frame),
    step = Math.round(P.rate / 4),
    sm = [];
  for (let k = 0; k < frames; k += step) {
    const n = Math.min(step, frames - k);
    sm.push({ offset: data[0] + k * frame, size: n * frame, cts: k, duration: n });
  }
  if (!sm.length) throw new Error('這個檔案的音軌是空的');
  return soundSrc(f, sm, {
    ts: P.rate,
    raw: P,
    shift: 0,
    full: frames / P.rate,
    cfg: { codec: 'pcm', sampleRate: P.rate, numberOfChannels: P.ch }
  });
}
// `fmt `: whole numbers (1), floats (3), or "extensible" (0xFFFE), which names one of the two further on. The width is that of the
// container (24 bits may sit in 4 bytes)
function wavFormat(b) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length < 16) return null;
  let tag = dv.getUint16(0, true);
  if (tag === 0xfffe && b.length >= 26) tag = dv.getUint16(24, true);
  const ch = dv.getUint16(2, true),
    P = {
      rate: dv.getUint32(4, true),
      ch,
      bits: ch ? (dv.getUint16(12, true) / ch) * 8 : 0,
      float: tag === 3,
      be: false
    };
  return (tag === 1 || tag === 3) && P.rate >= 1000 && (P.float ? [32, 64] : [16, 24, 32]).includes(P.bits) ? P : null;
}
// `COMM`: big-endian unless AIFC says `sowt`; the rate is an 80-bit float
function aiffFormat(b, kind) {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  if (b.length < 18) return null;
  const how = kind === 'AIFC' && b.length >= 22 ? four(b, 18).toLowerCase() : 'none',
    P = {
      rate: (dv.getUint32(10) * 2 ** 32 + dv.getUint32(14)) * 2 ** ((dv.getUint16(8) & 0x7fff) - 16446),
      ch: dv.getUint16(0),
      bits: Math.ceil(dv.getUint16(6) / 8) * 8,
      float: how[0] === 'f',
      be: how !== 'sowt'
    };
  return ['none', 'twos', 'sowt', 'fl32', 'fl64'].includes(how) &&
    P.ch &&
    P.rate >= 1000 &&
    (P.float ? [32, 64] : [16, 24, 32]).includes(P.bits)
    ? P
    : null;
}
