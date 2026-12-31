// The safe in 3D. Units mm, X right, Y back, Z up, z=0 table, exactly as in spec.md.
// Bodies are looked up by name: base tray lid dial1-4 cap1-4 clover shutter tail drawer screw1-4 marble1-4 ball1-4.
// parts.json holds the real printed shapes ({scale, parts:{name:{color,p,i}}}, points in assembled position at rest). Until it has arrived, or if it never does,
// simple stand-ins made here with the same outer sizes are shown, so the game can always be played.
const ICONS = cut => [
  `<path d="M12 1.700c.8 0 1.300.6 1.300 1.300v1.500c4 .4 7 2.500 7 5.200H3.700c0-2.700 3-4.800 7-5.200V3c0-.7.500-1.300 1.300-1.300z"/><path d="M5.200 11.300h13.600c0 4.800-3.200 8.200-6.800 11.200-3.600-3-6.800-6.400-6.800-11.200z"/>`,
  `<path d="M12 1.200c6.200 4.600 8.200 9.800 5.700 14.400-1.200 2.200-2.900 3.300-4.700 3.800v3.600h-2v-3.600c-1.800-.5-3.500-1.600-4.700-3.800C3.800 11 5.800 5.800 12 1.200z"/><path d="M12 7v11.500M12 11.300l3.300-2.700M12 14.800l3.700-2.800M12 11.300 8.700 8.600M12 14.800 8.300 12" stroke="${cut}" stroke-width="1.300" fill="none" stroke-linecap="round"/>`,
  `<path d="M12 2.300c6.200 0 10.300 4.200 10.300 8.700 0 1.400-1 2.200-2.500 2.200H4.200c-1.500 0-2.500-.8-2.500-2.200 0-4.500 4.100-8.700 10.300-8.700z"/><path d="M8.700 14.700h6.600c-.2 2 .3 3.600 1 5.200.5 1.300-.2 2.300-1.600 2.300H9.300c-1.400 0-2.100-1-1.600-2.300.7-1.600 1.200-3.200 1-5.200z"/><g fill="${cut}"><circle cx="7.700" cy="8.600" r="1.700"/><circle cx="13" cy="6" r="1.400"/><circle cx="17" cy="9.300" r="1.500"/></g>`,
  `<path d="M15.300 1.900A10.200 10.200 0 1 0 22 17.200 9 9 0 0 1 15.300 1.900z"/>`,
  `<ellipse cx="12" cy="16.500" rx="5.900" ry="4.900"/><ellipse cx="4.500" cy="11" rx="2.300" ry="3"/><ellipse cx="9.100" cy="6" rx="2.300" ry="3.200"/><ellipse cx="14.900" cy="6" rx="2.300" ry="3.200"/><ellipse cx="19.500" cy="11" rx="2.300" ry="3"/>`,
  `<ellipse cx="8" cy="6.300" rx="2.500" ry="5.400" transform="rotate(-9 8 6.300)"/><ellipse cx="16" cy="6.300" rx="2.500" ry="5.400" transform="rotate(9 16 6.300)"/><ellipse cx="12" cy="15.800" rx="7.400" ry="6.600"/><g fill="${cut}"><circle cx="9.200" cy="14.700" r="1.100"/><circle cx="14.800" cy="14.700" r="1.100"/></g>`];

