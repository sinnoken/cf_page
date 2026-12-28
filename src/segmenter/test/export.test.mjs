// What the user takes away: chapters, markers, tables, subtitles, the project file. Expected values come from the formats'
// own rules (formats.mjs), never from the app's code. The exact frame of a timecode is timecode.test.mjs' business.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { app } from './load.mjs';
import { framesOf, readSrt, readVtt, readCsv, readEdl, readXml, ratio, realFps, randomShow, rng } from './formats.mjs';
const X = app(['S', 'UI', 'docLoad', 'docText', 'ytText', 'edl', 'fcp', 'rsv', 'csv', 'segSrt', 'srtText', 'vttText', 'txtText', 'aiText', 'exportText', 'subSetModels', 'project', 'readProject', 'applyProject', 'textOf']),
  plain = v => JSON.parse(JSON.stringify(v));
let fps = 30, sounds = false;
Object.assign(X.UI, { save() {}, update() {}, edited() {}, notice() {}, fps: () => fps, soundCues: () => sounds });
const RATES = [23.976, 24, 25, 29.97, 30, 50, 59.94, 60, 48],
  HOUR = 3600;
function open(show, name = '2026 演唱會.mp4') {
  Object.assign(X.S, { dur: show.dur, file: { name, size: 1 }, projFile: null, busy: false, vw: 1920, vh: 1080, cur: null, env: null });
  X.docLoad({ v: 2, ...plain(show) });
}
const B = (type, s, e, name = '', o = {}) => ({ type, s, e, name, conf: 1, ...o });
// a small show with everything in it: a quiet start, named and unnamed songs, talk, applause, two parts
const SHOW = {
  dur: 1500,
  blocks: [B('quiet', 0, 12.3), B('song', 12.3, 292, 'Opening'), B('talk', 292, 340.5), B('song', 340.5, 600, 'Tom & "Jerry" <live>', { lyric: '啦啦，啦' }),
    B('crowd', 600, 630), B('song', 630, 900, '', { conf: 0.45 }), B('song', 900, 1180.8, "It's a|b", { conf: 0.45 }), B('talk', 1180.8, 1200, '安可前'), B('song', 1200, 1500)].map((b, i) => ({ id: i + 1, ...b })),
  parts: [630],
  pn: { '630.0': '下半場' }
};
// the songs and talks of a stretch, as a user would list them from the screen: a block counts where it has more than a second
function listed(show, a, b, talk) {
  let k = 0;
  return show.blocks.flatMap(x => {
    if (x.type === 'song') k++;
    const s = Math.max(a, x.s), e = Math.min(b, x.e);
    if (e - s <= 1 || !(x.type === 'song' || (talk && x.type === 'talk'))) return [];
    return [{ s, e, type: x.type, name: x.name || (x.type === 'song' ? `第 ${k} 首` : 'MC'), k }];
  });
}
const scopesOf = show => [[0, show.dur], ...[0, ...show.parts].map((p, i, P) => [p, P[i + 1] ?? show.dur]).filter(() => show.parts.length)];

