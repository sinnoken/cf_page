// Reading the sound of a file: the parts that need no browser. Run: node --test src/segmenter/test/
// (test/media.mjs does the same with real files in Chrome)
import test from 'node:test';
import assert from 'node:assert/strict';
import { app } from './load.mjs';

const X = app(['fragSamples', 'getRange2', 'markHoles', 'findChan', 'listenTo', 'cacheFits', 'UI', 'S', 'project', 'readProject', 'rebase', 'movedNote', 'soundTraks', 'pcmFormat', 'pcmTable', 'pcmPlane', 'pcmTrack', 'soundSrc', 'soundV2', 'openSound', 'openMKV', 'mkvFrames', 'needsFfmpeg', 'openWav', 'wavFormat', 'aiffFormat']);
/* boxes by hand: box('type', part, …) where a part is bytes, or a number (32 bits), or [number, bits] */
const bytes = (...parts) =>
  Buffer.concat(
    parts.map(p => {
      if (typeof p === 'string') return Buffer.from(p, 'latin1');
      if (typeof p === 'number') p = [p, 32];
      if (!Array.isArray(p)) return Buffer.from(p.buffer ? new Uint8Array(p.buffer, p.byteOffset, p.byteLength) : p);
      const b = Buffer.alloc(p[1] / 8);
      if (p[1] === 64) b.writeBigUInt64BE(BigInt(p[0]));
      else if (p[1] === 32) b.writeInt32BE(p[0] | 0);
      else if (p[1] === 16) b.writeUInt16BE(p[0]);
      else b.writeUInt8(p[0]);
      return b;
    })
  );
const box = (type, ...parts) => {
  const body = bytes(...parts);
  return bytes(body.length + 8, type, body);
};
const u8 = b => new Uint8Array(b.buffer, b.byteOffset, b.length),
  plain = x => JSON.parse(JSON.stringify(x)); // what the app makes belongs to another realm: compare the values

test('fragmented MP4: the sample table is put together from every moof', async t => {
  const trex = (id, dur, size) => box('trex', 0, id, 1, dur, size, 0),
    moov = u8(box('moov', box('mvex', trex(1, 512, 0), trex(2, 1024, 100)))),
    tfhd = (id, flags, ...x) => box('tfhd', flags, id, ...x),
    table = moofs => plain(X.fragSamples(moov, moofs.map(([pos, b]) => [pos, u8(b)]), 2).map(s => [s.offset, s.size, s.cts, s.duration]));
  await t.test('sizes per sample, a place per run, the time from tfdt (32 and 64 bits)', () => {
    const m = pos => [
      pos,
      box(
        'moof',
        box('mfhd', 0, 1),
        box('traf', tfhd(1, 0x020000), box('tfdt', 0, 0), box('trun', 0x201, 1, 500, 7)), // the picture: not ours
        box('traf', tfhd(2, 0x020000), pos ? box('tfdt', 0x01000000, [5000, 64]) : box('tfdt', 0, 0), box('trun', 0x201, 2, 600, 10, 20))
      )
    ];
    assert.deepEqual(table([m(0), m(9000)]), [[600, 10, 0, 1024], [610, 20, 1024, 1024], [9600, 10, 5000, 1024], [9620 - 10, 20, 6024, 1024]]);
  });
  await t.test('a base offset in tfhd, sizes and lengths from tfhd, then from trex', () => {
    const a = box('moof', box('traf', tfhd(2, 0x19, [70000, 64], 480, 33), box('tfdt', 0, 96), box('trun', 0x1, 2, 8))),
      b = box('moof', box('traf', tfhd(2, 0x020000), box('trun', 0x1, 1, 50)));
    assert.deepEqual(table([[0, a], [500, b]]), [[70008, 33, 96, 480], [70041, 33, 576, 480], [550, 100, 1056, 1024]]);
  });
  await t.test('several runs in one traf: a run that names no place goes on where the one before ended', () => {
    const m = box('moof', box('traf', tfhd(2, 0x020000), box('tfdt', 0, 0), box('trun', 0x201, 2, 300, 10, 20), box('trun', 0x200, 2, 30, 40), box('trun', 0x201, 1, 900, 5)));
    assert.deepEqual(table([[1000, m]]).map(s => s[0]), [1300, 1310, 1330, 1360, 1900]);
  });
  await t.test('lengths per sample, composition offsets below zero, a first-sample flag', () => {
    const m = box('moof', box('traf', tfhd(2, 0x020000), box('tfdt', 0, 2048), box('trun', 0x01000b05, 2, 100, 0, 1000, 10, -24, 1100, 20, 0)));
    assert.deepEqual(table([[0, m]]), [[100, 10, 2024, 1000], [110, 20, 3048, 1100]]);
  });
  await t.test('no tfdt at all: time runs on from where the table in moov ended', () => {
    const m = box('moof', box('traf', tfhd(2, 0x020000), box('trun', 0x201, 2, 100, 10, 10)));
    assert.deepEqual(plain(X.fragSamples(moov, [[0, u8(m)]], 2, 44100).map(s => s.cts)), [44100, 45124]);
  });
});

/* a decoder that needs no browser: every packet is its own sound (32-bit floats, 16 kHz, one channel per plane) */
const G = await X.getRange2.constructor('return globalThis')(); // the app's own realm
G.AudioDecoder = class {
  constructor({ output }) {
    Object.assign(this, { output, q: [], state: 'unconfigured' });
  }
  configure(cfg) {
    Object.assign(this, { cfg, state: 'configured' });
  }
  decode(c) {
    this.q.push(c);
  }
  async flush() {
    const ch = this.cfg.numberOfChannels || 1;
    for (const c of this.q.splice(0)) {
      const all = new Float32Array(c.data.slice().buffer),
        n = all.length / ch;
      this.output({ numberOfFrames: n, numberOfChannels: ch, sampleRate: this.cfg.sampleRate, timestamp: c.timestamp, close() {}, copyTo: (m, { planeIndex }) => m.set(all.subarray(planeIndex * n, planeIndex * n + n)) });
    }
  }
  close() {
    this.state = 'closed';
  }
};
G.EncodedAudioChunk = class {
  constructor(o) {
    Object.assign(this, o);
  }
};
/* a file of packets of 0.1 s; value(frame, channel) is the sound; skip(k) leaves packet k out of the file */
function packets({ sec = 10, ch = 1, value = f => f / 1e6, skip = () => false }) {
  const N = 1600,
    parts = [],
    sm = [];
  let offset = 0;
  for (let k = 0; k < sec * 10; k++) {
    if (skip(k)) continue;
    const x = new Float32Array(N * ch);
    for (let c = 0; c < ch; c++) for (let i = 0; i < N; i++) x[c * N + i] = value(k * N + i, c);
    parts.push(x);
    sm.push({ offset, size: x.byteLength, cts: k * N, duration: N });
    offset += x.byteLength;
  }
  X.markHoles(sm, 16000);
  return { kind: 'mp4', file: new Blob(parts), sm, ts: 16000, sr: 16000, dur: sec, cfg: { codec: 'test', sampleRate: 16000, numberOfChannels: ch }, notes: [], st: { reads: 0, bytes: 0, ms: 0 } };
}

