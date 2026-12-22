const $ = s => document.querySelector(s),
  $$ = s => [...document.querySelectorAll(s)];
const LOCAL = new URLSearchParams(location.search).has('local');
const MP4_URL = LOCAL
  ? '/node_modules/mp4box/dist/mp4box.all.min.js'
  : 'https://cdn.jsdelivr.net/npm/mp4box@0.5.2/dist/mp4box.all.min.js';
const SR = 16000,
  WIN = 163840,
  TYPES = { song: '歌曲', talk: '講話', crowd: '觀眾', quiet: '安靜' };
const S = {
  edge: -1,
  hoverEdge: -1,
  file: null,
  src: null,
  key: '',
  dur: 0,
  fps: 29.97,
  vw: 1920,
  vh: 1080,
  cur: null,
  mode: '',
  blocks: [],
  parts: [],
  sel: -1,
  view: { t0: 0, span: 600 },
  undo: [],
  redo: [],
  busy: false,
  abort: false,
  nid: 1
};
/* cancellation as the core layers see it: shaped like AbortSignal (aborted, throwIfAborted) so a native shell can pass a real one (ADR-002) */
const abortSig = {
  get aborted() {
    return S.abort;
  },
  throwIfAborted() {
    if (S.abort) throw new Error('已取消');
  }
};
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