/* ---------- YouTube chapters ---------- */
const chapters = (a, b, talk = true) => { const warn = []; return { lines: X.ytText(a, b, talk, warn).split('\n'), warn }; };
test('YouTube chapters: the list starts at 0:00 and names every song and talk', () => {
  open(SHOW);
  assert.deepEqual(chapters(0, 1500).lines, ['第 1 組', '0:00 開場', '0:12 Opening', '4:52 MC', '5:41 Tom & "Jerry" <live>', '', '下半場', '10:30 第 3 首', '15:00 It\'s a|b', '19:41 安可前', '20:00 第 5 首']);
  assert.deepEqual(chapters(0, 1500, false).lines, ['第 1 組', '0:00 開場', '0:12 Opening', '5:41 Tom & "Jerry" <live>', '', '下半場', '10:30 第 3 首', '15:00 It\'s a|b', '20:00 第 5 首']);
});
test('YouTube chapters of the second part count from the start of that part', () => {
  open(SHOW);
  assert.deepEqual(chapters(630, 1500).lines, ['0:00 第 3 首', '4:30 It\'s a|b', '9:11 安可前', '9:30 第 5 首']);
});
test('YouTube chapters: a show of an hour or more writes hours on every line', () => {
  open({ dur: 11 * HOUR, blocks: [B('song', 0, 300, 'A'), B('song', 300, 4000, 'B'), B('song', 4000, 36030, 'C'), B('song', 36030, 11 * HOUR, 'D')].map((b, i) => ({ id: i + 1, ...b })), parts: [], pn: {} });
  assert.deepEqual(chapters(0, 11 * HOUR).lines, ['0:00:00 A', '0:05:00 B', '1:06:40 C', '10:00:30 D']);
});
test('YouTube chapters: fewer than three chapters are reported, because YouTube would show none', () => {
  open({ dur: 400, blocks: [B('song', 0, 200, 'A'), B('song', 200, 400, 'B')].map((b, i) => ({ id: i + 1, ...b })), parts: [], pn: {} });
  const c = chapters(0, 400);
  assert.deepEqual(c.lines, ['0:00 A', '3:20 B']);
  assert.match(c.warn.join(), /3 個章節/);
  open(SHOW);
  assert.deepEqual(chapters(0, 1500).warn, []);
});
test('YouTube chapters: none shorter than 10 seconds; a song is never the one left out for a talk', () => {
  open({ dur: 700, blocks: [B('song', 0, 200, 'A'), B('talk', 200, 204), B('song', 204, 400, 'B'), B('song', 400, 406, 'C'), B('song', 406, 695, 'D'), B('song', 695, 700, 'E')].map((b, i) => ({ id: i + 1, ...b })), parts: [], pn: {} });
  assert.deepEqual(chapters(0, 700).lines, ['0:00 A', '3:24 B', '6:40 C']);
});

/* ---------- the text for a chat AI ---------- */
test('for an AI: what is known, the parts, every sentence with its time; only the chosen stretch', () => {
  open({ ...SHOW, blocks: SHOW.blocks.map(b => (b.id === 3 ? { ...b, text: { s: 292, e: 340.5, lang: 'zh', lines: [{ s: 292.4, e: 295, t: '我是夢莉' }, { s: 300, e: 303, t: '謝謝大家' }], r: [{ s: 292, e: 340.5, lang: 'zh' }] } } : b)) });
  const t = X.aiText(0, 1500, '團體：赤の森');
  assert.match(t, /檔名：2026 演唱會\.mp4\n團體：赤の森\n各組名稱：下半場\n歌名：Opening、/);
  assert.match(t, /【第 1 組】\n（歌曲：Opening）\n\[4:52\.4\] 我是夢莉\n\[5:00\.0\] 謝謝大家\n[^]*【下半場】/);
  assert.doesNotMatch(X.aiText(630, 1500), /夢莉|第 1 組】/);
  assert.match(X.aiText(0, 1500), /我沒有填/);
  X.S.parts = [299]; // in the middle of the talk: each sentence in its own part, and only once
  assert.match(X.aiText(0, 1500), /夢莉\n\n【第 2 組】\n\[5:00\.0\]/);
  assert.doesNotMatch(X.aiText(299, 1500), /夢莉/); assert.doesNotMatch(X.aiText(0, 299), /謝謝大家/);
  X.S.parts = [];
  assert.doesNotMatch(X.aiText(0, 1500), /【[^…]/);
});

/* ---------- EDL markers for Resolve ---------- */
test('EDL: one marker per song, talk and part, blue, green and red, the length in frames', () => {
  open(SHOW);
  const e = readEdl(X.edl(0, 1500, true, 25, false, true), 25);
  assert.equal(e.title, '2026 演唱會');
  assert.deepEqual(e.ev.map(x => [x.recIn, x.color.replace('ResolveColor', ''), x.name, x.frames]), [
    ['01:00:12:08', 'Blue', 'Opening', 6993], // 12.3 s = 12 s + 7.5 frames
    ['01:04:52:00', 'Green', 'MC', 1213],
    ['01:05:40:13', 'Blue', 'Tom & "Jerry" <live>', 6488],
    ['01:10:30:00', 'Blue', '第 3 首', 6750],
    ['01:10:30:00', 'Red', '下半場', 1],
    ['01:15:00:00', 'Blue', "It's a/b", 7020],
    ['01:19:40:20', 'Green', '安可前', 480],
    ['01:20:00:00', 'Blue', '第 5 首', 7500]
  ]);
  assert.deepEqual(e.ev.map(x => x.no), [1, 2, 3, 4, 5, 6, 7, 8]);
});
test('EDL: without the 01:00:00:00 start the timeline begins at zero; a part counts from its own start', () => {
  open(SHOW);
  const e = readEdl(X.edl(630, 1500, false, 30, false, false), 30);
  assert.deepEqual(e.ev.map(x => [x.recIn, x.name]), [['00:00:00:00', '第 3 首'], ['00:04:30:00', "It's a|b".replace('|', '/')], ['00:09:30:00', '第 5 首']]);
});
test('EDL: drop-frame timecode is written with ; and says so in the heading', () => {
  open(SHOW);
  const e = readEdl(X.edl(0, 1500, false, 29.97, true, true), 29.97);
  assert.equal(e.drop, true);
  assert.equal(e.ev[2].recIn, '01:10:29;29'); // 630 s is frame 18881; ten minutes of drop-frame are 17982 frames
});