test('where packets are missing', () => {
  const holes = (sm, ts = 48000) => plain(X.markHoles(sm.map(([cts, duration]) => ({ cts, duration })), ts).map((s, k) => (s.hole ? k : -1)).filter(k => k >= 0));
  // a table in moov: the sample before the hole is given all of it as its duration
  assert.deepEqual(holes([[0, 1024], [1024, 1024 + 240000], [242048, 1024], [243072, 1024]]), [2]);
  // fragments: the time jumps
  assert.deepEqual(holes([[0, 1024], [1024, 1024], [242048, 1024], [243072, 1024]]), [2]);
  // nothing missing: equal packets, a last packet of length 0, a shorter last packet, 80 ms of slack
  assert.deepEqual(holes([[0, 1024], [1024, 1024], [2048, 0]]), []);
  assert.deepEqual(holes([[0, 1024], [1024, 1024], [2048, 100]]), []);
  assert.deepEqual(holes([[0, 1024], [1024 + 3840, 1024]]), []);
  assert.deepEqual(holes([[0, 1024], [1024 + 5000, 1024]]), [1]);
});
test('packets missing in the middle: the sound after the hole stays at its own time', async () => {
  const src = packets({ skip: k => k >= 30 && k < 62 }), // 3.0 to 6.2 s are not in the file
    at = (a, t) => Math.round(a[Math.round(t * 16000)] * 1e6);
  const { a } = await X.getRange2(src, 0, 10, 0); // everything in one go, as the full analysis reads
  for (const t of [0.5, 2.99, 6.2, 6.25, 8, 9.99]) assert.equal(at(a, t), Math.round(t * 16000), `at ${t} s`);
  for (const t of [3, 4.5, 6.19]) assert.equal(at(a, t), 0, `silence at ${t} s`);
  const b = (await X.getRange2(src, 5.5, 7.5, 0)).a; // a piece that begins inside the hole
  assert.equal(at(b, 0.3), 0);
  assert.equal(at(b, 1.5), 7 * 16000);
  // the second stream (32 kHz for the full model) follows the same clock
  const r = await X.getRange2(src, 0, 10, 32000);
  assert.ok(Math.abs(r.b[Math.round(8 * 32000)] * 1e6 - 8 * 16000) < 2, '32 kHz after the hole');
  assert.equal(r.b[Math.round(4.5 * 32000)], 0);
});

test('which channel to listen to', async t => {
  // loud(place, channel, how many places before) → amplitude; returns the channel and how many places were looked at
  const choose = async (loud, n = 2) => {
    let looked = 0;
    const c = await X.findChan(1200, async (at, E) => {
      for (let k = 0; k < n; k++) E[k] = loud(at, k, looked) ** 2;
      looked++;
    });
    return [c, looked];
  };
  await t.test('both channels alike, the first louder, or the first a safety copy 12 dB down: the first, settled after four places', async () => {
    assert.deepEqual(await choose(() => 0.1), [0, 4]);
    assert.deepEqual(await choose((_, c) => (c ? 0.001 : 0.1)), [0, 4]);
    assert.deepEqual(await choose((_, c) => (c ? 0.1 : 0.025)), [0, 4]);
    assert.deepEqual(await choose((_, c) => (c ? 0.1 : 0.012)), [0, 4]); // 18 dB under
  });
  await t.test('the first silent or far quieter everywhere: the one that is loudest most often, after all twelve', async () => {
    assert.deepEqual(await choose((_, c) => (c ? 0.1 : 0)), [1, 12]);
    assert.deepEqual(await choose((_, c) => (c ? 0.1 : 0.002)), [1, 12]); // 34 dB under
    assert.deepEqual(await choose((_, c, k) => [0, 0.01, k % 3 ? 0.2 : 0, 0, 0.05, 0][c], 6), [2, 12]);
  });
  await t.test('one pop on an empty channel does not win against quiet music on the first', async () => {
    assert.deepEqual((await choose((_, c, k) => (c ? (k === 2 ? 0.7 : 0) : 0.03)))[0], 0);
    // nor do two; the first has to be far under in three of four places
    assert.deepEqual((await choose((_, c, k) => (c ? (k < 8 ? 0.7 : 0) : 0.03)))[0], 0);
    assert.deepEqual((await choose((_, c, k) => (c ? (k < 9 ? 0.7 : 0) : 0.03)))[0], 1);
  });
  await t.test('silent places say nothing; fewer than four that say something, or none: the first', async () => {
    assert.deepEqual(await choose((_, c, k) => (k < 6 ? 0 : 0.1)), [0, 10]); // six silent places, then four where the first is fine
    assert.deepEqual(await choose((_, c, k) => (k < 3 && c ? 0.1 : 0)), [0, 12]);
    assert.deepEqual(await choose((_, c) => (c ? 0.0005 : 0)), [0, 12]);
  });
  await t.test('a place that cannot be read is passed over', async () => {
    let n = 0;
    assert.equal(await X.findChan(1200, async (at, E) => { if (n++ % 2) throw new Error('decode'); E[0] = 0; E[1] = 0.01; }), 1);
    assert.equal(await X.findChan(1200, async () => { throw new Error('decode'); }), 0);
  });
  await t.test('the places are the same every time and jump around', async () => {
    const seen = [];
    for (let i = 0; i < 2; i++) await X.findChan(1200, async (at, E) => (seen.push(at), (E[0] = E[1] = 0)));
    assert.deepEqual(seen.slice(0, 12), seen.slice(12));
    assert.deepEqual(seen.slice(0, 3), [49.75, 549.75, 1049.75]);
    assert.equal(new Set(seen).size, 12);
  });
  await t.test('a file with the sound on the right: every reader gets that channel, and the user is told once; again gives the same', async () => {
    for (let i = 0; i < 2; i++) {
      const src = await X.listenTo(packets({ ch: 2, value: (f, c) => (c ? 0.25 + f / 1e6 : 0) }));
      assert.equal(src.chan, 1);
      assert.deepEqual(plain(src.notes), ['左聲道幾乎沒有聲音，改用右聲道']);
      const r = await X.getRange2(src, 2, 4, 32000);
      assert.ok(Math.abs(r.a[16000] - (0.25 + 3 * 0.016)) < 1e-6);
      assert.ok(Math.abs(r.b[32000] - (0.25 + 3 * 0.016)) < 1e-3);
    }
    const four = await X.listenTo(packets({ ch: 4, value: (f, c) => (c === 2 ? 0.3 : 0.001) }));
    assert.equal(four.chan, 2);
    assert.deepEqual(plain(four.notes), ['第 1 聲道幾乎沒有聲音，改用第 3 聲道']);
  });
  await t.test('ordinary files: the first channel, nothing said; one channel is settled at the first place', async () => {
    const st = await X.listenTo(packets({ ch: 2, value: (f, c) => (c ? -0.2 : 0.2) }));
    assert.equal(st.chan, 0);
    assert.deepEqual(plain(st.notes), []);
    assert.equal((await X.getRange2(st, 1, 2, 0)).a[100], Math.fround(0.2));
    const mono = packets({ value: () => 0 });
    assert.equal((await X.listenTo(mono)).chan, 0);
    assert.equal(mono.st.reads, 1);
    // the file says one channel and the decoder gives two (HE-AAC v2): what comes out counts
    const ps = packets({ ch: 2, value: (f, c) => (c ? 0.2 : 0) });
    ps.cfg.numberOfChannels = 1;
    const own = G.AudioDecoder.prototype.configure;
    G.AudioDecoder.prototype.configure = function (cfg) { Object.assign(this, { cfg: { ...cfg, numberOfChannels: 2 }, state: 'configured' }); };
    try {
      assert.equal((await X.listenTo(ps)).chan, 1);
    } finally {
      G.AudioDecoder.prototype.configure = own;
    }
    assert.deepEqual(plain(ps.notes), ['左聲道幾乎沒有聲音，改用右聲道']);
  });
  await t.test('an analysis made from another channel does not fit', () => {
    const c = { dur: 100 };
    assert.equal(X.cacheFits(c, { dur: 100, chan: 0 }), true);
    assert.equal(X.cacheFits(c, { dur: 100 }), true);
    assert.equal(X.cacheFits(c, { dur: 100, chan: 1 }), false);
    assert.equal(X.cacheFits({ dur: 100, chan: 1 }, { dur: 100, chan: 1 }), true);
  });
  await t.test('a show saved from the silent channel by the version before: segments stay, curves and waveform go, the user is told', () => {
    const old = { v: 2, dur: 100, fps: 25, mode: 'yam', parts: [], pn: {}, blocks: [{ id: 1, type: 'quiet', s: 0, e: 100, name: '我的歌', conf: 1 }], cur: { n: 100, db: Array(100).fill(-80), env: 'AAAA' } },
      p = X.readProject(old),
      now = X.rebase(p, { dur: 100, shift: 0, chan: 1 });
    assert.equal(now.cur, null);
    assert.equal(now.chan, 1);
    assert.equal(now.blocks[0].name, '我的歌');
    assert.match(X.movedNote(now), /另一個聲道.*重新分析/);
    assert.equal(X.rebase(p, { dur: 100, shift: 0, chan: 0 }), p); // an ordinary file: untouched
    assert.equal(X.movedNote(p), '');
    // saved by this version from the right channel, opened again: nothing to do; and the channel is in what is saved
    const again = X.readProject({ ...old, chan: 1 });
    assert.equal(X.rebase(again, { dur: 100, shift: 0, chan: 1 }), again);
    X.S.src = { chan: 1 };
    assert.equal(X.project().chan, 1);
    X.S.src = { chan: 0 };
    assert.equal('chan' in JSON.parse(JSON.stringify(X.project())), false);
    X.S.src = null;
  });
});

