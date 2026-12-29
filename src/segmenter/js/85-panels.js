/* ---------- panels ---------- */
/* The list, the junction bar and the segment panel are never redrawn under the user's hands. What makes all three wait is in
   redraw(), what makes one of them wait in its wait(); settle() draws what was put off once the reason is gone. */
let pressed = false, // the mouse is down on one of them: the click would find its button gone
  handing = false, // a field hands its value over: what was tapped has neither its click nor the focus yet
  typingTime = false, // the junction's time is being typed (from the first key on)
  listHover = false; // the pointer is over the list, which an analysis keeps changing
const focusIn = s => !!document.activeElement?.matches?.(s),
  PANELS = {
    list: { box: '#rows', draw: drawList, wait: () => focusIn('input.nm,input.pn') || (S.busy && listHover) },
    bar: { box: '#edgeBar', draw: drawEdgeBar, wait: () => typingTime },
    sel: { box: '#sel', draw: drawSel, wait: () => focusIn('#sel .lx') } // correcting a sentence
  };
function redraw(name) {
  const p = PANELS[name];
  p.late = pressed || handing || p.wait();
  if (!p.late) keepFocus($(p.box), p.draw);
}
function settle() {
  for (const name in PANELS) if (PANELS[name].late) redraw(name);
}
const settleSoon = () => setTimeout(settle, 0); // after the event that ends the waiting has been handled
/* a redraw replaces the buttons. The one with the keyboard's focus gets it back, told by its data-…, or the one that takes its place.
   In the junction bar the first one will do; elsewhere another button would do something the user did not ask for */
const TWIN = { txThis: 'txCancel', txCancel: 'txThis' };
function keepFocus(box, draw) {
  const a = document.activeElement,
    was = a?.tagName === 'BUTTON' && box.contains(a) ? Object.entries(a.dataset) : null;
  draw();
  if (!was) return;
  const B = [...box.querySelectorAll('button:not(:disabled)')],
    same =
      B.find(b => was.every(([k, v]) => b.dataset[k] === v)) ||
      B.find(b => b.dataset.a && b.dataset.a === TWIN[a.dataset.a]) ||
      (box.id === 'edgeBar' && B[0]);
  if (same) same.focus({ preventScroll: true });
}
function renderList() {
  drawSum(); // nobody's hands are on it
  redraw('list');
}
function renderEdgeBar() {
  redraw('bar');
}
function renderSel() {
  redraw('sel');
}
document.addEventListener('pointerdown', e => (pressed = !!e.target.closest?.('#rows,#edgeBar,#sel')), true);
function letGo() {
  if (!pressed) return;
  pressed = false;
  settleSoon(); // after the click
}
for (const ev of ['pointerup', 'pointercancel', 'dragend']) document.addEventListener(ev, letGo, true);
document.addEventListener('pointermove', e => e.buttons || letGo(), true);
window.addEventListener('blur', letGo);
// Enter held down on a button here would press it again and again, now that it keeps the focus
document.addEventListener(
  'keydown',
  e => {
    if (e.repeat && e.key === 'Enter' && e.target.closest?.('#rows button,#edgeBar button,#sel button'))
      e.preventDefault();
  },
  true
);
function renderAll() {
  draw();
  renderList();
  renderSel();
  renderEdgeBar();
  renderExp();
  renderSet();
  renderTextBox();
  capsUpdate();
}
/* everything the user is asked to look at, in the order of the show: a song cut that is not sure, a part placed by a guess, a
   segment that may be something else. i: the segment it is shown at */
