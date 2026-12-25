// Reading the sound of a file: the parts that need no browser. Run: node --test src/segmenter/test/
// (test/media.mjs does the same with real files in Chrome)
import test from 'node:test';
import assert from 'node:assert/strict';
import { app } from './load.mjs';

const X = app(['fragSamples', 'getRange2', 'markHoles', 'findChan', 'listenTo', 'cacheFits', 'UI', 'S', 'project', 'readProject', 'rebase', 'movedNote']);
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

test('which channel to listen to', async t => {
  const said = [];
  X.UI.notice = m => said.push(m);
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
      said.length = 0;
      const src = await X.listenTo(packets({ ch: 2, value: (f, c) => (c ? 0.25 + f / 1e6 : 0) }));
      assert.equal(src.chan, 1);
      assert.deepEqual(said, ['左聲道幾乎沒有聲音，改用右聲道']);
      const r = await X.getRange2(src, 2, 4, 32000);
      assert.ok(Math.abs(r.a[16000] - (0.25 + 3 * 0.016)) < 1e-6);
      assert.ok(Math.abs(r.b[32000] - (0.25 + 3 * 0.016)) < 1e-3);
    }
    said.length = 0;
    assert.equal((await X.listenTo(packets({ ch: 4, value: (f, c) => (c === 2 ? 0.3 : 0.001) }))).chan, 2);
    assert.deepEqual(said, ['第 1 聲道幾乎沒有聲音，改用第 3 聲道']);
  });
  await t.test('ordinary files: the first channel, nothing said; one channel is settled at the first place', async () => {
    said.length = 0;
    const st = await X.listenTo(packets({ ch: 2, value: (f, c) => (c ? -0.2 : 0.2) }));
    assert.equal(st.chan, 0);
    assert.equal((await X.getRange2(st, 1, 2, 0)).a[100], Math.fround(0.2));
    const mono = packets({ value: () => 0 });
    assert.equal((await X.listenTo(mono)).chan, 0);
    assert.equal(mono.st.reads, 1);
    // the file says one channel and the decoder gives two (HE-AAC v2): what comes out counts
    const ps = packets({ ch: 2, value: (f, c) => (c ? 0.2 : 0) });
    ps.cfg.numberOfChannels = 1;
    G.AudioDecoder.prototype.configure = function (cfg) { Object.assign(this, { cfg: { ...cfg, numberOfChannels: 2 }, state: 'configured' }); };
    try {
      assert.equal((await X.listenTo(ps)).chan, 1);
    } finally {
      delete G.AudioDecoder.prototype.configure;
    }
    assert.deepEqual(said, ['左聲道幾乎沒有聲音，改用右聲道']);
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
