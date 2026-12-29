/* ---------- text: MC transcription and lyric snippets with Qwen3-ASR (on demand, GPU only) ----------
   The model (~0.88 GB) is fetched once from Hugging Face or copied from a local folder into the browser's
   IndexedDB, in 64 MB pieces (OPFS is refused on file:// pages); after that it loads with no network. The results are in S.text and, for songs, in b.lyric. */
const QWLOCAL = LOCAL && new URLSearchParams(location.search).has('qwlocal'),
  QWCPU =
    (LOCAL || new URLSearchParams(location.search).has('hooks')) && new URLSearchParams(location.search).has('asrcpu'); // tests: no GPU here
let QWQ = null, // loaded model
  QWP = null, // loading promise
  QWMEM = null; // picked files kept for this session when IndexedDB refuses: name → File
const QW_CH = 64 << 20;
let QWDB = null;
function qwDB() {
  return (QWDB ||= new Promise((res, rej) => {
    const q = indexedDB.open('seg-qwen', 1);
    q.onupgradeneeded = () => q.result.createObjectStore('f');
    q.onsuccess = () => res(q.result);
    q.onerror = () => rej(q.error);
    q.onblocked = () => rej(new Error('另一個分頁正在用這個工具，請先關掉它再試'));
  }).catch(e => {
    QWDB = null;
    throw e;
  }));
}
async function qwTx(mode, f) {
  const db = await qwDB();
  return new Promise((res, rej) => {
    const tx = db.transaction('f', mode);
    let out;
    const q = f(tx.objectStore('f'));
    if (q) q.onsuccess = () => (out = q.result);
    tx.oncomplete = () => res(out);
    tx.onerror = tx.onabort = () => rej(tx.error || new Error('資料庫寫入失敗'));
  });
}
const qwMeta = n => qwTx('readonly', st => st.get(n + '#meta'));
const qwPut = (n, i, blob) => qwTx('readwrite', st => st.put(blob, n + '#' + i));
const qwDone = (n, size) => qwTx('readwrite', st => st.put({ size, n: Math.ceil(size / QW_CH) }, n + '#meta'));
// the files to have: those of the transcription and, when wanted, the one for exact subtitle times
const mdlFiles = fa => (fa ? [...QW.files, FA.file] : QW.files),
  mdlSize = L => L.reduce((s, f) => s + f[1], 0);
const qwHave = () => mdlHave(QW.files),
  faHave = () => mdlHave([FA.file]);
