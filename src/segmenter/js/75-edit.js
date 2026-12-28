/* ---------- editing ---------- */
function togglePart(i) {
  const b = S.blocks[i];
  if (!b || i < 1) return;
  const had = S.parts.some(t => Math.abs(t - b.s) < 1);
  docEdit(
    () => {
      const k = S.parts.findIndex(t => Math.abs(t - b.s) < 1);
      if (k < 0) partsByHand.add(S.docNo + pk(b.s));
      opParts(k >= 0 ? S.parts.filter((_, j) => j !== k) : [...S.parts, b.s]);
    },
    had ? '已移除這個分組點' : `已在 ${fmt(b.s)} 新增分組點`
  );
}
function blockAt(t) {
  return S.blocks.findIndex(b => t >= b.s && t < b.e);
}
function splitAt(t) {
  const i = blockAt(t);
  if (i < 0) return;
  const b = S.blocks[i];
  if (t - b.s < 1 || b.e - t < 1) return toast('離段落邊界太近');
  docEdit(() => opSplit(i, t), `已在 ${fmtP(t)} 切開`);
}
function mergeNext(i) {
  if (i < 0 || i >= S.blocks.length - 1) return;
  docEdit(() => opMerge(i), '已合併段落');
}
function setEdge(i, t) {
  if (i < 1 || i >= S.blocks.length) return;
  S.edge = i;
  const old = S.blocks[i].s;
  docEdit(
    () => {
      opEdge(i, t);
      rec('edge', { t: S.blocks[i].s, old });
    },
    () =>
      `接點移到 ${fmtP(S.blocks[i].s)}（${S.blocks[i].s - old >= 0 ? '+' : ''}${(S.blocks[i].s - old).toFixed(1)} 秒）`
  );
}
function nudgeEdge(i, dt) {
  if (i < 1 || i >= S.blocks.length) return;
  setEdge(i, S.blocks[i].s + dt);
}
function hearEdge(i) {
  if (i < 1 || i >= S.blocks.length) return;
  seek(S.blocks[i].s - 3);
  vid.play().catch(() => {});
}
function seek(t) {
  if (vid.src) {
    vid.currentTime = clamp(t, 0, S.dur);
  }
}
function select(i, go) {
  S.sel = i;
  if (i >= 0) {
    const b = S.blocks[i];
    if (go) seek(b.s);
    const v = S.view;
    // with the play line fixed in the centre the view follows the play head instead
    if (!centered() && (b.s < v.t0 || b.e > v.t0 + v.span)) {
      if (b.e - b.s < v.span) v.t0 = clamp(b.s - v.span * 0.1, 0, Math.max(0, S.dur - v.span));
      else v.t0 = clamp(b.s, 0, Math.max(0, S.dur - v.span));
    }
  }
  renderAll();
}
