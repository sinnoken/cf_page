const $ = s => document.querySelector(s),
  $$ = s => [...document.querySelectorAll(s)];
const LOCAL = new URLSearchParams(location.search).has('local');
const MP4_URL = LOCAL
  ? '/node_modules/mp4box/dist/mp4box.all.min.js'
  : 'https://cdn.jsdelivr.net/npm/mp4box@0.5.2/dist/mp4box.all.min.js';
const SR = 16000,
  WIN = 163840,
  TYPES = { song: '歌曲', talk: '講話', crowd: '觀眾', quiet: '安靜' };
/* The data everything passes around:
   @typedef {{s:number, e:number, t:string, flag?:1, edited?:1, w?:{s:number,e:number,t:string}[]}} Line   a transcribed sentence; flag: may be wrong; w: word times
   @typedef {{id:number, type:'song'|'talk'|'crowd'|'quiet', s:number, e:number, name:string, conf:number, rev?:boolean,
              lyric?:string}} Block
              a segment; s/e in seconds; conf: how sure the cut before it is; rev: the user has checked that cut
   @typedef {{ranges:{s:number, e:number, lang:string, auto?:boolean, at?:number}[], lines:Line[]}} Text
              S.text, the transcript of the show. It belongs to the time, not to the blocks: a sentence is in the block that holds its
              middle, whatever happens to the blocks. ranges: what was transcribed (never overlapping); lines: sorted by their middle
   @typedef {{n:number, sp:Float32Array, si:Float32Array, mu:Float32Array, cr:Float32Array, db:Float32Array, ton:Float32Array, nov:Float32Array}} Curves
              one value per second: speech, singing, music, crowd (0–1), loudness (dB), tonality, change
   @typedef {{t:number, s:number, sp:number, si:number, mu:number, cr:number, vec?:Float32Array, db:number, flat:number, chroma:Float32Array}} Probe
              one classified sample: s its start, t its middle
   S.blocks and what belongs to them change only in 15-doc. */
const S = {
  hoverEdge: -1,
  file: null,
  src: null,
  key: '',
  dur: 0,
  shift: 0, // where its sound starts, in seconds (0 for nearly every file)
  fps: 29.97,
  vw: 1920,
  vh: 1080,
  cur: null,
  mode: '',
  blocks: [],
  text: { ranges: [], lines: [] },
  base: [], // during an analysis: the blocks from before it, for names and lyrics
  parts: [],
  /* the selected block and the junction being checked (the cut before a block; -1: none). Kept by id, because an analysis in
     progress, a merge or an undo renumbers the blocks */
  selId: null,
  edgeId: null,
  get sel() {
    return this.blocks.findIndex(b => b.id === this.selId);
  },
  set sel(i) {
    this.selId = this.blocks[i]?.id ?? null;
  },
  get edge() {
    return Math.max(0, this.blocks.findIndex(b => b.id === this.edgeId)) || -1;
  },
  set edge(i) {
    this.edgeId = (i > 0 && this.blocks[i]?.id) || null;
  },
  view: { t0: 0, span: 600 },
  undo: [],
  redo: [],
  busy: false, // an analysis is running
  opening: false, // a file is being read; the show on screen is still the one before
  era: 0, // changes when an analysis begins or ends: a drag that began before that must not go back to where it began
  docNo: 0, // changes with every other show: a result that comes in late can tell it is not wanted any more
  nid: 1
};
/* cancelling: every job (an analysis, a transcription, a download) has its own AbortController and hands its signal down to
   what it calls. Nothing looks at a common flag, so one cancelled job never stops another. */
const CANCELLED = '已取消';
const stopJob = ac => ac?.abort(new Error(CANCELLED));
const vid = $('#vid');
window.__S = S;
if (LOCAL || new URLSearchParams(location.search).has('hooks'))
  window.__T = {
    get PRM() {
      return PRM;
    },
    set PRM(v) {
      PRM = v;
    },
    PRM0: () => PRM0,
    score: (...a) => score(...a),
    segment: (...a) => segment(...a),
    decide: (...a) => decide(...a),
    buildCurvesP: (...a) => buildCurvesP(...a),
    fuseP: (...a) => fuseP(...a),
    parseGT: (...a) => parseGT(...a),
    cfg: () => cfg(),
    labelStats: (...a) => labelStats(...a),
    openMP4: f => openMP4(f),
    openDecoded: f => openDecoded(f),
    readPCM: (...a) => readPCM(...a),
    getRange2: (...a) => getRange2(...a),
    transcribe: (...a) => transcribe(...a),
    txtText: (...a) => txtText(...a),
    srtText: (...a) => srtText(...a),
    renderAll: () => renderAll(),
    TX: () => TX,
    modelCard: () => modelCard(),
    qwHave: () => qwHave(),
    qwGet: n => qwGet(n),
    qwQ: () => QWQ,
    perf: () => PERF
  };
