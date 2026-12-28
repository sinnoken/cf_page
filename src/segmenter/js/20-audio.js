/* ---------- audio sources ---------- */
/* a file that could be read when it was picked and cannot any more: the browser only says so in English and without a way out.
   It refuses for good once the file was changed, so only picking it again helps */
function fileGone(e) {
  return /^(NotReadableError|NotFoundError)$/.test(e?.name)
    ? new Error('讀不到這個檔案了：它被移動、改過，或所在的磁碟已經退出。請重新開啟這個檔案')
    : e;
}
/* A file whose sound cannot be read: say what it is and give the ffmpeg line that makes one that can, with the file's own name.
   The line is also in .cmd, so that the page can offer to copy it. how: 'keep' the picture (copied) and make the sound AAC,
   'sound' only as M4A, 'mp4' everything as it is into an MP4. Names in double quotes work in PowerShell, cmd and a Unix shell,
   except with " $ or ` in them: then a stand-in name is shown. */
function shellName(f) {
  const ext = (f.name.match(/\.[^.]+$/) || [''])[0],
    name = /["$`]/.test(f.name) ? '輸入檔' + ext : f.name;
  return { name, base: name.slice(0, name.length - ext.length), ext: ext.toLowerCase() };
}
function needsFfmpeg(f, why, how) {
  const { name, base, ext } = shellName(f),
    cmd =
      `ffmpeg -i "${name}" ` +
      {
        keep: `-c:v copy -c:a aac -b:a 192k "${base}_aac.mp4"`,
        sound: `-vn -c:a aac -b:a 192k "${base}${ext === '.m4a' ? '_aac' : ''}.m4a"`,
        mp4: `-c copy "${base}${ext === '.mp4' ? '_new' : ''}.mp4"` // never onto itself
      }[how];
  return Object.assign(new Error(`${why}：${cmd}`), { cmd });
}
async function rb(f, p, n) {
  try {
    return new Uint8Array(await f.slice(p, p + n).arrayBuffer());
  } catch (e) {
    throw fileGone(e);
  }
}
function snapFps(f) {
  const L = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60];
  let b = L[0];
  for (const x of L) if (Math.abs(x - f) < Math.abs(b - f)) b = x;
  return Math.abs(b - f) < 0.6 ? b : Math.round(f * 1000) / 1000;
}
/* fragmented MP4: build the sample table (offset, size, time) from every moof's traf/tfhd/tfdt/trun, with the trex defaults from moov */
function boxes(u, a, b, cb) {
  const dv = new DataView(u.buffer, u.byteOffset, u.byteLength);
  while (a + 8 <= b) {
    let sz = dv.getUint32(a);
    const ty = String.fromCharCode(u[a + 4], u[a + 5], u[a + 6], u[a + 7]);
    let h = 8;
    if (sz === 1) {
      sz = Number(dv.getBigUint64(a + 8));
      h = 16;
    } else if (sz === 0) sz = b - a;
    if (sz < h || a + sz > b) break;
    cb(ty, a + h, a + sz, dv);
    a += sz;
  }
}
/* t0: where the table in moov ends, for a first moof that does not say its time */
function fragSamples(moovB, moofs, tid, t0 = 0) {
  const D = {};
  const walk = (u, a, b) =>
    boxes(u, a, b, (ty, s, e, dv) => {
      if (ty === 'moov' || ty === 'mvex') walk(u, s, e);
      else if (ty === 'trex' && dv.getUint32(s + 4) === tid)
        ((D.dur = dv.getUint32(s + 12)), (D.size = dv.getUint32(s + 16)));
    });
  walk(moovB, 0, moovB.length);
  const sm = [];
  let t = t0;
  for (const [pos, u] of moofs)
    boxes(u, 0, u.length, (ty, s, e) => {
      if (ty !== 'moof') return;
      boxes(u, s, e, (ty2, s2, e2) => {
        if (ty2 !== 'traf') return;
        let ok = false,
          base = pos,
          next = -1, // where the run before this one ended: a run that names no place goes on from there
          dd = D.dur || 1024,
          ds = D.size || 0;
        boxes(u, s2, e2, (t3, a, b, dv) => {
          const fl = dv.getUint32(a) & 0xffffff;
          if (t3 === 'tfhd') {
            let p = a + 4;
            ok = dv.getUint32(p) === tid;
            p += 4;
            if (fl & 1) {
              base = Number(dv.getBigUint64(p));
              p += 8;
            }
            if (fl & 2) p += 4;
            if (fl & 8) {
              dd = dv.getUint32(p);
              p += 4;
            }
            if (fl & 16) {
              ds = dv.getUint32(p);
              p += 4;
            }
          } else if (t3 === 'tfdt' && ok)
            t = dv.getUint8(a) === 1 ? Number(dv.getBigUint64(a + 4)) : dv.getUint32(a + 4);
          else if (t3 === 'trun' && ok) {
            const n = dv.getUint32(a + 4);
            let p = a + 8,
              off = next < 0 ? base : next;
            if (fl & 1) {
              off = base + dv.getInt32(p);
              p += 4;
            }
            if (fl & 4) p += 4;
            for (let i = 0; i < n; i++) {
              let du = dd,
                sz = ds,
                co = 0;
              if (fl & 0x100) {
                du = dv.getUint32(p);
                p += 4;
              }
              if (fl & 0x200) {
                sz = dv.getUint32(p);
                p += 4;
              }
              if (fl & 0x400) p += 4;
              if (fl & 0x800) {
                co = dv.getInt32(p);
                p += 4;
              }
              sm.push({ offset: off, size: sz, cts: t + co, duration: du });
              off += sz;
              t += du;
            }
            next = off;
          }
        });
      });
    });
  return sm;
}
async function openMP4(f) {
  const h0 = await rb(f, 0, 12);
  const t0 = String.fromCharCode(...h0.subarray(4, 8));
  if (!['ftyp', 'moov', 'wide', 'free', 'mdat', 'skip'].includes(t0)) return null;
  if (!window.MP4Box) await loadScript(MP4_URL);
  const parts = [],
    moofs = [];
  let pos = 0,
    media = false,
    moov = false,
    moovB = null;
  while (pos + 8 <= f.size) {
    const h = await rb(f, pos, 16),
      dv = new DataView(h.buffer, h.byteOffset, h.byteLength);
    let size = dv.getUint32(0);
    const type = String.fromCharCode(h[4], h[5], h[6], h[7]);
    if (size === 1) size = Number(dv.getBigUint64(8));
    else if (size === 0) size = f.size - pos;
    if (size < 8 || !/^[\x20-\x7e]{4}$/.test(type)) break;
    if (type === 'mdat') media = true;
    if (type === 'moof') moofs.push([pos, await rb(f, pos, size)]); // fragmented MP4 (YouTube/DASH downloads): the sample table is spread over the moof boxes
    if (type === 'ftyp' || type === 'moov') {
      const b = await rb(f, pos, size);
      parts.push(b);
      if (type === 'moov') {
        moov = true;
        moovB = b;
      }
    }
    pos += size;
  }
  // the table of where everything lies is written last: without it no program can read the file, so no advice to convert it
  if (!moov && media)
    throw new Error(
      '這個影片不完整：沒有下載完，或錄影時中斷了，缺少讀取需要的索引。請重新下載，或先用修復工具（例如 untrunc）處理'
    );
  if (!moov) return null;
  const tot = parts.reduce((a, p) => a + p.length, 0),
    ab = new ArrayBuffer(tot),
    u = new Uint8Array(ab),
    snd = soundTraks(moovB);
  let o = 0;
  for (const p of parts) {
    u.set(p, o);
    // uncompressed sound is read by 21-pcm; mp4box would make an object for every audio frame, so it gets to see a `free` box instead
    if (p === moovB) for (const T of snd) if (UNCOMPRESSED.includes(T.fmt)) u.set([102, 114, 101, 101], o + T.at);
    o += p.length;
  }
  ab.fileStart = 0;
  const mp = MP4Box.createFile();
  let info = null;
  mp.onReady = i => {
    info = i;
  };
  mp.onError = () => {};
  mp.appendBuffer(ab);
  mp.flush();
  if (!info) throw needsFfmpeg(f, '讀不懂這個 MP4，檔案可能不完整。可以先重新封裝再開', 'mp4');
  const vt = info.videoTracks[0];
  if (snd[0] && UNCOMPRESSED.includes(snd[0].fmt))
    // the first sound track decides, as for compressed sound; when it is of a kind that is not read, a later one may do
    try {
      const R = pcmTrack(moovB, snd[0], moofs.length, f, vt ? 'keep' : 'sound');
      return await soundSrc(f, R.sm, { ...R, shift: editShift(R.edits, mp.moov.mvhd.timescale, R.ts), vt });
    } catch (e) {
      if (!info.audioTracks[0]) throw e;
    }
  const at = info.audioTracks[0];
  // a sound track of a kind mp4box does not know (Apple Lossless, …) is still a sound track: name it
  if (!at) throw snd[0] ? noCodec(f, snd[0].fmt.trim(), vt) : new Error('這個檔案沒有音軌');
  const trak = mp.getTrackById(at.id);
  let sm = trak.samples || [];
  if (moofs.length) {
    // fragmented: the table is in the moof boxes. Some recorders put the first piece in moov (ffmpeg without empty_moov): the rest follows it
    const z = sm[sm.length - 1],
      end = z ? z.cts + z.duration : 0;
    sm = sm.concat(fragSamples(moovB, moofs, at.id, end).filter(x => x.cts >= end));
  }
  if (!sm.length)
    throw moofs.length
      ? needsFfmpeg(f, '讀不懂這個 MP4，檔案可能不完整。可以先重新封裝再開', 'mp4')
      : new Error('這個檔案的音軌是空的');
  const dsi = d => {
    if (!d) return null;
    if (d.tag === 5 && d.data) return d.data;
    for (const x of d.descs || []) {
      const r = dsi(x);
      if (r) return r;
    }
    return null;
  };
  let desc = null;
  for (const e of trak.mdia.minf.stbl.stsd.entries) {
    try {
      if (e.esds) desc = dsi(e.esds.esd);
    } catch (_) {}
  }
  if (!('AudioDecoder' in window)) throw new Error('這個瀏覽器讀不了影片的聲音，請改用 Chrome 或 Edge');
  // QuickTime's version 2 description keeps the real rate and channels where mp4box does not look
  const v2 = soundV2(
      moovB,
      snd.find(T => T.id === at.id)
    ),
    cfg = await pickCodec(at.codec || 'mp4a', desc, v2?.rate || at.audio.sample_rate, v2?.ch || at.audio.channel_count);
  if (!cfg) throw noCodec(f, at.codec, vt);
  const ts = trak.mdia.mdhd.timescale;
  return soundSrc(f, sm, {
    ts,
    cfg,
    shift: editShift(trak, mp.moov.mvhd.timescale, ts),
    full: at.duration > 0 ? at.duration / at.timescale : 0,
    frag: moofs.length,
    vt
  });
}
/* The part of opening that compressed and uncompressed sound share: how the sound lies in the file, what is missing at its end,
   where it starts. o: ts, cfg, shift, full (the length the file states, 0 = unknown), frag (number of moof boxes), vt (the picture),
   raw (uncompressed: its format; its holes are already marked), cut (known to be incomplete) */
