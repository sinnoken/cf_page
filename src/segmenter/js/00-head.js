const $ = s => document.querySelector(s),
  $$ = s => [...document.querySelectorAll(s)];
const LOCAL = new URLSearchParams(location.search).has('local');
const MP4_URL = LOCAL
  ? '/node_modules/mp4box/dist/mp4box.all.min.js'
  : 'https://cdn.jsdelivr.net/npm/mp4box@0.5.2/dist/mp4box.all.min.js';
const SR = 16000,
  TYPES = { song: '歌曲', talk: '講話', crowd: '觀眾', quiet: '安靜' };
/* The data everything passes around:
   @typedef {{s:number, e:number, t:string, flag?:1, edited?:1, w?:{s:number,e:number,t:string}[]}} Line   a transcribed sentence; flag: may be wrong; w: word times
   @typedef {{id:number, type:'song'|'talk'|'crowd'|'quiet', s:number, e:number, name:string, conf:number, rev?:boolean,
              lyric?:string}} Block
              hand: made by the user, stays when the show is cut again; se: entrance music or a video between songs, not one of the songs (2 found by the rules, 1 the user says so, 0 the user
              says it is what its type says); s/e in seconds; conf: how sure the cut before it is; rev: the user has checked that cut
   @typedef {{ranges:{s:number, e:number, lang:string, auto?:boolean, at?:number}[], lines:Line[]}} Text
              S.text, the transcript of the show. It belongs to the time, not to the blocks: a sentence is in the block that holds its
              middle, whatever happens to the blocks. ranges: what was transcribed (never overlapping); lines: sorted by their middle
   @typedef {{n:number, sp:Float32Array, si:Float32Array, mu:Float32Array, cr:Float32Array, db:Float32Array, ton:Float32Array, nov:Float32Array}} Curves
              one value per second: speech, singing, music, crowd (0–1), loudness (dB), tonality, change
   @typedef {{t:number, s:number, sp:number, si:number, mu:number, cr:number, vec?:Float32Array, db:number, flat:number, chroma:Float32Array}} Probe
              one classified sample: s its start, t its middle
   S.blocks and what belongs to them change only in 15-doc. */
const S = {
  /* the open video */
  file: null,
  src: null, // its sound (20-audio)
  key: '', // name|size: what its show is stored under
  dur: 0,
  shift: 0, // where its sound starts, in seconds (0 for nearly every file)
  chan: 0, // the channel a show loaded without its file was analysed from (with a file: S.src.chan)
  fps: 29.97,
  vw: 1920,
  vh: 1080,
  env: null, // the waveform: loudness ten times a second, NaN where nothing was read yet
  envi: null, // what envCheck found out about this computer and the file
  fragTold: 0, // the user was told that the sound lies in small pieces
  projFile: null, // name and size of the video a project belongs to, while that is not open
  projWait: false, // a project waits for its video
  gt: null, // the correct list the result is scored against
  /* the analysis on screen; all but the curves and the mode go with forgetAnalysis() */
  mode: '', // which one: 'yam', 'basic', or 'F:…' for a full one
  cur: null, // the curves
  P: null, // the probes, read again from the browser's store when needed (ensureP)
  FM: null, // a full analysis: what P is made from
  novScale: 1,
  frontier: null, // how far a running full analysis has come, in seconds
  /* the document (15-doc) */
  blocks: [],
  text: { ranges: [], lines: [] },
  base: [], // during an analysis: the blocks from before it, for names and lyrics
  parts: [],
  pn: {}, // names of the parts
  pok: {}, // parts the user has confirmed, by their start like the names
  partsManual: false, // the user has set the parts: they stay when the show is cut again
  fix: null, // edits made while an analysis runs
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
    return (
      Math.max(
        0,
        this.blocks.findIndex(b => b.id === this.edgeId)
      ) || -1
    );
  },
  set edge(i) {
    this.edgeId = (i > 0 && this.blocks[i]?.id) || null;
  },
  hoverEdge: -1,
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
    openSound: f => openSound(f),
    readPCM: (...a) => readPCM(...a),
    getRange2: (...a) => getRange2(...a),
    transcribe: (...a) => transcribe(...a),
    txtText: (...a) => txtText(...a),
    srtText: (...a) => srtText(...a),
    renderAll: () => renderAll(),
    TX: () => TX,
    modelCard: () => modelCard(),
    QW: () => QW,
    project: () => project(),
    qwHave: () => qwHave(),
    qwGet: n => qwGet(n),
    qwQ: () => QWQ,
    perf: () => PERF
  };
