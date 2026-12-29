/* ---------- helpers ---------- */
const pad = n => String(n).padStart(2, '0');
function fmt(t) {
  t = Math.max(0, Math.round(t));
  const h = Math.floor(t / 3600),
    m = Math.floor((t % 3600) / 60),
    s = t % 60;
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${m}:${pad(s)}`;
}
// a length, with units: a point in time has colons (12:13), so the two are told apart at a glance
function fmtL(t) {
  t = Math.max(0, Math.round(t));
  const h = Math.floor(t / 3600),
    m = Math.floor((t % 3600) / 60),
    s = t % 60;
  return (h ? h + '時' : '') + (m ? m + '分' : '') + (s || t < 60 ? s + '秒' : '');
}
// how long something takes
function fmtD(x) {
  return x < 60 ? Math.round(x) + ' 秒' : (x / 60).toFixed(x < 600 ? 1 : 0) + ' 分鐘';
}
// with a tenth of a second
function fmtP(t) {
  t = Math.max(0, Math.round(t * 10) / 10);
  const w = Math.floor(t),
    d = Math.round((t - w) * 10);
  return fmt(w) + '.' + d;
}
function parseT(s) {
  s = String(s).trim();
  const p = s.split(':').map(Number);
  if (!s || p.some(isNaN)) return NaN;
  return p.reduce((a, x) => a * 60 + x, 0);
}
const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
let toastT;
function toast(m, long, act) {
  const el = $('#toast');
  el.innerHTML = '';
  const sp = document.createElement('span');
  sp.textContent = m;
  el.appendChild(sp);
  el.classList.toggle('act', !!act);
  if (act) {
    const b = document.createElement('button');
    b.textContent = act.label;
    b.onclick = () => {
      el.classList.remove('on', 'act');
      act.fn();
    };
    el.appendChild(b);
  }
  el.classList.add('on');
  clearTimeout(toastT);
  toastT = setTimeout(
    () => {
      el.classList.remove('on', 'act');
      toastT = setTimeout(() => (el.innerHTML = ''), 400); // once it has faded: its button must not stay behind
    },
    act ? act.ms || 6000 : long ? 7000 : 3200
  ); // act.ms: for a button that needs more than a glance
}
/* the core layers report through UI: the web app shows progress, steps and notices as its progress bar and toasts;
   a native shell can print them instead */
const UI = {
  started: () => ($('#resume').hidden = true),
  // bar: a single progress bar instead of the step list (full analysis)
  progress: (f, t, bar) => {
    if (bar) {
      $('#steps').hidden = true;
      $('#progBarW').hidden = false;
    }
    setProg(f, t);
  },
  steps: (...a) => setSteps(...a),
  notice: (m, long) => toast(m, long),
  done: () => hideProg(),
  update: () => renderAll(),
  mode: () => showMode(),
  // after a user edit: what was done, with an undo button
  edited: m => toast(m, false, { label: '復原', fn: undo }),
  save: () => save(),
  // the settings as they are now
  cfg: () => cfg(),
  fps: () => +$('#xFps').value || +S.fps || 30,
  // viewers' subtitles also name songs and applause
  soundCues: () => $('#xSound').checked,
  // the transcription model is not here yet: get it (rejects when the user cancels)
  model: () => modelCard(),
  // lyric recognition of the selected song: a status line or the result
  lyric: m => lyricStatus(m)
};
function esc(s) {
  return String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
}
function pct(a, q) {
  const b = Float32Array.from(a).sort();
  return b.length ? b[Math.min(b.length - 1, Math.floor(q * b.length))] : 0;
}
function setProg(f, txt) {
  $('#prog').hidden = false;
  $('#progBar').style.width = (clamp(f) * 100).toFixed(1) + '%';
  $('#progBarW').setAttribute('aria-valuenow', Math.round(clamp(f) * 100));
  if (txt) $('#progTxt').textContent = txt;
}
function hideProg() {
  $('#prog').hidden = true;
  $('#progBarW').hidden = false;
  $('#steps').hidden = true;
}
function setSteps(k, f, txt) {
  $('#prog').hidden = false;
  $('#progBarW').hidden = true;
  $('#steps').hidden = false;
  [...$('#steps').children].forEach(
    (el, j) => (el.firstChild.style.width = (j < k ? 100 : j === k ? clamp(f) * 100 : 0) + '%')
  );
  $('#progTxt').textContent = txt;
}
function loadScript(u) {
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = u;
    s.onload = res;
    s.onerror = () => rej(new Error('無法載入程式庫，請確認網路連線'));
    document.head.appendChild(s);
  });
}
// music that counts as a song: not entrance music (SE)
const isSong = b => b.type === 'song' && !b.se,
  // a name or a line of a set list that says so itself
  isSeName = s => /^(se|vcr|intro|overture|過場|開場影片)(?![a-z])/i.test((s || '').trim());