function soundSrc(f, sm, o) {
  const { ts, cfg, shift, vt } = o;
  let runs = 0,
    gap = 0,
    end = -1;
  for (const x of sm) {
    if (x.offset !== end) {
      runs++;
      if (end >= 0) gap += Math.max(0, x.offset - end);
    }
    end = x.offset + x.size;
  }
  const layout = {
    audioRunSec: +((sm[sm.length - 1].cts + 1024) / ts / runs).toFixed(3),
    gapKB: +(gap / Math.max(1, runs - 1) / 1024).toFixed(0),
    runs
  };
  const whole = sm.filter(x => x.offset + x.size <= f.size),
    cut = o.cut || whole.length < sm.length; // the table promises more than the file holds: a download that stopped, a card pulled too early
  if (!whole.length) throw new Error('這個檔案不完整，沒有可以讀的聲音');
  sm = o.raw ? whole : markHoles(whole, ts);
  const last = sm[sm.length - 1],
    dur = (o.full > 0 && !o.frag && !cut ? o.full : (last.cts + (last.duration || 1024)) / ts) + shift;
  if (shift) for (const x of sm) x.cts += shift * ts;
  return listenTo({
    kind: 'mp4',
    file: f,
    sm,
    layout,
    frag: o.frag || undefined,
    st: { reads: 0, bytes: 0, ms: 0 },
    notes: cut ? [`這個檔案不完整（可能沒有下載完），只能分析到 ${fmt(dur)}`] : [], // for the user, once the file is shown
    ts,
    cfg,
    raw: o.raw,
    sr: cfg.sampleRate,
    dur,
    shift,
    fps: vt && vt.duration ? vt.nb_samples / (vt.duration / vt.timescale) : null,
    w: vt ? vt.track_width : null,
    h: vt ? vt.track_height : null
  });
}
// src.chan: the channel every reader takes (0 = the first). Asked once, when the file is opened
async function listenTo(src) {
  // the number of channels is counted in what the decoder puts out: HE-AAC v2 states one and gives two
  src.chan = 0;
  src.chan = await findChan(src.dur, async (t, E) => {
    const o = { e: [], n: 0 };
    await readMP4(src, t, t + CHAN.len, null, { energy: o });
    o.e.forEach((e, c) => (E[c] = e / o.n));
  });
  if (src.chan) src.notes.push(chanNote(src.chan, Math.max(src.chan + 1, src.cfg.numberOfChannels)));
  return src;
}
/* Packets missing in the middle (a recorder that dropped out, a stream that stalled): mark the sample after each hole of more than
   0.1 s. A table in moov cannot say "nothing here", it gives the sample before the hole a long duration; fragments just jump. */
