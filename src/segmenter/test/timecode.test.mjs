// Timecodes in the EDL, the FCPXML and the table: every mark on the frame an editing program shows at that moment.
// The expected frames come from the SMPTE rules, worked out here and not taken from the app.
import test from 'node:test';
import assert from 'node:assert/strict';
import { app } from './load.mjs';
const X = app(['S', 'UI', 'docLoad', 'tc', 'edl', 'fcp', 'csv']);
Object.assign(X.UI, { save() {}, update() {} });
// frames per second as editing programs count them
const real = f => ({ 23.976: 24000 / 1001, 29.97: 30000 / 1001, 59.94: 60000 / 1001 })[f] || f;
/* timecode → frame number. Non-drop counts round(fps) frames per second. Drop-frame (the ; before the frames) leaves out
   frame numbers 00 and 01 (00–03 at 59.94) at the start of every minute that is not a multiple of ten. */
function framesOf(label, fps) {
  const m = /^(\d\d):(\d\d):(\d\d)([:;])(\d\d)$/.exec(label);
  assert.ok(m, 'not a timecode: ' + label);
  const [h, mi, s, f] = [m[1], m[2], m[3], m[5]].map(Number),
    nom = Math.round(fps),
    drop = m[4] === ';' ? (nom === 60 ? 4 : 2) : 0,
    mins = h * 60 + mi;
  assert.ok(mi < 60 && s < 60 && f < nom && !(drop && s === 0 && mi % 10 && f < drop), 'this timecode does not exist: ' + label);
  return (mins * 60 + s) * nom + f - drop * (mins - Math.floor(mins / 10));
}
const RATES = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60, 48, 15];

test('timecodes every editor knows', () => {
  const at = (frames, fps, drop, hour) => X.tc(frames / real(fps), fps, drop, hour);
  // drop-frame: 00:00:59;29 is followed by 00:01:00;02, but the tenth minute keeps its ;00
  assert.deepEqual([1799, 1800, 17981, 17982, 107892].map(f => at(f, 29.97, true)), ['00:00:59;29', '00:01:00;02', '00:09:59;29', '00:10:00;00', '01:00:00;00']);
  assert.deepEqual([3599, 3600, 35964, 215784].map(f => at(f, 59.94, true)), ['00:00:59;59', '00:01:00;04', '00:10:00;00', '01:00:00;00']);
  // non-drop simply counts frames: after an hour of 29.97 it is 3.6 s behind the clock, which drop-frame makes up for
  assert.equal(X.tc(3600, 29.97, false), '00:59:56:12');
  assert.equal(X.tc(3600, 29.97, true), '01:00:00;00');
  assert.equal(X.tc(3600, 23.976, false), '00:59:56:10');
  assert.deepEqual([X.tc(3600, 25, false), X.tc(0.5, 24, false), X.tc(36000 + 59.98, 50, false), X.tc(3599.5, 60, false)], ['01:00:00:00', '00:00:00:12', '10:00:59:49', '00:59:59:30']);
  // Resolve timelines start at 01:00:00:00
  assert.deepEqual([X.tc(0, 30, false, true), X.tc(0, 29.97, true, true), X.tc(600.6, 29.97, true, true)], ['01:00:00:00', '01:00:00;00', '01:10:00;18']);
});
test('a time is written as the frame showing at that moment, at every frame rate, ten hours in as well', () => {
  for (const fps of RATES)
    for (const drop of fps === 29.97 || fps === 59.94 ? [false, true] : [false])
      for (let t = 0, i = 0; t < 10.5 * 3600; t += 0.1 + ((i++ * 7919) % 1013) / 7, t = Math.round(t * 10) / 10) {
        const f = framesOf(X.tc(t, fps, drop, false), fps);
        assert.ok(Math.abs(f / real(fps) - t) <= 0.5 / real(fps) + 1e-9, `${t} s at ${fps}${drop ? ' drop-frame' : ''} became frame ${f}, ${(f - t * real(fps)).toFixed(2)} frames off`);
      }
});
test('EDL: every marker is exactly one frame long, whatever tenth of a second the cut is on', () => {
  for (const fps of RATES) {
    const blocks = Array.from({ length: 400 }, (_, i) => ({ id: i + 1, type: 'song', s: i * 7.3, e: (i + 1) * 7.3, name: '', conf: 1 })).map(b => ({ ...b, s: Math.round(b.s * 10) / 10, e: Math.round(b.e * 10) / 10 }));
    X.S.dur = blocks.at(-1).e;
    X.docLoad({ v: 2, blocks, parts: [], pn: {} });
    const ev = [...X.edl(0, X.S.dur, false, fps, false, true).matchAll(/^\d{3} .* (\S{11}) (\S{11}) (\S{11}) (\S{11})  $/gm)];
    assert.equal(ev.length, 400);
    ev.forEach((m, i) => {
      assert.equal(framesOf(m[4], fps) - framesOf(m[3], fps), 1, `${fps} fps, marker at ${blocks[i].s} s: ${m[3]} to ${m[4]}`);
      assert.equal(framesOf(m[3], fps) - framesOf('01:00:00:00', fps), Math.round(blocks[i].s * real(fps)), `${fps} fps, marker at ${blocks[i].s} s`);
    });
  }
});
test('FCPXML and the table put a cut three hours in on the same frame as the EDL', () => {
  X.S.dur = 4 * 3600;
  X.docLoad({ v: 2, blocks: [{ id: 1, type: 'song', s: 0, e: 10000.3, name: '', conf: 1 }, { id: 2, type: 'song', s: 10000.3, e: 4 * 3600, name: '', conf: 1 }], parts: [], pn: {} });
  for (const fps of RATES) {
    const want = Math.round(10000.3 * real(fps)),
      [, n, d] = /<chapter-marker start="(\d+)\/(\d+)s"[^>]*value="第 2 首"/.exec(X.fcp(0, X.S.dur, false, fps)),
      row = X.csv(0, X.S.dur, fps).split('\r\n')[2].split(',')[6].replace(/"/g, '');
    assert.ok(Math.abs(n / d - want / real(fps)) < 1e-6, `FCPXML at ${fps}: ${n}/${d}s`);
    assert.equal(framesOf(row, fps), want, `table at ${fps}`);
  }
});
