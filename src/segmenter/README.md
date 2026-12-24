# 演出分段器：原始碼

這個資料夾是演出分段器的原始碼根目錄。網站上的 `apps/segmenter/index.html` 由這裡打包產生，不要直接改它。

## 打包

需要 Node，不用安裝任何套件：

- `node src/segmenter/build.mjs`：更新網站版 `apps/segmenter/index.html`
- `node src/segmenter/build.mjs --single`：另外產生離線單檔 `dist/演出分段器.html`（約 35 MB，不放進 git）
- `node src/segmenter/build.mjs --check`：只檢查網站版是不是最新的

## 測試

`node --test src/segmenter/test/*.test.mjs`：幾秒鐘跑完，不用安裝套件，也不需要瀏覽器。

- `boundaries.test.mjs`：分層規則（下面「分層」）和段落的編輯、復原
- `decision.test.mjs`：分段判斷。第一場對照公開歌單算分數（快速 89.8、完整 100），第二場比對 2026-12-16a 的分段結果。曲線是事先存好的，不會重跑模型
- `transcript.test.mjs`：轉錄文字在切開、合併、復原、重新分析之後不丟、不重複；舊版存檔的轉換
- `jobs.test.mjs`：轉錄和讀檔中途取消、換檔、模型出錯（模型用替身）；專案檔的檢查
- `text.test.mjs`：轉錄文字、字幕排版、繁體轉換、匯出

刻意調整判斷規則而讓第二場的段落改變時，先確認新結果比較好，再更新 `test/fixtures/show2.json.gz` 裡的 `blocks`。

`test/edits.mjs` 在 Chrome 裡模擬使用者的手：打字、輸入法、觸控、接連開檔、取消。介面或開檔流程有改就跑一次（需要 Chrome、ffmpeg、puppeteer-core，用法寫在檔案開頭）。

大改之前，用 `test/trace.mjs` 在 Chrome 裡錄下舊版和新版的整個操作過程（分析、編輯、復原、調參、匯出、重新載入），再比對兩份 JSON。用法寫在檔案開頭。

改程式後要把 `js/45-perf.js` 的 `VER` 一起更新，重新打包，再連同原始碼一起提交。

## 檔案

- `index.html`：頁面骨架，`@@…@@` 是打包時填入的位置
- `style.css`：樣式
- `js/`：程式，依 `js/ORDER` 的順序接成一個模組，彼此共用名稱空間，見下面「分層」
- `vendor/`：第三方程式庫與小型資料（ONNX Runtime、mp4box、OpenCC、BudouX、GPU 前處理圖、自我檢查用的場次資料）。授權全文在 `LICENSES.txt`，打包時放進頁面的「控制台 › 設定 › 第三方授權」。新增第三方內容時要一起更新
- 大型模型在 `apps/segmenter/models/`，網站版直接載入，單檔版打包時嵌入

## 分層

| 層 | 檔案 | 可以碰什麼 |
|---|---|---|
| 段落資料 | `15-doc` | **唯一**能改 `S.blocks`、轉錄文字 `S.text`、分段點、復原紀錄的地方 |
| 讀檔、特徵、模型 | `20`、`30`、`45`～`49`、`51` | 不碰頁面 |
| 轉錄、字幕、文字輸出 | `52`、`53`、`54` | 不碰頁面 |
| 分析流程、規則、計分 | `55`、`56`、`60`、`65`、`67` | 不碰頁面 |
| 介面、存檔、匯出 | `70` 以後 | 透過 `15-doc` 改段落 |

- 改段落：使用者的編輯用 `docEdit(() => op…(), 訊息)`，會自動記一步復原、存檔、重畫。歌詞這類不算編輯的用 `docPatch(id, …)`。
- 轉錄文字跟著時間走，不屬於段落：`docText` 寫入一段範圍，`docLine` 改一句，`textOf(段落)` 取中點落在段落裡的句子。復原、切開、合併都不碰它。存檔時照舊格式放回各段落，舊版也讀得懂。
- 會花時間的工作（分析、轉錄、下載）各有自己的 `AbortController`，訊號一路傳下去；完成時用 `S.docNo` 確認還是同一場。
- `70` 以前的程式要跟使用者溝通或讀設定，一律透過 `10-helpers` 的 `UI` 物件（進度、訊息、存檔、`UI.cfg()`）。做原生版或 Resolve 外掛時換掉這個物件即可。
- 段落、曲線、句子的欄位寫在 `00-head` 開頭。

## 來源

2026-12-22 從 2026-12-16a 的單一 HTML 拆回。更早的 git 歷史、原本的自動測試（部分已重寫）、Node 命令列版和 `docs/` 沒有保留；程式註解裡提到的 `docs/…`、`tools/build_front.py` 目前不存在。