/* ----- uncompressed sound in MOV/MP4 ----- */
// a moov with one sound track. entry: the description after its size and name; tables as lists of numbers
function pcmMoov({ fmt = 'sowt', entry, ts = 48000, len = 0, stts = [[48000, 1]], stsc = [[1, 48000]], stsz = [1, 48000], stco = [1000], co64, elst }) {
  const full = (type, ...x) => box(type, 0, ...x),
    stbl = box(
      'stbl',
      full('stsd', 1, box(fmt, [0, 16], [0, 16], [0, 16], [1, 16], ...entry)),
      full('stts', stts.length, ...stts.flat()),
      full('stsc', stsc.length, ...stsc.flatMap(([c, n]) => [c, n, 1])),
      full('stsz', ...stsz),
      co64 ? full('co64', co64.length, ...co64.map(x => [x, 64])) : full('stco', stco.length, ...stco)
    );
  return u8(box('moov', box('mvhd', 0), box('trak', box('tkhd', 0), ...(elst ? [box('edts', full('elst', elst.length, ...elst.flat(), ...elst.map(() => 0x10000)))] : []), box('mdia', full('mdhd', 0, 0, ts, len), full('hdlr', 0, 'soun'), box('minf', stbl)))));
}
// the old header of a description: version, channels, bits, rate
const v0 = (ch, bits, rate, ver = 0) => [[ver, 16], [0, 16], 0, [ch, 16], [bits, 16], 0, rate << 16],
  v1 = (ch, bits, rate) => [...v0(ch, bits, rate, 1), 0, 0, 0, 0],
  v2 = (ch, bits, rate, flags) => {
    const f = Buffer.alloc(8);
    f.writeDoubleBE(rate);
    return [...v0(3, 16, 1, 2), 72, f, ch, 0x7f000000, bits, flags, 0, 0];
  };