/* ---------- FCPXML ---------- */
test('FCPXML: well-formed, songs are chapter markers, talks are markers, times are whole frames', () => {
  open(SHOW);
  const el = readXml(X.fcp(0, 1500, true, 29.97)),
    by = t => el.filter(x => x.tag === t);
  assert.equal(by('format')[0].at.frameDuration, '1001/30000s');
  assert.deepEqual(by('chapter-marker').map(x => x.at.value), ['Opening', 'Tom & "Jerry" <live>', '第 3 首', "It's a|b", '第 5 首']);
  assert.deepEqual(by('marker').map(x => x.at.value), ['MC', '安可前']);
  assert.equal(by('asset')[0].at.name, '2026 演唱會.mp4');
  assert.equal(by('media-rep')[0].at.src, 'file:///2026%20%E6%BC%94%E5%94%B1%E6%9C%83.mp4');
  for (const x of [...by('chapter-marker'), ...by('marker'), by('asset-clip')[0], by('sequence')[0]])
    for (const k of ['start', 'duration']) if (x.at[k]) {
      const [n, d] = ratio(x.at[k]);
      assert.equal(d, 30000, k);
      assert.equal(n % 1001, 0, `${x.tag} ${k}=${x.at[k]} is not on a frame`);
    }
});
test('FCPXML: a file name with & < " \' stays one valid document', () => {
  open(SHOW, `A&B <"live"> 'x'.mov`);
  const el = readXml(X.fcp(0, 1500, true, 25));
  assert.equal(el.find(x => x.tag === 'asset').at.name, `A&B <"live"> 'x'.mov`);
  assert.equal(el.find(x => x.tag === 'project').at.name, `A&B <"live"> 'x'`);
});

/* ---------- the Resolve script's lines and the table ---------- */
test('Resolve script lines: start, length, colour, name, note, separated by tabs; an unsure change is yellow', () => {
  open(SHOW);
  assert.deepEqual(X.rsv(0, 1500, true).split('\n').map(l => l.split('\t')), [
    ['#演出分段器 標記 v1'],
    ['12.30', '279.70', 'Blue', 'Opening', ''],
    ['292.00', '48.50', 'Green', 'MC', ''],
    ['340.50', '259.50', 'Blue', 'Tom & "Jerry" <live>', '歌詞：啦啦，啦'],
    ['630.00', '270.00', 'Blue', '第 3 首', ''], // unsure, but not after a song: nothing to check
    ['900.00', '280.80', 'Yellow', "It's a|b", '接點不確定（信心 45%）'],
    ['1180.80', '19.20', 'Green', '安可前', ''],
    ['1200.00', '300.00', 'Blue', '第 5 首', ''],
    ['630.00', '0', 'Red', '下半場', '']
  ]);
});
test('CSV: every block is a row; commas, quotes and line breaks in names and lyrics survive', () => {
  open({ ...SHOW, blocks: SHOW.blocks.map(b => (b.id === 4 ? { ...b, lyric: 'la, "la"\nla' } : b)) });
  const text = X.csv(0, 1500, 25),
    rows = readCsv(text);
  assert.equal(text.charCodeAt(0), 0xfeff, 'Excel needs the byte order mark to read Chinese');
  assert.deepEqual(rows[0], ['類型', '歌曲編號', '名稱', '開始', '結束', '長度', '開始時間碼', '信心', '歌詞片段']);
  assert.deepEqual(rows.slice(1, 5), [
    ['安靜', '', '', '0:00', '0:12', '0:12', '00:00:00:00', '', ''],
    ['歌曲', '1', 'Opening', '0:12', '4:52', '4:40', '00:00:12:08', '100%', ''],
    ['講話', '', '', '4:52', '5:41', '0:49', '00:04:52:00', '', ''],
    ['歌曲', '2', 'Tom & "Jerry" <live>', '5:41', '10:00', '4:20', '00:05:40:13', '100%', 'la, "la"\nla']
  ]);
  assert.deepEqual(rows.at(-1), ['下半場', '', '', '10:30', '', '', '00:10:30:00', '', '']);
  assert.ok(rows.every(r => r.length === 9));
});