function doubts() {
  const o = [],
    at = t => S.blocks.reduce((k, b, i) => (Math.abs(b.s - t) < Math.abs(S.blocks[k].s - t) ? i : k), 0);
  S.blocks.forEach((b, i) => {
    if (i && b.type === 'song' && S.blocks[i - 1].type === 'song' && b.conf < 0.6) o.push({ i, k: 'cut' });
    if (hardOf(b)) o.push({ i, k: 'hard' });
  });
  for (const t of S.parts) if (partNote(t)?.ask) o.push({ i: at(t), k: 'part' });
  return o.sort((a, b) => a.i - b.i);
}
let byDoubt = false; // the user goes from one doubt to the next, not from junction to junction
function gotoUnc(dir) {
  const L = [...new Set(doubts().map(d => d.i))];
  if (!L.length) return toast('沒有要看的了');
  const ref = S.edge > 0 ? S.edge : S.sel;
  let i = dir > 0 ? L.find(k => k > ref) : [...L].reverse().find(k => k < ref);
  if (i == null) i = dir > 0 ? L[0] : L[L.length - 1];
  byDoubt = true;
  S.edge = i || -1;
  select(i, false);
  setView(S.blocks[i].s - 20, 40);
  hearEdge(i);
}
function confirmEdge() {
  if (S.blocks[S.edge]) docEdit(() => opConfirm(S.edge), '已確認');
}
/* review junctions in order: each step plays the junction; confirm moves on, merge or split fixes it there */
function gotoEdge(i, play = true) {
  if (S.blocks.length < 2) return;
  i = clamp(i, 1, S.blocks.length - 1);
  S.edge = S.sel = i;
  setView(S.blocks[i].s - 20, 40);
  renderAll();
  if (play) hearEdge(i);
}
function stepEdge(d) {
  if (!(S.edge > 0)) return gotoEdge(firstUnrev());
  byDoubt = false;
  const n = S.edge + d;
  if (n < 1 || n >= S.blocks.length) return toast(d > 0 ? '已經是最後一個接點' : '已經是第一個接點');
  gotoEdge(n);
}
function firstUnrev() {
  const k = S.blocks.findIndex((b, i) => i > 0 && !b.rev);
  return k > 0 ? k : 1;
}
function okNext() {
  if (!(S.edge > 0)) return gotoEdge(firstUnrev());
  const i = S.edge;
  confirmEdge();
  if (byDoubt) {
    if (doubts().length) return gotoUnc(1);
    byDoubt = false;
    S.edge = -1;
    renderAll();
    return toast('待看的都看完了');
  }
  if (i + 1 < S.blocks.length) gotoEdge(i + 1);
  else {
    S.edge = -1;
    renderAll();
    toast('全部接點都看過了');
  }
}
function mergeBack() {
  const i = S.edge > 0 ? S.edge : S.sel;
  if (!(i > 0)) return;
  mergeNext(i - 1);
  if (i < S.blocks.length) gotoEdge(i);
  else {
    S.edge = -1;
    renderAll();
  }
} // 前合併: this segment joins the previous one; go on to the next junction
function mergeFwd() {
  const i = S.edge > 0 ? S.edge : S.sel;
  if (i < 0 || i >= S.blocks.length - 1) return;
  mergeNext(i);
  if (S.edge > 0) {
    S.edge = i;
    renderAll();
  }
} // 後合併: the next segment joins this one; stay here
function splitHere() {
  const t = vid.currentTime;
  splitAt(t);
  const k = blockAt(t);
  if (k > 0 && Math.abs(S.blocks[k].s - t) < 0.2) {
    docPatch(S.blocks[k].id, { rev: true });
    gotoEdge(k, false);
  }
}
function drawEdgeBar() {
  const el = $('#edgeBar');
  if (!S.blocks.length) {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  const U = [...new Set(doubts().map(d => d.i))], // places: a segment and the group it begins are looked at together
    i = S.edge,
    n = S.blocks.length - 1,
    done = S.blocks.filter((b, k) => k && b.rev).length;
  const ur = `<span class="sp"></span><button class="ghost" data-x="undo"${S.undo.length ? '' : ' disabled'} title="復原（Ctrl+Z）" aria-label="復原">↶</button><button class="ghost" data-x="redo"${S.redo.length ? '' : ' disabled'} title="重做（Ctrl+Shift+Z）" aria-label="重做">↷</button>`;
  const prog = `<span class="sm mute">✓ ${done}／${n}</span>`;
  if (i > 0 && i < S.blocks.length) {
    const a = S.blocks[i - 1],
      b = S.blocks[i],
      u = b.type === 'song' && a.type === 'song' && b.conf < 0.6;
    const pt = S.parts.find(t => Math.abs(t - b.s) < 1),
      note = pt && partNote(pt),
      ask = [hardOf(b)?.why, note?.ask && `新的一組從這裡開始？${note.why}`].filter(Boolean).join('；');
    el.classList.toggle('on', !b.rev);
    el.innerHTML = `<div class="row"><b>接點 ${i}／${n}</b><span class="lbl">${esc(labelOf(i - 1))} → ${esc(labelOf(i))}</span><input id="eT" data-id="${b.id}" value="${fmtP(b.s)}" inputmode="decimal" aria-label="接點時間">${b.rev ? '<span class="sm">✓</span>' : u ? '<span class="unc sm"><i>▲</i></span>' : ''}${prog}
      <span class="grp"><button class="ghost" data-x="up" title="上一個接點（↑）" aria-label="上一個接點">↑</button><button class="ghost" data-x="down" title="下一個接點（↓）" aria-label="下一個接點">↓</button><button class="ghost" data-x="hear" title="從接點前 3 秒播放">試聽 <kbd>P</kbd></button><button data-x="ok">${hardOf(b)?.tag === 'SE？' ? '是 SE' : '確認'} <kbd>Enter</kbd></button>${hardOf(b)?.tag === 'SE？' ? '<button class="ghost" data-x="song">是歌</button>' : ''}</span>${ask ? `<span class="sm why">${ask}</span>` : ''}
      <span class="grp"><button class="ghost" data-x="mb" title="這段併進前一段">前合併 <kbd>Q</kbd></button><button class="ghost" data-x="mf"${i < n ? '' : ' disabled'} title="下一段併進這段">後合併 <kbd>E</kbd></button><button class="ghost" data-x="split" title="在播放位置切開">切開 <kbd>S</kbd></button></span>
      <span class="grp nud"><button class="ghost" data-n="-1">−1</button><button class="ghost" data-n="-0.1">−.1</button><button class="ghost" data-n="0.1">+.1</button><button class="ghost" data-n="1">+1</button><button class="ghost" data-x="toPlay" title="接點移到播放位置">對齊播放 <kbd>I</kbd></button></span>
      <button class="ghost" data-x="nextU"${U.length ? '' : ' disabled'} title="下一個要看的地方：不確定的接點、分組點、SE 或有音樂的講話">待看 <kbd>N</kbd> ${U.length}</button>${ur}</div>`;
  } else {
    el.classList.remove('on');
    const sel = S.sel >= 0 && S.blocks[S.sel];
    el.innerHTML = `<div class="row"><button data-x="start">${done ? '繼續檢查接點' : '逐一檢查接點'} <kbd>Enter</kbd></button>${prog}${sel ? `<span class="lbl">${esc(labelOf(S.sel))}</span><button class="ghost" data-x="mb"${S.sel ? '' : ' disabled'}>前合併 <kbd>Q</kbd></button><button class="ghost" data-x="mf"${S.sel < n ? '' : ' disabled'}>後合併 <kbd>E</kbd></button>` : ''}<button class="ghost" data-x="split">切開 <kbd>S</kbd></button><button class="ghost" data-x="nextU"${U.length ? '' : ' disabled'} title="下一個要看的地方：不確定的接點、分組點、SE 或有音樂的講話">待看 <kbd>N</kbd> ${U.length}</button>${ur}</div>`;
  }
}
$('#edgeBar').addEventListener('click', e => {
  const n = e.target.closest('[data-n]');
  if (n) {
    nudgeEdge(S.edge, +n.dataset.n);
    return;
  }
  const x = e.target.closest('[data-x]')?.dataset.x;
  if (!x) return;
  if (x === 'toPlay') setEdge(S.edge, vid.currentTime);
  else if (x === 'hear') hearEdge(S.edge);
  else if (x === 'ok') okNext();
  else if (x === 'song') {
    docEdit(() => opSe(S.edge, 0), '已算成一首歌');
    if (byDoubt && doubts().length) gotoUnc(1);
  } else if (x === 'start') {
    byDoubt = false;
    gotoEdge(firstUnrev());
  } else if (x === 'up') stepEdge(-1);
  else if (x === 'down') stepEdge(1);
  else if (x === 'mb') mergeBack();
  else if (x === 'mf') mergeFwd();
  else if (x === 'split') splitHere();
  else if (x === 'nextU') gotoUnc(1);
  else if (x === 'undo') undo();
  else if (x === 'redo') redo();
});
$('#edgeBar').addEventListener('input', () => {
  typingTime = true;
  PANELS.bar.late = true; // drawn again when the field is left, whatever was typed
});
$('#edgeBar').addEventListener('focusout', () => {
  if (!typingTime) return;
  typingTime = false;
  settleSoon();
});
$('#edgeBar').addEventListener('change', e => {
  if (e.target.id === 'eT') {
    typingTime = false;
    const t = parseT(e.target.value);
    if (isNaN(t)) return fromField(renderEdgeBar);
    const i = blockOf(e.target); // a running analysis may have changed the numbering since it was drawn
    if (i < 1) {
      fromField(renderEdgeBar);
      return toast('這個接點在分析中變了，時間沒有套用');
    }
    fromField(() => setEdge(i, t));
  }
});
/* an edit made by leaving a field. On a touch screen the finger is already up by then (`pressed` is over), and the click on what
   was tapped comes right after: nothing is redrawn before that */
function fromField(fn) {
  handing = true;
  try {
    fn();
  } finally {
    setTimeout(() => {
      handing = false;
      settle();
    }, 0);
  }
}
const blockOf = el => S.blocks.findIndex(b => b.id === +el.dataset.id),
  partRow = el => (+el.dataset.t ? S.parts.findIndex(t => Math.abs(t - el.dataset.t) < 0.05) + 1 || -1 : 0);
function drawSum() {
  const n = songCount(S.blocks),
    t = S.blocks.filter(b => b.type === 'talk').length,
    se = S.blocks.filter(b => b.type === 'song' && b.se).length;
  $('#sum').textContent = S.blocks.length
    ? `${S.busy ? '（分析中）' : ''}${n} 首歌　${se ? `${se} 段 SE　` : ''}${t} 段講話　${S.parts.length + 1} 組　全長 ${fmtL(S.dur)}`
    : '';
}
let shownSel = -1; // the selected row when the list was last drawn: a new one is brought into view
function drawList() {
  const rows = [],
    at = S.sel;
  let pi = 0,
    k = 0;
  const ps = S.parts;
  const note = t => {
    const p = partNote(t);
    if (!p) return '';
    const s = p.ok
      ? '<span class="tst ok">✓ 已確認</span>'
      : p.clear
        ? '<span class="tst ok">明顯空檔</span>'
        : '<span class="tst unc"><i>▲</i> 待確認</span>';
    return `<span class="pwhy">${s} ${p.why}${p.ask ? ` <button class="ghost sm" data-okp data-t="${t}">確認</button>` : ''}</span>`;
  };
  const prow = (k, a, e) =>
    `<tr class="part"><td colspan="4" style="box-shadow:inset 5px 0 0 ${partColor(k)}"><div class="prow"><input class="pn" data-t="${a}" value="${esc(partName(k))}" aria-label="組名"><span class="mute">${fmt(a)}–${fmt(e)}（${fmtL(e - a)}）</span>${k ? `<button class="ghost x" data-rmp data-t="${a}" title="移除這個分組點（併入上一組）" aria-label="移除分組點">×</button>` : ''}</div>${k ? note(a) : ''}</td></tr>`;
  if (ps.length) rows.push(prow(0, 0, ps[0]));
  const CC = colors();
  S.blocks.forEach((b, i) => {
    while (pi < ps.length && ps[pi] <= b.s + 0.05) {
      const e = ps[pi + 1] ?? S.dur;
      rows.push(prow(pi + 1, ps[pi], e));
      pi++;
    }
    if (isSong(b)) k++;
    const warn =
      b.type === 'song' && i > 0 && S.blocks[i - 1].type === 'song' && b.conf < 0.6
        ? ' <span class="unc sm"><i>▲</i> 接點不確定</span>'
        : '';
    const ts = b.type === 'talk' ? textState(b) : '',
      tmark =
        {
          ok: ' <span class="tst ok" title="已轉錄">文字 ✓</span>',
          flag: ` <span class="tst unc" title="有可能漏字或重複的句子">文字 <i>▲</i>${textOf(b).filter(l => l.flag).length}</span>`,
          stale: ' <span class="tst unc" title="段落範圍改過，有部分還沒轉錄">文字 <i>▲</i></span>',
          run: ' <span class="tst">轉錄中…</span>',
          wait: ' <span class="tst">排隊中</span>'
        }[ts] || '',
      hard = hardOf(b),
      ph = b.type === 'song' ? (isSong(b) ? '歌名' : 'SE、過場影片') : firstLine(b) || '例如：MC、安可';
    rows.push(
      `<tr class="b${i === at ? ' sel' : ''}" data-i="${i}" data-id="${b.id}"><td><span class="dot" style="background:${bColor(CC, i)}"></span>${b.type !== 'song' ? TYPES[b.type] : isSong(b) ? `第 ${k} 首` : 'SE'}${warn}${hard ? ` <span class="tst hard" role="img" aria-label="${hard.tag}" title="${hard.why}">♪?</span>` : ''}${tmark}</td><td><input class="nm" data-i="${i}" data-id="${b.id}" value="${esc(b.name || '')}" placeholder="${esc(ph)}" aria-label="名稱"></td><td class="n">${fmt(b.s)}</td><td class="n mute">${fmtL(b.e - b.s)}</td></tr>`
    );
    while (pi < ps.length && ps[pi] < b.e - 0.05) {
      rows.push(
        `<tr class="part"><td colspan="4">${esc(partName(pi + 1))}從 ${fmt(ps[pi])} 開始（在這個段落中間）</td></tr>`
      );
      pi++;
    }
  });
  if (S.busy && S.blocks.length)
    rows.unshift(`<tr class="part"><td colspan="4">分析中，可以先編輯；分析完成後會保留改過的段落。</td></tr>`);
  $('#rows').innerHTML = rows.join('');
  const sel = $('#rows tr.sel');
  if (sel && at !== shownSel) showRow(sel);
  shownSel = at;
  markNow(true);
}
$('#rows').addEventListener('change', e => {
  const y = e.target.closest('input.pn');
  if (y) {
    const k = partRow(y),
      v = y.value.trim();
    if (k >= 0 && v !== partName(k)) fromField(() => docEdit(() => opPartName(k, v)));
    return;
  }
  const x = e.target.closest('input.nm');
  if (!x) return;
  const i = blockOf(x);
  if (i < 0) return toast('這個段落在分析中變了，名稱沒有套用');
  if (x.value.trim() !== (S.blocks[i].name || '')) fromField(() => docEdit(() => opName(i, x.value)));
});
$('#rows').addEventListener('keydown', e => {
  if (composing(e)) return e.stopPropagation(); // Enter and arrows belong to the input method
  if (e.target.closest('input.pn')) {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.target.blur();
    }
    e.stopPropagation();
    return;
  }
  const x = e.target.closest('input.nm');
  if (!x) return;
  if (e.key === 'Enter' || e.key === 'ArrowDown' || e.key === 'ArrowUp') {
    e.preventDefault();
    const all = [...$('#rows').querySelectorAll('input.nm')],
      k = all.indexOf(x) + (e.key === 'ArrowUp' ? -1 : 1);
    x.blur();
    x.dispatchEvent(new Event('change', { bubbles: true }));
    requestAnimationFrame(() => {
      const n = [...$('#rows').querySelectorAll('input.nm')].at(Math.max(0, k));
      if (n) {
        n.focus();
        n.select();
      }
    });
  }
  e.stopPropagation();
});
$('#rows').addEventListener('focusout', e => {
  if (e.target.matches?.('input.nm,input.pn')) settleSoon();
});
$('#rows').addEventListener('click', e => {
  const hover = listHover;
  listHover = false; // the user's own doing shows at once, also while an analysis makes the list wait
  try {
    clickRow(e);
  } finally {
    listHover = hover;
  }
});
function clickRow(e) {
  const okp = e.target.closest('[data-okp]');
  if (okp) {
    const k = partRow(okp);
    if (k > 0) docEdit(() => opPartOk(k - 1), '已確認這個分組點');
    return;
  }
  const rm = e.target.closest('[data-rmp]');
  if (rm) {
    const k = partRow(rm);
    if (k < 1) return;
    docEdit(() => opParts(S.parts.filter((_, j) => j !== k - 1)), '已移除分組點');
    return;
  }
  if (e.target.closest('input.nm,input.pn') || e.detail > 1) return; // the second click of a double click: drawn again, its row would be gone
  const tr = e.target.closest('tr.b');
  if (tr && blockOf(tr) >= 0) {
    S.edge = -1;
    select(blockOf(tr), !e.altKey);
  }
}
$('#rows').addEventListener('dblclick', e => {
  const tr = e.target.closest('tr.b');
  if (tr && blockOf(tr) >= 0) {
    seek(S.blocks[blockOf(tr)].s);
    vid.play().catch(() => {});
  }
});
$('.list').addEventListener('pointerenter', () => {
  listHover = true;
});
$('.list').addEventListener('pointerleave', () => {
  listHover = false;
  settle();
});
/* the block under the playhead is marked in the list; while playing with the timeline following, the list follows too (not while the pointer is over the list) */
function showRow(r) {
  const L = r.closest('.list'),
    a = r.getBoundingClientRect(),
    c = L.getBoundingClientRect(),
    hd = L.querySelector('thead')?.getBoundingClientRect().height || 0;
  if (a.top < c.top + hd || a.bottom > c.bottom) L.scrollTop += a.top - c.top - L.clientHeight / 2 + a.height / 2;
} // off screen → bring it to the middle, with rows above and below
let nowRow = -1;
function markNow(force) {
  const k = vid.src ? blockAt(vid.currentTime || 0) : -1;
  if (!force && k === nowRow) return;
  nowRow = k;
  $$('#rows tr.now').forEach(r => r.classList.remove('now'));
  const r = k >= 0 && $(`#rows tr.b[data-i="${k}"]`);
  if (r) {
    r.classList.add('now');
    if (!force && !vid.paused && followMode() !== 'off' && !listHover) showRow(r);
  }
}
vid.addEventListener('timeupdate', () => markNow(false));
function drawSel() {
  const el = $('#sel'),
    i = S.sel,
    b = S.blocks[i];
  if (!b) {
    el.innerHTML =
      '<p class="mute" style="margin:0">在時間軸或清單點一個段落，就能改類型、加分組點、轉錄或辨識歌詞。</p>';
    return;
  }
  const hard = hardOf(b),
    cut = S.parts.some(t => Math.abs(t - b.s) < 1),
    song = b.type === 'song',
    pt = S.parts.find(t => Math.abs(t - b.s) < 1),
    part = pt && partNote(pt);
  el.innerHTML = `<div class="row"><h2 style="margin:0 8px 0 0">${esc(labelOf(i))}</h2><span class="row" role="group" aria-label="類型">${Object.entries(
    TYPES
  )
    .map(
      ([k, v], n) =>
        `<button class="${k === b.type ? '' : 'ghost'}" data-type="${k}" aria-pressed="${k === b.type}">${v} <kbd>${n + 1}</kbd></button>`
    )
    .join('')}</span></div>
  ${hard ? `<p class="note"><span class="tst hard">♪? ${hard.tag}</span> ${hard.why}。</p><div class="row">${song ? '<button data-a="se1">是 SE／過場</button><button class="ghost" data-a="se0">是歌</button>' : '<button data-a="se0">對，是講話</button>'}</div>` : ''}
  ${part?.ask ? `<div class="row" style="margin-top:6px"><span class="note" style="margin:0"><span class="tst unc"><i>▲</i> 待確認</span> 新的一組從這裡開始？${part.why}</span><button data-a="partOk">確認</button></div>` : ''}
  <div class="row" style="margin-top:6px"><span class="sm">${fmtP(b.s)}–${fmtP(b.e)}（${fmtL(b.e - b.s)}）</span>
  ${song && i > 0 && S.blocks[i - 1].type === 'song' ? `<p class="note">和上一首直接相接（中間沒有講話或觀眾聲），接點信心 ${Math.round(b.conf * 100)}%。</p>` : ''}
<button class="ghost" data-a="cut"${i ? '' : ' disabled'}>${cut ? '移除這裡的分組點' : '在這裡加分組點'} <kbd>B</kbd></button>${song && !hard ? `<button class="ghost" data-a="${b.se ? 'se0' : 'se1'}">${b.se ? '改成歌' : '標成 SE'}</button>` : ''}</div>
  ${textSection(i)}`;
}
function setType(i, ty) {
  const b = S.blocks[i];
  if (!b || b.type === ty) return;
  docEdit(() => opType(i, ty), `已改為「${TYPES[ty]}」`);
}
$('#sel').addEventListener('click', e => {
  const tb = e.target.closest('[data-type]');
  if (tb) {
    setType(S.sel, tb.dataset.type);
    return;
  }
  const a = e.target.closest('[data-a]')?.dataset.a,
    i = S.sel,
    b = S.blocks[i];
  if (!a || !b) return;
  if (a === 'cut') togglePart(i);
  else if (a === 'se1') docEdit(() => opSe(i, 1), '已標成 SE，不算一首歌');
  else if (a === 'se0') docEdit(() => opSe(i, 0), b.type === 'song' ? '已算成一首歌' : '已確認是講話');
  else if (a === 'partOk') docEdit(() => opPartOk(S.parts.findIndex(t => Math.abs(t - b.s) < 1)), '已確認這個分組點');
  else if (a === 'lyr' || a === 'lyrHere' || a === 'lyrAll')
    recogniseLyric(i, { lyr: 'mid', lyrHere: 'here', lyrAll: 'all' }[a]);
  else if (a === 'txThis') transcribe([b.id]);
  else if (a === 'txCancel') cancelText();
  else if (a === 'txSeek') {
    seek(+e.target.closest('[data-t]').dataset.t);
    vid.play().catch(() => {});
  } else if (a === 'txCopy')
    navigator.clipboard
      .writeText(
        textOf(b)
          .map(l => l.t)
          .join('\n')
      )
      .then(
        () => toast('已複製'),
        () => toast('無法複製')
      );
});
/* setlist */
const setList = () =>
  $('#slText')
    .value.split('\n')
    .map(s => s.trim())
    .filter(Boolean);
function renderSet() {
  const lines = setList().filter(s => !isSeName(s)),
    n = songCount(S.blocks),
    ask = S.blocks.filter(b => b.type === 'song' && hardOf(b)).length;
  $('#slInfo').textContent = S.blocks.length
    ? `目前偵測到 ${n} 首歌；歌單有 ${lines.length} 首。${lines.length && lines.length !== n ? '數量不同時，可以按「用這個歌曲數重新切歌」。' : ''}` +
      (ask ? `有 ${ask} 段標了 ♪?，套用前先按 N 看過，歌名才不會錯位。` : '')
    : '';
}
$('#slText').addEventListener('input', renderSet);
$('#slApply').onclick = () => {
  const L = setList();
  if (!L.length) return toast('請先貼上歌單');
  docEdit(() => opSongNames(L));
  toast('已套用歌名');
};
$('#slSplit').onclick = () => {
  if (S.busy) return toast('分析完成後才能重新切歌');
  const L = setList();
  if (!L.length) return toast('請先貼上歌單');
  if (!S.cur) return toast('需要先分析過影片');
  const n = L.filter(s => !isSeName(s)).length;
  $('#cSongs').value = n;
  resegment(`已依 ${n} 首重新切歌並套用歌名`, L);
};
