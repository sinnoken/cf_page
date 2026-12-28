// Real recordings: every kind of file the user is likely to have is built with ffmpeg, opened by the real page in Chrome, and the
// sound the page reads is laid over the sound that went in (cross-correlation: is it at the right time, at the right level?).
// Files the page cannot read must say why and what to do. Prints one line per file; exits 1 when a line is not as expected.
// Needs Chrome, ffmpeg and puppeteer-core (npm i --no-save puppeteer-core) and a recording of two minutes or more:
//   node test/media.mjs <recording> [filter]        KEEP=<folder> keeps the files there and reuses them next time
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';
const [, , rec, filter = ''] = process.argv,
  ROOT = process.env.SITE || path.join(path.dirname(fileURLToPath(import.meta.url)), '../../..'),
  tmp = process.env.KEEP || fs.mkdtempSync(path.join(os.tmpdir(), 'seg-media-')),
  T = f => path.join(tmp, f),
  ff = (...a) => execFileSync('ffmpeg', ['-v', 'error', '-y', ...a], { stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 1 << 28 }),
  SR = 16000,
  LEN = 30;
fs.mkdirSync(tmp, { recursive: true });
const have = f => fs.existsSync(T(f)) && fs.statSync(T(f)).size > 0;
const once = (f, ...a) => have(f) || ff(...a, T(f));

/* ----- the sound that goes in -----
   m.wav: 30 s of the recording, the same on both channels' positions as recorded.  k.wav: bursts of noise at known times, for exact timing.
   Both 48 kHz stereo. Every test file is made from one of them, so the time and level of what the page reads can be checked against it. */
once('m.wav', '-ss', '95', '-t', LEN, '-i', rec, '-ar', '48000', '-ac', '2');
once('k.wav', '-f', 'lavfi', '-i', `anoisesrc=d=${LEN}:c=white:r=48000:a=0.5:s=7`, '-af', "volume='0.02+lt(mod(t,1.3),0.06)':eval=frame,aformat=channel_layouts=stereo");
once('v.mp4', '-f', 'lavfi', '-i', `testsrc=s=64x36:r=25:d=${LEN}`, '-c:v', 'libx264', '-preset', 'ultrafast', '-g', '25', '-pix_fmt', 'yuv420p');
once('vfr.mp4', '-f', 'lavfi', '-i', `testsrc=s=64x36:r=30:d=${LEN}`, '-vf', "select='lt(mod(n,7),3)+not(mod(n,11))'", '-fps_mode', 'vfr', '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p');
once('v.webm', '-f', 'lavfi', '-i', `testsrc=s=64x36:r=25:d=${LEN}`, '-c:v', 'libvpx', '-b:v', '50k', '-deadline', 'realtime', '-cpu-used', '8');
once('cover.png', '-f', 'lavfi', '-i', 'testsrc2=s=1600x1600:d=1,noise=alls=80', '-frames:v', '1');
const V = ['-i', T('v.mp4'), '-i', T('m.wav'), '-map', '0:v', '-map', '1:a', '-c:v', 'copy'], // a tiny picture with the sound
  A = ['-i', T('m.wav')],
  K = ['-i', T('k.wav')],
  VK = ['-i', T('v.mp4'), '-i', T('k.wav'), '-map', '0:v', '-map', '1:a', '-c:v', 'copy'],
  AAC = ['-c:a', 'aac', '-b:a', '128k'],
  DROP = (a, b) => ['-bsf:a', `noise=drop='between(pts*tb,${a},${b})'`];

/* ----- boxes, for what ffmpeg will not write ----- */
const u32 = (b, p) => b.readUInt32BE(p),
  typ = (b, p) => b.toString('latin1', p + 4, p + 8);