async function mdlHave(files) {
  if (QWLOCAL) return true;
  if (QWMEM) return files.every(([n]) => QWMEM[n]);
  try {
    for (const [n, size] of files) if ((await qwMeta(n))?.size !== size) return false;
    return true;
  } catch (_) {
    return false;
  }
}
// how much of these files is stored here, in bytes: 0 nothing, less than their size a download that was broken off
async function qwStored(files) {
  let sum = 0;
  try {
    const have = new Set(await qwTx('readonly', st => st.getAllKeys()));
    for (const [n, size] of files)
      for (let o = 0, i = 0; o < size; o += QW_CH, i++) if (have.has(n + '#' + i)) sum += Math.min(QW_CH, size - o);
  } catch (_) {} // no IndexedDB here: nothing is stored
  return sum;
}
// forget the model. What it has transcribed is kept with the shows, not here
async function qwForget() {
  QWMEM = null;
  await qwTx('readwrite', st => st.clear());
}
// read a whole file in 64 MB slices (one huge read can fail on large files)
async function readAll(f) {
  const u = new Uint8Array(f.size),
    C = 64 << 20;
  for (let o = 0; o < f.size; o += C) u.set(new Uint8Array(await f.slice(o, Math.min(f.size, o + C)).arrayBuffer()), o);
  return u;
}
// the browser refused to read a picked file: say why it usually happens and what to do
function fileErr(e, where) {
  if (
    !/SecurityError|NotReadableError|NotFoundError/.test(e?.name || '') &&
    !/unsafe|could not be read/i.test(e?.message || '')
  )
    return e;
  return new Error(
    `瀏覽器拒絕讀取${where}。常見原因：檔案在 iCloud／OneDrive 等雲端資料夾、還沒下載到本機；選取後檔案又被移動或修改；或選的資料夾裡檔案太多。` +
      `請把模型檔放到一個本機的新資料夾（例如「下載」裡），再選那個資料夾；也可以改用「從 Hugging Face 下載」。`
  );
}
async function qwGet(n) {
  if (QWLOCAL) return new Uint8Array(await (await fetch('/media/qwen/' + n)).arrayBuffer());
  try {
    if (QWMEM) return await readAll(QWMEM[n]);
    const m = await qwMeta(n),
      u = new Uint8Array(m.size);
    for (let i = 0; i < m.n; i++) {
      const bl = await qwTx('readonly', st => st.get(n + '#' + i));
      if (!bl) throw new Error(`瀏覽器裡的模型檔 ${n} 不完整，請重新載入模型`);
      u.set(new Uint8Array(await bl.arrayBuffer()), i * QW_CH);
    }
    return u;
  } catch (e) {
    throw fileErr(e, QWMEM ? '模型檔 ' + n : '瀏覽器裡存的模型檔 ' + n);
  }
}
async function gpuF16() {
  try {
    const a = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' });
    if (!a) return { ok: false, why: '這個瀏覽器沒有可用的 GPU（WebGPU）' };
    const info = a.info || {},
      name = [info.vendor, info.description || info.architecture].filter(Boolean).join(' ');
    if (!a.features.has('shader-f16')) return { ok: false, name, why: 'GPU 不支援 f16 運算（shader-f16）' };
    (await a.requestDevice()).destroy(); // see gpuGives
    return { ok: true, name };
  } catch (e) {
    return { ok: false, why: 'GPU 檢查失敗：' + e.message };
  }
}
// download into IndexedDB, file by file, in 64 MB pieces (never the whole model in memory)
async function qwDownload(files, onProg, sig) {
  const total = mdlSize(files);
  let base = 0;
  for (const [n, size, , url] of files) {
    if ((await qwMeta(n))?.size === size) {
      base += size;
      onProg(base, n, total);
      continue;
    }
    const res = await fetch(url || QW.repo + n, { signal: sig });
    if (!res.ok) throw new Error(`下載 ${n} 失敗（HTTP ${res.status}）`);
    const rd = res.body.getReader();
    let got = 0,
      i = 0,
      buf = [],
      bl = 0;
    const flush = async () => {
      await qwPut(n, i++, new Blob(buf));
      buf = [];
      bl = 0;
    };
    for (;;) {
      sig.throwIfAborted();
      const { done, value } = await rd.read();
      if (done) break;
      let v = value;
      while (v.length) {
        const take = Math.min(v.length, QW_CH - bl);
        buf.push(v.slice(0, take));
        bl += take;
        got += take;
        v = v.subarray(take);
        if (bl === QW_CH) await flush();
      }
      onProg(base + got, n, total);
    }
    if (bl) await flush();
    if (got !== size) throw new Error(`${n} 大小不對（${got} / ${size}）`);
    await qwDone(n, size);
    base += size;
  }
  try {
    await navigator.storage.persist?.();
  } catch (_) {}
}
/* the same files by a script, for a computer that cannot fetch them from this page: pasted into a terminal, so no downloaded
   script has to be allowed to run. Files that are there and right are skipped, so it can be run again */