const formatOf = o => {
  const u = pcmMoov(o),
    T = X.soundTraks(u)[0];
  return plain(X.pcmFormat(u, T));
};
test('uncompressed sound: how the numbers are stored', () => {
  const F = (rate, ch, bits, float, be, v2) => ({ rate, ch, bits, float, be, ...(v2 ? { v2 } : {}) });
  assert.deepEqual(formatOf({ fmt: 'sowt', entry: v0(2, 16, 48000) }), F(48000, 2, 16, false, false));
  assert.deepEqual(formatOf({ fmt: 'twos', entry: v0(2, 16, 44100) }), F(44100, 2, 16, false, true)); // Sony XAVC S
  assert.deepEqual(formatOf({ fmt: 'in24', entry: v1(2, 16, 48000) }), F(48000, 2, 24, false, true));
  assert.deepEqual(formatOf({ fmt: 'in24', entry: [...v1(4, 16, 48000), box('wave', box('frma', 'in24'), box('enda', [1, 16]))] }), F(48000, 4, 24, false, false));
  assert.deepEqual(formatOf({ fmt: 'fl32', entry: [...v1(1, 16, 48000), box('wave', box('enda', [1, 16]))] }), F(48000, 1, 32, true, false));
  assert.deepEqual(formatOf({ fmt: 'lpcm', entry: v2(2, 24, 96000, 0x0c) }), F(96000, 2, 24, false, false, true)); // rate over 65535: only version 2 can say it
  assert.deepEqual(formatOf({ fmt: 'lpcm', entry: v2(6, 32, 48000, 0x0b) }), F(48000, 6, 32, true, true, true));
  assert.deepEqual(formatOf({ fmt: 'ipcm', entry: [...v0(2, 16, 48000), box('pcmC', 0, [1, 8], [24, 8])] }), F(48000, 2, 24, false, false));
  assert.deepEqual(formatOf({ fmt: 'fpcm', entry: [...v0(2, 16, 48000), box('pcmC', 0, [0, 8], [32, 8])] }), F(48000, 2, 32, true, true));
  // not read here: these say why, so that the user gets words and not noise
  assert.match(formatOf({ fmt: 'lpcm', entry: v2(2, 24, 48000, 0x2c) }).bad, /分開/);
  assert.match(formatOf({ fmt: 'raw ', entry: v0(1, 8, 22050) }).bad, /raw 8/);
  assert.match(formatOf({ fmt: 'twos', entry: v0(1, 8, 22050) }).bad, /8/);
  assert.ok(formatOf({ fmt: 'ipcm', entry: v0(2, 16, 48000) }).bad);
  assert.ok(formatOf({ fmt: 'ulaw', entry: v0(1, 16, 8000) }).bad);
});
test('uncompressed sound: the table becomes pieces of at most a quarter second', () => {
  const P = { rate: 48000, ch: 2, bits: 16 },
    table = (o, p = P) => {
      const u = pcmMoov({ entry: v0(2, 16, 48000), ...o });
      return plain(X.pcmTable(u, X.soundTraks(u)[0], p).map(s => [s.offset, s.size, s.cts, s.duration, ...(s.hole ? ['hole'] : [])]));
    };
  // one frame per sample (stsz says 1, as old QuickTime does, or the frame size): two chunks of 0.5 s and 0.3 s
  const two = { stts: [[38400, 1]], stsc: [[1, 24000], [2, 14400]], stsz: [1, 38400], stco: [1000, 500000] },
    want = [[1000, 48000, 0, 12000], [49000, 48000, 12000, 12000], [500000, 48000, 24000, 12000], [548000, 9600, 36000, 2400]];
  assert.deepEqual(table(two), want);
  assert.deepEqual(table({ ...two, stsz: [4, 38400] }), want);
  // places beyond 4 GB
  assert.deepEqual(table({ stts: [[100, 1]], stsc: [[1, 100]], stsz: [4, 100], co64: [5e9] }), [[5e9, 400, 0, 100]]);
  // a block of 1920 frames per sample (one per picture at 25 fps), and a time base that is not the rate
  assert.deepEqual(table({ stts: [[3, 1920]], stsc: [[1, 3]], stsz: [7680, 3], stco: [64] }), [[64, 23040, 0, 5760]]);
  assert.deepEqual(table({ ts: 96000, stts: [[100, 2]], stsc: [[1, 100]], stsz: [4, 100], stco: [64] }), [[64, 400, 0, 200]]);
  // the table ends before the chunks do, or the other way round: no more than both hold
  assert.deepEqual(table({ stts: [[50, 1]], stsc: [[1, 100]], stsz: [4, 50], stco: [64, 9999] }), [[64, 200, 0, 50]]);
  assert.deepEqual(table({ stts: [[50, 1]], stsc: [[1, 100]], stsz: [4, 100], stco: [64] }), [[64, 200, 0, 50]]);
  // packets of a constant size on a time base that is not the rate (30000 units a second, 1600 frames each 1000 units long)
  assert.deepEqual(table({ ts: 30000, stts: [[20, 1000]], stsc: [[1, 20]], stsz: [6400, 20], stco: [64] }), [[64, 44800, 0, 7000], [44864, 44800, 7000, 7000], [89664, 38400, 14000, 6000]]);
  // a sample that lasts longer than the others: sound is missing after it
  assert.deepEqual(table({ stts: [[99, 1], [1, 240001], [100, 1]], stsc: [[1, 200]], stsz: [4, 200], stco: [64] }), [[64, 396, 0, 99], [460, 4, 99, 1], [464, 400, 240100, 100, 'hole']]);
  // blocks of unequal length, a size for each
  assert.deepEqual(table({ ts: 30000, stts: [[3, 1001]], stsc: [[1, 3]], stsz: [0, 3, 6408, 6404, 6408], stco: [64] }), [[64, 6408, 0, 1001], [6472, 6404, 1001, 1001], [12876, 6408, 2002, 1001]]);
  // equal blocks that do not hold a whole number of frames cannot be right: nothing, and the caller says so
  assert.deepEqual(table({ ts: 30000, stts: [[3, 1001]], stsc: [[1, 3]], stsz: [6406, 3], stco: [64] }), []);
  assert.deepEqual(table({ stts: [], stsc: [], stsz: [4, 0], stco: [] }), []);
});
test('uncompressed sound: numbers of every kind become the same sound, one channel at a time', () => {
  const want = [0.5, -0.25, 0.125, -1],
    put = { 16: (b, p, v, le) => (le ? b.writeInt16LE(v * 32768, p) : b.writeInt16BE(v * 32768, p)), 24: (b, p, v, le) => (le ? b.writeIntLE(v * 8388608, p, 3) : b.writeIntBE(v * 8388608, p, 3)), 32: (b, p, v, le) => (le ? b.writeInt32LE(v * 2147483648, p) : b.writeInt32BE(v * 2147483648, p)), f32: (b, p, v, le) => (le ? b.writeFloatLE(v, p) : b.writeFloatBE(v, p)), f64: (b, p, v, le) => (le ? b.writeDoubleLE(v, p) : b.writeDoubleBE(v, p)) };
  for (const [kind, bits, float] of [[16, 16, false], [24, 24, false], [32, 32, false], ['f32', 32, true], ['f64', 64, true]])
    for (const be of [false, true]) {
      const B = bits / 8,
        b = Buffer.alloc(B * 3 * 4); // three channels: silence, the sound, the sound upside down
      want.forEach((v, k) => (put[kind](b, (k * 3 + 1) * B, v, !be), put[kind](b, (k * 3 + 2) * B, v === -1 ? -1 : -v, !be)));
      for (const [c, sign] of [[0, 0], [1, 1], [2, -1]]) {
        const m = new Float32Array(4);
        X.pcmPlane(u8(b), { bits, float, be, ch: 3 }, c, m);
        assert.deepEqual([...m].map(x => x + 0), want.map(v => (sign < 0 && v === -1 ? -1 : v * sign + 0)), `${kind} ${be ? 'big' : 'little'} channel ${c}`);
      }
    }
});
test('uncompressed sound: a camera file is read like any other, holes, a late start and a cut-off end included', async () => {
  // 10 s, 16 kHz stereo, 16 bits big-endian (twos): left counts frames, right is silent. 2.0–2.5 s were never recorded.
  const N = 160000,
    data = Buffer.alloc(N * 4);
  for (let i = 0; i < N; i++) data.writeInt16BE(i % 20000, i * 4);
  const o = { fmt: 'twos', entry: v0(2, 16, 16000), ts: 16000, len: N + 8000, stts: [[31999, 1], [1, 8001], [N - 32000, 1]], stsc: [[1, 40000]], stsz: [1, N], stco: [100, 160100, 320100, 480100], elst: [[1000, -1], [9000, 0]] },
    moov = pcmMoov(o),
    T = X.soundTraks(moov)[0];
  assert.equal(T.fmt, 'twos');
  const open = async bytes => {
    const R = X.pcmTrack(moov, T, 0, { name: '演出.MP4' }, 'keep');
    return X.soundSrc(new Blob([Buffer.alloc(100), bytes]), R.sm, { ...R, shift: 1 }); // the sound starts a second after the picture
  };
  const src = await open(data),
    at = (a, t) => Math.round(a[Math.round(t * 16000)] * 32768);
  assert.equal(src.dur, 11.5);
  assert.equal(src.chan, 0);
  const { a } = await X.getRange2(src, 0, 11.5, 0);
  assert.equal(at(a, 0.5), 0); // before the sound starts
  for (const [t, frame] of [[1, 0], [2.5, 24000], [2.999, 31984], [3.5, 32000], [3.75, 36000], [11, 152000]]) assert.equal(at(a, t), frame % 20000, `at ${t} s`);
  assert.equal(at(a, 3.25), 0); // the hole
  const part = (await X.getRange2(src, 7.3, 7.4, 0)).a; // a short piece from the middle of a piece of the table
  assert.equal(at(part, 0), (6.3 * 16000 - 8000) % 20000);
  assert.equal(part.length, 1600);
  // the card was pulled: the table promises more than is there
  const cut = await open(data.subarray(0, 100000 * 4));
  assert.equal(cut.dur, 7.75); // 6.25 s of sound, the hole, the late start
  assert.match(cut.notes[0], /不完整/);
  // what the description gets wrong, the table puts right: version 1 says 16 bits for 24-bit sound, the old rate field cannot hold 96 kHz
  const fix = o2 => { const m = pcmMoov(o2); return plain(X.pcmTrack(m, X.soundTraks(m)[0], 0, { name: 'a.mov' }, 'keep').raw); };
  assert.deepEqual(fix({ fmt: 'ipcm', entry: [...v0(2, 16, 48000), box('pcmC', 0, [1, 8], [32, 8])], stsz: [6, 48000] }).bits, 24); // as ffmpeg 6 writes it
  assert.deepEqual(fix({ fmt: 'sowt', entry: v0(2, 16, 96000 & 0xffff), ts: 96000, stsz: [4, 48000] }).rate, 96000);
  assert.deepEqual(fix({ fmt: 'lpcm', entry: v2(2, 24, 96000, 0x0c), ts: 96000, stsz: [6, 48000] }), { rate: 96000, ch: 2, bits: 24, float: false, be: false, v2: true });
  assert.deepEqual(fix({ fmt: 'fl32', entry: v1(2, 16, 48000), stsz: [8, 48000] }).bits, 32);
  // kinds that cannot be read say so
  const bad = pcmMoov({ ...o, fmt: 'raw ', entry: v0(1, 8, 16000) });
  const file = { name: '演出 01.MOV' };
  assert.throws(() => X.pcmTrack(bad, X.soundTraks(bad)[0], 0, file, 'keep'), e => /聲音（raw）/.test(e.message) && e.cmd === 'ffmpeg -i "演出 01.MOV" -c:v copy -c:a aac -b:a 192k "演出 01_aac.mp4"' && e.message.endsWith(e.cmd));
  assert.throws(() => X.pcmTrack(bad, X.soundTraks(bad)[0], 0, file, 'sound'), e => e.cmd === 'ffmpeg -i "演出 01.MOV" -vn -c:a aac -b:a 192k "演出 01.m4a"');
  const none = pcmMoov({ ...o, stts: [], stsc: [], stsz: [1, 0], stco: [] });
  assert.throws(() => X.pcmTrack(none, X.soundTraks(none)[0], 0, file, 'keep'), /音軌是空的/);
  const frag = pcmMoov({ ...o, stts: [], stsc: [], stsz: [0, 0], stco: [] });
  assert.throws(() => X.pcmTrack(frag, X.soundTraks(frag)[0], 3, file, 'keep'), /twos.*一小段/);
});