function markHoles(sm, ts) {
  for (let k = 1; k < sm.length; k++) {
    const d = sm[k].cts - sm[k - 1].cts;
    if (d - Math.min(sm[k - 1].duration || d, sm[k].duration || d) > ts / 10) sm[k].hole = 1;
  }
  return sm;
}
/* Where the player puts the start of the sound, in seconds: the empty edits before it, less what the first real edit skips
   (measured in Chrome: it plays by these). Under 0.1 s it is the encoder's own delay, about 20 ms, and left as it always was. */
function editShift(trak, movieTs, ts) {
  let t = 0;
  for (const e of trak.edts?.elst?.entries || []) {
    if (e.media_time >= 0) {
      t -= e.media_time / ts;
      break;
    }
    t += e.segment_duration / movieTs;
  }
  return Math.abs(t) < 0.1 ? 0 : Math.round(t * 1000) / 1000;
}
/* try the codec string from the file, then likely equivalents (AAC profile from AudioSpecificConfig, HE-AAC core, MP3 in MP4) */
async function pickCodec(codec, desc, sr, ch) {
  const L = [codec],
    c = codec.toLowerCase();
  if (/^mp4a(\.40)?/.test(c) && !/^mp4a\.(6b|69|a5|a6)/.test(c)) {
    if (desc && desc.length >= 2) {
      let aot = desc[0] >> 3;
      if (aot === 31) aot = 32 + (((desc[0] & 7) << 3) | (desc[1] >> 5));
      if (aot) L.push('mp4a.40.' + aot);
    }
    L.push('mp4a.40.2', 'mp4a.40.5', 'mp4a.40.29');
  }
  if (/^mp4a\.(6b|69)/.test(c) || c === '.mp3' || c === 'mp3') L.push('mp3', 'mp4a.6b', 'mp4a.69');
  if (c === 'opus') L.push('opus');
  for (const x of [...new Set(L)])
    for (const withDesc of desc ? [true, false] : [false]) {
      const cfg = { codec: x, sampleRate: sr, numberOfChannels: ch };
      if (withDesc) cfg.description = desc;
      try {
        if ((await AudioDecoder.isConfigSupported(cfg)).supported) return cfg;
      } catch (_) {}
    }
  return null;
}
// .codec: openSound may still try to decode the whole file
const noCodec = (f, codec, vt) =>
  Object.assign(
    needsFfmpeg(
      f,
      `瀏覽器無法解碼這個檔案的聲音（${codec}）。可以${vt ? '只把音軌轉成 AAC、影片不重新編碼' : '先轉成 AAC'}，幾分鐘就好`,
      vt ? 'keep' : 'sound'
    ),
    { codec }
  );
