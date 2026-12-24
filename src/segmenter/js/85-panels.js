/* ---------- panels ---------- */
function uncList() {
  const o = [];
  S.blocks.forEach((b, i) => {
    if (i && b.type === 'song' && S.blocks[i - 1].type === 'song' && b.conf < 0.6) o.push(i);
  });
  return o;
}
function gotoUnc(dir) {
  const L = uncList();
  if (!L.length) return toast('沒有不確定的換歌點了');
  const ref = S.edge > 0 && S.blocks[S.edge] ? S.blocks[S.edge].s : vid.currentTime || 0;
  let i = dir > 0 ? L.find(k => S.blocks[k].s > ref + 0.5) : [...L].reverse().find(k => S.blocks[k].s < ref - 0.5);
  if (i == null) i = dir > 0 ? L[0] : L[L.length - 1];
  S.edge = i;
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
  S.edge = i;
  docSelect(i);
  setView(S.blocks[i].s - 20, 40);
  renderAll();
  if (play) hearEdge(i);
}
function stepEdge(d) {
  if (!(S.edge > 0)) return gotoEdge(firstUnrev());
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
function renderEdgeBar() {
  const el = $('#edgeBar');
  if (renderEdgeBar.typing || whilePressed()) return;
  if (!S.blocks.length) {
    el.hidden = true;
    return;
  }
  el.hidden = false;
  const U = uncList(),
    i = S.edge,
    n = S.blocks.length - 1,
    done = S.blocks.filter((b, k) => k && b.rev).length;
  const ur = `<span class="sp"></span><button class="ghost" data-x="undo"${S.undo.length ? '' : ' disabled'} title="復原（Ctrl+Z）" aria-label="復原">↶</button><button class="ghost" data-x="redo"${S.redo.length ? '' : ' disabled'} title="重做（Ctrl+Shift+Z）" aria-label="重做">↷</button>`;
  const prog = `<span class="sm mute">✓ ${done}／${n}</span>`;
  if (i > 0 && i < S.blocks.length) {
    const a = S.blocks[i - 1],
      b = S.blocks[i],
      u = b.type === 'song' && a.type === 'song' && b.conf < 0.6;
    el.classList.toggle('on', !b.rev);
    el.innerHTML = `<div class="row"><b>接點 ${i}／${n}</b><span class="lbl">${esc(labelOf(i - 1))} → ${esc(labelOf(i))}</span><input id="eT" data-id="${b.id}" value="${fmtP(b.s)}" inputmode="decimal" aria-label="接點時間">${b.rev ? '<span class="sm">✓</span>' : u ? '<span class="unc sm"><i>▲</i></span>' : ''}${prog}
      <span class="grp"><button class="ghost" data-x="up" title="上一個接點（↑）" aria-label="上一個接點">↑</button><button class="ghost" data-x="down" title="下一個接點（↓）" aria-label="下一個接點">↓</button><button class="ghost" data-x="hear" title="從接點前 3 秒播放">試聽 <kbd>P</kbd></button><button data-x="ok">確認 <kbd>Enter</kbd></button></span>
      <span class="grp"><button class="ghost" data-x="mb" title="這段併進前一段">前合併 <kbd>Q</kbd></button><button class="ghost" data-x="mf"${i < n ? '' : ' disabled'} title="下一段併進這段">後合併 <kbd>E</kbd></button><button class="ghost" data-x="split" title="在播放位置切開">切開 <kbd>S</kbd></button></span>
      <span class="grp nud"><button class="ghost" data-n="-1">−1</button><button class="ghost" data-n="-0.1">−.1</button><button class="ghost" data-n="0.1">+.1</button><button class="ghost" data-n="1">+1</button><button class="ghost" data-x="toPlay" title="接點移到播放位置">對齊播放 <kbd>I</kbd></button></span>
      <button class="ghost" data-x="nextU"${U.length ? '' : ' disabled'} title="下一個不確定的接點">不確定 <kbd>N</kbd> ${U.length}</button>${ur}</div>`;
  } else {
    el.classList.remove('on');
    const sel = S.sel >= 0 && S.blocks[S.sel];
    el.innerHTML = `<div class="row"><button data-x="start">${done ? '繼續檢查接點' : '逐一檢查接點'} <kbd>Enter</kbd></button>${prog}${sel ? `<span class="lbl">${esc(labelOf(S.sel))}</span><button class="ghost" data-x="mb"${S.sel ? '' : ' disabled'}>前合併 <kbd>Q</kbd></button><button class="ghost" data-x="mf"${S.sel < n ? '' : ' disabled'}>後合併 <kbd>E</kbd></button>` : ''}<button class="ghost" data-x="split">切開 <kbd>S</kbd></button><button class="ghost" data-x="nextU"${U.length ? '' : ' disabled'}>不確定 <kbd>N</kbd> ${U.length}</button>${ur}</div>`;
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
  else if (x === 'start') gotoEdge(firstUnrev());
  else if (x === 'up') stepEdge(-1);
  else if (x === 'down') stepEdge(1);
  else if (x === 'mb') mergeBack();
  else if (x === 'mf') mergeFwd();
  else if (x === 'split') splitHere();
  else if (x === 'nextU') gotoUnc(1);
  else if (x === 'undo') undo();
  else if (x === 'redo') redo();
});
// while a time is being typed the bar is not redrawn
$('#edgeBar').addEventListener('input', () => (renderEdgeBar.typing = true));
$('#edgeBar').addEventListener('focusout', () => {
  if (!renderEdgeBar.typing) return;
  renderEdgeBar.typing = false;
  setTimeout(renderEdgeBar, 0);
});
$('#edgeBar').addEventListener('change', e => {
  if (e.target.id === 'eT') {
    renderEdgeBar.typing = false;
    const t = parseT(e.target.value);
    if (isNaN(t)) return renderEdgeBar();
    const i = blockOf(e.target); // a running analysis may have changed the numbering since it was drawn
    if (i < 1) {
      renderEdgeBar();
      return toast('這個接點在分析中變了，時間沒有套用');
    }
    setEdge(i, t);
  }
});
/* between pressing the mouse on a list, the bar or the panel and letting go nothing there is redrawn: the click would find its
   button gone (leaving a name field redraws the list at that very moment) */
let pressed = false;
function whilePressed() {
  if (pressed) renderAll.pending = true;
  return pressed;
}
function letGo() {
  if (!pressed) return;
  pressed = false;
  setTimeout(() => renderAll.pending && renderAll(), 0); // after the click
}
document.addEventListener('pointerdown', e => (pressed = !!e.target.closest?.('#rows,#edgeBar,#sel')), true);
for (const ev of ['pointerup', 'pointercancel', 'dragend']) document.addEventListener(ev, letGo, true);
document.addEventListener('pointermove', e => e.buttons || letGo(), true);
window.addEventListener('blur', letGo);
function renderAll() {
  renderAll.pending = false;
  docSyncSel();
  draw();
  renderList();
  renderSel();
  renderEdgeBar();
  renderExp();
  renderSet();
  renderTextBox();
  capsUpdate();
}
/* the list is not redrawn under the user's hands: while a name field has focus, while one hands its value over (then the next
   field has no focus yet), or under the pointer during an analysis. listSettle draws what was put off */
const inName = () => !!document.activeElement?.matches?.('input.nm,input.pn');
function listSettle() {
  if (!renderList.pending) return;
  renderList.pending = false;
  renderList();
}
function fromField(fn) {
  renderList.hold = true;
  try {
    fn();
  } finally {
    setTimeout(() => {
      renderList.hold = false;
      listSettle();
    }, 0);
  }
}
const blockOf = el => S.blocks.findIndex(b => b.id === +el.dataset.id),
  partRow = el => (+el.dataset.t ? S.parts.findIndex(t => Math.abs(t - el.dataset.t) < 0.05) + 1 || -1 : 0);
function renderList() {
  if (whilePressed()) return;
  if ((S.busy && listHover) || renderList.hold || inName()) {
    renderList.pending = true;
    return;
  }
  const rows = [];
  let pi = 0,
    k = 0;
  const ps = S.parts;
  const prow = (k, a, e) =>
    `<tr class="part"><td colspan="4" style="box-shadow:inset 5px 0 0 ${partColor(k)}"><div class="prow"><input class="pn" data-t="${a}" value="${esc(partName(k))}" aria-label="分段名稱"><span class="mute">${fmt(a)}–${fmt(e)}（${fmt(e - a)}）</span>${k ? `<button class="ghost x" data-rmp data-t="${a}" title="移除這個分段點（併入上一段）" aria-label="移除分段點">×</button>` : ''}</div></td></tr>`;
  if (ps.length) rows.push(prow(0, 0, ps[0]));
  const CC = colors();
  S.blocks.forEach((b, i) => {
    while (pi < ps.length && ps[pi] <= b.s + 0.05) {
      const e = ps[pi + 1] ?? S.dur;
      rows.push(prow(pi + 1, ps[pi], e));
      pi++;
    }
    if (b.type === 'song') k++;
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
      ph = b.type === 'song' ? '歌名' : firstLine(b) || '例如：MC、安可';
    rows.push(
      `<tr class="b${i === S.sel ? ' sel' : ''}" data-i="${i}" data-id="${b.id}"><td><span class="dot" style="background:${bColor(CC, i)}"></span>${b.type === 'song' ? `第 ${k} 首` : TYPES[b.type]}${warn}${tmark}</td><td><input class="nm" data-i="${i}" data-id="${b.id}" value="${esc(b.name || '')}" placeholder="${esc(ph)}" aria-label="名稱"></td><td class="n">${fmt(b.s)}</td><td class="n">${fmt(b.e - b.s)}</td></tr>`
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
  const n = S.blocks.filter(b => b.type === 'song').length,
    t = S.blocks.filter(b => b.type === 'talk').length;
  $('#sum').textContent = S.blocks.length
    ? `${S.busy ? '（分析中）' : ''}${n} 首歌　${t} 段講話　分成 ${ps.length + 1} 段　全長 ${fmt(S.dur)}`
    : '';
  const sel = $('#rows tr.sel');
  if (sel && S.sel !== renderList.last) showRow(sel);
  renderList.last = S.sel;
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
  if (e.target.matches?.('input.nm,input.pn')) setTimeout(listSettle, 0);
});
$('#rows').addEventListener('click', e => {
  const rm = e.target.closest('[data-rmp]');
  if (rm) {
    const k = partRow(rm);
    if (k < 1) return;
    docEdit(() => opParts(S.parts.filter((_, j) => j !== k - 1)), '已移除分段點');
    return;
  }
  if (e.target.closest('input.nm,input.pn')) return;
  const tr = e.target.closest('tr.b');
  if (tr && blockOf(tr) >= 0) {
    S.edge = -1;
    select(blockOf(tr), !e.altKey);
  }
});
$('#rows').addEventListener('dblclick', e => {
  const tr = e.target.closest('tr.b');
  if (tr && blockOf(tr) >= 0) {
    seek(S.blocks[blockOf(tr)].s);
    vid.play().catch(() => {});
  }
});
let listHover = false;
$('.list').addEventListener('pointerenter', () => {
  listHover = true;
});
$('.list').addEventListener('pointerleave', () => {
  listHover = false;
  listSettle();
});
/* the block under the playhead is marked in the list; while playing with the timeline following, the list follows too (not while the pointer is over the list) */
function showRow(r) {
  const L = r.closest('.list'),
    a = r.getBoundingClientRect(),
    c = L.getBoundingClientRect(),
    hd = L.querySelector('thead')?.getBoundingClientRect().height || 0;
  if (a.top < c.top + hd || a.bottom > c.bottom) L.scrollTop += a.top - c.top - L.clientHeight / 2 + a.height / 2;
} // off screen → bring it to the middle, with rows above and below
function markNow(force) {
  const k = vid.src ? blockAt(vid.currentTime || 0) : -1;
  if (!force && k === markNow.k) return;
  markNow.k = k;
  $$('#rows tr.now').forEach(r => r.classList.remove('now'));
  const r = k >= 0 && $(`#rows tr.b[data-i="${k}"]`);
  if (r) {
    r.classList.add('now');
    if (!force && !vid.paused && followMode() !== 'off' && !listHover) showRow(r);
  }
}
vid.addEventListener('timeupdate', () => markNow(false));
function renderSel() {
  const el = $('#sel'),
    i = S.sel,
    b = S.blocks[i];
  if (whilePressed()) return;
  // not under the hands of someone correcting a sentence; 87-text draws it when the field is left
  if ((renderSel.pending = !!document.activeElement?.closest?.('#sel .lx'))) return;
  if (!b) {
    el.innerHTML = '<p class="mute" style="margin:0">點選段落以編輯。</p>';
    return;
  }
  const cut = S.parts.some(t => Math.abs(t - b.s) < 1),
    song = b.type === 'song';
  el.innerHTML = `<div class="row"><h3 style="margin:0 8px 0 0">${esc(labelOf(i))}</h3><span class="row" role="group" aria-label="類型">${Object.entries(
    TYPES
  )
    .map(
      ([k, v], n) =>
        `<button class="${k === b.type ? '' : 'ghost'}" data-type="${k}" aria-pressed="${k === b.type}">${v} <kbd>${n + 1}</kbd></button>`
    )
    .join('')}</span></div>
  <div class="row" style="margin-top:6px"><span class="sm">${fmtP(b.s)}–${fmtP(b.e)}（${fmt(b.e - b.s)}）</span>
  ${song && i > 0 && S.blocks[i - 1].type === 'song' ? `<p class="note">和上一首直接相接（中間沒有講話或觀眾聲），接點信心 ${Math.round(b.conf * 100)}%。</p>` : ''}
<button class="ghost" data-a="cut"${i ? '' : ' disabled'}>${cut ? '移除這裡的分段點' : '從這裡開始新的一段'} <kbd>B</kbd></button></div>
  ${textSection(i)}`;
}
$('#sel').addEventListener('change', e => {
  const i = S.sel,
    b = S.blocks[i];
  if (!b) return;
  const id = e.target.id;
  if (id === 'sType') setType(i, e.target.value);
  else if (id === 'sName') docEdit(() => opName(i, e.target.value));
  else if (id === 'sStart' || id === 'sEnd') {
    const t = parseT(e.target.value);
    if (isNaN(t)) return renderSel();
    const j = id === 'sStart' ? i : i + 1;
    if (j < 1 || j >= S.blocks.length) return;
    setEdge(j, t);
  }
});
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
  const nb = e.target.closest('[data-n]'),
    ne = e.target.closest('.nud');
  if (nb && ne) {
    nudgeEdge(+ne.dataset.e, +nb.dataset.n);
    return;
  }
  const a = e.target.closest('[data-a]')?.dataset.a,
    i = S.sel,
    b = S.blocks[i];
  if (!a || !b) return;
  if (ne && a === 'toPlay') {
    setEdge(+ne.dataset.e, vid.currentTime);
    return;
  }
  if (ne && a === 'hear') {
    S.edge = +ne.dataset.e;
    hearEdge(S.edge);
    renderAll();
    return;
  }
  if (a === 'eS' || a === 'eE') {
    S.edge = a === 'eS' ? i : i + 1;
    renderAll();
    return;
  }
  if (a === 'play') {
    seek(b.s);
    vid.play().catch(() => {});
  } else if (a === 'edge') {
    seek(b.s - 5);
    vid.play().catch(() => {});
  } else if (a === 'split') splitAt(vid.currentTime);
  else if (a === 'prev') mergeNext(i - 1);
  else if (a === 'next') mergeNext(i);
  else if (a === 'cut') togglePart(i);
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
function renderSet() {
  const lines = $('#slText')
      .value.split('\n')
      .map(s => s.trim())
      .filter(Boolean),
    n = S.blocks.filter(b => b.type === 'song').length;
  $('#slInfo').textContent = S.blocks.length
    ? `目前偵測到 ${n} 首歌；歌單有 ${lines.length} 首。${lines.length && lines.length !== n ? '數量不同時，可以按「用這個歌曲數重新切歌」。' : ''}`
    : '';
}
$('#slText').addEventListener('input', renderSet);
$('#slApply').onclick = () => {
  const L = $('#slText')
    .value.split('\n')
    .map(s => s.trim())
    .filter(Boolean);
  if (!L.length) return toast('請先貼上歌單');
  docEdit(() => opSongNames(L));
  toast('已套用歌名');
};
$('#slSplit').onclick = () => {
  if (S.busy) return toast('分析完成後才能依歌曲數重切');
  const L = $('#slText')
    .value.split('\n')
    .map(s => s.trim())
    .filter(Boolean);
  if (!L.length) return toast('請先貼上歌單');
  if (!S.cur) return toast('需要先分析過影片');
  $('#cSongs').value = L.length;
  resegment(`已依 ${L.length} 首重新切歌並套用歌名`, L);
};