test('a description of version 2 tells the real rate and channels, whatever the codec', () => {
  const u = pcmMoov({ fmt: 'mp4a', entry: v2(6, 16, 96000, 0) }),
    T = X.soundTraks(u)[0];
  assert.deepEqual(plain(X.soundV2(u, T)), { rate: 96000, ch: 6 });
  const old = pcmMoov({ fmt: 'mp4a', entry: v1(2, 16, 48000) });
  assert.equal(X.soundV2(old, X.soundTraks(old)[0]), null);
  assert.equal(X.soundV2(u, undefined), null);
});
test('a file that cannot be read: the message ends in a command with the file\'s own name, which the page can copy', async () => {
  const cmd = (name, how) => X.needsFfmpeg({ name }, '原因', how).cmd;
  assert.equal(cmd('演出 01.MOV', 'keep'), 'ffmpeg -i "演出 01.MOV" -c:v copy -c:a aac -b:a 192k "演出 01_aac.mp4"');
  assert.equal(cmd("it's.mkv", 'mp4'), 'ffmpeg -i "it\'s.mkv" -c copy "it\'s.mp4"');
  assert.deepEqual([cmd('a.mp4', 'mp4'), cmd('a.M4A', 'sound')], ['ffmpeg -i "a.mp4" -c copy "a_new.mp4"', 'ffmpeg -i "a.M4A" -vn -c:a aac -b:a 192k "a_aac.m4a"'], 'never onto itself');
  // a name that would end the quotes or be expanded by a shell is not put into a command
  for (const n of ['5" tape.wav', 'cost $HOME.wav', 'a`b`.wav']) assert.equal(cmd(n, 'sound'), 'ffmpeg -i "輸入檔.wav" -vn -c:a aac -b:a 192k "輸入檔.m4a"');
  assert.equal(X.needsFfmpeg({ name: 'x.aiff' }, '原因', 'sound').message, '原因：ffmpeg -i "x.aiff" -vn -c:a aac -b:a 192k "x.m4a"');
  G.OfflineAudioContext = class {
    decodeAudioData() {
      return Promise.reject(new Error('Unable to decode audio data'));
    }
  };
  const f = new Blob(['FORM....AIFF']);
  f.name = '錄音 3.aiff';
  await assert.rejects(X.openSound(f), e => e.cmd === 'ffmpeg -i "錄音 3.aiff" -vn -c:a aac -b:a 192k "錄音 3.m4a"' && /無法解碼.*沒有聲音/.test(e.message));
  // two hours in a format that is decoded whole: the browser's reason is the same, the user is told the real one
  const own = G.Audio;
  G.Audio = class { set src(_) { this.duration = 7510; queueMicrotask(() => this.onloadedmetadata()); } };
  await assert.rejects(X.openSound(f), e => /2:05:10.*太長/.test(e.message) && !/沒有聲音/.test(e.message) && /\.m4a"$/.test(e.cmd));
  G.Audio = own;
  const big = { name: 'obs.mkv', size: 3e9, slice: () => new Blob(['\x1aE\xdf\xa3........']) };
  await assert.rejects(X.openSound(big), e => e.cmd === 'ffmpeg -i "obs.mkv" -c copy "obs.mp4"' && /1\.5 GB/.test(e.message));
});

/* ----- Matroska: elements by hand -----
   el(name, part, …): parts are bytes, text or whole numbers; open(name, …): its length is not written, as in a live recording */
const hex = n => Buffer.from(n.toString(16).padStart(2 * Math.ceil(n.toString(16).length / 2), '0'), 'hex'),
  body = parts => Buffer.concat(parts.map(p => (typeof p === 'number' ? hex(p) : Buffer.from(p)))),
  el = (name, ...parts) => { const b = body(parts), n = Buffer.alloc(8); n.writeBigUInt64BE(BigInt(b.length) | (1n << 56n)); return Buffer.concat([hex(name), b.length < 127 ? Buffer.from([0x80 | b.length]) : n, b]); },
  open = (name, ...parts) => Buffer.concat([hex(name), hex(0x01), Buffer.alloc(7, 0xff), body(parts)]),
  f64 = v => { const b = Buffer.alloc(8); b.writeDoubleBE(v); return b; },
  HEAD = el(0x1a45dfa3, el(0x4282, 'matroska')),
  track = (no, codec, rate, ch, ...more) => el(0xae, el(0xd7, no), el(0x83, 2), el(0x86, codec), el(0xe1, el(0xb5, f64(rate)), el(0x9f, ch)), ...more),
  AACp = el(0x63a2, [0x14, 0x08]), // what describes the AAC to the decoder
  PIC = el(0xae, el(0xd7, 7), el(0x83, 1), el(0x86, 'V_MPEG4/ISO/AVC'), el(0x23e383, 40000000), el(0xe0, el(0xb0, 640), el(0xba, 360))),
  block = (no, rel, data, flags = 0x80) => { const h = Buffer.from([0x80 | no, 0, 0, flags]); h.writeInt16BE(rel, 1); return el(0xa3, h, data); },
  cluster = (ms, ...b) => el(0x1f43b675, el(0xe7, ms), ...b),
  segment = (...b) => el(0x18538067, ...b),
  named = (parts, name = 'a.mka') => Object.assign(new Blob(parts), { name });
// "AAC" for the stand-in decoder: a packet is 1024 floats at 16 kHz (64 ms) that count on from k * 1024
const pk = k => Buffer.from(Float32Array.from({ length: 1024 }, (_, i) => (k * 1024 + i) / 1e6).buffer),
  rows = src => plain(src.sm.map(x => [x.cts, x.duration, x.size, x.hole || 0])),
  heard = async (src, t) => Math.round((await X.getRange2(src, t, t + 0.01, 0)).a[0] * 1e6);
const mkv = f => { G.AudioDecoder.isConfigSupported = async c => ({ supported: /^(mp4a\.40\.2|opus|flac)$/.test(c.codec) }); return X.openMKV(f); };
test('Matroska: the table is made from the blocks, their rounded times are put right', async () => {
  const T = [el(0x1549a966, el(0x2ad7b1, 1000000)), el(0x1654ae6b, PIC, track(1, 'A_AAC', 16000, 1, AACp))],
    pic = Buffer.alloc(9000, 1), // the picture's blocks lie between
    file = named([HEAD, segment(el(0xec, Buffer.alloc(40)), ...T, cluster(0, block(7, 0, pic), ...[0, 1, 2, 3].map(k => block(1, Math.round(k * 64), pk(k))), block(7, 40, pic)), el(0xbf, 'crc!'),
      cluster(256, ...[4, 5].map(k => block(1, k * 64 - 256 + (k & 1), pk(k))), el(0xa0, el(0xa1, [0x81, 0, 128, 0], pk(6)), el(0x9b, 64))), el(0x1254c367, 'tags'))], 'a.mkv'),
    src = await mkv(file);
  assert.equal(src.cfg.codec, 'mp4a.40.2');
  assert.deepEqual(rows(src), [0, 1, 2, 3, 4, 5, 6].map(k => [k * 1024, 1024, 4096, 0]), 'exact, though one block says 1 ms too much');
  for (const x of [0, 3, 6]) assert.deepEqual(Buffer.from(await file.slice(src.sm[x].offset, src.sm[x].offset + 4096).arrayBuffer()), pk(x), 'the place in the file');
  assert.equal(await heard(src, 0.2), 3200);
  assert.deepEqual([src.dur, src.shift, src.fps, src.w, src.h, plain(src.notes)], [0.448, 0, 25, 640, 360, []]);
});
test('Matroska: several packets in one block, their sizes written in three ways', async () => {
  const F = (b, how) => plain(X.mkvFrames(u8(b), 0, b.length, how));
  assert.deepEqual(F(Buffer.alloc(50), 0), [[0, 50]]);
  assert.deepEqual(F(Buffer.concat([Buffer.from([2, 255, 45, 10]), Buffer.alloc(320)]), 1), [[4, 300], [304, 10], [314, 10]]);
  assert.deepEqual(F(Buffer.concat([Buffer.from([3]), Buffer.alloc(40)]), 2), [[1, 10], [11, 10], [21, 10], [31, 10]]);
  assert.deepEqual(F(Buffer.concat([Buffer.from([2, 0x41, 0xf4, 0x5f, 0xeb]), Buffer.alloc(1000)]), 3), [[5, 500], [505, 480], [985, 20]]); // 500, then 20 less (2 bytes), then the rest
  const lace = (k, how) => [Buffer.from([2]), ...(how === 0x06 ? [Buffer.from([0x50, 0x00, 0xbf])] : how === 0x02 ? [Buffer.alloc(16, 255), Buffer.from([16]), Buffer.alloc(16, 255), Buffer.from([16])] : []), pk(k), pk(k + 1), pk(k + 2)];
  const src = await mkv(named([HEAD, segment(el(0x1654ae6b, track(1, 'A_AAC', 16000, 1, AACp)), cluster(0, block(1, 0, Buffer.concat(lace(0, 0x06)), 0x86), block(1, 192, Buffer.concat(lace(3, 0x02)), 0x82), block(1, 384, Buffer.concat(lace(6, 0x04)), 0x84)))]));
  assert.deepEqual(rows(src), Array.from({ length: 9 }, (_, k) => [k * 1024, 1024, 4096, 0]));
  assert.equal(await heard(src, 0.5), 8000);
});
test('Matroska: live recordings write no lengths; sound that starts late, stops in between, or is cut off', async () => {
  const L = el(0x1654ae6b, track(1, 'A_AAC', 16000, 1, AACp)),
    live = await mkv(named([HEAD, open(0x18538067, L, open(0x1f43b675, el(0xe7, 0), block(1, 0, pk(0)), block(1, 64, pk(1))), open(0x1f43b675, el(0xe7, 128), block(1, 0, pk(2))))]));
  assert.deepEqual(rows(live), [0, 1, 2].map(k => [k * 1024, 1024, 4096, 0]));
  assert.deepEqual([live.dur, plain(live.notes), live.fps], [0.192, [], null]);
  // 3 s after the picture began, and 5 s missing after two packets
  const late = await mkv(named([HEAD, segment(L, cluster(3000, block(1, 0, pk(0)), block(1, 64, pk(1))), cluster(8128, block(1, 0, pk(2)), block(1, 64, pk(3))))]));
  assert.equal(late.shift, 3);
  assert.deepEqual(rows(late).map(r => [r[0] / 16, r[3]]), [[3000, 0], [3064, 0], [8128, 1], [8192, 0]]);
  assert.equal(await heard(late, 3.01), 160);
  assert.equal(await heard(late, 5), 0);
  assert.equal(await heard(late, 8.138), 2048 + 160);
  // the segment says it is longer than the file
  const whole = Buffer.concat([HEAD, segment(L, cluster(0, block(1, 0, pk(0)), block(1, 64, pk(1)), block(1, 128, pk(2))))]),
    cut = await mkv(named([whole.subarray(0, whole.length - 100)]));
  assert.equal(cut.sm.length, 2);
  assert.match(cut.notes[0], /不完整/);
  // two recordings one behind the other: the first is read
  const one = [HEAD, open(0x18538067, L, cluster(0, block(1, 0, pk(0)), block(1, 64, pk(1))))];
  assert.deepEqual(rows(await mkv(named([...one, ...one]))), [0, 1].map(k => [k * 1024, 1024, 4096, 0]));
  // zeros behind the end are not damage
  assert.deepEqual(plain((await mkv(named([whole, Buffer.alloc(5000)]))).notes), []);
});
test('Matroska: uncompressed sound, packets whose length is not written, other units of time', async () => {
  const pcm = k => { const b = Buffer.alloc(6400); for (let i = 0; i < 1600; i++) b.writeInt16LE(k * 1600 + i, i * 4); return b; }, // 0.1 s of stereo, 16 bits
    src = await mkv(named([HEAD, segment(el(0x1654ae6b, el(0xae, el(0xd7, 1), el(0x83, 2), el(0x86, 'A_PCM/INT/LIT'), el(0xe1, el(0xb5, f64(16000)), el(0x9f, 2), el(0x6264, 16)))), cluster(0, ...[0, 1, 2, 3].map(k => block(1, k * 100, pcm(k)))))]));
  assert.deepEqual(plain(src.raw), { rate: 16000, ch: 2, bits: 16, float: false, be: false });
  assert.equal(Math.round((await X.getRange2(src, 0.25, 0.26, 0)).a[0] * 32768), 4000);
  // Opus, 20 ms in each packet, three to a block; the clock counts tenths of a millisecond
  const op = k => Buffer.alloc(80 * 4, k),
    o = await mkv(named([HEAD, segment(el(0x1549a966, el(0x2ad7b1, 100000)), el(0x1654ae6b, track(1, 'A_OPUS', 48000, 1)), cluster(0, ...[0, 1, 2].map(k => block(1, k * 600, Buffer.concat([Buffer.from([2]), op(0), op(0), op(0)]), 0x84))))], 'a.webm'));
  assert.deepEqual(rows(o), Array.from({ length: 9 }, (_, k) => [k * 960, 960, 320, 0]));
});
test('Matroska: what is not read here says so, or goes to the whole-file decoder', async () => {
  const seg = (...tr) => named([HEAD, segment(el(0x1654ae6b, ...tr), cluster(0, block(1, 0, pk(0)), block(2, 0, pk(0))))], '演出.mkv');
  await assert.rejects(mkv(seg(PIC, track(1, 'A_AC3', 48000, 6))), e => /（AC3）/.test(e.message) && e.cmd === 'ffmpeg -i "演出.mkv" -c:v copy -c:a aac -b:a 192k "演出_aac.mp4"');
  await assert.rejects(mkv(seg(track(1, 'A_DTS', 48000, 6))), e => e.cmd === 'ffmpeg -i "演出.mkv" -vn -c:a aac -b:a 192k "演出.m4a"');
  await assert.rejects(mkv(seg(PIC)), /沒有音軌/);
  await assert.rejects(mkv(seg(track(3, 'A_AAC', 16000, 1, AACp))), /音軌是空的/);
  // the second track, when the first is of a kind the browser does not know
  assert.equal((await mkv(seg(track(1, 'A_AC3', 48000, 6), track(2, 'A_AAC', 16000, 1, AACp)))).cfg.codec, 'mp4a.40.2');
  for (const f of [seg(track(1, 'A_AAC', 16000, 1, AACp, el(0x6d80, el(0x6240, 'zlib')))), seg(track(1, 'A_AAC', 16000, 1)), named(['ID3 is not Matroska']), named([HEAD]), named([HEAD, segment(cluster(0))])]) assert.equal(await mkv(f), null);
  // stopped from outside, as when another file is opened
  await assert.rejects(X.openMKV(seg(track(1, 'A_AAC', 16000, 1, AACp)), () => { throw new Error('enough'); }), /enough/);
});

/* ----- WAV and AIFF ----- */
const le = (v, bits = 32) => { const b = Buffer.alloc(bits / 8); bits === 64 ? b.writeBigUInt64LE(BigInt(v)) : bits === 16 ? b.writeUInt16LE(v) : b.writeUInt32LE(v >>> 0); return b; },
  chunk = (id, body, size = body.length) => Buffer.concat([Buffer.from(id, 'latin1'), le(size), body, Buffer.alloc(body.length & 1)]),
  fmt = (tag, ch, rate, bits, ext) => chunk('fmt ', Buffer.concat([le(tag, 16), le(ch, 16), le(rate), le((rate * ch * bits) / 8), le((ch * bits) / 8, 16), le(bits, 16), ...(ext ? [le(22, 16), le(ext[1], 16), le(3), le(ext[0], 16), Buffer.alloc(14)] : [])])),
  file = (parts, name = 'a.wav') => Object.assign(new Blob(parts), { name });
// 3 s of 16 kHz stereo, 16 bits: left counts frames, right is its negative
const tone = (n = 48000) => { const b = Buffer.alloc(n * 4); for (let i = 0; i < n; i++) { b.writeInt16LE(i % 30000, i * 4); b.writeInt16LE(-(i % 30000), i * 4 + 2); } return b; };
test('WAV: the format chunk', () => {
  const F = b => plain(X.wavFormat(u8(b.subarray(8))));
  assert.deepEqual(F(fmt(1, 2, 48000, 24)), { rate: 48000, ch: 2, bits: 24, float: false, be: false });
  assert.deepEqual(F(fmt(3, 1, 96000, 32)), { rate: 96000, ch: 1, bits: 32, float: true, be: false });
  assert.deepEqual(F(fmt(0xfffe, 6, 48000, 32, [1, 24])), { rate: 48000, ch: 6, bits: 32, float: false, be: false }); // 24 bits in 4 bytes
  assert.deepEqual(F(fmt(0xfffe, 2, 48000, 64, [3, 64])), { rate: 48000, ch: 2, bits: 64, float: true, be: false });
  for (const other of [fmt(2, 2, 44100, 16), fmt(6, 1, 8000, 8), fmt(1, 1, 22050, 8), fmt(0xfffe, 2, 48000, 16, [6, 16])]) assert.equal(F(other), null); // ADPCM, A-law, 8 bits: left to the whole-file decoder
});
test('WAV is read piece by piece: chunks around the sound, odd sizes, sizes that were never written, files over 4 GB', async () => {
  const data = tone(),
    at = (a, t) => Math.round(a[Math.round(t * 16000)] * 32768),
    open = async f => { const s = await X.openSound(f); assert.equal(s.kind, 'mp4'); assert.equal(s.cfg.codec, 'pcm'); return s; },
    riff = (...chunks) => [Buffer.from('RIFF'), le(4 + chunks.reduce((a, c) => a + c.length, 0)), Buffer.from('WAVE'), ...chunks];
  const hear = async (src, sec = 3) => {
    assert.equal(src.dur, sec);
    assert.equal(src.chan, 0);
    const { a, b } = await X.getRange2(src, 0, sec, 32000);
    for (const t of [0, 0.3, 1.7, 2.9]) assert.equal(at(a, t), (t * 16000) % 30000, `at ${t} s`);
    assert.ok(Math.abs(b[32000] * 32768 - 16000) < 1, 'the 32 kHz stream is made from the sound, not from the 16 kHz one');
  };
  await hear(await open(file(riff(fmt(1, 2, 16000, 16), chunk('data', data)))));
  // a broadcast chunk of odd length before, a list after
  await hear(await open(file(riff(chunk('bext', Buffer.alloc(603)), fmt(1, 2, 16000, 16), chunk('JUNK', Buffer.alloc(28)), chunk('data', data), chunk('LIST', Buffer.alloc(10))))));
  // the recorder lost power: sizes 0, or all ones
  await hear(await open(file([Buffer.from('RIFF'), le(0), Buffer.from('WAVE'), fmt(1, 2, 16000, 16), chunk('data', data, 0)])));
  await hear(await open(file([Buffer.from('RIFF'), le(0xffffffff), Buffer.from('WAVE'), fmt(1, 2, 16000, 16), chunk('data', data, 0xffffffff)])));
  // RF64: the real sizes are in ds64
  await hear(await open(file([Buffer.from('RF64'), le(0xffffffff), Buffer.from('WAVE'), chunk('ds64', Buffer.concat([le(data.length + 80, 64), le(data.length, 64), le(48000, 64), le(0)])), fmt(1, 2, 16000, 16), chunk('data', data, 0xffffffff)])));
  // the size promises more than the file holds (a copy that stopped): what is there is read, and the user is told
  const cut = await open(file(riff(fmt(1, 2, 16000, 16), chunk('data', data.subarray(0, 32000 * 4), data.length))));
  assert.equal(cut.dur, 2);
  assert.match(cut.notes[0], /不完整/);
  // over 4 GB without ds64 the size has wrapped round: not believed (the file object only says how long it is)
  const real = new Blob(riff(fmt(1, 2, 16000, 16), chunk('data', data, 1234))),
    huge = { name: 'a.wav', size: 5e9, slice: (a, b) => real.slice(a, b) };
  assert.ok(Math.abs((await X.openWav(huge)).dur - 5e9 / 64000) < 1);
  // a short piece from the middle has no silence in front
  const src = await open(file(riff(fmt(1, 2, 16000, 16), chunk('data', data)))),
    part = (await X.getRange2(src, 1.3, 1.4, 0)).a;
  assert.equal(at(part, 0), 1.3 * 16000);
  assert.equal(at(part, 0.099), 1.399 * 16000);
  // the sound on the right only: the same rule as for every other file
  const right = Buffer.from(data);
  for (let i = 0; i < right.length; i += 4) right.writeInt16LE(0, i);
  assert.equal((await open(file(riff(fmt(1, 2, 16000, 16), chunk('data', right))))).chan, 1);
});
test('WAV of a kind that is not read here, and files that only look like WAV, go to the whole-file decoder as before', async () => {
  let asked = 0;
  G.OfflineAudioContext = class { decodeAudioData() { asked++; return Promise.reject(new Error('no')); } };
  const riff = (...c) => file([Buffer.from('RIFF'), le(100), Buffer.from('WAVE'), ...c]);
  for (const f of [riff(fmt(2, 2, 44100, 16), chunk('data', Buffer.alloc(64))), riff(chunk('data', Buffer.alloc(64))), riff(fmt(1, 2, 16000, 16)), file([Buffer.from('RIFF'), le(100), Buffer.from('AVI LIST')])]) await assert.rejects(X.openSound(f), /ffmpeg -i "a\.wav"/);
  assert.equal(asked, 4);
  await assert.rejects(X.openSound(file([Buffer.from('RIFF'), le(36), Buffer.from('WAVE'), fmt(1, 2, 16000, 16), chunk('data', Buffer.alloc(2), 2)])), /音軌是空的/);
});
test('AIFF and AIFC: big-endian, little-endian (sowt) and floats', async () => {
  const be = (v, bits = 32) => { const b = Buffer.alloc(bits / 8); bits === 16 ? b.writeUInt16BE(v) : b.writeUInt32BE(v); return b; },
    ck = (id, body) => Buffer.concat([Buffer.from(id, 'latin1'), be(body.length), body, Buffer.alloc(body.length & 1)]),
    rate80 = r => { const b = Buffer.alloc(10), e = Math.floor(Math.log2(r)); b.writeUInt16BE(16383 + e); b.writeUInt32BE(Math.round(r * 2 ** (31 - e)), 2); return b; },
    comm = (ch, n, bits, rate, how) => ck('COMM', Buffer.concat([be(ch, 16), be(n), be(bits, 16), rate80(rate), ...(how ? [Buffer.from(how), Buffer.from([0, 0])] : [])])),
    aiff = (kind, ...c) => file([Buffer.from('FORM'), be(4 + c.reduce((a, x) => a + x.length, 0)), Buffer.from(kind), ...c], 'a.aiff');
  assert.deepEqual(plain(X.aiffFormat(u8(comm(2, 100, 24, 44100).subarray(8)), 'AIFF')), { rate: 44100, ch: 2, bits: 24, float: false, be: true });
  assert.deepEqual(plain(X.aiffFormat(u8(comm(1, 100, 16, 48000, 'sowt').subarray(8)), 'AIFC')), { rate: 48000, ch: 1, bits: 16, float: false, be: false });
  assert.deepEqual(plain(X.aiffFormat(u8(comm(2, 100, 32, 96000, 'FL32').subarray(8)), 'AIFC')), { rate: 96000, ch: 2, bits: 32, float: true, be: true });
  assert.equal(X.aiffFormat(u8(comm(1, 100, 16, 8000, 'ulaw').subarray(8)), 'AIFC'), null);
  // 2 s of 16 kHz mono, 16 bits big-endian, counting frames; the sound chunk says where it begins
  const n = 32000,
    d = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) d.writeInt16BE(i % 30000, i * 2);
  const src = await X.openSound(aiff('AIFF', comm(1, n, 16, 16000), ck('SSND', Buffer.concat([be(6), be(0), Buffer.alloc(6), d]))));
  assert.equal(src.dur, 2);
  const { a } = await X.getRange2(src, 0, 2, 0);
  for (const t of [0, 0.5, 1.9]) assert.equal(Math.round(a[t * 16000] * 32768), (t * 16000) % 30000);
});