/* The sound of a file, whatever it is: MP4/MOV, WAV/AIFF and MKV/WebM piece by piece, anything else decoded whole. So is a small file
   whose sound the piecewise decoder refuses but the whole-file one may know (AAC at 96 kHz, Apple Lossless, FLAC); when that fails
   too, the first reason is the one to tell. Not for the rest (AC-3, DTS): a big video would be read into memory only to fail. */
async function openSound(f, onWhole, onScan) {
  let first = null;
  try {
    const src = (await openMP4(f)) || (await openWav(f)) || (await openMKV(f, onScan));
    if (src) return src;
  } catch (e) {
    const maybe = e.name === 'EncodingError' || /^(mp4a|alac|flac|opus|vorbis|mp3)/i.test(e.codec || '');
    if (!maybe || f.size > 5e8) throw e;
    first = e;
  }
  onWhole?.();
  try {
    return await openDecoded(f);
  } catch (e) {
    throw first || e;
  }
}
// how long a file plays, in seconds; 0 when the player cannot tell
const playTime = f =>
  new Promise(ok => {
    const a = new Audio(),
      end = t => {
        URL.revokeObjectURL(a.src);
        ok(t || 0);
      };
    a.onloadedmetadata = () => end(a.duration);
    a.onerror = () => end(0);
    a.src = URL.createObjectURL(f);
  });
