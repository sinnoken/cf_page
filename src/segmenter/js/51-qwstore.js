/* ---------- text: MC transcription and lyric snippets with Qwen3-ASR (on demand, GPU only) ----------
   The model (0.88 or 1.95 GB) is fetched once from Hugging Face or copied from a local folder into the browser's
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
// the files to have: those of the transcription in one size and, when wanted, the one for exact subtitle times
const mdlFiles = (size, fa) => (fa ? [...QW[size].files, FA.file] : QW[size].files),
  mdlSize = L => L.reduce((s, f) => s + f[1], 0);
// the size to use: the one chosen or installed last, else the one that is there; null: none is
let MDLP = null; // for when the browser keeps nothing
const mdlPick = size => {
  if (size) MDLP = size;
  try {
    if (size) localStorage.setItem('seg:asrSize', size);
    else MDLP = localStorage.getItem('seg:asrSize') || MDLP;
  } catch (_) {}
  return QW[MDLP] ? MDLP : '0.6';
};
async function mdlUse() {
  const p = mdlPick();
  for (const s of [p, ...Object.keys(QW).filter(x => x !== p)]) if (await mdlHave(QW[s].files)) return s;
  return null;
}
const qwHave = async () => !!(await mdlUse()),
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
// forget these files. What was transcribed with them is kept with the shows, not here
async function qwForget(files) {
  if (QWMEM) for (const [n] of files) delete QWMEM[n];
  await qwTx('readwrite', st => {
    for (const [n] of files) st.delete(IDBKeyRange.bound(n + '#', n + '#\uffff'));
  });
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
    const res = await fetch(url, { signal: sig });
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
const qwScript = (sys, files, dir) =>
  sys === 'win'
    ? `& {
$d = "$HOME\\Downloads\\${dir}"
$u = 'https://huggingface.co/'
New-Item -ItemType Directory -Force $d | Out-Null
$x = @()
$p = [Net.WebRequest]::GetSystemWebProxy().GetProxy([Uri]$u)
if ($p -and $p.Host -ne 'huggingface.co') { $x = '--proxy', $p.AbsoluteUri, '--proxy-anyauth', '--proxy-user', ':' }
$bad = 0
foreach ($l in @(
${files.map(([n, , h, url, own]) => `  '${url === FA.file[3] ? n : own} ${h} ${url}'`).join(',\n')}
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
d="$HOME/Downloads/${dir}"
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
${files.map(([n, , h, url, own]) => `${url === FA.file[3] ? n : own} ${h} ${url}`).join('\n')}
LIST
if [ -n "$bad" ]; then echo "沒有成功：$bad。請再貼一次"; else echo "完成：$d"; fi
)
`;
/* picked files: which of the models are there, by names and sizes, one folder at a time (two sizes may lie side by side, and some of
   their files are equally long). → { size, fa, files }: the size asked for or else the other one, null when neither is complete */
function mdlFind(list, want) {
  const dirs = {};
  let fa = null;
  for (const f of list) {
    const d = (f.webkitRelativePath || '').replace(/[^/]*$/, '');
    (dirs[d] ||= []).push(f);
    if (f.size === FA.file[1] && (f.name === FA.file[0] || f.name === FA.file[4])) fa = f;
  }
  for (const size of [want, ...Object.keys(QW).filter(x => x !== want)])
    for (const L of Object.values(dirs)) {
      const by = {};
      for (const [n, bytes, , , own] of QW[size].files) by[n] = L.find(f => f.name === own && f.size === bytes);
      if (Object.values(by).every(Boolean)) return { size, fa: !!fa, by: fa ? { ...by, [FA.file[0]]: fa } : by };
    }
  return { size: null, fa: !!fa, by: fa ? { [FA.file[0]]: fa } : {} };
}
// copy what is there into IndexedDB (or keep the File objects for this session) → { size, fa }: what is new here
async function qwFromFolder(list, onProg, sig, want) {
  const { size: got, fa, by } = mdlFind(list, want);
  if (!got) {
    const own = QW[want].files,
      half = own.filter(([, bytes, , , n]) => list.some(f => f.name === n && f.size === bytes)).length;
    if (half > 3 || !fa || !(await qwHave()))
      throw new Error(
        half > 3
          ? `${want}B 的檔案缺少或大小不對：${own
              .filter(([, bytes, , , n]) => !list.some(f => f.name === n && f.size === bytes))
              .map(f => f[4])
              .join('、')}`
          : `這個資料夾沒有完整的轉錄模型。要有下面列的 8 個檔案，大小也要對；可以用腳本下載。`
      );
  }
  const files = [...(got ? QW[got].files : []), ...(fa ? [FA.file] : [])],
    total = mdlSize(files);
  const now = {
    size: got && !(await mdlHave(QW[got].files)) ? got : null,
    fa: fa && !(await faHave())
  };
  if (!now.size && !now.fa) throw new Error('這個資料夾裡的模型都已經裝過了，沒有新的。');
  try {
    await qwDB();
  } catch (e) {
    console.warn('IndexedDB unavailable, keeping the picked files for this session', e);
    QWMEM = { ...QWMEM, ...by };
    return now;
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
  return now;
}
