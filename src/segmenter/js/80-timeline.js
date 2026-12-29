/* ---------- timeline ---------- */
const cv = $('#tl'),
  fig = $('#tlFig');
let W = 0,
  H = 0,
  dpr = 1;
function fit() {
  if (!fig.clientWidth) return; // not on screen: times are worked out from the width
  dpr = window.devicePixelRatio || 1;
  W = fig.clientWidth;
  H = fig.clientHeight;
  cv.width = Math.round(W * dpr);
  cv.height = Math.round(H * dpr);
  draw();
}
new ResizeObserver(fit).observe(fig);
// moved to a screen of another density: sharp again, though the size stays the same
(function watch() {
  matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`).addEventListener('change', () => (fit(), watch()), {
    once: true
  });
})();
const LY = { ov: [2, 18], ru: [30, 20], bl: [52, 64], cu: [120, 48] };
const tx = t => ((t - S.view.t0) / S.view.span) * W,
  tAt = x => S.view.t0 + (x / W) * S.view.span,
  // where a junction's handle is: at the very start or end of the picture it is moved in, so that all of it can be seen and taken
  gripAt = t => {
    const x = tx(t);
    return x < -1 || x > W + 1 ? x : clamp(x, 7, Math.max(7, W - 7));
  };
const probe = document.createElement('i');
probe.style.cssText = 'display:none;forced-color-adjust:none'; // in Windows high contrast every colour would come out the same
document.body.appendChild(probe);
function col(n) {
  probe.style.color = `var(${n})`;
  return getComputedStyle(probe).color;
}
function colors() {
  return {
    song: col('--song'),
    song2: col('--song2'),
    talk: col('--talk'),
    crowd: col('--crowd'),
    quiet: col('--quiet'),
    ink: col('--ink'),
    mute: col('--mute'),
    line: col('--line'),
    soft: col('--soft'),
    warn: col('--warn'),
    bg: col('--bg'),
    cMu: col('--cMu'),
    cSp: col('--cSp'),
    cCr: col('--cCr')
  };
}
const PAL = {
  light: ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#6250d6', '#e34948'],
  dark: ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#0ca30c', '#9085e9', '#e66767']
};
const rgbOf = c =>
  c.startsWith('#')
    ? [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16))
    : (c.match(/[\d.]+/g) || [0, 0, 0]).slice(0, 3).map(Number);
const lum = c => {
  const [r, g, b] = rgbOf(c).map(v => {
    v /= 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
function mix(a, b, t) {
  const x = rgbOf(a),
    y = rgbOf(b);
  return `rgb(${x.map((v, i) => Math.round(v * (1 - t) + y[i] * t)).join(',')})`;
}
function partOf(t) {
  let k = 0;
  for (const p of S.parts) if (t >= p - 0.05) k++;
  return k;
}
function partColor(k) {
  const bg = getComputedStyle(document.body).backgroundColor;
  return PAL[lum(bg) < 0.3 ? 'dark' : 'light'][k % 8];
}
function bColor(C, i) {
  const b = S.blocks[i];
  if (b.type !== 'song') return C[b.type];
  const k = partOf(b.s),
    base = partColor(k);
  let n = 0;
  for (let j = i - 1; j >= 0 && partOf(S.blocks[j].s) === k; j--) if (S.blocks[j].type === 'song') n++;
  return n % 2 ? mix(base, C.bg, 0.42) : base;
}
const inkOn = c => {
  const L = lum(c),
    dark = (L + 0.05) / (lum('#15161a') + 0.05),
    light = 1.05 / (L + 0.05);
  return dark >= light ? '#15161a' : '#ffffff';
};
let envBusy = false,
  envT = 0;
async function fillEnv(t0, t1) {
  if (envBusy || !S.src || !S.env) return;
  t0 = Math.max(0, Math.floor(t0));
  t1 = Math.min(S.dur, Math.ceil(t1));
  let a = -1,
    b = -1;
  for (let i = t0 * 10; i < t1 * 10 && i < S.env.length; i++)
    if (isNaN(S.env[i])) {
      if (a < 0) a = i;
      b = i;
    }
  if (a < 0) return;
  envBusy = true;
  try {
    const s0 = a / 10,
      env = S.env, // stays this show's when another one is opened meanwhile
      x = await getRange(S.src, s0, Math.min(S.dur, (b + 1) / 10 + 0.2));
    for (let k = 0; k * 1600 < x.length && a + k < env.length; k++) {
      let e = 0;
      const o = k * 1600,
        m = Math.min(1600, x.length - o);
      for (let i = 0; i < m; i++) e += x[o + i] * x[o + i];
      env[a + k] = 10 * Math.log10(e / Math.max(1, m) + 1e-12);
    }
  } catch (e) {
    console.warn(e);
  } finally {
    envBusy = false;
    draw();
  }
}
let rafQ = false;
function draw() {
  if (rafQ) return;
  rafQ = true;
  requestAnimationFrame(() => {
    rafQ = false;
    paint();
  });
}
function paint() {
  if (!W) return;
  const g = cv.getContext('2d'),
    { sel, edge } = S;
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  const C = colors();
  g.font = '13px system-ui,"Microsoft JhengHei UI","PingFang TC",sans-serif';
  g.textBaseline = 'middle';
  if (!S.dur) {
    g.fillStyle = C.mute;
    g.fillText('開啟影片後會在這裡顯示整場的時間軸', 8, H / 2);
    return;
  }
  const v = S.view,
    ox = t => (t / S.dur) * W,
    [oy, oh] = LY.ov;
  g.fillStyle = C.soft;
  g.fillRect(0, oy, W, oh);
  S.blocks.forEach((b, i) => {
    g.fillStyle = bColor(C, i);
    g.fillRect(ox(b.s), oy + 2, Math.max(1, ox(b.e) - ox(b.s)), oh - 4);
  });
  g.fillStyle = C.ink;
  for (const t of S.parts) g.fillRect(ox(t) - 1, oy, 2, oh);
  g.strokeStyle = C.ink;
  g.lineWidth = 1.5;
  g.strokeRect(ox(v.t0) + 0.75, oy + 0.75, Math.max(3, ox(v.span) - 1.5), oh - 1.5);
  // ruler
  const [ry, rh] = LY.ru,
    steps = [1, 2, 5, 10, 30, 60, 120, 300, 600, 900, 1800, 3600];
  let st = steps.find(s => W / (v.span / s) >= 78) || 3600;
  g.fillStyle = C.mute;
  g.strokeStyle = C.line;
  g.lineWidth = 1;
  for (let t = Math.max(0, Math.ceil(v.t0 / st) * st); t <= Math.min(S.dur, v.t0 + v.span); t += st) {
    const x = Math.round(tx(t)) + 0.5;
    g.beginPath();
    g.moveTo(x, ry + rh - 6);
    g.lineTo(x, ry + rh);
    g.stroke();
    if (x < W - 30) g.fillText(fmt(t), x + 3, ry + rh / 2 - 2);
  }
  // blocks
  const [by, bh] = LY.bl;
  S.blocks.forEach((b, i) => {
    if (b.e < v.t0 || b.s > v.t0 + v.span) return;
    const x0 = Math.max(0, tx(b.s)),
      x1 = Math.min(W, tx(b.e)),
      w = x1 - x0;
    g.fillStyle = bColor(C, i);
    g.fillRect(x0, by, Math.max(1, w), bh);
    if (b.type === 'talk' && textOf(b).length) {
      g.fillStyle = C.ink;
      g.fillRect(x0, by, Math.max(1, w), 3);
    } // transcribed
    if (w > 34) {
      g.save();
      g.beginPath();
      g.rect(x0 + 4, by, w - 8, bh);
      g.clip();
      g.fillStyle = inkOn(bColor(C, i));
      g.font = '600 13px system-ui,"Microsoft JhengHei UI","PingFang TC",sans-serif';
      g.fillText((hardOf(b) ? '♪? ' : '') + labelOf(i), x0 + 6, by + 18);
      g.font = '12px system-ui,"Microsoft JhengHei UI","PingFang TC",sans-serif';
      const at = fmt(b.s),
        len = fmtL(b.e - b.s),
        lx = x0 + 6 + g.measureText(at).width + 10;
      g.fillText(at, x0 + 6, by + 38);
      g.globalAlpha = 0.75;
      if (lx + g.measureText(len).width < x0 + w - 6) g.fillText(len, lx, by + 38); // whole or not at all
      g.restore();
    }
    if (i > 0) {
      g.fillStyle = C.bg;
      g.fillRect(Math.round(tx(b.s)) - 1, by, 2, bh);
    }
    if (i > 0 && b.rev) {
      const x = gripAt(b.s);
      g.fillStyle = C.ink;
      g.beginPath();
      g.arc(x, by + bh - 7, 5, 0, 7);
      g.fill();
      g.strokeStyle = C.bg;
      g.lineWidth = 1.6;
      g.beginPath();
      g.moveTo(x - 2.5, by + bh - 7);
      g.lineTo(x - 0.5, by + bh - 5);
      g.lineTo(x + 2.8, by + bh - 9.5);
      g.stroke();
    }
    if (b.type === 'song' && i > 0 && S.blocks[i - 1].type === 'song' && b.conf < 0.6) {
      const x = tx(b.s);
      g.fillStyle = C.warn;
      g.beginPath();
      g.moveTo(x - 7, by - 1);
      g.lineTo(x + 7, by - 1);
      g.lineTo(x, by + 9);
      g.closePath();
      g.fill();
    }
  });
  if (sel >= 0 && !(edge > 0)) {
    const b = S.blocks[sel];
    g.strokeStyle = C.ink;
    g.lineWidth = 2.5;
    g.strokeRect(tx(b.s) + 1.25, by + 1.25, tx(b.e) - tx(b.s) - 2.5, bh - 2.5);
  }
  const FR = S.frontier;
  if (FR != null) {
    const pc = document.createElement('canvas');
    pc.width = pc.height = 8;
    const q = pc.getContext('2d');
    q.strokeStyle = C.line;
    q.lineWidth = 2;
    q.beginPath();
    q.moveTo(0, 8);
    q.lineTo(8, 0);
    q.stroke();
    g.fillStyle = g.createPattern(pc, 'repeat');
    g.fillRect(ox(FR), oy, W - ox(FR), oh);
    const fx = tx(FR);
    if (fx < W) {
      g.fillRect(Math.max(0, fx), by, W - Math.max(0, fx), bh);
      if (fx >= 0) {
        g.fillStyle = C.warn;
        g.fillRect(fx - 1, by, 2, bh);
        g.font = '600 12px system-ui,"Microsoft JhengHei UI","PingFang TC",sans-serif';
        g.fillStyle = C.mute;
        if (fx + 8 < W - 60) g.fillText('分析中…', fx + 8, by + bh / 2);
      }
    }
  }
  // curves
  const [cy, ch] = LY.cu;
  g.fillStyle = C.soft;
  g.fillRect(0, cy, W, ch);
  if (S.cur) {
    const c = S.cur,
      E = S.env,
      hh = ch - 6;
    g.fillStyle = C.line;
    g.beginPath();
    g.moveTo(0, cy + ch);
    for (let x = 0; x <= W; x++) {
      let m = -1e9;
      if (E) {
        const a = Math.floor(tAt(x) * 10),
          b2 = Math.max(a + 1, Math.floor(tAt(x + 1) * 10));
        for (let k = Math.max(0, a); k < Math.min(E.length, b2); k++) if (E[k] > m) m = E[k];
      }
      if (m < -1e8) {
        const a = Math.floor(tAt(x));
        m = a >= 0 && a < c.n ? c.db[a] : -80;
      }
      g.lineTo(x, cy + ch - clamp((m + 60) / 55) * hh);
    }
    g.lineTo(W, cy + ch);
    g.closePath();
    g.fill();
    if (v.span <= 240 && !S.busy) {
      clearTimeout(envT);
      envT = setTimeout(() => fillEnv(v.t0, v.t0 + v.span), 250);
    }
  }
  if (S.cur) {
    const c = S.cur;
    for (const [f, colr, dash] of [
      ['mu', C.cMu, []],
      ['sp', C.cSp, [6, 3]],
      ['cr', C.cCr, [1.5, 3]]
    ]) {
      g.strokeStyle = colr;
      g.setLineDash(dash);
      g.lineWidth = 1.8;
      g.beginPath();
      for (let x = 0; x < W; x += 2) {
        const a = Math.floor(tAt(x)),
          b2 = Math.max(a + 1, Math.floor(tAt(x + 2)));
        let m = 0;
        for (let s = Math.max(0, a); s < Math.min(c.n, b2); s++) m = Math.max(m, c[f][s]);
        const y = cy + ch - 2 - m * (ch - 6);
        x ? g.lineTo(x, y) : g.moveTo(x, y);
      }
      g.stroke();
    }
    g.setLineDash([]);
    g.globalAlpha = 1;
  }
  // part cuts
  const tag = (lbl, x, pc) => {
    g.font = '600 12px system-ui,"Microsoft JhengHei UI","PingFang TC",sans-serif';
    const tw = g.measureText(lbl).width + 12,
      lx = Math.min(W - tw, x);
    g.fillStyle = pc;
    g.fillRect(lx, ry + 2, tw, rh - 4);
    g.fillStyle = inkOn(pc);
    g.fillText(lbl, lx + 6, ry + rh / 2);
  };
  // the part the view begins in: its own line is further left, and the first one has none. No grip, as there is nothing to drag
  if (S.parts.length && S.dur) {
    const k = S.parts.filter(t => tx(t) < -2).length,
      next = k < S.parts.length ? tx(S.parts[k]) : W;
    if (next > 50) tag(`第 ${k + 1} 組`, Math.max(0, tx(0)), partColor(k));
  }
  S.parts.forEach((t, i) => {
    const x = tx(t);
    if (x < -2 || x > W + 40) return;
    const pc = partColor(i + 1),
      guess = !!partNote(t)?.ask;
    // a guess is a dashed line
    for (let y = ry; y < cy + ch; y += 10) {
      const h = Math.min(guess ? 6 : 10, cy + ch - y);
      g.fillStyle = C.ink;
      g.fillRect(x - 2, y, 4, h);
      g.fillStyle = pc;
      g.fillRect(x - 1, y, 2, h);
    }
    tag(`⋮⋮ 第 ${i + 2} 組${guess ? ' ?' : ''}`, x + 3, pc);
  });
  if (S.gt) {
    g.fillStyle = C.ink;
    for (let k = 1; k < S.gt.length; k++) {
      const x = tx(S.gt[k].s);
      if (x < -6 || x > W + 6) continue;
      g.beginPath();
      g.moveTo(x - 5, cy);
      g.lineTo(x + 5, cy);
      g.lineTo(x, cy + 8);
      g.closePath();
      g.fill();
    }
  }
  // boundary handles
  for (let i = 1; i < S.blocks.length; i++) {
    const x = tx(S.blocks[i].s);
    if (x < -10 || x > W + 10) continue;
    const on = i === edge,
      hv = i === S.hoverEdge || (drag && drag.h.k === 'edge' && drag.h.i === i);
    if (on || hv) {
      g.fillStyle = C.warn;
      g.fillRect(x - 1, ry, 2, cy + ch - ry);
    } else {
      g.fillStyle = C.bg;
      g.fillRect(Math.round(x) - 0.5, cy, 1, ch);
    }
    g.fillStyle = on || hv ? C.warn : C.ink;
    g.strokeStyle = C.bg;
    g.lineWidth = 2;
    g.beginPath();
    const gx = gripAt(S.blocks[i].s);
    g.roundRect(gx - 5, by + bh / 2 - 15, 10, 30, 4);
    g.fill();
    g.stroke();
    g.fillStyle = C.bg;
    for (const dy of [-6, 0, 6]) g.fillRect(gx - 2, by + bh / 2 + dy - 0.75, 4, 1.5);
  }
  const held = drag?.moved ? heldAt(drag) : null;
  if (held != null) {
    const x = tx(held),
      lbl = `${drag.h.k === 'part' ? `第 ${drag.h.i + 2} 組　` : ''}${fmtP(held)}　${byHow(held - drag.t0)}${drag.on ? `　對齊${drag.on}` : ''}`;
    g.font = '600 12px system-ui,"Microsoft JhengHei UI","PingFang TC",sans-serif';
    const tw = g.measureText(lbl).width + 14,
      lx = clamp(x - tw / 2, 0, W - tw);
    g.fillStyle = C.ink;
    g.beginPath();
    g.roundRect(lx, ry, tw, rh, 5);
    g.fill();
    g.fillStyle = C.bg;
    g.fillText(lbl, lx + 7, ry + rh / 2);
  }
  // playhead
  if (v.t0 < 0) {
    g.fillStyle = C.soft;
    g.fillRect(0, ry, tx(0), cy + ch - ry);
  }
  if (v.t0 + v.span > S.dur) {
    const xe = tx(S.dur);
    g.fillStyle = C.soft;
    g.fillRect(xe, ry, W - xe, cy + ch - ry);
  }
  if (vid.src && !isNaN(vid.currentTime)) {
    const x = tx(vid.currentTime),
      px = ox(vid.currentTime);
    g.fillStyle = C.ink;
    if (x >= 0 && x <= W) {
      g.beginPath();
      g.moveTo(x - 7, ry);
      g.lineTo(x + 7, ry);
      g.lineTo(x, ry + 9);
      g.closePath();
      g.fill();
    }
    g.fillRect(px - 1, oy, 2, oh);
    if (x >= 0 && x <= W) {
      g.fillRect(x - 1, ry, 2, cy + ch - ry);
    }
  }
  $('#viewLbl').textContent = `${fmt(v.t0)} – ${fmt(v.t0 + v.span)}`;
}
const COARSE = matchMedia('(pointer:coarse)').matches;
function hit(px, py) {
  if (py < LY.ov[0] + LY.ov[1] + 6) return { k: 'ov' };
  const [ry, rh] = LY.ru,
    [by, bh] = LY.bl,
    [cy, ch] = LY.cu,
    tol = COARSE ? 16 : 9;
  if (py >= ry - 2 && py < ry + rh) {
    let best = -1,
      bd = 1e9;
    S.parts.forEach((t, i) => {
      const x = tx(t),
        d = Math.abs(px - x);
      if (px >= x - tol && px <= x + 70 && d < bd) {
        bd = d;
        best = i;
      }
    });
    if (best >= 0) return { k: 'part', i: best };
  }
  if (py >= by && py <= cy + ch) {
    let best = -1,
      bd = tol;
    for (let i = 1; i < S.blocks.length; i++) {
      const d = Math.abs(gripAt(S.blocks[i].s) - px);
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    if (best > 0) return { k: 'edge', i: best };
  }
  if (py >= by && py <= by + bh) {
    const i = blockAt(tAt(px));
    if (i >= 0) return { k: 'block', i };
  }
  return { k: 'seek' };
}
function setView(t0, span) {
  span = clamp(span, Math.min(10, S.dur), S.dur || 1);
  S.view = { span, t0: clamp(t0, 0, Math.max(0, S.dur - span)) };
  draw();
}
const followMode = () => $('#follow').value,
  centered = () => followMode() === 'center' && !!vid.src;
function centerOn(t, span) {
  span = clamp(span ?? S.view.span, Math.min(10, S.dur), S.dur || 1);
  S.view = { span, t0: t - span / 2 };
  draw();
}
function zoomTo(sp, px) {
  const v = S.view;
  sp = clamp(sp, Math.min(10, S.dur), S.dur || 1);
  if (centered()) centerOn(vid.currentTime, sp);
  else {
    const t = px == null ? v.t0 + v.span / 2 : tAt(px);
    setView(t - (px == null ? sp / 2 : (px / W) * sp), sp);
  }
}
let drag = null;
// where the junction or part marker being dragged is now
const heldAt = ({ h }) => (h.k === 'edge' ? S.blocks[h.i]?.s : h.k === 'part' ? S.parts[h.i] : null),
  byHow = d => `${d >= 0 ? '+' : ''}${d.toFixed(1)} 秒`;
/* it goes to x, or to a mark within 10 px of that. A part belongs where a segment starts, so its marker looks for a junction
   first, then for the play position; a junction for the play position, then for a part marker. drag.on: what it found */
function magnet(x) {
  const { k, i } = drag.h,
    play = vid.src ? [vid.currentTime] : [],
    fits =
      k === 'part'
        ? t => S.parts.every((p, j) => j === i || Math.abs(p - t) > 0.05) // never two parts in one place
        : t => t >= S.blocks[i - 1].s + 1 && t <= S.blocks[i].e - 1;
  for (const [marks, what] of k === 'part'
    ? [
        [S.blocks.slice(1).map(b => b.s), '接點'],
        [play, '播放位置']
      ]
    : [
        [play, '播放位置'],
        [drag.own < 0 ? S.parts : [], '分組點']
      ]) {
    const off = t => Math.abs(tx(t) - x),
      [t] = marks.filter(t => off(t) < 10 && fits(t)).sort((a, b) => off(a) - off(b));
    if (t != null) {
      drag.on = what;
      return t;
    }
  }
  drag.on = '';
  return tAt(x);
}
// the part that goes along with a dragged junction, now at t: found again when a running analysis made the parts anew
const along = (d, t) => (d.own < 0 ? -1 : Math.abs(S.parts[d.own] - t) < 0.06 ? d.own : partAt(t));
const touches = new Map();
let pinch = null;
cv.addEventListener('pointerdown', e => {
  if (!S.dur || (e.pointerType === 'mouse' && e.button)) return; // the main button only
  touches.set(e.pointerId, e.clientX);
  if (touches.size === 2) {
    dropDrag();
    const [a, b] = [...touches.values()];
    const r = cv.getBoundingClientRect();
    pinch = { d: Math.abs(a - b) || 1, span: S.view.span, t: tAt((a + b) / 2 - r.left) };
    return;
  }
  const r = cv.getBoundingClientRect(),
    px = e.clientX - r.left,
    py = e.clientY - r.top,
    h = hit(px, py);
  const t0 = heldAt({ h });
  // id, pt: how the junction or part is found again when a running analysis redraws the blocks meanwhile
  drag = {
    h,
    x0: px,
    dx: t0 == null ? 0 : px - tx(t0), // the line stays this far from the pointer: a part marker is taken by its label
    moved: false,
    snap: docSnap(),
    t0,
    id: h.k === 'edge' ? S.blocks[h.i].id : null,
    own: h.k === 'edge' ? partAt(t0) : -1,
    pt: t0,
    conf: h.k === 'edge' ? S.blocks[h.i].conf : null,
    era: S.era
  };
  if (h.k === 'edge') {
    S.edge = h.i;
  }
  cv.setPointerCapture(e.pointerId);
  if (h.k === 'ov') {
    if (centered()) seek((px / W) * S.dur);
    else setView((px / W) * S.dur - S.view.span / 2, S.view.span);
  }
});
cv.addEventListener('pointermove', e => {
  const r = cv.getBoundingClientRect(),
    px = e.clientX - r.left,
    py = e.clientY - r.top;
  if (touches.has(e.pointerId)) touches.set(e.pointerId, e.clientX);
  if (pinch && touches.size === 2) {
    const [a, b] = [...touches.values()],
      sp = clamp((pinch.span * pinch.d) / (Math.abs(a - b) || 1), Math.min(10, S.dur), S.dur),
      mx = (a + b) / 2 - r.left;
    if (centered()) centerOn(vid.currentTime, sp);
    else setView(pinch.t - (mx / W) * sp, sp);
    return;
  }
  if (drag && !e.buttons) dropDrag(); // let go where the page could not see it (a menu opened)
  if (!drag) {
    const h = S.dur ? hit(px, py) : { k: '' };
    cv.style.cursor = h.k === 'edge' || h.k === 'part' ? 'ew-resize' : h.k === 'block' ? 'pointer' : 'default';
    const he = h.k === 'edge' ? h.i : -1;
    if (he !== S.hoverEdge) {
      S.hoverEdge = he;
      draw();
    }
    return;
  }
  if (Math.abs(px - drag.x0) > 3) drag.moved = true;
  if (!drag.moved) return;
  const h = drag.h,
    x = px - drag.dx,
    to = () => (e.altKey ? ((drag.on = ''), tAt(x)) : magnet(x));
  if (h.k === 'edge') {
    h.i = S.blocks.findIndex(b => b.id === drag.id);
    if (h.i < 1) return dropDrag();
    opEdge(h.i, to(), along(drag, S.blocks[h.i].s));
    draw();
  } else if (h.k === 'part') {
    h.i = S.parts.findIndex(x => Math.abs(x - drag.pt) < 0.06);
    if (h.i < 0) return dropDrag();
    opPartMove(h.i, to());
    drag.pt = S.parts[h.i];
    draw();
  } else if (h.k === 'ov') {
    if (centered()) seek((px / W) * S.dur);
    else setView((px / W) * S.dur - S.view.span / 2, S.view.span);
  }
});
// a drag that was not finished (second finger, the system took over the touch): back to where it started
function dropDrag() {
  const d = drag;
  drag = null;
  if (!d?.moved || (d.h.k !== 'edge' && d.h.k !== 'part')) return;
  const snap = dragFrom(d);
  if (snap) docRestore(snap);
}
// the state before a drag. When an analysis ended meanwhile its result replaced that: then the result, with only this put back
function dragFrom(d) {
  if (d.era === S.era) return d.snap;
  if (d.h.k === 'part') {
    const k = S.parts.findIndex(x => Math.abs(x - d.pt) < 0.06);
    if (k < 0) return null;
    const t = S.parts[k];
    opPartMove(k, d.t0);
    const snap = docSnap();
    opPartMove(k, t);
    return snap;
  }
  const i = S.blocks.findIndex(b => b.id === d.id);
  if (i < 1) return null;
  const t = S.blocks[i].s;
  opEdge(i, d.t0, along(d, t));
  S.blocks.at(i).conf = d.conf;
  const snap = docSnap();
  opEdge(i, t, along(d, d.t0));
  return snap;
}
for (const ev of ['pointerup', 'pointercancel'])
  cv.addEventListener(ev, e => {
    touches.delete(e.pointerId);
    if (touches.size < 2) pinch = null;
    if (ev === 'pointercancel') dropDrag();
  });
cv.addEventListener('pointerup', e => {
  if (!drag) return;
  const d = drag;
  drag = null;
  const r = cv.getBoundingClientRect(),
    px = e.clientX - r.left;
  if (d.moved && (d.h.k === 'edge' || d.h.k === 'part')) {
    if (d.h.k === 'part' && d.pt === d.t0) return draw(); // let go where it was: nothing to undo
    d.snap = dragFrom(d);
    if (!d.snap) return renderAll();
    if (d.h.k === 'part') {
      docDragEnd(
        d.snap,
        S.parts.findIndex(x => Math.abs(x - d.pt) < 0.06)
      );
      UI.edited(`分組點移到 ${fmtP(d.pt)}（${byHow(d.pt - d.t0)}）`);
      return;
    }
    const nt = S.blocks[d.h.i]?.s ?? d.t0;
    rec('edge', { t: nt, old: d.t0 });
    docDragEnd(d.snap);
    UI.edited(`接點移到 ${fmtP(nt)}（${byHow(nt - d.t0)}）`);
    return;
  }
  if (!d.moved) {
    if (d.h.k === 'block') {
      S.edge = -1;
      select(d.h.i, false);
      if (!e.altKey) seek(tAt(px));
    } else if (d.h.k === 'edge') {
      S.edge = d.h.i;
      select(d.h.i, false);
    } else if (d.h.k === 'seek') seek(tAt(px));
  }
});
cv.addEventListener('dblclick', e => {
  const r = cv.getBoundingClientRect(),
    h = hit(e.clientX - r.left, e.clientY - r.top);
  if (h.k === 'block') {
    seek(S.blocks[h.i].s);
    vid.play().catch(() => {});
    return;
  }
  if (h.k !== 'edge') return;
  const t = S.blocks[h.i].s;
  setView(t - 20, 40);
  hearEdge(h.i);
});
cv.addEventListener('pointerleave', () => {
  if (S.hoverEdge > 0) {
    S.hoverEdge = -1;
    draw();
  }
});
cv.addEventListener(
  'wheel',
  e => {
    if (!S.dur) return;
    e.preventDefault();
    const r = cv.getBoundingClientRect(),
      px = e.clientX - r.left,
      v = S.view;
    if (e.shiftKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      const d = ((e.deltaX || e.deltaY) * v.span) / W;
      if (centered()) seek(vid.currentTime + d);
      else setView(v.t0 + d, v.span);
    } else zoomTo(v.span * Math.exp(e.deltaY * 0.0015), px);
  },
  { passive: false }
);
$('#zIn').onclick = () => zoomTo(S.view.span / 2);
$('#zOut').onclick = () => zoomTo(S.view.span * 2);
$('#zAll').onclick = () => {
  if (centered()) centerOn(vid.currentTime, S.dur);
  else setView(0, S.dur);
};
const follow = (t, playing) => {
  const v = S.view;
  if (centered()) centerOn(t);
  else if (followMode() === 'page' && (t < v.t0 || t > v.t0 + v.span * (playing ? 0.95 : 1)))
    setView(t - v.span * 0.1, v.span);
};
const tickPlay = () => {
  follow(vid.currentTime, true);
  draw();
  if (!vid.paused) requestAnimationFrame(tickPlay);
};
vid.addEventListener('play', tickPlay);
vid.addEventListener('seeked', () => {
  follow(vid.currentTime, false);
  draw();
});
vid.addEventListener('loadedmetadata', () => {
  if (centered()) centerOn(vid.currentTime || 0);
});
vid.addEventListener('loadedmetadata', () => {
  document.body.classList.toggle('audio', !vid.videoWidth);
  requestAnimationFrame(() => window.dispatchEvent(new Event('resize')));
});
try {
  const f = localStorage.getItem('seg:follow');
  if (f) $('#follow').value = f;
} catch (_) {}
const FL = { center: '播放線：固定中央', page: '播放線：超出才翻頁', off: '播放線：不跟隨' };
function followLbl() {
  $('#followBtn').textContent = FL[$('#follow').value] || FL.center;
}
followLbl();
function followNext() {
  const o = ['center', 'page', 'off'],
    sel = $('#follow');
  sel.value = o[(o.indexOf(sel.value) + 1) % 3];
  sel.dispatchEvent(new Event('change'));
  followLbl();
  toast(FL[sel.value]);
}
$('#followBtn').addEventListener('click', followNext);
$('#follow').addEventListener('change', e => {
  try {
    localStorage.setItem('seg:follow', e.target.value);
  } catch (_) {}
  if (centered()) centerOn(vid.currentTime);
  else setView(S.view.t0, S.view.span);
});
vid.addEventListener('timeupdate', draw);