async function openDecoded(f) {
  if (f.size > 1.6e9) throw needsFfmpeg(f, '這個格式只支援 1.5 GB 以內的檔案。請先換成 MP4（不重新編碼，很快）', 'mp4');
  const ab = await f.arrayBuffer().catch(e => {
    throw fileGone(e);
  });
  const ctx = new OfflineAudioContext(1, SR, SR);
  let buf;
  try {
    buf = await ctx.decodeAudioData(ab);
  } catch (e) {
    const t = await playTime(f); // stereo at 48 kHz: from 1 h 33 min on it is more than the 2 GB a browser hands out in one piece
    throw needsFfmpeg(
      f,
      t > 3600
        ? `這個檔案有 ${fmt(t)}。這種格式要整個解開才能分析，太長了，瀏覽器做不到。請先轉成 M4A 再開`
        : '瀏覽器無法解碼這個檔案的聲音（也可能是它沒有聲音）。有聲音的話，請先轉成 M4A 再開',
      'sound'
    );
  }
  const n = buf.length,
    m = new Float32Array(n),
    ch = [];
  for (let c = 0; c < buf.numberOfChannels; c++) ch.push(buf.getChannelData(c));
  const chan = await findChan(n / SR, (t, E) => {
    const a = Math.round(t * SR),
      z = Math.min(n, a + CHAN.len * SR);
    ch.forEach((x, c) => {
      let e = 0;
      for (let k = a; k < z; k++) e += x[k] * x[k];
      E[c] = e / Math.max(1, z - a);
    });
  });
  m.set(ch[chan]); // one channel: the first, or the one findChan chose
  return { kind: 'pcm', pcm: m, dur: n / SR, fps: null, chan, notes: chan ? [chanNote(chan, ch.length)] : [] };
}
class Rs {
  constructor(sr) {
    this.r = sr / SR;
    this.h = this.r > 1.01 ? Math.floor(Math.round(this.r) / 2) : 0;
    this.L = 2 * this.h + 1;
    this.buf = new Float32Array(0);
    this.p = this.h;
  }
  push(x) {
    const b = new Float32Array(this.buf.length + x.length);
    b.set(this.buf);
    b.set(x, this.buf.length);
    const h = this.h,
      L = this.L,
      r = this.r;
    let p = this.p;
    const n = Math.max(0, Math.floor((b.length - 1 - h - p) / r) + 1),
      out = new Float32Array(n);
    for (let k = 0; k < n; k++) {
      const i = Math.floor(p);
      let s = 0;
      for (let j = i - h; j <= i + h; j++) s += b[j];
      out[k] = s / L;
      p += r;
    }
    const cut = Math.max(0, Math.floor(p) - h);
    this.buf = b.slice(cut);
    this.p = p - cut;
    return out;
  }
}
/* windowed-sinc resampler for the 32 kHz stream EfficientAT needs (the 16 kHz path keeps its box filter) */
class Rs2 {
  constructor(si, so) {
    this.r = si / so;
    this.so = so;
    const fc = 0.5 * Math.min(1, 1 / this.r) * 0.94,
      K = (this.K = Math.ceil(8 * Math.max(1, this.r))),
      NP = (this.NP = 256);
    this.tab = new Float32Array((NP + 1) * 2 * K);
    for (let q = 0; q <= NP; q++) {
      const fr = q / NP;
      let sum = 0;
      for (let j = 0; j < 2 * K; j++) {
        const x = j - K + 1 - fr,
          w = Math.abs(x) >= K ? 0 : 0.5 + 0.5 * Math.cos((Math.PI * x) / K),
          v = (Math.abs(x) < 1e-9 ? 2 * fc : Math.sin(2 * Math.PI * fc * x) / (Math.PI * x)) * w;
        this.tab[q * 2 * K + j] = v;
        sum += v;
      }
      for (let j = 0; j < 2 * K; j++) this.tab[q * 2 * K + j] /= sum;
    }
    this.buf = new Float32Array(K - 1);
    this.p = K - 1;
  }
  push(x) {
    const b = new Float32Array(this.buf.length + x.length);
    b.set(this.buf);
    b.set(x, this.buf.length);
    const K = this.K,
      K2 = 2 * K,
      NP = this.NP,
      T = this.tab,
      r = this.r;
    let p = this.p;
    const n = Math.max(0, Math.ceil((b.length - K - p) / r)),
      out = new Float32Array(n);
    for (let k = 0; k < n; k++) {
      const i = Math.floor(p),
        o = Math.round((p - i) * NP) * K2,
        a = i - K + 1;
      let s = 0;
      for (let j = 0; j < K2; j++) s += b[a + j] * T[o + j];
      out[k] = s;
      p += r;
    }
    const cut = Math.max(0, Math.floor(p) - K + 1);
    this.buf = b.slice(cut);
    this.p = p - cut;
    return out;
  }
}
/* Which channel to listen to. Only the first one was ever read, and a clip-on microphone recorded on the right channel alone
   left the whole show silent. So once per file: how loud is each channel at 12 places of half a second spread over the file
   (`hear(t, E)` puts each channel's mean power there into E)? Places where every channel is silent say nothing. Another channel is
   taken only when the first is more than 20 dB under the loudest in at least three of four places that say something, and there
   are four or more; then the one that is loudest most often. Counting places, not adding up loudness: one pop on an empty channel
   must not win, and a quieter safety copy (−12 dB) is no reason to move. Every file whose first channel carries sound is read
   exactly as before. The places are fixed and taken in an order that jumps around, so the same file always gets the same answer,
   and the looking ends as soon as the first channel cannot lose any more. */