/* ---------- subtitles ---------- */
test('segment track for editing: the subtitle of every block starts and ends exactly on its cuts', () => {
  open(SHOW);
  const c = readSrt(X.segSrt());
  assert.deepEqual(c.map(x => [x.s, x.e]), SHOW.blocks.map(b => [b.s, b.e]));
  assert.equal(c[3].text, '［音樂］第 2 首 Tom & "Jerry" <live>');
  assert.equal(c[5].text, '［音樂］第 3 首');
});
test('MC subtitles keep the times of the video whichever part is exported; SRT and WebVTT say the same', () => {
  open(SHOW);
  X.docText(292, 340.5, { lang: 'zh', lines: [{ s: 293, e: 297, t: '大家好。' }, { s: 300, e: 306, t: 'A < B & C > D' }] });
  X.docText(1180.8, 1200, { lang: 'zh', lines: [{ s: 1182, e: 1187, t: '最後一首。' }] });
  const s = readSrt(X.srtText(0, Infinity)),
    v = readVtt(X.vttText(0, Infinity));
  assert.deepEqual(s, v);
  assert.deepEqual(s.map(c => [c.s, c.text]), [[293, '大家好。'], [300, 'A < B & C > D'], [1182, '最後一首。']]);
  assert.deepEqual(readSrt(X.srtText(630, 1500)).map(c => c.s), [1182]);
});
test('transcript: talks with their time, songs with their names, in the order of the show', () => {
  open(SHOW);
  X.docText(292, 340.5, { lang: 'zh', lines: [{ s: 293, e: 297, t: '大家好。' }] });
  assert.deepEqual(X.txtText(0, Infinity).split('\n'), ['2026 演唱會.mp4　25:00', '', '—— 第 1 首：Opening ——', '[4:52] MC 1', '大家好。', '',
    '—— 第 2 首：Tom & "Jerry" <live> ——', '—— 第 3 首 ——', "—— 第 4 首：It's a|b ——", '[19:41] 安可前　（尚未轉錄）', '', '—— 第 5 首 ——']);
});

