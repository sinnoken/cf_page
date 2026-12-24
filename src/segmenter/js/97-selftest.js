/* ---------- self-test: one click, any browser — the decision layer on a recorded show, GPU vs CPU spectrograms, the model on GPU vs CPU, decoding, storage ---------- */
async function stFixture() {
  const el = document.getElementById('selftestFx');
  if (!el) throw new Error('這個版本沒有內建自我檢查資料');
  const b = Uint8Array.from(atob(el.textContent.replace(/\s+/g, '')), c => c.charCodeAt(0)),
    s = new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'));
  return JSON.parse(await new Response(s).text());
}
function stDecide(fx, gt) {
  const keep = { dur: S.dur, env: S.env, ns: S.novScale },
    F = a => Float32Array.from(a, v => (v == null ? NaN : v)),
    P0 = PRM;
  try {
    S.dur = fx.dur;
    S.env = F(fx.env);
    S.novScale = fx.novScale;
    PRM = { ...PRM0 };
    const c = { n: fx.cur.n };
    for (const [k, v] of Object.entries(fx.cur)) if (k !== 'n') c[k] = F(v);
    const r = score(decide(c, { ...cfg(), songs: 0 }), parseGT(gt));
    return +(r.total * 100).toFixed(1);
  } finally {
    S.dur = keep.dur;
    S.env = keep.env;
    S.novScale = keep.ns;
    PRM = P0;
  }
}
async function selfTest() {
  const R = [],
    add = (name, pass, detail) => R.push({ name, pass, detail }),
    t0 = ms0();
  try {
    const fx = await stFixture();
    const q = stDecide(fx.quick, fx.gt),
      f = stDecide(fx.full, fx.gt);
    add(
      '判斷結果（內建的實際演出）',
      q >= fx.expect.quick - 0.5 && f >= fx.expect.full - 0.5,
      `快速 ${q}／預期 ${fx.expect.quick}，完整 ${f}／預期 ${fx.expect.full}`
    );
  } catch (e) {
    add('判斷結果（內建的實際演出）', false, e.message);
  }
  // a test tone: 440 Hz + 2.5 kHz with a little noise, 2 s at 32 kHz and its 16 kHz half
  const x32 = new Float32Array(64000);
  let sd = 1;
  const rnd = () => (sd = (sd * 16807) % 2147483647) / 2147483647 - 0.5;
  for (let i = 0; i < x32.length; i++)
    x32[i] =
      0.3 * Math.sin((2 * Math.PI * 440 * i) / 32000) + 0.1 * Math.sin((2 * Math.PI * 2500 * i) / 32000) + 0.02 * rnd();
  const x16 = new Float32Array(32000);
  for (let i = 0; i < x16.length; i++) x16[i] = x32[2 * i];
  const gpu = !!navigator.gpu && !!(await navigator.gpu.requestAdapter().catch(() => null)),
    gdev = FORCEFRONT ? 'wasm' : 'webgpu';
  R.push({ name: 'WebGPU', pass: true, warn: !gpu, detail: gpu ? '可用' : '不可用：會改用 CPU，結果一樣但比較慢' });
  if (gpu || FORCEFRONT) {
    try {
      const ort = await ortLib(),
        fe = await frontSess('eat32'),
        o = (await fe.run({ wave: new ort.Tensor('float32', x32, [1, x32.length]) })).spec_out,
        js = eaInline(x32);
      let m = 0;
      for (let i = 0; i < js.data.length; i++) m = Math.max(m, Math.abs(js.data[i] - o.data[i]));
      add('GPU 頻譜（EfficientAT）與 CPU 一致', m < 0.02, `最大差 ${m.toExponential(1)}`);
    } catch (e) {
      add('GPU 頻譜（EfficientAT）與 CPU 一致', false, e.message);
    }
    try {
      const ort = await ortLib(),
        fy = await frontSess('yam'),
        o = (await fy.run({ wave: new ort.Tensor('float32', x16.subarray(0, 15600), [1, 15600]) })).frames,
        pt = new Float32Array(6144);
      YM.patch(x16, 0, pt, 0);
      let m = 0;
      for (let i = 0; i < 6144; i++) m = Math.max(m, Math.abs(pt[i] - o.data[i]));
      add('GPU 頻譜（YAMNet）與 CPU 一致', m < 0.02, `最大差 ${m.toExponential(1)}`);
    } catch (e) {
      add('GPU 頻譜（YAMNet）與 CPU 一致', false, e.message);
    }
    try {
      const ort = await ortLib(),
        bytes = await eatBytes(),
        w = eaWin(eaInline(new Float32Array(320000).map((_, i) => x32[i % 64000])), 0),
        run = async d => {
          const s = await ort.InferenceSession.create(bytes, { executionProviders: [d] });
          return (await s.run({ mel: new ort.Tensor('float32', w, [1, 1, 128, 1000]) })).prob.data;
        };
      const a = await run(gdev),
        b = await run('wasm');
      let m = 0;
      for (let i = 0; i < 527; i++) m = Math.max(m, Math.abs(a[i] - b[i]));
      add('EfficientAT 在 GPU 與 CPU 結果一致', m < 0.05, `類別分數最大差 ${m.toFixed(3)}`);
    } catch (e) {
      add('EfficientAT 在 GPU 與 CPU 結果一致', false, e.message);
    }
  }
  try {
    const ok =
      typeof AudioDecoder !== 'undefined' &&
      (await AudioDecoder.isConfigSupported({ codec: 'mp4a.40.2', sampleRate: 48000, numberOfChannels: 2 })).supported;
    add('AAC 解碼（WebCodecs）', !!ok, ok ? '可用' : '不可用：這個瀏覽器不能分析 MP4／MOV，請改用新版 Chrome 或 Edge');
  } catch (e) {
    add('AAC 解碼（WebCodecs）', false, e.message);
  }
  try {
    const k = 'selftest|' + Date.now(),
      v = { a: Float32Array.from([1, 2, 3]) };
    await idb.set(k, v);
    const g = await idb.get(k);
    const ok = g && g.a && g.a[2] === 3;
    await idb.del?.(k);
    add('分析結果儲存（IndexedDB）', !!ok, ok ? '可讀寫' : '讀回的資料不一致');
  } catch (e) {
    add('分析結果儲存（IndexedDB）', false, e.message);
  }
  try {
    localStorage.setItem('seg:st', '1');
    const ok = localStorage.getItem('seg:st') === '1';
    add(
      '設定儲存（localStorage）',
      ok,
      location.protocol === 'file:'
        ? ok
          ? '可用；用 file:// 開啟時，資料跟著這個 HTML 的路徑走，請固定放同一個位置'
          : '不可用'
        : ok
          ? '可用'
          : '不可用'
    );
  } catch (e) {
    add('設定儲存（localStorage）', false, e.message);
  }
  const rep = {
    at: new Date().toLocaleString(),
    ver: VER,
    ua: navigator.userAgent,
    sec: +((ms0() - t0) / 1000).toFixed(1),
    pass: R.every(r => r.pass),
    items: R
  };
  PERF.selftest = rep;
  perfSave();
  return rep;
}
function renderSelfTest(r) {
  $('#stOut').innerHTML = r
    ? `<p class="${r.pass ? '' : 'warn'}"><b>${r.pass ? '全部通過' : '有項目沒通過'}</b>　${esc(r.at)}，${r.sec} 秒</p><div class="list"><table><tbody>${r.items.map(x => `<tr><td>${x.warn ? '⚠' : x.pass ? '✓' : '✗'}</td><td>${esc(x.name)}</td><td class="sm mute">${esc(x.detail)}</td></tr>`).join('')}</tbody></table></div>`
    : '';
}
$('#stRun').onclick = async () => {
  const b = $('#stRun');
  b.disabled = true;
  $('#stOut').innerHTML = '<p class="note">檢查中…（第一次會載入模型，約 10～30 秒）</p>';
  try {
    const r = await selfTest();
    renderSelfTest(r);
    renderPerf();
  } catch (e) {
    $('#stOut').innerHTML = `<p class="warn">${esc(e.message)}</p>`;
  } finally {
    b.disabled = false;
  }
};
renderSelfTest(PERF.selftest);