const CHAN = { n: 12, len: 0.5, under: 20, silent: -60 };
async function findChan(dur, hear) {
  const dB = e => 10 * Math.log10((e || 0) + 1e-12),
    wins = [];
  let said = 0,
    under = 0;
  for (let k = 0; k < CHAN.n; k++) {
    const spot = (k * 5) % CHAN.n,
      E = [];
    try {
      await hear(Math.max(0, Math.min(dur - CHAN.len, ((spot + 0.5) / CHAN.n) * dur - CHAN.len / 2)), E);
    } catch (_) {
      continue; // a place that cannot be read says nothing, and never stops the file from opening
    }
    if (E.length === 1) return 0; // what comes out of the decoder has one channel
    let best = 0;
    for (let c = 1; c < E.length; c++) if (E[c] > E[best]) best = c;
    if (!E.length || dB(E[best]) <= CHAN.silent) continue;
    said++;
    if (dB(E[best]) - dB(E[0]) > CHAN.under) {
      under++;
      wins[best] = (wins[best] || 0) + 1;
    } else if (said - under > CHAN.n / 4) return 0;
  }
  if (said < 4 || under < (said * 3) / 4) return 0;
  let c = 1;
  for (let k = 2; k < wins.length; k++) if ((wins[k] || 0) > (wins[c] || 0)) c = k;
  return c;
}
const chanNote = (c, n) => (n === 2 ? '左聲道幾乎沒有聲音，改用右聲道' : `第 1 聲道幾乎沒有聲音，改用第 ${c + 1} 聲道`);
function lb(sm, x) {
  let lo = 0,
    hi = sm.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (sm[m].cts < x) lo = m + 1;
    else hi = m;
  }
  return lo;
}
function getDec(src) {
  const p = src.pool || (src.pool = []);
  let d = p.pop();
  if (d && d.state === 'configured') return d;
  if (src.raw) return pcmDecoder(src);
  const o = { h: null, err: null };
  d = new AudioDecoder({
    output: ad => {
      if (o.h) o.h(ad);
      else ad.close();
    },
    error: e => {
      o.err = e;
    }
  });
  d.o = o;
  d.configure(src.cfg);
  return d;
}
// opt: sr2 (a second stream at that rate), pre (samples read ahead of t0 for the decoder), sig (AbortSignal),
//      energy ({e: [], n: 0}: only add up each channel's squares and the number of frames, see findChan)
async function readMP4(src, t0, t1, onChunk, opt) {
  const mg = src.layout && src.layout.audioRunSec < 0.1 ? 2e6 : 65536,
    sm = src.sm,
    ts = src.ts,
    pre = opt && opt.pre != null ? opt.pre : src.raw ? 1 : 3; // uncompressed: only the piece that holds t0
  let i = Math.max(0, lb(sm, t0 * ts) - pre);
  const iEnd = Math.min(sm.length, lb(sm, t1 * ts) + 1),
    hole = k => k < iEnd && sm[k].hole; // packets are missing before sample k: what follows keeps its own time
  // made when the first sound comes out: HE-AAC decodes to twice the rate its container states
  let rs = null,
    rs2 = null;
  const resamplers = sr => {
    src.outSr = sr;
    rs = new Rs(sr);
    if (opt?.sr2) rs2 = opt.sr2 === sr ? { so: sr, push: x => x } : new Rs2(sr, opt.sr2);
  };
  let tBase = null,
    outN = 0,
    outN2 = 0,
    pend = 0;
  const q = [];
  const dec = getDec(src);
  dec.o.err = null;
  let ok = false;
  dec.o.h = ad => {
    try {
      const n = ad.numberOfFrames,
        m = new Float32Array(n);
      if (opt?.energy) {
        // findChan: how loud is each channel here? Nothing is handed on
        for (let c = 0; c < ad.numberOfChannels; c++) {
          ad.copyTo(m, { planeIndex: c, format: 'f32-planar' });
          let e = 0;
          for (let k = 0; k < n; k++) e += m[k] * m[k];
          opt.energy.e[c] = (opt.energy.e[c] || 0) + e;
        }
        opt.energy.n += n;
        return;
      }
      ad.copyTo(m, { planeIndex: Math.min(src.chan || 0, ad.numberOfChannels - 1), format: 'f32-planar' }); // one channel: the first, or the one findChan chose
      if (!rs) resamplers(ad.sampleRate);
      if (tBase === null) tBase = ad.timestamp / 1e6;
      q.push([rs.push(m), rs2 ? rs2.push(m) : null]);
    } finally {
      ad.close();
    }
  };
  try {
    while (i < iEnd) {
      opt?.sig?.throwIfAborted();
      const start = sm[i].offset;
      let end = start + sm[i].size,
        j = i + 1;
      while (j < iEnd) {
        const s = sm[j];
        if (hole(j) || s.offset < end || s.offset - end > mg || s.offset + s.size - start > 12e6) break;
        end = s.offset + s.size;
        j++;
      }
      const tr = ms0(),
        buf = await rb(src.file, start, end - start);
      src.st.ms += ms0() - tr;
      src.st.reads++;
      src.st.bytes += end - start;
      for (let k = i; k < j; k++) {
        const s = sm[k];
        const pk = {
          type: 'key',
          timestamp: Math.round((s.cts * 1e6) / ts),
          data: buf.subarray(s.offset - start, s.offset - start + s.size)
        };
        dec.decode(src.raw ? pk : new EncodedAudioChunk(pk));
      }
      pend += end - start;
      if (pend < 6e5 && j < iEnd && !hole(j)) {
        i = j;
        continue;
      }
      pend = 0;
      await dec.flush();
      if (dec.o.err) throw dec.o.err;
      for (const [p, p2] of q.splice(0)) {
        const t = tBase + outN / SR;
        outN += p.length;
        let t2 = 0;
        if (p2) {
          t2 = tBase + outN2 / rs2.so;
          outN2 += p2.length;
        }
        if (p.length || (p2 && p2.length)) await onChunk(p, t, p2, t2);
      }
      if (hole(j)) {
        // start again at the time of the next sample
        tBase = rs = rs2 = null;
        outN = outN2 = 0;
      }
      i = j;
    }
    ok = true;
  } finally {
    dec.o.h = null;
    if (ok && dec.state === 'configured' && src.pool.length < 12) src.pool.push(dec);
    else
      try {
        dec.close();
      } catch (_) {}
  }
}
async function readPCM(src, t0, t1, onChunk, opt) {
  if (src.kind === 'mp4') return readMP4(src, t0, t1, onChunk, opt);
  const a = Math.max(0, Math.floor(t0 * SR)),
    b = Math.min(src.pcm.length, Math.ceil(t1 * SR));
  for (let p = a; p < b; p += SR * 30) {
    opt?.sig?.throwIfAborted();
    await onChunk(src.pcm.subarray(p, Math.min(b, p + SR * 30)), p / SR);
  }
}
async function getRange2(src, t0, t1, sr2, sig) {
  const n = Math.round((t1 - t0) * SR),
    a = new Float32Array(n),
    n2 = sr2 ? Math.round((t1 - t0) * sr2) : 0,
    b = sr2 ? new Float32Array(n2) : null;
  let got2 = false;
  await readPCM(
    src,
    t0,
    t1,
    async (x, t, x2, t2) => {
      const o = Math.round((t - t0) * SR);
      for (let k = 0; k < x.length; k++) {
        const d = o + k;
        if (d >= 0 && d < n) a[d] = x[k];
      }
      if (b && x2) {
        got2 = true;
        const o2 = Math.round((t2 - t0) * sr2);
        for (let k = 0; k < x2.length; k++) {
          const d = o2 + k;
          if (d >= 0 && d < n2) b[d] = x2[k];
        }
      }
    },
    { sr2, sig }
  );
  if (b && !got2)
    for (let d = 0; d < n2; d++) {
      const u = (d * SR) / sr2,
        i = Math.floor(u),
        f = u - i;
      b[d] = (a[i] || 0) * (1 - f) + (a[i + 1] || 0) * f;
    } // no 32 kHz stream (decoded files are kept at 16 kHz): upsample
  return { a, b };
}
// mono 16 kHz audio of [t0, t1)
async function getRange(src, t0, t1, sig) {
  return (await getRange2(src, t0, t1, 0, sig)).a;
}