// [start, end) of the content of the first box on a path such as 'moov/trak[1]/mdia/minf/stbl/stco'
function box(b, pathStr, a = 0, e = b.length) {
  let at = -1;
  for (const step of pathStr.split('/')) {
    const [, name, nth = 0] = step.match(/^(.{4})(?:\[(\d+)\])?$/);
    let k = 0, found = false;
    while (a + 8 <= e) {
      let sz = u32(b, a), h = 8;
      if (sz === 1) { sz = Number(b.readBigUInt64BE(a + 8)); h = 16; } else if (sz === 0) sz = e - a;
      if (typ(b, a) === name && k++ === +nth) { at = a; e = a + sz; a += h; found = true; break; }
      a += sz;
    }
    if (!found) return null;
  }
  return { at, a, e };
}
// which trak holds the sound
const sound = b => [0, 1, 2, 3].find(i => { const h = box(b, `moov/trak[${i}]/mdia/hdlr`); return h && b.toString('latin1', h.a + 8, h.a + 12) === 'soun'; });
const mk = (type, ...parts) => { const body = Buffer.concat(parts), h = Buffer.alloc(8); h.writeUInt32BE(body.length + 8); h.write(type, 4, 'latin1'); return Buffer.concat([h, body]); };
/* moov in front, sound 5 GB into the file: offsets need 64 bits (co64). The hole is never written, so the file takes no room on disk. */
function far(from, to) {
  const b = fs.readFileSync(T(from)), i = sound(b), stco = box(b, `moov/trak[${i}]/mdia/minf/stbl/stco`), moov = box(b, 'moov'), mdat = box(b, 'mdat'),
    n = u32(b, stco.a + 4), BASE = 5e9, co = Buffer.alloc(8 + 8 * n);
  co.writeUInt32BE(n, 4);
  for (let k = 0; k < n; k++) co.writeBigUInt64BE(BigInt(BASE + u32(b, stco.a + 8 + 4 * k) - mdat.a), 8 + 8 * k);
  const co64 = mk('co64', co), grow = co64.length - (stco.e - stco.at), nb = Buffer.concat([b.subarray(0, stco.at), co64, b.subarray(stco.e, moov.e)]);
  for (const p of ['moov', `moov/trak[${i}]`, `moov/trak[${i}]/mdia`, `moov/trak[${i}]/mdia/minf`, `moov/trak[${i}]/mdia/minf/stbl`]) { const x = box(b, p); nb.writeUInt32BE(u32(b, x.at) + grow, x.at); }
  const head = Buffer.alloc(16), fd = fs.openSync(T(to), 'w');
  head.writeUInt32BE(1, 0); head.write('mdat', 4, 'latin1'); head.writeBigUInt64BE(BigInt(BASE - nb.length + (mdat.e - mdat.a)), 8);
  fs.writeSync(fd, nb, 0, nb.length, 0); fs.writeSync(fd, head, 0, 16, nb.length); fs.writeSync(fd, b, mdat.a, mdat.e - mdat.a, BASE); fs.closeSync(fd);
}
const patch = (from, to, f) => { const b = fs.readFileSync(T(from)); f(b); fs.writeFileSync(T(to), b); };

/* ----- the files -----
   [name, how to make it, what is expected]. Expected: nothing = reads at the right time and level;
   { off } the sound starts this late; { gap: [at, len] } a hole; { lvl } dB against channel 0 of what went in;
   { err: /…/ } cannot be read and says this; { dur } another length; { k: 1 } made from the bursts. */
