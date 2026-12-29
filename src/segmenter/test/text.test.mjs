// Transcript text and subtitle layout (Netflix line widths, BudouX breaks, timing).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { app, SRC } from './load.mjs';
const X = app(['S', 'UI', 'segSrt', 'vttText', 'subCues', 'subWidth', 'subPhrases', 'subSetModels', 'subLang', 'toLines', 'toTrad', 'srtText', 'txtText', 'qwRepeats', 'qwPower', 'qwMelTables', 'qwArgmax', 'f2h']),
  model = k => JSON.parse(fs.readFileSync(path.join(SRC, `vendor/budoux-${k}.json`), 'utf8')),
  plain = v => JSON.parse(JSON.stringify(v));
X.subSetModels({ ja: model('ja'), zht: model('zht') });
const MC = '非常感謝大家，今天來到Molly的聖誕季，我們來祝她生日快樂，好嗎？',
  JA = '今日は本当にありがとうございます、次の曲は新しいアルバムからみんなと一緒に作った曲を聴いてください。',
  EN = 'Thank you all so much for coming tonight, the next song is one we wrote together with all of you last summer.';
const cues = (l, lang, o) => plain(X.subCues(l, lang, o));
const widths = (c, L) => c.flatMap(q => q.text.split('\n')).map(t => X.subWidth(t, L));

test('Chinese MC sentence breaks at the commas', () =>
  assert.deepEqual(cues([{ s: 0, e: 10, t: MC }], 'zh').map(c => c.text), ['非常感謝大家，\n今天來到Molly的聖誕季，', '我們來祝她生日快樂，好嗎？']));