/* ---------- the files ---------- */
test('every format of the export tab: file name, type, and what the user is told', () => {
  open(SHOW);
  const o = { fps: 30, df: false, hour: true, talk: true, part: 0 },
    make = (f, more = {}, a = 0, b = 1500) => { const x = X.exportText(f, { a, b }, { ...o, ...more }); return [x.name, x.mime, plain(x.warn).length]; };
  assert.deepEqual(['yt', 'edl', 'fcp', 'csv', 'rsv', 'txt', 'srt', 'vtt', 'seg'].map(f => make(f)), [
    ['2026 演唱會_chapters.txt', 'text/plain', 0],
    ['2026 演唱會.edl', 'text/plain', 0],
    ['2026 演唱會.fcpxml', 'application/xml', 0],
    ['2026 演唱會.csv', 'text/csv', 0],
    ['2026 演唱會.txt', 'text/plain', 0],
    ['2026 演唱會_mc.txt', 'text/plain', 1], // nothing transcribed yet: it says so
    ['2026 演唱會_mc.srt', 'application/x-subrip', 1],
    ['2026 演唱會_mc.vtt', 'text/vtt', 1],
    ['2026 演唱會_segments.srt', 'application/x-subrip', 0]
  ]);
  assert.equal(make('edl', { part: 2 }, 630)[0], '2026 演唱會_part2.edl');
  assert.equal(X.exportText('yt', { a: 0, b: 1500 }, o).text, chapters(0, 1500).lines.join('\n'));
  X.docText(292, 340.5, { lang: 'zh', lines: [{ s: 293, e: 297, t: '大家好。' }] });
  assert.equal(make('srt')[2], 0);
  assert.equal(make('srt', {}, 630)[2], 1, 'this part has none');
  // every format the page offers can be made; json is the project file
  const page = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8').match(/<select id="xFmt"[\s\S]*?<\/select>/)[0];
  for (const [, f] of page.matchAll(/value="(\w+)"/g)) if (f !== 'json') assert.ok(X.exportText(f, { a: 0, b: 1500 }, o).text, f);
  X.docLoad({ v: 2, blocks: [], parts: [], pn: {} });
  assert.deepEqual([X.exportText('yt', { a: 0, b: 0 }, o).text, make('yt')[2]], ['', 0]);
});
test('subtitles are laid out again when a sentence, its time, the language, the frame rate or the models change', () => {
  open(SHOW);
  const say = (t, e = 306, lang = 'zh') => X.docText(292, 340.5, { lang, lines: [{ s: 300, e, t }] }),
    long = '今天真的非常謝謝大家來到這裡我們準備了很多很多新的歌希望你們會喜歡';
  say(long);
  const a = X.srtText(0, Infinity);
  assert.equal(X.srtText(0, Infinity), a);
  const l = X.textOf(X.S.blocks[2])[0];
  l.t = '改過的句子'; // docLine changes the sentence in place
  assert.match(X.srtText(0, Infinity), /改過的句子/);
  l.t = long; l.e = 303;
  assert.notEqual(X.srtText(0, Infinity), a);
  l.e = 306;
  fps = 25;
  X.docText(306.01, 340.5, { lang: 'zh', lines: [{ s: 306.02, e: 310, t: '下一句。' }] });
  const at25 = X.srtText(0, Infinity);
  fps = 60;
  assert.notEqual(X.srtText(0, Infinity), at25, 'the gap is two frames');
  fps = 30;
  say(long);
  const plainCuts = X.srtText(0, Infinity);
  const m = k => JSON.parse(fs.readFileSync(new URL(`../vendor/budoux-${k}.json`, import.meta.url), 'utf8'));
  X.subSetModels({ ja: m('ja'), zht: m('zht') });
  assert.notEqual(X.srtText(0, Infinity), plainCuts, 'now cut at phrases');
  X.subSetModels(null);
});
test('the stored curves are the same bytes whether or not they were kept from the save before; the waveform is never kept', () => {
  open(SHOW);
  const f = (n, k) => Float32Array.from({ length: n }, (_, i) => Math.abs(Math.sin(i * k)));
  X.S.cur = { n: 50, sp: f(50, 1), si: f(50, 2), mu: f(50, 3), cr: f(50, 4), ton: f(50, 5), nov: f(50, 6), db: f(50, 7).map(v => -60 * v) };
  X.S.env = f(500, 0.1).map(v => -50 * v);
  const j = () => JSON.stringify(X.project().cur),
    one = j();
  assert.equal(j(), one);
  X.S.env[7] = -3;
  const two = j();
  assert.notEqual(two, one);
  X.S.cur = { ...X.S.cur }; // the same curves, not kept
  assert.equal(j(), two);
  assert.deepEqual(Object.keys(JSON.parse(one)), ['n', 'db', 'env', 'sp', 'si', 'mu', 'cr', 'ton', 'nov']); // as before
  X.S.cur = null;
  assert.equal(X.project().cur, null);
});