const pcmMov = (codec, ...x) => [...V, '-c:a', codec, ...x];
const FILES = [
  /* iPhone, QuickTime */
  ['aac.m4a', [...A, ...AAC], {}],
  ['aac-k.m4a', [...K, ...AAC], { k: 1 }],
  ['iphone.mov', [...V, ...AAC, '-ar', '44100', '-movflags', '-faststart'], {}], // version 1 sound description (wave/esds), moov at the end
  ['qt-v2-96k.mov', [...V, ...AAC, '-ar', '96000'], {}], // version 2 sound description
  ['faststart.mp4', [...V, ...AAC, '-movflags', '+faststart'], {}],
  ['two-tracks.mov', ['-i', T('v.mp4'), '-i', T('m.wav'), '-i', T('k.wav'), '-map', '0:v', '-map', '1:a', '-map', '2:a', '-c:v', 'copy', ...AAC], {}],
  ['late-2s.mp4', ['-i', T('v.mp4'), '-itsoffset', '2', '-i', T('k.wav'), '-map', '0:v', '-map', '1:a', '-c:v', 'copy', ...AAC], { k: 1, off: 2 }],
  ['cut-front.mp4', () => { once('aac-k.m4a', ...K, ...AAC); ff('-ss', '3', '-i', T('aac-k.m4a'), '-c', 'copy', T('cut-front.mp4')); }, { k: 1, off: -3, dur: LEN - 3 }], // an edit list that skips the beginning
  ['video.m4v', [...V, ...AAC, '-f', 'ipod'], {}],
  ['screen-vfr.mov', ['-i', T('vfr.mp4'), '-i', T('m.wav'), '-map', '0:v', '-map', '1:a', '-c:v', 'copy', ...AAC, '-af', 'pan=mono|c0=c0', '-ar', '44100'], {}],
  /* cameras */
  ['pcm-sowt.mov', pcmMov('pcm_s16le'), {}],
  ['pcm-twos.mov', pcmMov('pcm_s16be'), {}],
  ['pcm-in24.mov', pcmMov('pcm_s24be'), {}],
  ['pcm-in24-le.mov', pcmMov('pcm_s24le'), {}],
  ['pcm-lpcm-96k.mov', pcmMov('pcm_s24le', '-ar', '96000'), {}],
  ['pcm-fl32.mov', pcmMov('pcm_f32le'), {}],
  ['pcm-in32.mov', pcmMov('pcm_s32be'), {}],
  ['pcm-ipcm.mp4', [...V, '-c:a', 'pcm_s16le'], {}],
  ['pcm-ipcm-24.mp4', [...V, '-c:a', 'pcm_s24le'], {}], // ffmpeg 6 describes these as 32-bit; ffmpeg itself then reads them wrongly
  ['u8-then-aac.mov', ['-i', T('m.wav'), '-map', '0:a', '-map', '0:a', '-c:a:0', 'pcm_u8', '-c:a:1', 'aac'], {}], // a first track of a kind that is not read, a second that is
  ['ulaw.mov', [...V, '-c:a', 'pcm_mulaw'], { err: /（ulaw）.*ffmpeg/ }],
  ['pcm-audio-only.mov', [...A, '-c:a', 'pcm_s16le'], {}],
  ['pcm-xavc.mp4', [...V, '-c:a', 'pcm_s16be', '-f', 'mov', '-brand', 'XAVC'], {}], // Sony: twos in MP4
  ['pcm-4ch.mov', [...V, '-c:a', 'pcm_s24le', '-af', 'pan=4c|c0=c0|c1=c1|c2=0*c0|c3=0*c0'], {}],
  ['pcm-4mono.mov', ['-i', T('v.mp4'), '-i', T('m.wav'), '-filter_complex', '[1:a]pan=mono|c0=c0,asplit=4[a][b][c][d]', '-map', '0:v', '-map', '[a]', '-map', '[b]', '-map', '[c]', '-map', '[d]', '-c:v', 'copy', '-c:a', 'pcm_s24le'], {}],
  ['ac3.mp4', [...V, '-c:a', 'ac3'], { err: /ac-3.*ffmpeg -i "ac3\.mp4"/ }], // not in Chrome: the message names it and gives the command
  ['eac3.mp4', [...V, '-c:a', 'eac3'], { err: /ec-3.*ffmpeg/ }],
  ['alac.m4a', [...A, '-c:a', 'alac'], { err: /alac.*ffmpeg/ }],
  /* OBS, phones */
  ['opus.mkv', [...V, '-c:a', 'libopus'], {}],
  ['aac.mkv', [...V, ...AAC], {}],
  ['vorbis.mkv', [...V, '-c:a', 'libvorbis'], {}],
  ['opus.webm', ['-i', T('v.webm'), '-i', T('m.wav'), '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'libopus'], {}],
  ['vorbis.webm', [...A, '-c:a', 'libvorbis'], {}],
  ['aac.mka', [...A, ...AAC], {}],
  ['aac-k.mkv', [...VK, ...AAC], { k: 1 }],
  ['flac.mka', [...A, '-c:a', 'flac'], {}],
  ['mp3.mkv', [...V, '-c:a', 'libmp3lame'], {}],
  ['pcm-24.mkv', [...V, '-c:a', 'pcm_s24le'], {}], // OBS can record like this
  ['pcm-f32.mka', [...A, '-c:a', 'pcm_f32le'], {}],
  ['live.webm', [...A, '-c:a', 'libopus', '-live', '1'], {}], // no lengths written, no index: a browser's or a stream's recording
  ['ac3.mkv', [...V, '-c:a', 'ac3'], { err: /（AC3）.*ffmpeg -i "ac3\.mkv" -c:v copy/ }],
  ['late-2s.mkv', ['-i', T('v.mp4'), '-itsoffset', '2', '-i', T('k.wav'), '-map', '0:v', '-map', '1:a', '-c:v', 'copy', ...AAC], { k: 1, off: 2 }],
  ['frag-obs.mp4', [...V, ...AAC, '-movflags', 'frag_keyframe+empty_moov+delay_moov'], {}],
  ['frag-dash.mp4', [...V, ...AAC, '-movflags', 'frag_keyframe+empty_moov+default_base_moof'], {}],
  ['frag-first-in-moov.mp4', [...V, ...AAC, '-movflags', 'frag_keyframe'], {}],
  ['frag-long.mp4', [...V, ...AAC, '-movflags', 'frag_every_frame+empty_moov', '-frag_duration', '10000000'], {}],
  ['opus.mp4', [...V, '-c:a', 'libopus'], {}],
  ['mp3.mp4', [...V, '-c:a', 'libmp3lame'], {}],
  /* sound only */
  ['cbr.mp3', [...A, '-c:a', 'libmp3lame', '-b:a', '128k'], {}],
  ['vbr.mp3', [...A, '-c:a', 'libmp3lame', '-q:a', '4'], {}],
  ['cover.mp3', ['-i', T('m.wav'), '-i', T('cover.png'), '-map', '0:a', '-map', '1:v', '-c:a', 'libmp3lame', '-c:v', 'copy', '-id3v2_version', '3', '-disposition:v', 'attached_pic'], {}],
  ['16-44.wav', [...A, '-ar', '44100', '-c:a', 'pcm_s16le'], {}],
  ['24-48.wav', [...A, '-c:a', 'pcm_s24le'], {}],
  ['f32-96.wav', [...A, '-ar', '96000', '-c:a', 'pcm_f32le'], {}],
  ['rf64.wav', [...A, '-c:a', 'pcm_s24le', '-rf64', 'always'], {}],
  ['bwf.wav', [...A, '-c:a', 'pcm_s24le', '-write_bext', '1', '-metadata', 'description=show'], {}],
  ['a.flac', [...A], {}],
  ['vorbis.ogg', [...A, '-c:a', 'libvorbis'], {}],
  ['a.opus', [...A, '-c:a', 'libopus'], {}],
  ['adts.aac', [...A, ...AAC], {}],
  ['a.aiff', [...A], {}],
  ['sowt.aifc', [...A, '-c:a', 'pcm_s16le', '-f', 'aiff'], {}],
  ['adpcm.wav', [...A, '-c:a', 'adpcm_ms'], { err: /ffmpeg -i "adpcm\.wav"/ }], // not plain numbers, and Chrome's whole-file decoder does not know it either
  /* rates and layouts */
  ['22k-mono.m4a', [...A, ...AAC, '-ar', '22050', '-af', 'pan=mono|c0=c0', '-b:a', '64k'], {}],
  ['96k.m4a', [...A, ...AAC, '-ar', '96000'], {}],
  ['right-only.m4a', [...A, ...AAC, '-af', 'pan=stereo|c0=0*c0|c1=c0'], { chan: 1 }], // a clip-on microphone on the right channel
  ['left-quiet.m4a', [...A, ...AAC, '-af', 'pan=stereo|c0=0.02*c0|c1=c0'], { chan: 1 }],
  ['right-only.mov', [...V, '-c:a', 'pcm_s24le', '-af', 'pan=stereo|c0=0*c0|c1=c0'], { chan: 1 }],
  ['right-only.wav', [...A, '-af', 'pan=stereo|c0=0*c0|c1=c0'], { chan: 1 }],
  ['right-only.mkv', [...V, ...AAC, '-af', 'pan=stereo|c0=0*c0|c1=c0'], { chan: 1 }],
  ['5.1-centre.mp4', [...V, ...AAC, '-b:a', '384k', '-af', 'pan=5.1|FL=0*c0|FR=0*c0|FC=c0|LFE=0*c0|BL=0*c0|BR=0*c0'], { chan: 2 }], // sound in the centre only
  /* holes and oddities */
  ['gap-5s.mp4', () => { once('aac-k.m4a', ...K, ...AAC); ff('-i', T('v.mp4'), '-i', T('aac-k.m4a'), '-map', '0:v', '-map', '1:a', '-c', 'copy', ...DROP(12, 17), T('gap-5s.mp4')); }, { k: 1, gap: [12, 5] }],
  ['gap-20s.m4a', () => { once('aac-k.m4a', ...K, ...AAC); ff('-i', T('aac-k.m4a'), '-c', 'copy', ...DROP(5, 25), T('gap-20s.m4a')); }, { k: 1, gap: [5, 20] }],
  ['gap-5s-frag.mp4', () => { once('aac-k.m4a', ...K, ...AAC); ff('-i', T('v.mp4'), '-i', T('aac-k.m4a'), '-map', '0:v', '-map', '1:a', '-c', 'copy', ...DROP(12, 17), '-movflags', 'frag_keyframe+empty_moov', T('gap-5s-frag.mp4')); }, { k: 1, gap: [12, 5] }],
  ['gap-5s.mkv', () => { once('aac-k.m4a', ...K, ...AAC); ff('-i', T('v.mp4'), '-i', T('aac-k.m4a'), '-map', '0:v', '-map', '1:a', '-c', 'copy', ...DROP(12, 17), T('gap-5s.mkv')); }, { k: 1, gap: [12, 5] }],
  ['last-0.m4a', () => { once('aac-k.m4a', ...K, ...AAC); patch('aac-k.m4a', 'last-0.m4a', b => { const s = box(b, 'moov/trak/mdia/minf/stbl/stts'), n = u32(b, s.a + 4); b.writeUInt32BE(0, s.a + 8 + 8 * (n - 1) + 4); }); }, { k: 1 }], // the last sample says it lasts 0
  ['far-5GB.mp4', () => { ff(...V, ...AAC, '-movflags', '+faststart', T('fs.mp4')); far('fs.mp4', 'far-5GB.mp4'); }, {}],
  ['far-5GB-pcm.mov', () => { ff(...V, '-c:a', 'pcm_s16le', '-movflags', '+faststart', T('fs.mov')); far('fs.mov', 'far-5GB-pcm.mov'); }, {}],
  ['stopped.mp4', () => { ff(...V, ...AAC, '-movflags', '+faststart', T('fs.mp4')); const b = fs.readFileSync(T('fs.mp4')); fs.writeFileSync(T('stopped.mp4'), b.subarray(0, Math.round(b.length * 0.6))); }, { dur: [15, 21], note: /不完整/ }],
  ['stopped-pcm.mov', () => { ff(...V, '-c:a', 'pcm_s16le', '-movflags', '+faststart', T('fs.mov')); const b = fs.readFileSync(T('fs.mov')); fs.writeFileSync(T('stopped-pcm.mov'), b.subarray(0, Math.round(b.length * 0.6))); }, { dur: [15, 21], note: /不完整/ }],
  ['stopped.mkv', () => { once('aac.mkv', ...V, ...AAC); const b = fs.readFileSync(T('aac.mkv')); fs.writeFileSync(T('stopped.mkv'), b.subarray(0, Math.round(b.length * 0.6))); }, { dur: [15, 21], note: /不完整/ }],
  ['stopped-no-moov.mp4', () => { ff(...V, ...AAC, '-movflags', '-faststart', T('end.mp4')); const b = fs.readFileSync(T('end.mp4')); fs.writeFileSync(T('stopped-no-moov.mp4'), b.subarray(0, Math.round(b.length * 0.6))); }, { err: /不完整.*索引/ }], // no table at all: nothing can be read
  ['frag-stopped.mp4', () => { ff(...V, ...AAC, '-movflags', 'frag_keyframe+empty_moov', T('fr.mp4')); const b = fs.readFileSync(T('fr.mp4')); fs.writeFileSync(T('frag-stopped.mp4'), b.subarray(0, Math.round(b.length * 0.6))); }, { dur: [15, 21] }], // a recorder that crashed: what was written is read
  ['empty-track.mp4', () => { ff(...V, ...AAC, '-movflags', '+faststart', T('fs.mp4')); patch('fs.mp4', 'empty-track.mp4', b => { const i = sound(b), S = `moov/trak[${i}]/mdia/minf/stbl/`; for (const [n, o] of [['stts', 4], ['stsc', 4], ['stsz', 8], ['stco', 4]]) b.writeUInt32BE(0, box(b, S + n).a + o); }); }, { err: /音軌是空的/ }],
  ['no-sound.mp4', ['-i', T('v.mp4'), '-c', 'copy'], { err: /沒有音軌|沒有聲音/ }],
  ['no-sound.mkv', ['-i', T('v.mp4'), '-c', 'copy'], { err: /沒有音軌/ }],
  ['not-media.mp4', () => fs.writeFileSync(T('not-media.mp4'), 'not a video'), { err: /./ }]
].filter(x => x[0].includes(filter));
for (const [n, how] of FILES) {
  if (have(n)) continue;
  try { typeof how === 'function' ? how() : ff(...how, T(n)); }
  catch (e) { console.log(`could not make ${n}: ${String(e.stderr || e.message).trim().split('\n').pop()}`); }
}
// 16 kHz, first channel: what went in, and what ffmpeg reads from a file on the file's own clock (holes and a late start filled with silence)
const f32 = b => new Float32Array(b.buffer, b.byteOffset, b.length >> 2),
  asRef = f => f32(ff('-i', T(f), '-af', 'pan=mono|c0=c0', '-ar', SR, '-f', 'f32le', '-')),
  REF = { m: asRef('m.wav'), k: asRef('k.wav') },
  ffRead = f => { try { return f32(ff('-i', T(f), '-map', '0:a:0', '-af', 'pan=mono|c0=c0,aresample=async=1:first_pts=0', '-ar', SR, '-f', 'f32le', '-')); } catch (_) { return null; } },
  ffDur = f => { try { return +execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', T(f)]).toString(); } catch (_) { return NaN; } };

/* ----- laying one sound over another ----- */
function fft(re, im, inv) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) { let bit = n >> 1; for (; j & bit; bit >>= 1) j ^= bit; j ^= bit; if (i < j) { [re[i], re[j]] = [re[j], re[i]]; [im[i], im[j]] = [im[j], im[i]]; } }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = ((inv ? -2 : 2) * Math.PI) / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2, xr = re[b] * cr - im[b] * ci, xi = re[b] * ci + im[b] * cr;
        re[b] = re[a] - xr; im[b] = im[a] - xi; re[a] += xr; im[a] += xi;
        const t = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = t;
      }
    }
  }
}
const rms = (x, a, b) => { let s = 0; for (let i = a; i < b; i++) s += (x[i] || 0) ** 2; return Math.sqrt(s / Math.max(1, b - a)); };
/* x[at, at+4 s) is looked for in ref around refAt (±2 s). Returns how late x is (ms), how sure (0–1) and its level against ref (dB). */
function lay(x, at, ref, refAt) {
  const N = 1 << 17, W = 4 * SR, M = (N - W) >> 1, a = Math.round(at * SR), r0 = Math.round(refAt * SR) - M,
    ar = new Float64Array(N), ai = new Float64Array(N), br = new Float64Array(N), bi = new Float64Array(N);
  for (let i = 0; i < W; i++) ar[i] = x[a + i] || 0;
  for (let i = 0; i < N; i++) br[i] = ref[r0 + i] || 0;
  fft(ar, ai); fft(br, bi);
  for (let i = 0; i < N; i++) { const r = ar[i] * br[i] + ai[i] * bi[i], q = ar[i] * bi[i] - ai[i] * br[i]; ar[i] = r; ai[i] = q; }
  fft(ar, ai, true);
  let best = 0;
  for (let i = 1; i < N - W; i++) if (ar[i] > ar[best]) best = i;
  const ex = rms(x, a, a + W), er = rms(ref, r0 + best, r0 + best + W);
  return { ms: ((M - best) / SR) * 1000, sure: ar[best] / N / (W * ex * er || 1), db: 20 * Math.log10((ex || 1e-9) / (er || 1e-9)), level: 20 * Math.log10(ex || 1e-9) };
}