const QWDIR = 'Qwen3-ASR-0.6B';
const qwScript = (sys, files) =>
  sys === 'win'
    ? `& {
$d = "$HOME\\Downloads\\${QWDIR}"
$u = '${QW.repo}'
New-Item -ItemType Directory -Force $d | Out-Null
$x = @()
$p = [Net.WebRequest]::GetSystemWebProxy().GetProxy([Uri]$u)
if ($p -and $p.Host -ne 'huggingface.co') { $x = '--proxy', $p.AbsoluteUri, '--proxy-anyauth', '--proxy-user', ':' }
$bad = 0
foreach ($l in @(
${files.map(([n, , h, url]) => `  '${n} ${h} ${url || QW.repo + n}'`).join(',\n')}
)) {
  $n, $h, $a = $l -split ' '
  $f = "$d\\$n"
  if ((Test-Path $f) -and (Get-FileHash $f).Hash -eq $h) { Write-Host "已經有 $n"; continue }
  Write-Host "下載 $n"
  curl.exe -L --fail --retry 3 --ssl-revoke-best-effort @x -o "$f.part" $a
  if ((Test-Path "$f.part") -and (Get-FileHash "$f.part").Hash -eq $h) { Move-Item -Force "$f.part" $f }
  else { Write-Host "$n 沒有下載成功"; $bad++ }
}
if ($bad) { Write-Host "有 $bad 個檔案失敗，請再貼一次" } else { Write-Host "完成：$d" }
}
`
    : `(
d="$HOME/Downloads/${QWDIR}"
mkdir -p "$d"
bad=''
while read -r n h a; do
  f="$d/$n"
  if echo "$h  $f" | shasum -a 256 -c >/dev/null 2>&1; then echo "已經有 $n"; continue; fi
  echo "下載 $n"
  curl -L --fail --retry 3 --progress-bar -o "$f.part" "$a" </dev/null
  if echo "$h  $f.part" | shasum -a 256 -c >/dev/null 2>&1; then mv -f "$f.part" "$f"
  else echo "$n 沒有下載成功"; bad="$bad $n"; fi
done <<'LIST'
${files.map(([n, , h, url]) => `${n} ${h} ${url || QW.repo + n}`).join('\n')}
LIST
if [ -n "$bad" ]; then echo "沒有成功：$bad。請再貼一次"; else echo "完成：$d"; fi
)
`;
// picked files: check names and sizes, then copy into IndexedDB (or keep the File objects for this session)
// The transcription files must all be there, or be stored already; the one for subtitle times is taken when it is there
async function qwFromFolder(list, onProg, sig, add) {
  const by = {};
  for (const f of list)
    for (const [n, size, , , there] of mdlFiles(true))
      if (f.name === n || (f.name === there && f.size === size)) by[n] = f;
  const bad = async ([n, size]) => by[n]?.size !== size && (QWMEM || (await qwMeta(n).catch(() => 0))?.size !== size),
    miss = [];
  for (const f of QW.files) if (await bad(f)) miss.push(f[0]);
  const fa = by[FA.file[0]];
  if (add && !fa) throw new Error(`這個資料夾沒有字幕對時模型（${FA.file[0]}）。可以用下面的腳本下載。`);
  if (fa && fa.size !== FA.file[1]) miss.push(FA.file[0]);
  if (miss.length)
    throw new Error('缺少或大小不對：' + miss.join('、') + '。請選含有這 ' + QW.files.length + ' 個模型檔的資料夾。');
  const files = mdlFiles(!!fa),
    total = mdlSize(files);
  try {
    await qwDB();
  } catch (e) {
    console.warn('IndexedDB unavailable, keeping the picked files for this session', e);
    QWMEM = by;
    return;
  }
  let base = 0;
  for (const [n, size] of files) {
    if ((await qwMeta(n))?.size !== size)
      try {
        for (let o = 0, i = 0; o < size; o += QW_CH, i++) {
          sig.throwIfAborted();
          // read it here: a stored slice of a File would still point at the picked file
          await qwPut(n, i, new Blob([await by[n].slice(o, Math.min(size, o + QW_CH)).arrayBuffer()]));
          onProg(base + Math.min(size, o + QW_CH), n, total);
        }
        await qwDone(n, size);
      } catch (e) {
        throw fileErr(e, '模型檔 ' + n);
      }
    base += size;
    onProg(base, n, total);
  }
  try {
    await navigator.storage.persist?.();
  } catch (_) {}
}