/* ---------- any show, any frame rate, any length ---------- */
const near = (got, want, tol, what) => assert.ok(Math.abs(got - want) <= tol, `${what}: ${got}, expected ${want} ± ${tol}`);
const rising = (L, what) => L.forEach((x, i) => i && assert.ok(x >= L[i - 1], `${what}: ${x} after ${L[i - 1]}`));
for (const [title, dur] of [['a short show', 290], ['a show of an hour and a half', 1.5 * HOUR + 7.3], ['a recording of more than ten hours', 10.6 * HOUR]])
  test(`random shows, ${title}: every format reads back with every cut in place, in order, none lost`, () => {
    for (let seed = 1; seed <= (dur > 9 * HOUR ? 2 : 5); seed++) {
      const show = randomShow(seed * 100 + Math.round(dur), dur),
        r = rng(seed);
      open(show);
      for (const rate of RATES)
        for (const [a, b] of scopesOf(show)) {
          const talk = r() < 0.5, hour = r() < 0.5, drop = (rate === 29.97 || rate === 59.94) && r() < 0.7,
            want = listed(show, a, b, talk),
            parts = show.parts.filter(t => t > a && t < b),
            frame = 1 / realFps(rate),
            tol = 0.1, // a cut in the wrong place is seconds off; the exact frame is timecode.test.mjs' business
            where = `seed ${seed}, ${rate} fps, ${a}–${b}`;
          // EDL
          const e = readEdl(X.edl(a, b, talk, rate, drop, hour), rate),
            zero = hour ? framesOf(drop ? '01:00:00;00' : '01:00:00:00', rate) : 0,
            // a timecode stands for a time on the timeline: non-drop counts round(rate) frames in what is really 1001/1000 s
            secs = f => (f - zero) * frame;
          rising(e.ev.map(x => x.in), `EDL ${where}`);
          assert.deepEqual(e.ev.filter(x => x.color !== 'ResolveColorRed').map(x => x.name), want.map(x => x.name.replace(/\|/g, '/')), `EDL ${where}`);
          e.ev.filter(x => x.color !== 'ResolveColorRed').forEach((x, i) => {
            near(secs(x.in), want[i].s - a, tol, `EDL ${where} marker ${i}`);
            near(x.frames * frame, want[i].e - want[i].s, tol, `EDL ${where} length ${i}`);
            assert.deepEqual([x.srcIn, x.srcOut], [x.recIn, x.recOut]);
          });
          e.ev.filter(x => x.color === 'ResolveColorRed').forEach((x, i) => near(secs(x.in), parts[i] - a, tol, `EDL ${where} part ${i}`));
          assert.equal(e.ev.filter(x => x.color === 'ResolveColorRed').length, parts.length);
          // FCPXML
          const el = readXml(X.fcp(a, b, talk, rate)),
            sec = s => ratio(s)[0] / ratio(s)[1],
            fd = sec(el.find(x => x.tag === 'format').at.frameDuration),
            mk = el.filter(x => /marker/.test(x.tag));
          near(fd, frame, 1e-9, `FCPXML ${where} frame duration`);
          assert.deepEqual(mk.map(x => [x.tag, x.at.value]), want.map(x => [x.type === 'song' ? 'chapter-marker' : 'marker', x.name]), `FCPXML ${where}`);
          mk.forEach((x, i) => near(sec(x.at.start), want[i].s, tol, `FCPXML ${where} marker ${i}`));
          near(sec(el.find(x => x.tag === 'asset-clip').at.start), a, tol, `FCPXML ${where} clip start`);
          near(sec(el.find(x => x.tag === 'sequence').at.duration), b - a, tol, `FCPXML ${where} length`);
          // the Resolve script's lines
          const rs = X.rsv(a, b, talk).split('\n').slice(1).map(l => l.split('\t'));
          assert.ok(rs.every(l => l.length === 5), `Resolve lines ${where}`);
          assert.deepEqual(rs.filter(l => l[2] !== 'Red').map(l => [+l[0], +l[1], l[3]]), want.map(x => [+(x.s - a).toFixed(2), +(x.e - x.s).toFixed(2), x.name.replace(/\s+/g, ' ')]), `Resolve lines ${where}`);
          assert.deepEqual(rs.filter(l => l[2] === 'Red').map(l => +l[0]), parts.map(t => +(t - a).toFixed(2)));
          // the table
          const rows = readCsv(X.csv(a, b, rate)).slice(1),
            inScope = show.blocks.filter(x => Math.min(b, x.e) - Math.max(a, x.s) > 1);
          assert.ok(rows.every(l => l.length === 9), `CSV ${where}`);
          assert.deepEqual(rows.slice(0, inScope.length).map(l => l[2]), inScope.map(x => x.name), `CSV ${where}`);
          rows.slice(0, inScope.length).forEach((l, i) => near(framesOf(l[6], rate) * frame, Math.max(a, inScope[i].s) - a, tol, `CSV ${where} row ${i}`));
          assert.equal(rows.length, inScope.length + parts.length);
          // chapters: YouTube's rules, and no song left out that the rules allow
          const ch = chapters(a, b, talk).lines.filter(l => /^\d+:/.test(l)).map(l => /^(?:(\d+):)?(\d+):(\d\d) (.*)$/.exec(l)),
            at = ch.map(m => (+(m[1] || 0) * 60 + +m[2]) * 60 + +m[3]);
          assert.ok(ch.every(m => m && (b - a >= HOUR) === (m[1] != null)), `chapters ${where}`);
          assert.equal(at[0], 0);
          at.forEach((t, i) => i && assert.ok(t - at[i - 1] >= 10, `chapters ${where}: ${t} is less than 10 s after ${at[i - 1]}`));
          assert.ok(b - a - at.at(-1) >= 10 || at.length === 1, `chapters ${where}: the last one is shorter than 10 s`);
          for (const w of want.filter(x => x.type === 'song')) {
            const t = w.s - a, before = at.filter(x => x <= t + 0.5).at(-1);
            assert.ok(Math.abs(before - t) <= 0.5 || t - before < 10.5 || b - a - t < 10.5 || t < 10, `chapters ${where}: song at ${t} is missing`);
          }
        }
      // the segment track: the blocks themselves
      assert.deepEqual(readSrt(X.segSrt()).map(c => [c.s, c.e]), show.blocks.map(x => [x.s, x.e]), `segment track, seed ${seed}`);
    }
  });
