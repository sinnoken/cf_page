// Reading the sound of a file: the parts that need no browser. Run: node --test src/segmenter/test/
// (test/media.mjs does the same with real files in Chrome)
import test from 'node:test';
import assert from 'node:assert/strict';
import { app } from './load.mjs';

const X = app(['fragSamples', 'getRange2', 'markHoles']);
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
  return { kind: 'mp4', file: new Blob(parts), sm, ts: 16000, sr: 16000, dur: sec, cfg: { codec: 'test', sampleRate: 16000, numberOfChannels: ch }, st: { reads: 0, bytes: 0, ms: 0 } };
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