/* ----- the page ----- */
const srv = http.createServer((q, r) => {
  let p = path.join(ROOT, decodeURIComponent(q.url.split('?')[0]));
  if (p.endsWith('/')) p += 'index.html';
  fs.readFile(p, (e, d) => (e ? r.writeHead(404) && r.end() : (r.writeHead(200, { 'content-type': p.endsWith('.html') ? 'text/html' : 'application/octet-stream' }), r.end(d))));
}).listen(0);
const b = await puppeteer.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome', args: ['--no-sandbox'], protocolTimeout: 600000 }),
  p = await b.newPage();
await p.goto(`http://localhost:${srv.address().port}/apps/segmenter/?hooks`);
await p.evaluate(() => { const i = document.createElement('input'); i.type = 'file'; i.id = 'mediaPick'; document.body.appendChild(i); });
const input = await p.$('#mediaPick');
// open the file as the page does, then read it twice: all of it in one go (full analysis reads minutes at a time), and three short pieces (quick mode, the waveform)
const inPage = async spots => {
  const f = document.querySelector('#mediaPick').files[0], o = { ms: performance.now(), note: '' };
  const b64 = x => { const u = new Uint8Array(x.buffer, x.byteOffset, x.byteLength); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode.apply(null, u.subarray(i, i + 32768)); return btoa(s); };
  try {
    const src = await __T.openSound(f);
    o.note = src.notes.join('。');
    o.via = src.kind === 'mp4' ? 'mp4' : 'decode';
    o.ms = Math.round(performance.now() - o.ms);
    Object.assign(o, { dur: src.dur, codec: src.cfg?.codec, sr: src.sr, shift: src.shift, frag: src.frag, n: src.sm?.length, fps: src.fps, chan: src.chan });
    if (src.dur <= 120) o.all = b64((await __T.getRange2(src, 0, src.dur, 0)).a);
    o.bits = [];
    for (const t of spots) o.bits.push(b64((await __T.getRange2(src, t, t + 4, 0)).a));
  } catch (e) { o.err = e.message; o.cmd = e.cmd; o.ms = Math.round(performance.now() - o.ms); }
  return o;
};
const un64 = s => f32(Buffer.from(s, 'base64'));
const rows = [];
let bad = 0;
for (const [n, , want] of FILES) {
  if (!have(n)) { rows.push([n, 'not made']); continue; }
  await input.uploadFile(T(n));
  const ref = REF[want.k ? 'k' : 'm'], off = want.off || 0, gap = want.gap,
    wantDur = want.dur || LEN + Math.max(0, off),
    // where to look (file time), and where that sound is in what went in
    spots = (gap ? [gap[0] - 6, gap[0] + gap[1] + 1, LEN - 5] : [1, 13, Array.isArray(wantDur) ? 10 : wantDur - 5]).map(t => Math.max(t, off > 0 ? off + 0.5 : 0.5)),
    r = await p.evaluate(inPage, spots),
    row = [n], say = [];
  if (r.err) {
    row.push('—', '', '', '', '', '', r.err + (r.cmd ? ' [button]' : ''));
    if (!want.err) say.push('does not open');
    else if (!want.err.test(r.err)) say.push('the message does not help');
  } else {
    const all = r.all && un64(r.all), fr = ffRead(n), wl = want.lvl || 0;
    const lags = [], lv = [];
    for (let i = 0; i < spots.length; i++) {
      const t = spots[i], one = [];
      for (const x of [all, un64(r.bits[i])]) {
        if (!x) { one.push('·'); continue; }
        const L = lay(x, x === all ? t : 0, ref, t - off);
        if (L.level < -70) { one.push('silent'); say.push(`silent at ${t.toFixed(0)} s`); continue; }
        if (L.sure < 0.25) { one.push('lost'); say.push(`wrong sound at ${t.toFixed(0)} s`); continue; }
        one.push(L.ms.toFixed(0)); lv.push(L.db);
        if (Math.abs(L.ms) > 60) say.push(`${L.ms.toFixed(0)} ms late at ${t.toFixed(0)} s`);
      }
      lags.push(one[0] === one[1] ? one[0] : one.join('|'));
    }
    const db = lv.length ? lv.reduce((a, c) => a + c, 0) / lv.length : NaN;
    if (lv.length && Math.abs(db - wl) > 2.5) say.push(`level ${db.toFixed(1)} dB, expected ${wl}`);
    // the page against ffmpeg reading the same file, in the middle
    let vsFF = '';
    if (fr && all) { const L = lay(all, spots[1], fr, spots[1]); vsFF = L.sure < 0.25 ? 'lost' : L.ms.toFixed(0); }
    const okDur = Array.isArray(wantDur) ? r.dur >= wantDur[0] && r.dur <= wantDur[1] : Math.abs(r.dur - wantDur) < 0.25;
    if (!okDur) say.push(`length ${r.dur.toFixed(2)}, expected ${wantDur}`);
    if (want.err) say.push('opened, but should have been refused');
    if (want.note && !want.note.test(r.note)) say.push('no notice');
    if ((r.chan || 0) !== (want.chan || 0)) say.push(`channel ${r.chan}, expected ${want.chan || 0}`);
    row.push(`${r.via}${r.frag ? ' frag' : ''}${r.codec ? ' ' + r.codec : ''}${r.chan ? ' ch' + (r.chan + 1) : ''}`, r.dur.toFixed(2), lags.join(' '), vsFF, isNaN(db) ? '' : db.toFixed(1), r.ms, r.note);
  }
  if (say.length && !want.known) bad++;
  row.push((want.known && say.length ? `(known: ${want.known}) ` : '') + [...new Set(say)].join('; '));
  rows.push(row);
}
await b.close();
srv.close();
if (!process.env.KEEP) fs.rmSync(tmp, { recursive: true });
/* the table. lag: how many ms the page's sound is late against what went in, at three places (before | after a hole, end);
   "a|b" when reading everything at once and reading a short piece disagree. ff: the same against ffmpeg's reading, in the middle. */
const head = ['file', 'read as', 'length', 'lag ms', 'ff', 'dB', 'open ms', 'says', 'WRONG'];
const w = head.map((h, i) => Math.min(i === 7 ? 44 : 60, Math.max(h.length, ...rows.map(r => String(r[i] ?? '').length))));
for (const r of [head, ...rows]) console.log(r.map((c, i) => String(c ?? '').slice(0, w[i]).padEnd(w[i])).join('  ').trimEnd());
console.log(bad ? `${bad} of ${rows.length} not as expected` : `all ${rows.length} as expected`);
process.exit(bad ? 1 : 0);