test('random shows: MC subtitles never overlap, never run backwards and lose no word, at every frame rate', () => {
  for (let seed = 1; seed <= 6; seed++) {
    const show = randomShow(seed, 0.5 * HOUR),
      r = rng(seed + 50),
      said = [];
    open(show);
    for (const b of show.blocks.filter(x => x.type === 'talk')) {
      const lines = [];
      for (let t = b.s + r() * 2; t + 1 < b.e;) {
        const e = Math.min(b.e - 0.1, t + 0.4 + r() * 9);
        lines.push({ s: +t.toFixed(2), e: +e.toFixed(2), t: r.pick(['好。', '謝謝大家今天來到這裡，我們準備了很多新歌，希望你們會喜歡。', 'Thank you so much, everyone!', 'A < B & C', '今日はありがとう、次の曲です。']) });
        t = e + (r() < 0.5 ? 0 : r() * 3);
      }
      X.docText(b.s, b.e, { lang: 'auto', lines });
      said.push(...lines);
    }
    for (const rate of [RATES[seed], RATES[(seed + 4) % 9]]) {
      fps = rate;
      sounds = seed % 2 === 0;
      const s = readSrt(X.srtText(0, Infinity));
      assert.deepEqual(readVtt(X.vttText(0, Infinity)), s);
      s.forEach((c, i) => {
        assert.ok(c.e > c.s, `seed ${seed}, ${rate} fps: subtitle ${i} has no length`);
        if (i) assert.ok(c.s >= s[i - 1].e, `seed ${seed}, ${rate} fps: subtitle ${i} starts at ${c.s}, before the last one ends at ${s[i - 1].e}`);
      });
      const words = t => t.replace(/\s/g, '');
      assert.equal(words(s.filter(c => !/^♪|^［掌聲］$/.test(c.text)).map(c => c.text).join('')), words(said.map(l => l.t).join('')), `seed ${seed}, ${rate} fps`);
    }
    fps = 30; sounds = false;
  }
});
test('random shows: a project file opens again as the same show', () => {
  for (let seed = 1; seed <= 8; seed++) {
    const show = randomShow(seed, seed % 2 ? 2 * HOUR : 10.2 * HOUR);
    open(show);
    const talk = show.blocks.find(b => b.type === 'talk');
    if (talk) X.docText(talk.s, talk.e, { lang: 'zh', lines: [{ s: talk.s + 0.2, e: talk.e - 0.2, t: '大家好。', edited: 1 }] });
    const before = plain({ b: X.S.blocks, p: X.S.parts, n: X.S.pn, t: X.S.text, d: X.S.dur }),
      file = JSON.stringify(X.project());
    open({ dur: 5, blocks: [{ id: 1, ...B('song', 0, 5) }], parts: [], pn: {} });
    X.applyProject(X.readProject(JSON.parse(file)));
    assert.deepEqual(plain({ b: X.S.blocks, p: X.S.parts, n: X.S.pn, t: X.S.text, d: X.S.dur }), before, `seed ${seed}`);
  }
});