async function makeToy({ canvas, stage, calm, caps, onHit, onApart }) {
  THREE.ColorManagement.legacyMode = false; // hex colours are sRGB
  const T = THREE, PI = Math.PI, rad = d => d * PI / 180;
  const AX = 28.6, AXIS = [[AX, AX], [-AX, AX], [-AX, -AX], [AX, -AX]], OUT = [45, 135, 225, 315];  // dial axes and the corner each one points to
  const LID = 88, UP = LID - 77.4, HOLE = 22.45, BR = 5, GX = [41.5, 31.5, 21.5, 11.5], gz = x => 19 - .125 * (x + 7) + BR;  // gauge: first ball lies furthest right
  const gl = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'low-power' });
  gl.outputEncoding = T.sRGBEncoding; gl.shadowMap.enabled = true; gl.shadowMap.type = T.PCFSoftShadowMap; gl.shadowMap.autoUpdate = false; gl.toneMapping = T.ACESFilmicToneMapping; gl.toneMappingExposure = 1.08;
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(26, 1, 50, 4000), world = new T.Group(), safe = new T.Group();
  world.rotation.x = -PI / 2; scene.add(world); world.add(safe);
  const mat = (color, rough = .72, more) => new T.MeshStandardMaterial({ color, roughness: rough, ...more });
  const mesh = (g, m) => { const o = new T.Mesh(g, m); o.castShadow = o.receiveShadow = true; return o; };
  const picture = (w, h, draw) => { const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')); const t = new T.CanvasTexture(c); t.encoding = T.sRGBEncoding; t.anisotropy = 4; return t; };
  const icon = (k, fill, cut) => new Promise(ok => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = 'data:image/svg+xml,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="96" height="96" viewBox="0 0 24 24" fill="${fill}">${ICONS(cut)[k]}</svg>`); });

  /* ---------- night light ---------- */
  scene.add(new T.HemisphereLight('#7f9ff0', '#33457f', .62));
  const key = new T.DirectionalLight('#ffcb8e', 1.35); key.position.set(-210, 330, 190); key.castShadow = true; key.shadow.mapSize.set(1536, 1536); key.shadow.radius = 5; key.shadow.bias = -.0006; key.shadow.normalBias = .6;
  Object.assign(key.shadow.camera, { left: -190, right: 210, top: 190, bottom: -170, near: 60, far: 900 }); scene.add(key);
  const moon = new T.DirectionalLight('#7fa2ff', .5); moon.position.set(240, 260, -200); scene.add(moon);
  const lamp = new T.PointLight('#ff9a2e', 1.5, 330, 1.6); lamp.position.set(-88, 84, -74); scene.add(lamp);

  /* ---------- snow, firs and the lantern ---------- */
  let s0 = 11; const rnd = () => (s0 = s0 * 16807 % 2147483647) / 2147483647;
  {
    const tex = picture(1024, 1024, g => {
      const q = g.createRadialGradient(512, 540, 60, 512, 512, 508); q.addColorStop(0, '#e9effd'); q.addColorStop(.17, '#c3d1f0'); q.addColorStop(.36, '#8ea5d8'); q.addColorStop(.7, '#4c67ab'); q.addColorStop(.86, 'rgba(48,72,134,.8)'); q.addColorStop(1, 'rgba(36,56,112,0)'); g.fillStyle = q; g.fillRect(0, 0, 1024, 1024);
      for (let i = 0; i < 900; i++) { const a = rnd() * 6.283, r = Math.sqrt(rnd()) * 440; g.fillStyle = i % 2 ? 'rgba(255,255,255,.16)' : 'rgba(90,116,190,.12)'; g.beginPath(); g.ellipse(512 + r * Math.cos(a), 512 + r * Math.sin(a), 3 + rnd() * 9, 1.5 + rnd() * 4, 0, 0, 7); g.fill(); }
      g.fillStyle = 'rgba(70,96,160,.5)'; // little tracks that come to the door and go away again
      for (let i = 0; i < 17; i++) { const u = i / 16, x = 250 + 150 * u + 26 * Math.sin(u * 5), y = 905 - 235 * u; for (const [dx, dy, w, h] of [[-7, 0, 3.200, 5.500], [7, 0, 3.200, 5.500], [-3.500, 12, 2, 2.600], [3.500, 12, 2, 2.600]]) { g.beginPath(); g.ellipse(x + dx, y + dy, w, h, .4, 0, 7); g.fill(); } }
    });
    const ground = new T.Mesh(new T.CircleGeometry(430, 64), new T.MeshStandardMaterial({ map: tex, transparent: true, roughness: 1 })); ground.receiveShadow = true; ground.position.z = -.3; world.add(ground);
    const snow = mat('#d5e1fa', .95), fir = mat('#2c4f7c', .9), trunk = mat('#4a3a3a', .9);
    for (let i = 0; i < 15; i++) { const a = rad([14, 34, 58, 80, 101, 124, 146, 168, 186, 345, 352, 2, 112, 68, 42][i]), r = 6 + rnd() * 8, m = mesh(new T.SphereGeometry(r, 14, 9), snow), R = 60 / Math.max(Math.abs(Math.cos(a)), Math.abs(Math.sin(a))) + 11; m.scale.set(1.5, 1.2, .5 + rnd() * .25); m.position.set(R * Math.cos(a), R * Math.sin(a), 0); world.add(m); }
    for (const [x, y, h] of [[-150, 196, 120], [-78, 262, 150], [30, 285, 135], [118, 232, 158], [196, 176, 112], [-214, 128, 96], [240, 96, 84]]) { const g = new T.Group(), t = mesh(new T.CylinderGeometry(h * .035, h * .045, h * .2, 8), trunk); t.position.y = h * .1; g.add(t);
      for (let j = 0; j < 3; j++) { const w = h * (.3 - .075 * j), z = h * (.34 + .24 * j), c = mesh(new T.ConeGeometry(w, h * .38, 9), fir), n = mesh(new T.ConeGeometry(w * .72, h * .275, 9), snow); c.position.y = z; n.position.y = z + h * .062; g.add(c, n); } g.rotation.x = PI / 2; g.position.set(x, y, 0); world.add(g); }
    const iron = mat('#33405f', .5), g = new T.Group(); // lantern
    const add = (geo, m, y) => { const o = mesh(geo, m); o.position.y = y; g.add(o); return o; };
    add(new T.CylinderGeometry(2.2, 3, 58, 10), iron, 29); add(new T.CylinderGeometry(9, 7, 3, 6), iron, 59.5); const glass = add(new T.CylinderGeometry(8, 7, 20, 6), new T.MeshBasicMaterial({ color: '#ffd383' }), 71); glass.castShadow = false;
    for (let j = 0; j < 6; j++) { const b = add(new T.BoxGeometry(1.1, 20, 1.1), iron, 71); b.position.x = 7.9 * Math.cos(j * PI / 3 + PI / 6); b.position.z = 7.9 * Math.sin(j * PI / 3 + PI / 6); }
    add(new T.ConeGeometry(12, 9, 6), iron, 85.500); add(new T.SphereGeometry(8.5, 14, 8, 0, 7, 0, 1.4), snow, 84).scale.y = .7; g.rotation.x = PI / 2; g.position.set(-79, 98, 0); world.add(g);
    const halo = new T.Sprite(new T.SpriteMaterial({ map: glowTex('255,190,90'), blending: T.AdditiveBlending, depthWrite: false, transparent: true, opacity: .6 })); halo.scale.setScalar(105); halo.position.set(-79, 98, 71); world.add(halo);
  }
  function glowTex(c) { return picture(128, 128, g => { const q = g.createRadialGradient(64, 64, 4, 64, 64, 63); q.addColorStop(0, `rgba(${c},.9)`); q.addColorStop(.3, `rgba(${c},.35)`); q.addColorStop(1, `rgba(${c},0)`); g.fillStyle = q; g.fillRect(0, 0, 128, 128); }); }

  /* ---------- the bodies ---------- */
  const DOTS = [[[0, 0]], [[-1, -1], [1, 1]], [[-1.150, -.8], [1.150, -.8], [0, 1.200]], [[-1, -1], [1, -1], [-1, 1], [1, 1]]];
  const B = {}, pivots = {};
  const hitInfo = { clover: { kind: 'clover' }, shutter: { kind: 'gate' }, tail: { kind: 'tail' }, drawer: { kind: 'drawer' } };
  for (let d = 0; d < 4; d++) { for (const n of ['cap', 'dial']) pivots[n + (d + 1)] = [...AXIS[d], 0]; hitInfo['cap' + (d + 1)] = { kind: 'cap', d }; hitInfo['ball' + (d + 1)] = { kind: 'ball', d }; }
  function body(name, ...parts) { // parts are modelled in world coordinates; the group turns about the pivot
    const g = B[name] = new T.Group(), p = pivots[name] || [0, 0, 0], inner = new T.Group(); inner.position.set(-p[0], -p[1], -p[2]); parts.length && inner.add(...parts); g.add(inner); g.position.set(...p); g.userData = { home: p, inner, hit: hitInfo[name] }; safe.add(g); return g;
  }
  const extrude = (shape, depth, bevel = 0, steps = 1) => new T.ExtrudeGeometry(shape, { depth: depth - 2 * bevel, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2, steps, curveSegments: 14 }).translate(0, 0, bevel);
  const toFront = (g, back) => g.rotateX(PI / 2).translate(0, back, 0);        // a drawing in x,z that stands up and faces the player
  const arch = (S, cx, z0, w, h) => { const r = w / 2; S.moveTo(cx - r, z0); S.lineTo(cx + r, z0); S.lineTo(cx + r, z0 + h - r); S.absarc(cx, z0 + h - r, r, 0, PI, false); S.lineTo(cx - r, z0); return S; };
  const rounded = (x0, y0, x1, y1, r) => { const s = new T.Shape(); s.moveTo(x0 + r, y0); s.lineTo(x1 - r, y0); s.absarc(x1 - r, y0 + r, r, -PI / 2, 0); s.lineTo(x1, y1 - r); s.absarc(x1 - r, y1 - r, r, 0, PI / 2); s.lineTo(x0 + r, y1); s.absarc(x0 + r, y1 - r, r, PI / 2, PI); s.lineTo(x0, y0 + r); s.absarc(x0 + r, y0 + r, r, PI, PI * 1.5); return s; };

  { // base: a square stump with bark flutes, a front opening for the gauge and a side opening for the drawer
    const H = 60, r = 9, L = 2 * (H - r), arc = PI * r / 2, P = 4 * (L + arc), N = 336, W = 2 * PI / P, tint = new Map(), key2 = (x, y) => x.toFixed(2) + ',' + y.toFixed(2);
    const at = s => { let side = 0; while (s >= L + arc) { s -= L + arc; side++; } let x, y, nx, ny; if (s < L) { x = -H + r + s; y = -H; nx = 0; ny = -1; } else { const a = -PI / 2 + (s - L) / r; x = H - r + r * Math.cos(a); y = -H + r + r * Math.sin(a); nx = Math.cos(a); ny = Math.sin(a); } for (; side--;) { [x, y] = [-y, x]; [nx, ny] = [-ny, nx]; } return [x, y, nx, ny]; };
    const ring = grow => Array.from({ length: N }, (_, i) => { const s = i * P / N, [x, y, nx, ny] = at(s), f = 1.5 * (.5 + .5 * Math.sin(W * 41 * s + 1.6 * Math.sin(W * 7 * s))) + .7 * (.5 + .5 * Math.sin(W * 113 * s)), p = [x + nx * (grow - f), y + ny * (grow - f)]; tint.set(key2(...p), 1 - f * .23); return p; });
    const flat = ring(.4), front = [-7, 56, -45], side = [-36, -55.5, -9], cut = [];
    let a = 0, b = 0; for (const [x, y] of flat) { if (y < -50 && x > front[0] && x < front[1]) { if (!a++) for (const q of [[front[0], y], [front[0], front[2]], [front[1], front[2]], [front[1], y]]) { cut.push(q); tint.set(key2(...q), .34); } continue; } if (x < -50 && y < side[0] && y > side[1]) { if (!b++) for (const q of [[x, side[0]], [side[2], side[0]], [side[2], side[1]], [x, side[1]]]) { cut.push(q); tint.set(key2(...q), .3); } continue; } cut.push([x, y]); }
    const shape = p => new T.Shape(p.map(q => new T.Vector2(...q))), layer = (p, z0, z1, steps) => {
      const g = extrude(shape(p), z1 - z0, 0, steps).translate(0, 0, z0), v = g.attributes.position, c = new Float32Array(v.count * 3);
      for (let i = 0; i < v.count; i++) { const x = v.getX(i), y = v.getY(i), z = v.getZ(i), k = tint.get(key2(x, y)) ?? .5, f = Math.max(0, 1 - z / 20) ** 2 * 6 * (y < -52 && Math.abs(x) < 57 ? .1 : 1), q = Math.hypot(x, y) || 1; c[3 * i] = k; c[3 * i + 1] = k * (.96 + .04 * k); c[3 * i + 2] = k * (.9 + .1 * k); if (k > .4) v.setXY(i, x + x / q * f, y + y / q * f); }
      g.setAttribute('color', new T.BufferAttribute(c, 3)); g.computeVertexNormals(); return g; };
    const bark = mat('#8a5f45', .9, { vertexColors: true }), wood = mat('#c99762', .75), dark = mat('#2a1c1c', 1);
    const board = new T.Shape(); board.moveTo(-9, 2); board.lineTo(58, 2); board.lineTo(58, 39.5); board.lineTo(-9, 39.5); board.lineTo(-9, 2); for (const x of GX) board.holes.push(arch(new T.Path(), x, gz(x) - 5.200, 8.4, 15.200)); board.holes.push(arch(new T.Path(), 0, 2.6, 13, 13));
    const nums = new T.Mesh(new T.PlaneGeometry(44, 8), new T.MeshStandardMaterial({ transparent: true, roughness: 1, map: picture(704, 128, g => { g.font = '700 92px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#4a2c17'; GX.forEach((x, i) => g.fillText(i + 1, (x - 4.5) * 16, 68)); }) })); nums.rotation.x = PI / 2; nums.position.set(26.5, -61.7, 9);
    const dish = new T.Shape(); dish.moveTo(-34, -59); dish.bezierCurveTo(-34, -78, -20, -83, 12, -83); dish.bezierCurveTo(44, -83, 57, -78, 57, -59); dish.lineTo(-34, -59);
    const lip = new T.CatmullRomCurve3(dish.getPoints(12).slice(0, -1).map(p => new T.Vector3(p.x, p.y, 4.5)), false);
    const rails = [-14.5, 53.5].map(x => mesh(new T.BoxGeometry(3, 5, 73 + UP).translate(x, -62, 36.700 + UP / 2), wood));
    body('base', mesh(layer(flat, 0, 3, 1), bark), mesh(layer(cut, 3, 38, 7), bark), mesh(layer(flat, 38, 73.4 + UP, 1), bark), mesh(toFront(extrude(board, 3.4, .5), -58.200), wood), mesh(toFront(extrude(rounded(-9, 1, 58, 40, 1), .6), -46), dark), nums, ...rails, mesh(extrude(dish, 3, .5), wood), mesh(new T.TubeGeometry(lip, 40, 2.300, 8), wood));
  }
  { // lid with growth rings and a pointer at every corner
    const rings = picture(1024, 1024, g => { g.fillStyle = '#d9ab72'; g.fillRect(0, 0, 1024, 1024); for (let i = 34; i > 0; i--) { const R = i * 21 + 7 * Math.sin(i * 2.300); g.beginPath(); for (let a = 0; a <= 90; a++) { const t = a / 90 * 2 * PI, q = R * (1 + .02 * Math.sin(3 * t + i * .3) + .012 * Math.sin(7 * t + i)); g[a ? 'lineTo' : 'moveTo'](520 + q * Math.cos(t), 505 + q * Math.sin(t)); } g.fillStyle = i % 2 ? '#dcb07a' : '#d3a267'; g.fill(); g.strokeStyle = i % 4 ? 'rgba(135,86,44,.42)' : 'rgba(110,66,32,.7)'; g.lineWidth = i % 4 ? 3 : 5; g.stroke(); } });
    const top = new T.Mesh(new T.ShapeGeometry(rounded(-58.500, -58.500, 58.500, 58.500, 9), 10), mat('#fff', .7, { map: rings })); top.receiveShadow = true; top.position.z = LID + .06; rings.repeat.set(1 / 122, 1 / 122); rings.offset.set(.5, .5);
    const points = OUT.map(o => { const s = new T.Shape(); s.moveTo(18.500, 0); s.lineTo(24, -3); s.lineTo(24, 3); return s; }).map((s, d) => { const m = mesh(extrude(s, 2.400, .4), mat('#6e4326')); m.position.set(...AXIS[d], LID); m.rotation.z = rad(OUT[d]); return m; });
    body('lid', mesh(extrude(rounded(-60.500, -60.500, 60.500, 60.500, 10), 4, 1).translate(0, 0, LID - 4), mat('#9a6a48', .85)), top, ...points);
  }
  body('tray');
  for (let d = 0; d < 4; d++) {
    const [x, y] = AXIS[d], sx = Math.sign(x) * 54, sy = Math.sign(y) * 54; body('dial' + (d + 1)); body('marble' + (d + 1));
    const nut = mesh(new T.SphereGeometry(4.2, 16, 10, 0, 7, 0, PI / 2), mat('#c98a4a', .5)), cup = mesh(new T.CylinderGeometry(5.6, 5.6, 2.600, 16), mat('#7a4a2a')); for (const o of [nut, cup]) { o.rotation.x = PI / 2; o.position.set(sx, sy, LID + (o == nut ? 2.500 : 1.300)); } body('screw' + (d + 1), cup, nut);
  }
  { // clover with the bud in the middle
    const g = [], green = mat('#3f9d5a', .55), deep = mat('#2a7442', .7), disc = new T.Shape(); disc.absarc(0, 0, 28.800, 0, 2 * PI);
    for (let k = 0; k < 4; k++) disc.holes.push(new T.Path().absarc(HOLE * Math.cos(k * PI / 2), HOLE * Math.sin(k * PI / 2), 5.7, 0, 2 * PI, true));
    g.push(mesh(extrude(disc, 4).translate(0, 0, LID + .3), deep));
    const well = new T.CircleGeometry(5.7, 24), black = new T.MeshBasicMaterial({ color: '#12251c' });
    for (let k = 0; k < 4; k++) {
      const s = new T.Shape(); s.moveTo(4, 0); s.bezierCurveTo(10, -12, 20, -18.500, 28, -13.500); s.bezierCurveTo(34, -9.500, 33, -3.500, 31, 0); s.bezierCurveTo(33, 3.500, 34, 9.500, 28, 13.500); s.bezierCurveTo(20, 18.500, 10, 12, 4, 0); s.holes.push(new T.Path().absarc(HOLE, 0, 5.7, 0, 2 * PI, true));
      const leaf = mesh(extrude(s, 5, .9).translate(0, 0, LID + 4), green), w = new T.Mesh(well, black); leaf.rotation.z = k * PI / 2; w.position.set(HOLE * Math.cos(k * PI / 2), HOLE * Math.sin(k * PI / 2), LID + .5); g.push(leaf, w);
      for (const [a, b] of DOTS[k]) { const m = mesh(new T.CylinderGeometry(1.350, 1.350, 1.200, 14).rotateX(PI / 2), mat('#fff6e6', .6)), t = k * PI / 2, cx = 15.500 * Math.cos(t) - 11 * Math.sin(t) + a * 1.900, cy = 15.500 * Math.sin(t) + 11 * Math.cos(t) + b * 1.900; m.position.set(cx, cy, LID + 9.200); g.push(m); }
    }
    const cup = new T.LatheGeometry([[5.700, 84], [7.400, 85.500], [9.200, 90], [9.600, 95], [8.900, 100], [7.500, 100.200], [6.200, 95], [5.700, 88]].map(([x, z]) => new T.Vector2(x, z + UP)), 48), v = cup.attributes.position;
    for (let i = 0; i < v.count; i++) { const x = v.getX(i), h = v.getY(i), y = v.getZ(i), a = Math.atan2(y, x), petal = Math.abs(Math.cos(1.5 * a)), k = 1 + .07 * petal * (h > 88 + UP); v.setXYZ(i, x * k, h + (h > 94 + UP ? (petal - .6) * 5 : 0), y * k); }
    cup.computeVertexNormals(); const tulip = mesh(cup, mat('#ef8fa3', .5, { side: T.DoubleSide })); tulip.rotation.x = PI / 2; const hole = new T.Mesh(new T.CircleGeometry(5.8, 24), black); hole.position.z = 86 + UP; g.push(tulip, hole);
    body('clover', ...g);
    for (let d = 0; d < 4; d++) { const m = new T.Mesh(new T.TorusGeometry(6.700, .9, 8, 32), mat(caps[d].color, .5)); m.position.set(HOLE * Math.cos(d * PI / 2), HOLE * Math.sin(d * PI / 2), LID + 9.100); B.clover.add(m); }
  }
  { // 小閘門: five painted planks that slide up in front of the gauge
    const paint = ['#5f86a8', '#5a7fa1', '#658cae', '#587d9e', '#6089ab'], strap = mat('#33405f', .5, { metalness: .3 }), tops = [36, 40.500, 42, 40.500, 36];
    const planks = tops.map((h, i) => { const x = -11 + i * 12.200; return mesh(toFront(extrude(rounded(x + .25, 2.500, x + 11.950, h, 1.200), 2.800, .5), -61.800), mat(paint[i], .75)); });
    const bands = [10, 31].map(z => mesh(new T.BoxGeometry(60, 1.200, 3.200).translate(19.500, -65, z), strap)), nails = [10, 31].flatMap(z => tops.map((_, i) => mesh(new T.SphereGeometry(1, 10, 8).translate(-5 + i * 12.200, -65.700, z), strap)));
    const grip = mesh(new T.TorusGeometry(4.200, 1.100, 10, 24, PI).rotateX(PI / 2).translate(19.500, -65.200, 21), mat('#e8b04c', .35, { metalness: .4 })); body('shutter', ...planks, ...bands, ...nails, grip);
  }
  { // the tail: a bar in the gauge and a big curl outside
    const curve = new T.CatmullRomCurve3([[58, 15.400], [68, 13.500], [82, 16], [93, 28], [96, 46], [89, 63], [75, 69], [66, 61], [70, 51]].map(([x, z]) => new T.Vector3(x, -52, z))), R = u => u < .1 ? 4 + u * 25 : 6.500 + 6.500 * Math.sin(Math.min(1, (u - .1) / .72) * PI * .62) * (u > .72 ? Math.max(.25, 1 - ((u - .72) / .28) ** 1.600 * .85) : 1);
    const n = 70, m = 28, fr = curve.computeFrenetFrames(n), pos = [], col = [], idx = [], c1 = new T.Color('#a8521f'), c2 = new T.Color('#d98a45'), c3 = new T.Color('#fbe6c4');
    for (let i = 0; i <= n; i++) { const u = i / n, p = curve.getPointAt(u); for (let j = 0; j <= m; j++) { const a = j / m * 2 * PI, k = R(u) * (1 + (u > .1 ? .07 * Math.sin(7 * a + u * 9) : 0)), q = p.clone().addScaledVector(fr.normals[i], Math.cos(a) * k).addScaledVector(fr.binormals[i], Math.sin(a) * k * .92); pos.push(q.x, q.y, q.z); const c = c1.clone().lerp(c2, .5 + .5 * Math.sin(7 * a + u * 9)).lerp(c3, Math.max(0, (u - .74) / .26)); col.push(c.r, c.g, c.b); if (i < n && j < m) { const e = i * (m + 1) + j; idx.push(e, e + 1, e + m + 1, e + 1, e + m + 2, e + m + 1); } } }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.Float32BufferAttribute(pos, 3)); g.setAttribute('color', new T.Float32BufferAttribute(col, 3)); g.setIndex(idx); g.computeVertexNormals();
    const end = curve.getPointAt(1), tip = mesh(new T.SphereGeometry(R(1) * 1.02, 12, 10), mat('#fbe6c4', .9)); tip.position.copy(end);
    const bar = mesh(new T.BoxGeometry(18, 9, 9), mat('#a8521f', .8)); bar.position.set(55.500, -52, 16.200); bar.rotation.y = .124; body('tail', mesh(g, mat('#fff', .95, { vertexColors: true, side: T.DoubleSide })), tip, bar);
  }
  let scroll; { // the little door on the left and the paper inside
    const wood = mat('#c08a55', .75), door = new T.Shape(), box = (w, d, h, x, y, z) => mesh(new T.BoxGeometry(w, d, h).translate(x, y, z), wood); arch(door, 0, 1.500, 23.500, 37);
    const plate = new T.Shape(); arch(plate, 0, 4, 17.500, 31); const knob = mesh(new T.SphereGeometry(1.900, 14, 10).translate(-63.500, -50.500, 17), mat('#e8b04c', .35, { metalness: .4 }));
    const swing = g => g.rotateZ(-PI / 2).translate(0, -45.700, 0);
    scroll = new T.Group(); const paper = mesh(new T.CylinderGeometry(5, 5, 30, 24).rotateZ(PI / 2), mat('#fff3d6', .9)), band = mesh(new T.CylinderGeometry(5.300, 5.300, 4, 24).rotateZ(PI / 2), mat('#c8402f', .6)); scroll.add(paper, band); scroll.position.set(-36, -45.700, 11);
    body('drawer', mesh(swing(toFront(extrude(door, 2.400, .6), -59.500)), mat('#7a4327', .7)), mesh(swing(toFront(extrude(plate, 1.200, .4), -61.700)), mat('#a4623a', .7)), knob, box(50, 18.500, 2, -34.500, -45.700, 4), box(50, 1.800, 20, -34.500, -54.200, 14), box(50, 1.800, 20, -34.500, -37.400, 14), box(1.800, 18, 24, -10.500, -45.700, 15));
    B.drawer.add(scroll);
  }
  const capTex = [];
  for (let d = 0; d < 4; d++) { // mushroom caps
    const dark = d == 1, ink = dark ? '#3c2a0c' : '#fff6e6', im = await Promise.all([0, 1, 2, 3, 4, 5].map(k => icon(k, ink, caps[d].color)));
    const tex = capTex[d] = picture(512, 512, g => { g.fillStyle = caps[d].color; g.fillRect(0, 0, 512, 512); const q = g.createRadialGradient(256, 256, 60, 256, 256, 256); q.addColorStop(0, 'rgba(255,255,255,.12)'); q.addColorStop(1, 'rgba(0,0,0,.14)'); g.fillStyle = q; g.fillRect(0, 0, 512, 512);
      im.forEach((p, k) => { const t = rad(OUT[d] + 60 * k), up = t + (d > 1 ? PI : 0); g.save(); g.translate(256 + 163 * Math.cos(t), 256 - 163 * Math.sin(t)); g.rotate(PI / 2 - up); if (p) g.drawImage(p, -53, -53, 106, 106); g.restore(); g.fillStyle = ink; g.globalAlpha = .55; g.beginPath(); g.arc(256 + 205 * Math.cos(t + PI / 6), 256 - 205 * Math.sin(t + PI / 6), 9, 0, 7); g.fill(); g.globalAlpha = 1; }); g.fillStyle = ink; for (const [a, b] of DOTS[d]) { g.beginPath(); g.arc(256 + a * 26, 256 - b * 26, 17, 0, 7); g.fill(); } });
    const [x, y] = AXIS[d], CR = 16.800, pts = Array.from({ length: 15 }, (_, i) => { const t = i / 14 * 1.500; return new T.Vector2(CR * Math.sin(t) / Math.sin(1.500), 91.500 + UP + 9.500 * Math.cos(t)); }).reverse(), dome = new T.LatheGeometry(pts, 48), u = dome.attributes.uv, v = dome.attributes.position;
    for (let i = 0; i < v.count; i++) u.setXY(i, .5 + v.getX(i) / 36, .5 - v.getZ(i) / 36);
    const under = new T.LatheGeometry([[5.500, 90.500], [14.500, 89], [16.300, 90.300], [16.800, 92.100]].map(([x, z]) => new T.Vector2(x, z + UP)), 48), stem = new T.CylinderGeometry(5.500, 6.500, 14, 24), cream = mat('#f1e2c8', .8, { side: T.DoubleSide });
    const parts = [mesh(dome, mat('#fff', .45, { map: tex, side: T.DoubleSide })), mesh(under, cream), mesh(stem, cream)]; parts[2].geometry.translate(0, 84 + UP, 0); parts.forEach(o => { o.rotation.x = PI / 2; o.position.set(x, y, 0); }); body('cap' + (d + 1), ...parts);
  }
  // round signs at the corners: always upright, so the chosen picture can be read at any angle
  const tagArt = await Promise.all(caps.map((c, d) => Promise.all([0, 1, 2, 3, 4, 5].map(async k => { const im = await icon(k, '#1a2850', '#fffaf0'); return picture(160, 160, g => { g.beginPath(); g.arc(80, 80, 74, 0, 7); g.fillStyle = '#fffaf0'; g.fill(); g.lineWidth = 11; g.strokeStyle = c.color; g.stroke(); if (im) g.drawImage(im, 38, 18, 84, 84); g.fillStyle = '#1a2850'; for (let j = 0; j <= d; j++) { g.beginPath(); g.arc(80 + (j - d / 2) * 21, 122, 7.500, 0, 7); g.fill(); } }); }))));
  const tags = AXIS.map(([x, y], d) => { const m = new T.Sprite(new T.SpriteMaterial({ map: tagArt[d][0] })); m.scale.setScalar(18.500); m.position.set(x + Math.sign(x) * 24, y + Math.sign(y) * (y > 0 ? 25 : 22), y > 0 ? 108 : 100); m.userData.hit = { kind: 'cap', d }; safe.add(m); return m; });
  const gold = '#e79a1f', pink = '#ffd9df', glow = glowTex('255,196,84');
  for (let d = 0; d < 4; d++) body('ball' + (d + 1), mesh(new T.SphereGeometry(BR, 24, 16), mat(gold, .35)));
  const halos = GX.map(x => { const m = new T.Sprite(new T.SpriteMaterial({ map: glow, blending: T.AdditiveBlending, transparent: true, depthWrite: false, opacity: 0 })); m.position.set(x, -63, gz(x) + 3.400); m.scale.setScalar(17); m.visible = false; safe.add(m); return m; });

  /* ---------- printed meshes, when there are any ---------- */
  function unpack(p, scale) { // 16-bit points to a creased, smooth-shaded mesh
    const raw = s => Uint8Array.from(atob(s), c => c.charCodeAt(0)).buffer, P = new Int16Array(raw(p.p)), I = new Uint16Array(raw(p.i)), n = I.length / 3, F = new Float32Array(n * 3), near = Array.from({ length: P.length / 3 }, () => []);
    for (let f = 0; f < n; f++) { const [a, b, c] = [I[3 * f] * 3, I[3 * f + 1] * 3, I[3 * f + 2] * 3], u = [0, 1, 2].map(i => P[b + i] - P[a + i]), v = [0, 1, 2].map(i => P[c + i] - P[a + i]); F[3 * f] = u[1] * v[2] - u[2] * v[1]; F[3 * f + 1] = u[2] * v[0] - u[0] * v[2]; F[3 * f + 2] = u[0] * v[1] - u[1] * v[0]; for (let i = 0; i < 3; i++) near[I[3 * f + i]].push(f); }
    const pos = new Float32Array(n * 9), nor = new Float32Array(n * 9);
    for (let f = 0; f < n; f++) { const fl = Math.hypot(F[3 * f], F[3 * f + 1], F[3 * f + 2]) || 1; for (let i = 0; i < 3; i++) { const vi = I[3 * f + i]; let x = 0, y = 0, z = 0; for (const g of near[vi]) { const d = F[3 * f] * F[3 * g] + F[3 * f + 1] * F[3 * g + 1] + F[3 * f + 2] * F[3 * g + 2], gl = Math.hypot(F[3 * g], F[3 * g + 1], F[3 * g + 2]) || 1; if (d > .76 * fl * gl) { x += F[3 * g]; y += F[3 * g + 1]; z += F[3 * g + 2]; } } const l = Math.hypot(x, y, z) || 1, o = 9 * f + 3 * i; nor[o] = x / l; nor[o + 1] = y / l; nor[o + 2] = z / l; for (let j = 0; j < 3; j++) pos[o + j] = P[3 * vi + j] / scale; } }
    const g = new T.BufferGeometry(); g.setAttribute('position', new T.BufferAttribute(pos, 3)); g.setAttribute('normal', new T.BufferAttribute(nor, 3)); g.computeBoundingBox(); return g;
  }
  // One colour for each printed part. Engraved pictures, dots and digits get a second tone, as if rubbed with paint, or nobody could read them on a screen.
  const BARK = '#8d6142', tone = {
    base: (x, y, z, n) => n[1] < -.5 && y > -60.1 && y < -59.500 && z > 25.500 && z < 36 && x > 5 && x < 48 ? '#3a2214' : y > -57.600 && y < -46 && x > -8 && x < 58 && z < 40 ? '#1f1512' : Math.abs(x) < 57 && y > -57 && y < 57 && z > 3 ? '#5d3d2a'   : BARK,
    lid: (x, y, z, n) => { if (Math.hypot(x, y) > 28 && z > 88.200 && Math.max(Math.abs(x), Math.abs(y)) < 57) return '#5b3318'; return n[2] > .9 && z > 86.800 && z < 87.700 ? '#c2955c' : '#e6c594'; },
    clover: (x, y, z, n) => Math.hypot(x, y) < 13.500 && z > 97.600 ? '#ef8fa3' : n[2] > .9 && z > 95.500 && z < 96.900 && Math.hypot(x, y) > 13 ? '#dff0c0' : '#4a9f58',
    shutter: () => '#6189ab', tail: () => '#d8722c', drawer: (x, y, z, n) => n[0] < -.5 && x > -60.300 && x < -59 ? '#5b3318' : '#dba244', tray: () => '#eadcbc', dial: () => '#6d4e3a', screw: () => '#84552f',
  };
  const CAP_REST = 3;                    // the printed caps are drawn with the moon at the outer corner
  let real = false, first = 0, seat = LID + 7.200;
  async function usePrinted(d) {
    const ready = []; let since = performance.now();
    for (const [name, p] of Object.entries(d.parts || {})) { // a few parts at a time, so that taps are still answered while this runs
      if (!B[name] || name.startsWith('marble')) continue; const geo = unpack(p, d.scale), kind = name.replace(/\d$/, ''), i = +name.slice(-1) - 1, P = geo.attributes.position.array, N = geo.attributes.normal.array;
      if (kind == 'ball') { const c = geo.boundingBox.getCenter(new T.Vector3()); geo.translate(-c.x, -c.y, -c.z); ready.push([name, mesh(geo, mat(gold, .35))]); }
      else { const pick = kind == 'cap' ? (x, y, z, n) => n[2] > .9 && z > 106 && z < 107.100 && Math.hypot(x - AXIS[i][0], y - AXIS[i][1]) < 13.200 ? (i == 1 ? '#3c2a0c' : '#fff6e6') : caps[i].color : tone[kind], C = new Float32Array(P.length), seen = {};
        for (let t = 0; t < P.length; t += 9) { const u = [P[t + 3] - P[t], P[t + 4] - P[t + 1], P[t + 5] - P[t + 2]], v = [P[t + 6] - P[t], P[t + 7] - P[t + 1], P[t + 8] - P[t + 2]], n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], l = Math.hypot(...n) || 1; for (let j = 0; j < 3; j++) n[j] /= l;
          let hex = pick((P[t] + P[t + 3] + P[t + 6]) / 3, (P[t + 1] + P[t + 4] + P[t + 7]) / 3, (P[t + 2] + P[t + 5] + P[t + 8]) / 3, n); if (kind == 'base' && hex != BARK && [0, 3, 6].some(j => pick(P[t + j], P[t + j + 1], P[t + j + 2], n) == BARK)) hex = BARK; const c = seen[hex] = seen[hex] || new T.Color(hex); for (let j = 0; j < 9; j += 3) { C[t + j] = c.r; C[t + j + 1] = c.g; C[t + j + 2] = c.b; } }
        geo.setAttribute('color', new T.BufferAttribute(C, 3)); ready.push([name, mesh(geo, mat('#fff', kind == 'cap' ? .45 : .7, { vertexColors: true }))]); }
      if (performance.now() - since > 12) { await new Promise(ok => setTimeout(ok)); since = performance.now(); }
    }
    return () => { // swapping itself is instant; the page calls this when nothing is moving
      for (const [name, m] of ready) { const { inner } = B[name].userData; if (name.startsWith('ball')) m.material = inner.children[0].material; inner.clear(); inner.add(m); } // a lit ball stays lit
      B.clover.children.slice(1).forEach(o => B.clover.remove(o)); real = true; first = CAP_REST; seat = LID + 4.900; for (const n of INSIDE) B[n].visible = false; // closed in by the box, only shown when it is taken apart
      for (let i = 0; i < 4; i++) { dim(i, used.includes(i)); toy.face(i, shown[i]); if (balls[i].visible && balls[i].position.z > 80) balls[i].position.set(...spot(i)); } still();
    };
  }
  const INSIDE = ['tray', 'dial1', 'dial2', 'dial3', 'dial4'], shown = [0, 0, 0, 0];

  /* ---------- taken apart, to see what is printed ---------- */
  const AWAY = { tray: [0, 0, 78], lid: [0, 0, 128], clover: [0, 0, 152], shutter: [0, -46, 0], tail: [42, 0, 0], drawer: [-40, 0, 0] }; for (let i = 1; i < 5; i++) { AWAY['dial' + i] = [0, 0, 94]; AWAY['cap' + i] = [0, 0, 176]; AWAY['screw' + i] = [0, 0, 150]; }
  let apart = 0, hidden = null;
  const spreadOut = k => { apart = k; for (const n in AWAY) { const p = B[n].userData.home, a = AWAY[n]; B[n].userData.inner.position.set(a[0] * k - p[0], a[1] * k - p[1], a[2] * k - p[2]); } for (const n of INSIDE) B[n].visible = real && k > 0; };
  function together() { if (!hidden) return; hidden.forEach(([o, v]) => { o.visible = v; }); hidden = null; onApart(false); const from = apart; go(260, u => spreadOut(mix(from, 0, smooth(u)))); }

  /* ---------- time ---------- */
  const tweens = new Set(); let shift = 0, low = 0, hurry = false, frameAsked = false, before = 0, W = 0, H = 0;
  let slow = 0, bad = 0, fixed = false; // 0 full, 1 simpler, 2 straight to the end
  const measure = ms => { bad = ms > (slow ? 130 : 75) ? bad + 1 : 0; if (!fixed && slow < 2 && bad > 5) { slow++; bad = 0; if (slow == 1) { gl.setPixelRatio(1); gl.setSize(W, H, false); } } };
  const wake = () => { if (!frameAsked) { frameAsked = true; requestAnimationFrame(frame); } };
  function go(ms, fn) { return new Promise(ok => { if (calm || hurry || slow > 1 || ms <= 0) { fn(1); still(); return ok(); } let t0 = null; const w = now => { t0 = t0 ?? now; const u = hurry ? 1 : Math.min(1, (now - t0) / ms); fn(u); if (u == 1) { tweens.delete(w); ok(); } }; tweens.add(w); wake(); }); }
  const smooth = u => u * u * (3 - 2 * u), fall = u => u * u, mix = (a, b, u) => a + (b - a) * u, part = (u, a, b) => Math.min(1, Math.max(0, (u - a) / (b - a)));
  const POSES = { top: { yaw: -.2, pitch: .74, x: 20, y: -4, z: 52, w: 244, h: 194 }, apart: { yaw: -.55, pitch: .4, x: 14, y: -10, z: 132, w: 300, h: 318 }, front: { yaw: -.08, pitch: .43, x: 24, y: -62, z: 27, w: 126, h: 92 }, drawer: { yaw: -.86, pitch: .5, x: -36, y: -46, z: 40, w: 196, h: 158 } };
  const now = { ...POSES.top }, want = { ...POSES.top }; let yaw = 0, pitch = 0;
  const still = () => { gl.shadowMap.needsUpdate = true; wake(); }; // one frame with fresh shadows
  const pose = n => { if (n != 'apart') together(); Object.assign(want, POSES[n]); yaw = pitch = 0; if (calm) Object.assign(now, want); still(); };
  function frame(t) {
    frameAsked = false; const dt = Math.min(.1, (t - before) / 1000 || .016); if (before) measure(Math.min(400, t - before)); before = t; if (tweens.size) gl.shadowMap.needsUpdate = true; for (const w of [...tweens]) w(t);
    let moving = false; for (const k in now) { const goal = want[k] + (k == 'yaw' ? yaw : k == 'pitch' ? pitch : 0), d = goal - now[k]; if (Math.abs(d) > (k == 'yaw' || k == 'pitch' ? .0015 : .06)) { now[k] += calm || hurry || slow > 1 ? d : d * (1 - Math.exp(-dt * 8)); moving = true; } else now[k] = goal; }
    if (W) { const f = Math.tan(rad(13)), dist = Math.max(now.h * (1 + .14 * low) / 2 / f, now.w / 2 / (f * cam.aspect * (1 - 2 * shift))) + 40, cx = Math.cos(now.pitch), tx = now.x, ty = now.z + low * now.h * .1, tz = -now.y; cam.position.set(tx + dist * Math.sin(now.yaw) * cx, ty + dist * Math.sin(now.pitch), tz + dist * Math.cos(now.yaw) * cx); cam.lookAt(tx, ty, tz); gl.render(scene, cam); }
    if (moving || tweens.size) wake(); else before = 0;
  }
  new ResizeObserver(() => { const w = stage.clientWidth, h = stage.clientHeight; if (w == W && h == H || !w || !h) return; W = w; H = h; gl.setPixelRatio(slow ? 1 : Math.min(devicePixelRatio || 1, 2)); gl.setSize(w, h, false); cam.aspect = w / h; const over = parseFloat(getComputedStyle(stage).getPropertyValue('--over')) || 0; shift = over / w; cam.setViewOffset(w, h, over, 0, w, h); low = h < 380 ? 1 : 0; still(); }).observe(stage);

  /* ---------- where the balls are ---------- */
  const balls = [0, 1, 2, 3].map(d => B['ball' + (d + 1)]), dish = i => { const x = 11 + i * 10.200; return [x, -70, BR + (real ? 1.900 + (x < 26 ? (26 - x) * .1 : (x - 26) * .2) : 3)]; }, nest = d => [HOLE * Math.cos(d * PI / 2), HOLE * Math.sin(d * PI / 2), seat];
  let used = [0, 1, 2, 3], load = [true, true, true, true], turn = [0, 0, 0, 0];
  const budSpot = i => real ? [0, 0, i ? 101 : 111] : [0, 0, (i ? 89 : 97.500) + UP], isGift = d => !used.includes(d);
  const spot = d => isGift(d) ? budSpot(d - used.length) : load[d] ? nest(d) : dish(d);
  const shine = (d, on) => { balls[d].traverse(o => { if (o.isMesh) { o.material.color.set(isGift(d) ? pink : gold); o.material.emissive.set(on ? (isGift(d) ? '#e0708a' : '#ff9d10') : '#000'); o.material.emissiveIntensity = on ? .75 : 0; } }); };
  function dim(d, on) { B['cap' + (d + 1)].traverse(o => { if (o.isMesh) { o.material.userData.c = o.material.userData.c || o.material.color.clone(); o.material.color.copy(o.material.userData.c); if (!on) o.material.color.lerp(new T.Color('#33426e'), .8); } }); tags[d].visible = on; const ring = B.clover.children[d + 1]; if (ring) ring.visible = on; }
  const home = () => { halos.forEach(h => h.visible = false); for (let d = 0; d < 4; d++) { shine(d, false); balls[d].visible = true; } };
  async function hop(moves, ms) { const from = moves.map(([d]) => balls[d].position.toArray()); await go(ms, u => { const k = smooth(u); moves.forEach(([d, to], i) => { const a = from[i], far = Math.hypot(to[0] - a[0], to[1] - a[1]); balls[d].position.set(mix(a[0], to[0], k), mix(a[1], to[1], k), mix(a[2], to[2], k) + Math.sin(u * PI) * Math.min(34, far * .45)); }); }); }

  const toy = {
    pose, wake, quality(q) { slow = q; fixed = true; }, skip() { if (tweens.size) { hurry = true; wake(); } }, get still() { return !tweens.size; }, start() { hurry = false; }, usePrinted, get printed() { return real; },
    setup(dials, sym, loaded) { used = [0, 1, 2, 3].slice(0, dials); load = [0, 1, 2, 3].map(d => !!loaded[d]); for (let d = 0; d < 4; d++) { dim(d, used.includes(d)); toy.face(d, sym[d] || 0); balls[d].position.set(...spot(d)); } home(); still(); },
    face(d, k) { shown[d] = k; turn[d] = first - k; B['cap' + (d + 1)].rotation.z = B['dial' + (d + 1)].rotation.z = turn[d] * PI / 3; tags[d].material.map = tagArt[d][k]; still(); },
    turnTo(d, k, clockwise) { const c = B['cap' + (d + 1)], a = turn[d]; shown[d] = k; let s = ((first - k - a) % 6 + 6) % 6; if (clockwise ? s > 0 : s > 3) s -= 6; if (!s) return; turn[d] = a + s; tags[d].material.map = tagArt[d][k]; const from = c.rotation.z, to = turn[d] * PI / 3; return go(150 + 45 * Math.abs(s), u => { c.rotation.z = B['dial' + (d + 1)].rotation.z = mix(from, to, smooth(u)); c.position.z = 1.600 * Math.abs(Math.sin(u * PI * Math.abs(s))) * (u < 1); }); },
    setLoad(loaded) { const moves = []; used.forEach(d => { if (load[d] != !!loaded[d]) { load[d] = !!loaded[d]; moves.push([d, spot(d)]); } }); return moves.length ? hop(moves, 260) : null; },
    async collect() { // pull the tail: the row rolls out, the leaf comes down, the balls go back to where they are wanted
      const t = B.tail.position.x, z = B.shutter.position.z, row = halos.some(h => h.visible); halos.forEach(h => h.visible = false); for (let d = 0; d < 4; d++) shine(d, false);
      const to = [0, 1, 2, 3].map(d => [d, spot(d)]), from = balls.map(b => b.position.toArray());
      await go(row ? 420 : 300, u => { B.tail.position.x = mix(t, 0, u) + (row ? 12.500 * Math.sin(u * PI) : 0); B.shutter.position.z = mix(z, 0, smooth(u)); const k = smooth(part(u, .15, 1)); to.forEach(([d, p]) => { const a = from[d]; balls[d].position.set(mix(a[0], p[0], k), mix(a[1], p[1], k) - (k > 0 && k < 1 && a[1] < -40 ? 14 * Math.sin(k * PI) : 0), mix(a[2], p[2], k) + 40 * Math.sin(k * PI)); }); });
    },
    async drop(sound) {
      const start = balls.map(b => b.position.toArray()), going = [0, 1, 2, 3].filter(d => isGift(d) || load[d]);
      const at = a => { B.clover.rotation.z = a; going.forEach(d => { if (!isGift(d)) balls[d].position.set(HOLE * Math.cos(d * PI / 2 + a), HOLE * Math.sin(d * PI / 2 + a), seat); }); };
      await go(520, u => at(smooth(u) * PI / 4)); // slowly, as the rules ask sound?.('drop');
      await go(230, u => going.forEach(d => { balls[d].position.z = mix(isGift(d) ? start[d][2] : seat, 70, fall(u)); })); going.forEach(d => { balls[d].visible = false; }); sound?.('rattle');
      await go(520, u => { B.clover.rotation.z = PI / 4 * (1 - smooth(part(u, .1, .6))); const k = (1 - u) * .011; safe.rotation.set(k * Math.sin(u * 47), k * Math.sin(u * 61), 0); B.shutter.position.y = -Math.abs(Math.sin(u * 40)) * (1 - u) * .8; }); safe.rotation.set(0, 0, 0); B.shutter.position.y = 0;
    },
    async reveal(hits, sound) { // gifts and hits line up in the gauge; the others roll out to the dish. Which ball was right is not shown.
      const gifts = [0, 1, 2, 3].filter(isGift), mine = used.filter(d => load[d]), row = [...gifts, ...mine.slice(0, hits)], out = mine.slice(hits); pose('front');
      const y0 = B.shutter.position.z, lift = go(260, u => { B.shutter.position.z = mix(y0, 33, smooth(u)); }); sound?.('gate'); await lift;
      row.concat(out).forEach(d => { balls[d].visible = true; }); const rowEnd = row.length * 110 + 260, end = Math.max(rowEnd, out.length ? 560 + out.length * 60 : 0, 200), done = new Set();
      row.forEach((d, i) => balls[d].position.set(0, -52, gz(0))); out.forEach(d => balls[d].position.set(0, -52, 9)); let rung = 0;
      await go(end, u => { const t = u * end; row.forEach((d, i) => { const k = part(t, i * 110, i * 110 + 260), x = mix(-3, GX[i], fall(k)); balls[d].visible = k > 0; balls[d].position.set(x, -52, gz(x)); if (k == 1 && !done.has(d)) { done.add(d); shine(d, true); halos[i].visible = true; halos[i].material.opacity = .85; sound?.('lit', rung++); } });
        out.forEach((d, i) => { const k = part(t, i * 60, i * 60 + 560), p = dish(d), q = 1 - (1 - k) ** 2; balls[d].visible = k > 0; balls[d].position.set(mix(0, p[0], part(q, .3, 1)), mix(-52, p[1], q) - 2.500 * Math.sin(part(k, .6, 1) * PI), mix(9.500, p[2], q) + 1.500 * Math.abs(Math.sin(k * 9)) * (1 - k)); if (k == 1 && !done.has(d)) { done.add(d); sound?.('tray'); } }); }); // tail stays put
    },
    async push(sound) {
      pose('drawer'); sound?.('push'); const row = halos.map(h => h.position.x), order = [...balls].sort((a, b) => b.position.x - a.position.x), x0 = order.map(b => b.position.x);
      await go(300, u => { const k = smooth(u) * 23; B.tail.position.x = -k; const s = Math.max(0, k - 0) * 1; order.forEach((b, i) => { const x = x0[i] - Math.min(23, s); b.position.x = x; b.position.z = gz(x); }); halos.forEach((h, i) => { h.position.x = row[i] - s; }); B.drawer.position.x = -Math.max(0, k - 13.500); });
      halos.forEach((h, i) => { h.position.x = row[i]; h.visible = false; }); sound?.('click'); await go(260, () => { }); sound?.('open'); await go(620, u => { B.drawer.position.x = mix(-9.500, -46, smooth(part(u, 0, .6))); const k = smooth(part(u, .35, 1)); scroll.position.z = 11 + 32 * k; scroll.rotation.z = -.5 * k; scroll.rotation.y = .25 * k; scroll.scale.setScalar(1 + .35 * k); });
    },
    async knock(sound) { pose('front'); const t = B.tail.position.x; sound?.('push'); await go(420, u => { const k = Math.sin(Math.min(1, u * 1.200) * PI); B.tail.position.x = t - 11 * k; safe.position.x = -1.200 * k * Math.sin(u * 30); }); safe.position.x = 0; },
    async tug() { await go(260, u => { B.drawer.position.x = -1.200 * Math.abs(Math.sin(u * 3 * PI)) * (1 - u); }); },
    async shut() { const d = B.drawer.position.x, t = B.tail.position.x, z = B.shutter.position.z, s = scroll.position.z; pose('top'); if (!d && !t && !z) { home(); return; } halos.forEach(h => h.visible = false); await go(260, u => { const k = 1 - smooth(u); B.drawer.position.x = d * k; B.tail.position.x = t * k; B.shutter.position.z = z * k; scroll.position.z = 11 + (s - 11) * k; scroll.rotation.set(0, .25 * k * (s > 12), -.5 * k * (s > 12)); scroll.scale.setScalar(1); }); home(); },
    async shake(sound) { // upside down, five good shakes, and nobody knows the code
      balls.forEach(b => { b.visible = false; }); tags.forEach(t => { t.visible = false; }); sound?.('shake');
      await go(1150, u => { const flip = smooth(part(u, 0, .28)) - smooth(part(u, .72, 1)), s = part(u, .25, .75), j = s > 0 && s < 1 ? Math.sin(s * PI * 10) : 0, a = flip * PI; safe.rotation.y = a; safe.position.set(-40 * Math.sin(a) + j * 7, 0, 40 - 40 * Math.cos(a) + 34 * Math.sin(Math.min(1, flip) * PI / 2)); }); safe.rotation.set(0, 0, 0); safe.position.set(0, 0, 0);
      for (let d = 0; d < 4; d++) { tags[d].visible = used.includes(d); balls[d].position.set(...spot(d)); } home(); wake();
    },
    explode(on) { if (!real || on == !!hidden) return; if (!on) { pose('top'); return; } hidden = [...tags, ...balls, ...halos, ...(B.drawer.position.x ? [scroll] : [])].map(o => [o, o.visible]); hidden.forEach(([o]) => { o.visible = false; }); onApart(true); pose('apart'); return go(620, u => spreadOut(smooth(u))); },
  };

  /* ---------- touching it ---------- */
  { let d = null; const ray = new T.Raycaster();
    canvas.addEventListener('pointerdown', e => { d = { x: e.clientX, y: e.clientY, yaw, pitch, far: 0 }; canvas.setPointerCapture(e.pointerId); });
    canvas.addEventListener('pointermove', e => { if (!d) return; const dx = e.clientX - d.x, dy = e.clientY - d.y; d.far = Math.max(d.far, Math.hypot(dx, dy)); if (d.far < 7) return; yaw = Math.max(-1.300, Math.min(1.300, d.yaw - dx * .008)); if (e.pointerType == 'mouse') pitch = Math.max(-.45, Math.min(.5, d.pitch + dy * .006)); wake(); });
    const up = e => { if (d && d.far < 7 && e.type == 'pointerup') tap(e); d = null; }; canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('keydown', e => { const k = { ArrowLeft: [-.2, 0], ArrowRight: [.2, 0], ArrowUp: [0, .12], ArrowDown: [0, -.12] }[e.key]; if (!k) return; e.preventDefault(); yaw = Math.max(-1.300, Math.min(1.300, yaw + k[0])); pitch = Math.max(-.45, Math.min(.5, pitch + k[1])); wake(); });
    const find = e => { const b = canvas.getBoundingClientRect(); ray.setFromCamera(new T.Vector2((e.clientX - b.left) / b.width * 2 - 1, 1 - (e.clientY - b.top) / b.height * 2), cam); for (const h of ray.intersectObject(safe, true)) { if (!h.object.visible || halos.includes(h.object)) continue; let o = h.object; while (o && !o.userData.hit) o = o.parent; if (!o) return null; const i = { ...o.userData.hit }; if (i.kind == 'clover' || i.kind == 'ball') { const p = safe.worldToLocal(h.point.clone()); if (p.y < -61) return { kind: 'dish' }; if (Math.hypot(p.x, p.y) < (real ? 13.500 : 10.500) && i.kind == 'clover' || i.kind == 'ball' && isGift(i.d)) return { kind: 'bud' }; if (i.kind == 'clover') i.d = (Math.round(Math.atan2(p.y, p.x) / (PI / 2)) + 4) % 4; i.kind = 'ball'; } return i; } return null; };
    const tap = e => { if (hidden) return toy.explode(false); const i = find(e); onHit(i ? i.kind : 'none', i ? i.d : null); };
    toy.where = name => { const v = (name.startsWith('cap') ? new T.Vector3(...AXIS[name[3] - 1], 107) : name.startsWith('hole') ? new T.Vector3(...nest(name[4] - 1)) : { gate: new T.Vector3(19.500, -65, 24), tail: new T.Vector3(92, -52, 12) }[name]).clone(); world.localToWorld(v); cam.updateMatrixWorld(); v.project(cam); const b = canvas.getBoundingClientRect(); return [b.left + (v.x + 1) / 2 * b.width, b.top + (1 - v.y) / 2 * b.height]; };
  }
  return toy;
}
