// The page around the toy: nights, buttons, log, hints, help. The rules live in logic.js, the 3D safe in toy.js.
const PARTS = fetch('parts.json').then(r => r.ok ? r.json() : null).catch(() => null); // the printed shapes; asked for first, waited for never
(async () => {
  const $ = id => document.getElementById(id), { SYMBOLS, CAPS, RULES, MISSIONS } = Safe, KEY = 'forgetful-squirrel-2';
  const calm = matchMedia('(prefers-reduced-motion:reduce)').matches, inkOn = d => d == 1 ? '#2b1c00' : '#fff';
  const icon = (k, cut) => `<svg viewBox="0 0 24 24" aria-hidden="true">${ICONS(cut)[k]}</svg>`;
  const STAR = 'M12 2.600l2.900 6.100 6.700.9-4.900 4.600 1.200 6.600-5.900-3.200-5.900 3.200 1.200-6.600L2.400 9.600l6.700-.9z', DOOR = 'M5 21.500V11a7 7 0 0 1 14 0v10.500z';
  const LAST = '抽屜裡沒有新的任務了，只有一顆橡實。栗栗說：「這顆我記得，是要給你的。」';

  /* ---------- what is being played ---------- */
  let night = 1, free = 0, game, sym, load, cross, phase, said = null, busy = false, mode = 'turn', settling = null, must = null, step = 0, loud = true, listed = -1;
  let book = { reach: 1, best: {}, taught: false };       // nights that may be opened, best {cost, stars} of nights opened, help seen
  const mission = () => free ? { dials: free, rule: 'plain', unit: '次', pass: null, star: null, title: `${free} 個轉盤` } : MISSIONS[night - 1];
  const read = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify({ book, night, free, loud, game: phase == 'open' || phase == 'gave' ? null : game, sym, load, cross })); } catch { } };
  const markOf = n => { const b = book.best[n]; return { opened: !!b, pass: !!b && b.cost <= MISSIONS[n - 1].pass, stars: b ? b.stars : 0 }; };
  const say = (t, k = '', lead = '') => { const b = document.createElement('b'); b.textContent = lead; $('say').replaceChildren(...(lead ? [b] : []), t); $('say').className = k; };
  const list1 = (D, sep = '、') => [...Array(D).keys()].map(d => d + 1).join(sep) + ' 號', extraText = () => `${Safe.fine(game)} ${game.unit}`;

  /* ---------- sound ---------- */
  let audio = null;
  function wakeAudio() { if (!audio && loud) try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch { } audio?.resume?.().catch?.(() => { }); }
  function tock(v = 1, f = 1500, at = 0) { if (!audio || !loud) return; const n = audio.sampleRate * .05 | 0, b = audio.createBuffer(1, n, audio.sampleRate), d = b.getChannelData(0); for (let i = 0; i < n; i++) d[i] = (Math.random() * 2 - 1) * Math.exp(-i / n * 9); const s = audio.createBufferSource(), q = audio.createBiquadFilter(), g = audio.createGain(); q.type = 'bandpass'; q.frequency.value = f * (.85 + Math.random() * .3); q.Q.value = 5; g.gain.value = .5 * v; s.buffer = b; s.connect(q).connect(g).connect(audio.destination); s.start(audio.currentTime + at); }
  function bell(f, at = 0, v = .12) { if (!audio || !loud) return; const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime + at; o.type = 'triangle'; o.frequency.value = f; g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(.001, t + .7); o.connect(g).connect(audio.destination); o.start(t); o.stop(t + .75); }
  const sound = (what, i = 0) => ({ click: () => tock(.55, 1900), ball: () => tock(.35, 2600), drop: () => tock(.7, 700), rattle: () => { for (let k = 0; k < 9; k++) tock(.5 - k * .045, 1000 + 180 * (k % 4), k * .055); }, gate: () => tock(.4, 500), lit: () => bell(523 * 1.260 ** i), tray: () => tock(.4, 1100), push: () => tock(.7, 420), open: () => { tock(.9, 600); [523, 659, 784, 1046].forEach((f, k) => bell(f, .08 + k * .09, .09)); }, shake: () => { for (let k = 0; k < 14; k++) tock(.55, 800 + 160 * (k % 5), .25 + k * .06); }, no: () => tock(.5, 300) }[what] || (() => { }))();

  /* ---------- the toy ---------- */
  const toy = await makeToy({ canvas: $('view'), stage: $('view').parentElement, calm, caps: CAPS, onHit: touch, onApart: on => $('apart').setAttribute('aria-pressed', on) }); let still = false;
  function touch(kind, d) {
    wakeAudio(); if (busy) return toy.skip();
    if (kind == 'cap') return used(d) ? turn(d, (sym[d] + 1) % 6) : say(`${free ? '這一局' : '今晚'}用不到 ${d + 1} 號轉盤。`);
    if (kind == 'ball') return used(d) ? bead(d) : 0;
    if (kind == 'bud') return phase == 'set' || phase == 'seen' ? drop() : locked();
    if (kind == 'gate') return phase == 'down' ? reveal() : phase == 'set' ? say('先轉四葉草讓珠子掉下去，再掀小閘門。') : 0;
    if (kind == 'tail') return phase == 'down' ? say('有把握的話，按下面的「直接推尾巴」。沒把握就先掀小閘門。') : playing() ? push() : 0;
    if (kind == 'drawer' && playing()) { toy.start(); toy.tug(); sound('no'); say('抽屜鎖著。量表排滿四顆，尾巴才推得到它。'); }
  }
  const used = d => d < game.dials, playing = () => phase != 'open' && phase != 'gave';
  const locked = () => { if (phase == 'down') say('珠子已經掉下去了，先掀小閘門。', 'bad'); else if (phase == 'ready') say('四顆都亮了，推尾巴就能打開。', 'good'); return true; };
  function tidy() { if (phase != 'seen') return; phase = 'set'; toy.start(); toy.pose('top'); settling = toy.collect(); }   // the first touch after a look puts the balls back

  /* ---------- turning and loading ---------- */
  const free2move = () => busy ? (toy.skip(), false) : phase == 'set' || phase == 'seen' ? (toy.start(), true) : (locked(), false);
  function turn(d, k) { if (!free2move()) return; tidy(); if (sym[d] != k) { sym[d] = k; toy.turnTo(d, k, game.rule == 'click' && !!Safe.last(game)); sound('click'); } say(`${d + 1} 號轉到${SYMBOLS[k]}了。`); if (step == 1) teach(2); draw(); save(); }
  function bead(d) { if (!free2move()) return; if (Safe.FULL.includes(game.rule)) return say(`今晚每次都要放滿 ${game.dials} 顆。`); load[d] = !load[d]; const was = phase; tidy(); if (was == 'set') toy.setLoad(load); else settling = Promise.resolve(settling).then(() => toy.setLoad(load)); sound('ball'); say(load[d] ? `${d + 1} 號放了珠子，這次會測它。` : `${d + 1} 號沒有珠子，這次不測它。`); if (step == 2) teach(3); draw(); save(); }
  function again(i) { if (!free2move()) return; const t = Safe.current(game)[i]; tidy(); t.sym.forEach((k, d) => { sym[d] = k; toy.turnTo(d, k, game.rule == 'click'); load[d] = t.load[d]; }); settling = Promise.resolve(settling).then(() => toy.setLoad(load)); sound('click'); say(`轉回第 ${i + 1} 次的圖案和珠子了。`); draw(); save(); }
  function strike(d, k) { cross[d][k] = !cross[d][k]; sound('ball'); draw(); save(); }

  /* ---------- one try ---------- */
  async function drop() {
    if (busy) return toy.skip(); const D = game.dials, no = Safe.refuse(game, sym.slice(0, D), load.slice(0, D)); if (no) { sound('no'); return say(no.text, 'bad'); }
    busy = true; tidy(); toy.skip(); await settling; toy.start(); toy.pose('top'); Safe.drop(game, sym.slice(0, D), load.slice(0, D)); phase = 'down'; said = null; if (step == 3) teach(0); say('四葉草慢慢轉到底，珠子掉進去了。'); draw();
    await toy.drop(sound); busy = false; say(Safe.asks(game) ? '先說你猜對了幾個，再掀小閘門。' : (game.rule == 'predict' ? '三次免費都用完了，不用再說。' : '') + '掀開小閘門，看看對了幾個。'); if (!book.taught && !step) teach(4); draw();
  }
  async function reveal() {
    if (busy) return toy.skip(); const t = Safe.reveal(game, said); if (t.code) { sound('no'); return say(t.text, 'bad'); }
    if (step == 4) teach(-1); busy = true; toy.start(); say('小閘門掀開了……'); phase = 'look'; draw(); await toy.reveal(t.hits, sound); busy = false; phase = Safe.solved(game) ? 'ready' : 'seen';
    const gifts = 4 - game.dials; let s = ''; // the player's own right dials come first; what lies in the gauge is only the explanation
    if (phase == 'ready') s = '四顆都亮了，推尾巴吧！'; else if (gifts) s = `量表亮 ${t.hits + gifts} 顆，其中 ${gifts} 顆是花苞的。`; else if (t.balls < game.dials) s = t.hits == t.balls ? `放的 ${t.balls} 顆全對。` : `放了 ${t.balls} 顆。`;
    if (game.rule == 'predict' && phase != 'ready' && t.said !== null) s += t.free ? '說中了，這次不算。' : '沒說中，算一次。'; if (game.rule == 'scout' && t.cost == 2) s += '開鎖沒成功，算兩次。'; said = null; say(s, phase == 'ready' ? 'good' : '', `你對了 ${t.hits} 個。`); draw(); save(); show();
  }
  function show() { // on a phone, bring the newest line of the log above the buttons
    const row = $('log').firstElementChild, act = $('act'); if (!row || getComputedStyle(act).position != 'fixed') return;
    const need = row.getBoundingClientRect().bottom + 6 - act.getBoundingClientRect().top, room = $('mode').getBoundingClientRect().top - $('stage').getBoundingClientRect().bottom; if (need > 0) scrollBy({ top: Math.min(need, Math.max(0, room)), behavior: calm ? 'auto' : 'smooth' });
  }
  async function dare() { // push the tail with 小閘門 still down
    if (busy) return toy.skip(); const r = Safe.dare(game); if (r.code) { sound('no'); return say(r.text, 'bad'); }
    if (step == 4) teach(-1); busy = true; toy.start(); if (r.dared) return opened(r, true);
    draw(); await toy.knock(sound); busy = false; say(`推不動，不是全對，多算 ${extraText()}。${Safe.asks(game) ? '說說看對幾個，再' : ''}掀小閘門看看。`, 'bad'); draw(); save();
  }
  async function push() {
    if (busy) return toy.skip(); const r = Safe.push(game); if (r.code) { toy.start(); toy.knock(sound); return say(r.text, 'bad'); }
    busy = true; toy.start(); return opened(r, false);
  }
  async function opened(r, unseen) {
    phase = 'opening'; draw(); say('抽屜頂出一小截了，拉開來看看。', 'good'); await toy.push(sound); busy = false; const cost = `${game.cost} ${game.unit}`;
    if (!r.open) { phase = 'set'; cross = blank(); must = second; save(); return paper(null, '第一道鎖打開了', `${unseen ? '沒看就推開，多一顆星。' : ''}用了 ${cost}。裡面還有一道鎖。把保險箱倒過來再搖一搖，密碼就換了，紀錄也重新開始。`, [['搖一搖，開第二道', go2]]); }
    phase = 'open'; say('抽屜打開了。', 'good');
    if (free) { draw(); save(); return paper(null, '打開了', `${free} 個轉盤，用了 ${cost}。${unseen ? '沒看就推開，真有把握！' : ''}`, [['選夜晚', menu], ['再搖一局', () => begin()]]); }
    const n = night, b = book.best[n]; book.best[n] = { cost: Math.min(b?.cost ?? 1e9, game.cost), stars: Math.max(b?.stars ?? 0, r.stars) }; book.reach = Math.max(book.reach, Math.min(24, n + 1)); draw(); save();
    paper(n < 24 ? MISSIONS[n].story : LAST, `第 ${n} 夜打開了，用了 ${cost}`, r, n < 24 ? [['再玩一次', () => begin()], ['下一夜', () => { night = n + 1; begin(); }]] : [['再玩一次', () => begin()], ['選夜晚', menu]]);
  }
  async function second() { busy = true; toy.start(); await toy.shut(); await toy.shake(sound); busy = false; listed = -1; say('第二道鎖，密碼換過了。', ''); build(); draw(); save(); }
  function reckon() { // the hint: how many codes are left, never which
    if (busy) return toy.skip(); if (phase == 'down') return say('先掀小閘門，再來看提示。'); if (phase == 'ready') return locked(); const n = Safe.possible(game).length, me = sym.slice(0, game.dials);
    let s = n == 1 ? '只剩 1 種密碼說得通。' : `還有 ${n.toLocaleString('en-US')} 種密碼說得通。`; const off = game.rule != 'memory' && !Safe.fits(game, me); if (off) s += '你現在轉的這組跟紀錄不合，打不開。'; say(s, off ? 'bad' : '');
  }
  async function quit() {
    $('sure').close(); const code = Safe.giveUp(game); phase = 'gave'; if (!free) book.reach = Math.max(book.reach, Math.min(24, night + 1)); toy.start(); if (Safe.last(game)) toy.collect(); toy.pose('top'); code.forEach((k, d) => { sym[d] = k; toy.turnTo(d, k); });
    say('密碼是 ' + code.map((k, d) => `${d + 1} 號${SYMBOLS[k]}`).join('、') + '。'); draw(); save();
  }

  /* ---------- a new game ---------- */
  const blank = () => [0, 1, 2, 3].map(() => Array(6).fill(false));
  async function begin(old) {
    if (busy) return; const m = mission(); toy.start(); mode = 'turn'; said = null; listed = -1; settling = null;
    if (old) ({ game, sym, load, cross } = old); else { game = Safe.create(m); sym = [0, 0, 0, 0]; const n = Safe.SCOUT[m.rule] || 4; load = [0, 1, 2, 3].map(d => d < n); cross = blank(); }
    game.pending = null; phase = 'set'; build(); draw(); if (still) { busy = true; say('倒過來搖一搖，再放正。'); await toy.shut(); toy.setup(m.dials, sym, load); await toy.shake(sound); busy = false; } else { toy.setup(m.dials, sym, load); toy.pose('top'); }
    still = true; if (Safe.solved(game)) { toy.skip(); phase = 'ready'; await toy.reveal(game.dials); toy.start(); say('四顆都亮了，推尾巴就能打開。', 'good'); } else say(old && game.tries.length ? '接著上次的地方玩。' : '密碼換好了，連栗栗也不知道是什麼。'); draw(); save();
  }

  /* ---------- drawing the panel ---------- */
  const DOTS = [[[0, 0]], [[-1, 1], [1, -1]], [[-1.150, .8], [1.150, .8], [0, -1.200]], [[-1, -1], [1, -1], [-1, 1], [1, 1]]];
  const dial = d => `<svg viewBox="0 0 28 28" aria-hidden="true"><circle cx="14" cy="14" r="12.800" fill="${CAPS[d].color}" stroke="#17254d" stroke-width="1.400"/>${DOTS[d].map(([x, y]) => `<circle cx="${14 + x * 4.300}" cy="${14 + y * 4.300}" r="2.500" fill="${inkOn(d)}"/>`).join('')}</svg>`;
  function build() { // made once a game, so keyboard focus is never lost
    const D = game.dials, rows = [...Array(D).keys()]; $('grid').innerHTML = '<span></span>' + SYMBOLS.map(s => `<span>${s}</span>`).join('') + '<span>珠子</span>' + rows.map(d => `<button type="button" class="cap" data-cap="${d}" aria-label="${d + 1} 號轉盤，${CAPS[d].name}色，在${CAPS[d].at}，轉一格">${dial(d)}<small>${d + 1} ${CAPS[d].name}</small></button>` +
      SYMBOLS.map((s, k) => `<button type="button" class="cell${k ? '' : ' first'}${d == D - 1 ? ' end' : ''}" data-cell="${d},${k}" style="--c:${CAPS[d].color};--k:${inkOn(d)}">${icon(k, 'var(--cut)')}<small></small></button>`).join('') + `<button type="button" class="bead" data-bead="${d}"><i></i></button>`).join('');
    $('mode').hidden = game.rule == 'memory'; $('heads').style.setProperty('--n', D); $('heads').innerHTML = '<b></b>' + rows.map(d => `<span>${d + 1} ${CAPS[d].name}</span>`).join('') + '<span></span>'; $('log').style.setProperty('--n', D);
  }
  function draw() {
    const m = mission(), D = game.dials, unit = game.unit;
    $('title').textContent = free ? `隨便玩，${m.title}` : `第 ${night} 夜　${m.title}`; $('rule').innerHTML = free ? '想玩幾次都可以，沒有過關線。' : m.rule == 'plain' ? RULES.plain.text : `<b>${RULES[m.rule].name}</b>　${RULES[m.rule].text}`;
    $('story').hidden = !!free || !!game.tries.length; $('story').textContent = free ? '' : m.story;
    const p = $('pips'), many = m.pass > 20, art = (d, on, x) => `<svg viewBox="0 0 24 24" class="${on ? 'on' : ''}"${x === undefined ? '' : ` style="left:${x}%"`}><path d="${d}"/></svg>`; p.className = many ? 'bar' : m.pass > 13 ? 'many' : '';
    p.innerHTML = free ? '' : many ? `<i style="width:${Math.min(100, 100 * game.cost / m.pass)}%"></i>${art(STAR, game.cost >= m.star, 100 * m.star / m.pass)}${art(DOOR, game.cost >= m.pass, 100)}` : Array.from({ length: m.pass }, (_, i) => { const n = i + 1, on = n <= game.cost; return n == m.star ? art(STAR, on) : n == m.pass ? art(DOOR, on) : `<i class="${on ? 'on' : ''}"></i>`; }).join('');
    const late = m.pass && game.cost > m.pass; $('tally').className = late ? 'over' : ''; $('tally').innerHTML = `<b>用了 ${game.cost} ${unit}</b>` + (free ? '' : late ? playing() ? '　超過過關線了，還是可以打開' : `　超過過關線 ${m.pass}` : `　星星線 ${m.star}　過關線 ${m.pass}`) + (game.locks > 1 ? `　第 ${game.lock} 道鎖` : '');
    document.querySelectorAll('[data-mode]').forEach(b => b.setAttribute('aria-pressed', b.dataset.mode == mode)); $('wipe').hidden = !cross.some(r => r.some(Boolean)) || mode != 'cross';
    const was = playing() && Safe.last(game), note = !was ? '' : m.rule == 'click' ? 'far' : Safe.LIMIT[m.rule] || m.rule == 'all' ? 'was' : ''; $('grid').classList.toggle('noted', !!note);
    document.querySelectorAll('[data-cell]').forEach(b => { const [d, k] = b.dataset.cell.split(',').map(Number), on = sym[d] == k, no = cross[d][k], far = note == 'far' ? (k - was.sym[d] + 6) % 6 : 0, prev = !!note && was.sym[d] == k; b.setAttribute('aria-checked', on); b.setAttribute('role', 'radio'); b.classList.toggle('no', no); b.style.setProperty('--cut', on ? CAPS[d].color : no ? '#dce4f2' : '#fff'); b.lastElementChild.textContent = prev ? '上次' : far || '';
      b.setAttribute('aria-label', `${d + 1} 號，${SYMBOLS[k]}${prev ? '，上次的圖案' : far ? `，要轉 ${far} 格` : ''}${no ? '，劃掉了' : ''}`); b.tabIndex = on ? 0 : -1; });
    const must4 = Safe.FULL.includes(m.rule); document.querySelectorAll('[data-bead]').forEach(b => { const d = +b.dataset.bead; b.setAttribute('aria-pressed', !!load[d]); b.setAttribute('aria-disabled', must4); b.setAttribute('aria-label', `${d + 1} 號的珠子，${must4 ? '今晚一定要放' : load[d] ? '放了' : '沒放'}`); });
    aside(m, D); const down = phase == 'down' && !busy, ask = down && Safe.asks(game), bold = down && Safe.count(game.pending.load) == D && !game.pending.extra; $('guess').hidden = !ask;
    if (ask) { const n = Safe.count(game.pending.load); $('guess').innerHTML = '<span>我猜對</span>' + Array.from({ length: n + 1 }, (_, i) => `<button type="button" data-said="${i}" aria-pressed="${said === i}">${i}</button>`).join('') + '<span>個</span>'; }
    const end = !playing(); $('act').querySelector('.go').classList.toggle('two', end || bold); $('quit').hidden = end || bold; $('hint').hidden = bold; $('hint').textContent = end ? '再玩一次' : '提示'; $('dare').hidden = !bold; $('dare').innerHTML = `直接推尾巴<small><span>開了多一顆星，</span><span>沒開多算 ${extraText()}</span></small>`; $('main').textContent = end ? free ? '選夜晚' : night < 24 ? '下一夜' : '選夜晚' : { down: '掀小閘門', look: '掀小閘門', ready: '推尾巴', opening: '推尾巴' }[phase] || '轉四葉草';
    list();
  }
  function aside(m, D) { // what this night's rule means for the setting on the table right now
    const t = [], me = sym.slice(0, D), first = !Safe.last(game); let bad = false;
    if (phase == 'set' || phase == 'seen') { const n = Safe.count(load.slice(0, D)), k = Safe.LIMIT[m.rule], s = Safe.SCOUT[m.rule];
      if (k && !first) { const c = Safe.changed(game, me); bad = c > k; t.push(`跟上一次比，改了 ${c} 個轉盤，最多 ${k} 個。`); } if (m.rule == 'all' && !first) { const q = Safe.same(game, me); t.push(q.length == D ? '每個轉盤都要換一個圖案。' : q.length ? `${Safe.names(q)}還沒換圖案。` : '每個轉盤都換過了。'); }
      if (m.rule == 'click') t.push(first ? `第一次擺好圖案不算格數，只算 ${Safe.TURN} 點。` : `這次會用 ${Safe.clicks(game, me) + Safe.TURN} 點：轉 ${Safe.clicks(game, me)} 格，再加 ${Safe.TURN}。格子裡的數字是要轉幾格。`); if (m.rule == 'predict') t.push(Safe.asks(game) ? `說中了不算，還有 ${Safe.FREE - game.free} 次機會。` : '三次免費都用完了。');
      if (s) { bad = n != s && n != D; t.push(`現在放 ${n} 顆。平常 ${s} 顆，開鎖 ${D} 顆。`); } if (m.rule == 'save') t.push(`這次會用 ${n + 1} 點：${n} 顆珠子，再加 1。`); }
    if (D < 4 && !(t.length && game.tries.length)) t.push(`${free ? '這一局' : '今晚'}用 ${list1(D)}轉盤。另外 ${4 - D} 顆珠子先投進花苞，一定會亮，不算你猜對的。`); $('aside').textContent = t.join(''); $('aside').className = bad ? 'bad' : '';
  }
  function list() {
    const hide = game.rule == 'memory' && playing(), t = hide ? [] : Safe.current(game), done = phase == 'look' ? t.length - 1 : t.length, key = `${game.lock}:${done}:${hide}`; $('heads').hidden = !done; $('blank').hidden = !!done;
    $('blank').textContent = hide ? (game.tries.length ? `試過 ${game.tries.length} 次了。今晚不寫紀錄，打開以後才看得到。` : '今晚不寫紀錄，請記在腦袋裡。') : game.locks > 1 && game.lock == 2 ? '第二道鎖還沒有紀錄。' : '每試一次，這裡就多一行紀錄。點一下紀錄，可以轉回那一組。';
    if (key == listed) return; listed = key; $('log').innerHTML = t.slice(0, done).map((x, i) => { const note = [x.said === null ? '' : x.free ? `說 ${x.said}，免費` : x.hits == game.dials ? '' : `說 ${x.said}，沒中`, game.rule == 'scout' && x.cost == 2 ? '算兩次' : '', ['save', 'click'].includes(game.rule) ? `${x.cost} ${game.unit}` : '', x.extra ? `推尾巴 +${x.extra}` : '', x.dared ? '沒看就開' : ''].filter(Boolean).join('，');
      return `<li><button type="button" data-try="${i}" aria-label="第 ${i + 1} 次，${x.sym.map((k, d) => `${d + 1} 號${SYMBOLS[k]}` + (x.load[d] ? '' : '沒放珠子')).join('，')}，對了 ${x.hits} 個${note ? '，' + note : ''}。點一下轉回這一組"><em>${i + 1}</em>${x.sym.map((k, d) => `<span class="chip${x.load[d] ? '' : ' out'}" style="--c:${CAPS[d].color};--k:${inkOn(d)}">${icon(k, x.load[d] ? CAPS[d].color : '#e8eef8')}</span>`).join('')}<span class="sum">${Array.from({ length: x.balls }, (_, j) => `<i class="${j < x.hits ? 'on' : ''}"></i>`).join('')}<b>${x.hits}</b>${note ? `<small>${note}</small>` : ''}</span></button></li>`; }).reverse().join('');
  }

  /* ---------- windows, paper ---------- */
  function menu() {
    const all = MISSIONS.map(m => markOf(m.n)), passed = all.filter(k => k.pass).length, stars = all.reduce((a, k) => a + k.stars, 0);
    $('nights').innerHTML = `<h2 id="nh">二十四個夜晚</h2><p>${all.some(k => k.opened) ? `過關 ${passed} 夜，星星 ${stars} 顆。` : '打開一夜的保險箱，那扇窗就會亮，下一夜的紙條也在裡面。'}</p><div class="windows">${MISSIONS.map(m => { const k = all[m.n - 1], can = m.n <= book.reach, word = k.pass ? '★'.repeat(k.stars) || '過關' : k.opened ? '開過' + '★'.repeat(k.stars) : ''; return `<button type="button" data-night="${m.n}" class="${k.opened ? 'lit' : can ? 'open' : ''}${!free && m.n == night ? ' here' : ''}" ${can ? '' : 'disabled'} aria-label="第 ${m.n} 夜${can ? '，' + m.title : '，還沒打開'}${k.pass ? '，過關' : k.opened ? '，開過，沒過關' : ''}${k.stars ? `，${k.stars} 顆星` : ''}">${m.n}<small>${word}</small></button>`; }).join('')}</div>
      <h3>隨便玩</h3><div class="free">${[2, 3, 4].map(d => `<button type="button" data-free="${d}">${d} 個轉盤<small>${(6 ** d).toLocaleString('en-US')} 種密碼</small></button>`).join('')}</div><button type="button" class="shutit" data-close>關上</button>`; $('nights').showModal(); $('nights').scrollTop = 0; $('nights').querySelector('.here')?.focus();
  }
  let choices = []; const go2 = () => { const f = must; must = null; f?.(); };
  function paper(story, title, more, buttons) {
    choices = buttons; const badge = (ok, art, yes, no) => `<span class="${ok ? 'got' : 'miss'}"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="${art}"/></svg>${ok ? yes : no}</span>`;
    $('paper').innerHTML = (story ? `<div class="scroll"><p tabindex="0">${story}</p></div>` : '') + `<h2>${title}</h2>` + (typeof more == 'string' ? `<p style="margin-top:8px">${more}</p>` : `<div class="won">${badge(more.pass, DOOR, '過關', '超過過關線')}${badge(more.star, STAR, '星星線內，一顆星', `星星線 ${game.star}`)}${more.dared ? badge(true, STAR, `沒看就推開，${more.dared == 2 ? '兩' : '一'}顆星`) : ''}</div>`) + `<div class="row">${buttons.map(([t], i) => `<button type="button" data-choice="${i}" ${i == buttons.length - 1 ? 'class="warm" autofocus' : ''}>${t}</button>`).join('')}</div>`; $('paper').showModal(); const s = $('paper').querySelector('.scroll p'); if (s) s.scrollLeft = 0;
  }
  $('paper').addEventListener('close', go2); // between two locks there is only one way on, however the paper is closed

  /* ---------- help, four short steps shown where they happen ---------- */
  const STEPS = [null, ['#grid', '點一個圖案，那個轉盤就會轉過去。猜猜看密碼是什麼。', 1], ['[data-bead="0"]', '有珠子的轉盤才會測。點一下可以拿掉，再點一下放回來。', 1], ['#main', '按這裡，四葉草慢慢轉到底，珠子會一起掉下去。', 0], ['#main', '掀起小閘門，量表上的是對的，托盤裡的是錯的。它不會說是哪幾個，要靠你推理。', 0]];
  function teach(n) { document.querySelectorAll('.look').forEach(e => e.classList.remove('look')); step = Math.max(0, n); if (n < 0) { book.taught = true; save(); } $('tip').hidden = !step; if (!step) return; const [q, text, ok] = STEPS[step], el = document.querySelector(q); $('tip').firstElementChild.textContent = text; $('tipok').hidden = !ok; el.classList.add('look'); if (!el.closest('.act')) el.scrollIntoView({ block: 'nearest' }); point(); }
  function point() { if (!step) return; const r = document.querySelector(STEPS[step][0]).getBoundingClientRect(), t = $('tip'), w = t.offsetWidth, h = t.offsetHeight, up = step == 1 ? innerHeight - r.bottom < h + 20 : r.top > h + 20, x = Math.max(12, Math.min(innerWidth - w - 12, r.left + r.width / 2 - w / 2)); t.className = up ? 'over' : 'under'; t.style.left = x + 'px'; t.style.top = (up ? r.top - h - 16 : r.bottom + 16) + 'px'; t.style.setProperty('--x', Math.max(20, Math.min(w - 20, r.left + r.width / 2 - x)) + 'px'); }
  addEventListener('scroll', point, { capture: true, passive: true }); addEventListener('resize', point);

  /* ---------- input ---------- */
  const primary = () => { if (busy) return toy.skip(); if (!playing()) { if (free || night == 24) return menu(); night++; return begin(); } return phase == 'down' ? reveal() : phase == 'ready' ? push() : drop(); };
  document.addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return; wakeAudio(); const d = b.dataset;
    if (d.cell) { const [i, k] = d.cell.split(',').map(Number); if (playing()) mode == 'cross' ? strike(i, k) : turn(i, k); }
    else if (d.cap) { if (playing()) turn(+d.cap, (sym[d.cap] + 1) % 6); } else if (d.bead) { if (playing()) bead(+d.bead); } else if (d.try) { if (playing()) again(+d.try); }
    else if (d.said) { said = +d.said; document.querySelectorAll('[data-said]').forEach(x => x.setAttribute('aria-pressed', x == b)); say(`你猜對 ${said} 個。掀小閘門吧。`); }
    else if (d.mode) { mode = d.mode; say(mode == 'cross' ? '點圖案就會劃掉，再點一次恢復。轉盤不會動。' : '點圖案，轉盤就會轉過去。'); draw(); }
    else if (d.night) { $('nights').close(); free = 0; night = +d.night; begin(); } else if (d.free) { $('nights').close(); free = +d.free; begin(); }
    else if (d.choice) { $('paper').close(); choices[+d.choice][1](); } else if ('close' in d) b.closest('dialog').close();
    else ({ main: primary, dare, hint: () => playing() ? reckon() : begin(), quit: () => busy ? toy.skip() : $('sure').showModal(), really: quit, pick: () => busy ? toy.skip() : menu(), wipe: () => { cross = blank(); draw(); save(); }, help: () => { if (!busy) $('how').showModal(); }, tour: () => { $('how').close(); if (!playing()) return say('先開新的一局，再帶你玩。'); if (phase == 'seen') { tidy(); draw(); } teach(phase == 'down' ? 4 : phase == 'ready' ? 0 : 1); }, apart: () => { if (busy) return toy.skip(); toy.start(); toy.explode($('apart').getAttribute('aria-pressed') != 'true'); }, sound: () => { loud = !loud; $('sound').setAttribute('aria-pressed', loud); save(); }, tipok: () => teach(step + 1), tipskip: () => teach(-1) })[b.id]?.();
  });
  $('grid').addEventListener('keydown', e => { // arrows walk over the pictures
    const c = document.activeElement.dataset?.cell, m = { ArrowLeft: [0, -1], ArrowRight: [0, 1], ArrowUp: [-1, 0], ArrowDown: [1, 0] }[e.key]; if (!c || !m) return; e.preventDefault(); const [i, k] = c.split(',').map(Number); document.querySelector(`[data-cell="${(i + m[0] + game.dials) % game.dials},${(k + m[1] + 6) % 6}"]`).focus(); });

  /* ---------- start ---------- */
  const old = read(); if (old.book) book = { ...book, ...old.book }; if (old.loud === false) { loud = false; $('sound').setAttribute('aria-pressed', false); }
  if (old.night >= 1 && old.night <= 24) night = old.night; if ([2, 3, 4].includes(old.free)) free = old.free;
  const g = old.game, good = g && ['dials', 'rule', 'unit', 'pass', 'star'].every(k => g[k] == mission()[k]) && !g.open && Array.isArray(g.secret) && g.secret.length == g.dials; await begin(good ? old : null);
  if (!book.taught && !game.tries.length) teach(1);
  window.ready = true; window.safe = { toy, busy: () => busy, still: () => toy.still, phase: () => phase };
  // The page can be played from here on. The printed parts take the place of the stand-ins when they come, but never while something is moving.
  const nap = ms => new Promise(ok => setTimeout(ok, ms)), lift = () => { $('view').classList.remove('hush'); $('wait').hidden = true; }; setTimeout(lift, 1500);
  const d = await PARTS; if (d?.parts) try { const swap = await toy.usePrinted(d); while (busy || !toy.still) await nap(60); swap(); $('apart').hidden = false; } catch (e) { console.error(e); }
  lift(); window.settled = true;
})().catch(e => { console.error(e); document.getElementById('say').textContent = '保險箱沒有搬進來，請重新整理頁面。'; });