test('line widths: zh 16, ja 13, en 42, at most two lines, no text lost', () => {
  for (const [t, L, max] of [[MC, 'zh', 16], [JA, 'ja', 13], [EN, 'en', 42]]) {
    const c = cues([{ s: 0, e: 12, t }], L);
    assert.ok(Math.max(...widths(c, L)) <= max, L);
    assert.ok(c.every(q => q.text.split('\n').length <= 2), L);
    assert.equal(c.map(q => q.text).join('').replace(/\s/g, ''), t.replace(/\s/g, ''));
  }
});
test('no line starts with closing punctuation', () => {
  for (const [t, L] of [[MC, 'zh'], [JA, 'ja']])
    for (const line of cues([{ s: 0, e: 12, t }], L).flatMap(q => q.text.split('\n'))) assert.doesNotMatch(line, /^[。，、！？」』）]/);
});
test('phrases join back to the text', () => {
  for (const [t, L] of [[MC, 'zh'], [JA, 'ja'], [EN, 'en']]) assert.equal(X.subPhrases(t, L).join(''), t);
});
test('timing: minimum 5/6 s, at most 7 s, short gaps become 2 frames, never overlapping', () => {
  assert.equal(cues([{ s: 1, e: 1.2, t: '好。' }], 'zh')[0].e, 1.833);
  const g = cues([{ s: 0, e: 2, t: '大家晚安。' }, { s: 2.3, e: 4, t: '謝謝。' }], 'zh', { fps: 30 });
  assert.ok(Math.abs(g[1].s - g[0].e - 2 / 30) < 0.002);
  const c = cues([{ s: 0, e: 30, t: MC }, { s: 29, e: 33, t: MC }, { s: 33.1, e: 33.3, t: '好。' }], 'zh');
  for (let i = 1; i < c.length; i++) assert.ok(c[i].s >= c[i - 1].e, `cue ${i}`);
  assert.ok(cues([{ s: 0, e: 20, t: MC }], 'zh').every(q => q.e - q.s <= 7.001));
});
test('word timing (l.w) is used when present; the ▲ flag is carried', () => {
  const w = [{ s: 0, e: 1, t: '非常感謝大家' }, { s: 1.2, e: 4, t: '今天來到Molly的聖誕季' }, { s: 7, e: 8.5, t: '我們來祝她生日快樂' }, { s: 8.7, e: 9.3, t: '好嗎' }],
    c = cues([{ s: 0, e: 10, t: MC, flag: 1, w }], 'zh');
  assert.equal(c.at(-1).s, 7);
  assert.equal(c.find(q => /聖誕季/.test(q.text)).e, 4);
  assert.ok(c.every(q => q.flag === 1));
});
test('a cue ends when the speech ends, not after the pause that follows', () => {
  const c = cues([{ s: 0, e: 10, t: '大家晚安，謝謝大家今天來到這個地方。', w: [{ s: 0, e: 1, t: '大家晚安' }, { s: 6, e: 9, t: '謝謝大家今天來到這個地方' }] }], 'zh', { maxLines: 1 });
  assert.ok(c[0].e <= 1.5, `first cue ends at ${c[0].e}`);
});
test('language: names, codes and guesses', () => {
  assert.deepEqual([X.subLang('Chinese'), X.subLang('yue'), X.subLang('auto', 'ありがとう'), X.subLang('', '謝謝'), X.subLang('', 'hello')], ['zh', 'yue', 'ja', 'zh', 'en']);
});
test('Traditional Chinese: Taiwan words, Japanese left alone', () => {
  assert.equal(X.toTrad('生日快乐，这个软件', 'zh'), '生日快樂，這個軟體');
  assert.equal(X.toTrad('今日は国の会', 'ja'), '今日は国の会');
  assert.equal(X.toTrad('ありがとう、国', 'auto'), 'ありがとう、国');
});
test('sentences keep their order and stay inside the piece', () => {
  const l = plain(X.toLines('大家晚安。謝謝大家！好嗎？', 10, 16));
  assert.deepEqual(l.map(x => x.t), ['大家晚安。', '謝謝大家！', '好嗎？']);
  assert.equal(l[0].s, 10);
  assert.ok(Math.abs(l.at(-1).e - 16) < 0.02);
});
test('a looping transcription is detected, normal text is not', () => {
  assert.ok(X.qwRepeats(Array.from({ length: 40 }, (_, i) => i % 4)) > 0);
  assert.equal(X.qwRepeats([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12]), 0);
});
test('SRT and transcript use the original times and the song names', () => {
  X.S.dur = 600;
  X.S.blocks = [
    { id: 1, type: 'song', s: 0, e: 292, name: 'Opening' },
    { id: 2, type: 'talk', s: 292, e: 302, name: '' }
  ];
  X.S.text = { ranges: [{ s: 292, e: 302, lang: 'zh' }], lines: [{ s: 292, e: 302, t: MC }] };
  assert.match(X.srtText(0, Infinity), /^1\n00:04:52,000 --> /);
  const t = X.txtText(0, Infinity);
  assert.match(t, /—— 第 1 首：Opening ——/);
  assert.match(t, /\[4:52\] MC 1/);
});
test('speech front end: the fast 400-point spectrum equals the plain DFT', () => {
  const x = Float32Array.from({ length: 400 }, (_, i) => Math.sin(i * 0.21) + 0.3 * Math.cos(i * 1.7) + ((i * 7919) % 97) / 97),
    T = X.qwMelTables(new Float32Array(128 * 201)),
    p = new Float64Array(201);
  X.qwPower(x, 0, p, T, new Float64Array(400), new Float64Array(400));
  for (let k = 0; k <= 200; k++) {
    let a = 0, b = 0;
    for (let n = 0; n < 400; n++) {
      const v = x[n] * (0.5 - 0.5 * Math.cos((2 * Math.PI * n) / 400));
      a += v * Math.cos((2 * Math.PI * k * n) / 400);
      b -= v * Math.sin((2 * Math.PI * k * n) / 400);
    }
    assert.ok(Math.abs(p[k] - (a * a + b * b)) < 1e-6 * (1 + a * a + b * b), `bin ${k}`);
  }
});
test('largest logit: half floats and floats, negatives, infinities, NaN', () => {
  const f = [-3, -0.5, 2.25, 100, 99.9, -200],
    h = Uint16Array.from(f, v => X.f2h(v));
  assert.equal(X.qwArgmax(h), 3);
  assert.equal(X.qwArgmax(Float32Array.from(f)), 3);
  assert.equal(X.qwArgmax(Uint16Array.from([-3, -0.5, -1].map(v => X.f2h(v)))), 1);
  assert.equal(X.qwArgmax(Uint16Array.of(0x7e00, 0x3c00, 0xfc00)), 1); // NaN never wins
  assert.equal(X.qwArgmax(h.subarray(4)), 0); // a view into a larger buffer
});
const show = () => {
  X.S.dur = 600;
  X.S.blocks = [
    { id: 1, type: 'quiet', s: 0, e: 12, name: '' },
    { id: 2, type: 'song', s: 12, e: 292, name: 'Opening' },
    { id: 3, type: 'talk', s: 292, e: 302, name: '' },
    { id: 4, type: 'song', s: 302, e: 500, name: '' },
    { id: 5, type: 'crowd', s: 500, e: 520, name: '' },
    { id: 6, type: 'crowd', s: 520, e: 520.5, name: '' }
  ];
  X.S.text = { ranges: [{ s: 292, e: 302, lang: 'zh' }], lines: [{ s: 292, e: 301.8, t: MC }] };
};
test('segment track: every segment over its whole length, labelled', () => {
  show();
  const c = X.segSrt().trim().split('\n\n').map(x => x.split('\n'));
  assert.deepEqual(c.map(x => x[2]), ['［安靜］12 秒', '［音樂］第 1 首 Opening', '［講話］', '［音樂］第 2 首', '［觀眾］', '［觀眾］']);
  assert.equal(c[1][1], '00:00:12,000 --> 00:04:52,000');
  assert.equal(X.segSrt(12, 292).trim().split('\n\n').length, 1);
});
test('sound cues for viewers: only when asked, short, never over a spoken line', () => {
  show();
  const plainSrt = X.srtText(0, Infinity);
  assert.doesNotMatch(plainSrt, /♪|掌聲/);
  const keep = X.UI.soundCues;
  X.UI.soundCues = () => true;
  const parse = s => s.trim().split('\n\n').map(x => { const l = x.split('\n'), t = l[1].split(' --> ').map(v => v.split(/[:,]/).reduce((a, n, i) => (i < 3 ? a * 60 + +n : a + n / 1000), 0)); return { s: t[0], e: t[1], text: l.slice(2).join('') }; }),
    c = parse(X.srtText(0, Infinity));
  X.UI.soundCues = keep;
  assert.deepEqual(c.filter(q => /♪|掌聲/.test(q.text)).map(q => q.text), ['♪ Opening ♪', '♪ 音樂 ♪', '［掌聲］']);
  assert.equal(c[0].s, 12);
  assert.ok(c.filter(q => /♪/.test(q.text)).every(q => q.e - q.s <= 4.001));
  for (let i = 1; i < c.length; i++) assert.ok(c[i].s >= c[i - 1].e, `cue ${i} overlaps`);
});
test('WebVTT escapes markup in names', () => {
  show();
  X.S.text = { ranges: [{ s: 292, e: 302, lang: 'en' }], lines: [{ s: 292, e: 296, t: 'A <b> & C' }] };
  assert.match(X.vttText(0, Infinity), /A &lt;b&gt; &amp; C/);
});
{
  const Y = app(['qwPieces', 'qwPrompt', 'qwRepeats', 'transcribeRange', 'S', 'setRun: f => { qwRun = f; }']);
  // speech-like: loud, with a dip of `len` s at each of `at`
  const talk = (sec, dips, base = 0.0001) => { const x = new Float32Array(sec * 16000); for (let i = 0; i < x.length; i++) { const t = i / 16000, q = dips.some(([a, l]) => t >= a && t < a + l); x[i] = (q ? base : 0.2 * (0.6 + 0.4 * Math.sin(t * 9))) * (i % 2 ? 1 : -1); } return x; };
  test('long pieces are cut at the longest pause between 30 and 60 s', () => {
    const p = Y.qwPieces(talk(100, [[10, 0.5], [35, 0.4], [50, 1], [80, 0.5]]), true).map(a => Array.from(a));
    assert.equal(p.length, 2); assert.ok(p[0][1] > 50 && p[0][1] < 51, String(p[0][1])); assert.deepEqual([p[0][0], p[1][1]], [0, 100]);
    for (const [a, z] of Y.qwPieces(talk(200, []), true)) assert.ok(z - a <= 60);
    assert.ok(Y.qwPieces(talk(100, [[10, 0.5], [35, 0.4], [50, 1], [80, 0.5]])).every(([a, z]) => z - a <= 20)); // without exact times
  });
  test('a piece as loud as the rest is kept, a silent one is not', () => {
    const flat = new Float32Array(60 * 16000).map((_, i) => 0.2 * (i % 2 ? 1 : -1)); assert.equal(Y.qwPieces(flat).reduce((s, [a, z]) => s + z - a, 0), 60);
    assert.equal(Y.qwPieces(new Float32Array(30 * 16000).map((_, i) => 0.001 * (i % 2 ? 1 : -1))).length, 0);
    const half = talk(100, [[40, 60]]); assert.ok(Y.qwPieces(half).at(-1)[1] < 65);
  });
  test('the prompt says system and user', () => { assert.deepEqual(Array.from(Y.qwPrompt({ prompt: { prefix_ids: [151644, 9125, 198, 151645, 198, 151644, 882, 198, 151669] } }).prompt.prefix_ids), [151644, 8948, 198, 151645, 198, 151644, 872, 198, 151669]); });
  test('a whole sentence said over and over is a loop, said twice it is not', () => { const s = Array.from({ length: 30 }, (_, i) => i); assert.equal(Y.qwRepeats([...s, ...s, ...s]), 60); assert.equal(Y.qwRepeats([...s, ...s]), 0); });
  test('a piece that loops is heard again in halves, each with its own times and mark', async () => {
    const seen = []; Y.setRun(async (Q, x) => { const n = x.length / 16000; seen.push(Math.round(n)); return n > 8 ? { text: '好', finish: 'rep', lang: 'Chinese' } : { text: `長${Math.round(n)}。`, finish: 'eos', lang: 'Chinese' }; });
    Y.S.src = { kind: 'pcm', pcm: talk(18, []), dur: 18 }; const r = await Y.transcribeRange({ pc: { language_prefix_ids: {} } }, Y.S.src, 0, 18, 'zh', new AbortController().signal, null, true);
    assert.ok(seen.length >= 3, String(seen)); assert.ok(r.lines.length >= 2 && r.lines.every(l => !l.flag)); for (let i = 1; i < r.lines.length; i++) assert.ok(r.lines[i].s >= r.lines[i - 1].e - 0.02); assert.equal(r.reruns, seen.length - 1);
  });
  test('a long piece with hardly any text is heard again in short ones; one with enough is not', async () => {
    let n = 0, few = true; Y.setRun(async (Q, x) => { n++; const d = x.length / 16000; return { text: d > 20 && few ? '嗯。' : '說'.repeat(Math.round(d * 4)) + '。', tokens: d > 20 && few ? 2 : Math.round(d * 3), finish: 'eos', lang: 'Chinese' }; });
    Y.S.src = { kind: 'pcm', pcm: talk(50, [[10, 0.5], [22, 0.5], [35, 0.5]]), dur: 50 }; const go = () => Y.transcribeRange({}, Y.S.src, 0, 50, 'zh', new AbortController().signal, null, true);
    const r = await go(); assert.ok(n > 3); assert.ok(r.lines.every(l => l.t.startsWith('說')) && r.lines.at(-1).e > 49);
    n = 0; few = false; await go(); assert.equal(n, 1);
  });
  test('the last piece of exactly 20 s with one word in it is not heard for ever', async () => {
    // a pause such that what is left is 20 s, and a hair more in floating point
    let dur = 0, tail; for (let c = 7; c < 19 && !dur; c += 0.02) { const x = talk(c + 20, [[c - 0.25, 0.5]]), p = Y.qwPieces(x).at(-1), d = p[1] - p[0]; if (d > 20 && d < 20.001) ((dur = x.length / 16000), (tail = x)); }
    assert.ok(dur);
    for (const long of [false, true]) for (const finish of ['eos', 'rep', 'max']) {
      let n = 0; Y.setRun(async () => { if (++n > 60) throw new Error('for ever'); return { text: '嗯。', tokens: 2, finish, lang: 'Chinese', maxNew: 9 }; });
      Y.S.src = { kind: 'pcm', pcm: tail, dur }; await Y.transcribeRange({}, Y.S.src, 0, dur, 'zh', new AbortController().signal, null, long);
    }
  });
}
