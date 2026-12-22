# 演出分段器：原始碼

這個資料夾是演出分段器的原始碼根目錄。網站上的 `apps/segmenter/index.html` 由這裡打包產生，不要直接改它。

## 打包

需要 Node，不用安裝任何套件：

- `node src/segmenter/build.mjs`：更新網站版 `apps/segmenter/index.html`
- `node src/segmenter/build.mjs --single`：另外產生離線單檔 `dist/演出分段器.html`（約 35 MB，不放進 git）
- `node src/segmenter/build.mjs --check`：只檢查網站版是不是最新的

## 測試

`node --test src/segmenter/test/*.test.mjs`：幾秒鐘跑完，不用安裝套件，也不需要瀏覽器。

- `decision.test.mjs`：分段判斷。第一場對照公開歌單算分數（快速 89.8、完整 100），第二場比對 2026-12-16a 的分段結果。曲線是事先存好的，不會重跑模型
- `text.test.mjs`：轉錄文字、字幕排版、繁體轉換、匯出

刻意調整判斷規則而讓第二場的段落改變時，先確認新結果比較好，再更新 `test/fixtures/show2.json.gz` 裡的 `blocks`。

改程式後要把 `js/45-perf.js` 的 `VER` 一起更新，重新打包，再連同原始碼一起提交。

## 檔案

- `index.html`：頁面骨架，`@@…@@` 是打包時填入的位置
- `style.css`：樣式
- `js/`：程式，依 `js/ORDER` 的順序接成一個模組，彼此共用名稱空間
  - 讀檔與特徵：`20-audio`、`30-features`
  - 模型：`47-yamnet`、`48-efficientat`、`49-qwen`
  - 規則判斷：`60-params`、`65-segment`
  - 分析流程：`50-analysis`、`55-probing`
  - 文字與字幕：`52-text`、`53-subs`
  - 介面、存檔、匯出：`70` 到 `97`
- `vendor/`：第三方程式庫與小型資料（ONNX Runtime、mp4box、OpenCC、BudouX、GPU 前處理圖、自我檢查用的場次資料）。授權寫在 `index.html` 的註解裡
- 大型模型在 `apps/segmenter/models/`，網站版直接載入，單檔版打包時嵌入

## 來源

2026-12-22 從 2026-12-16a 的單一 HTML 拆回。更早的 git 歷史、原本的自動測試（部分已重寫）、Node 命令列版和 `docs/` 沒有保留；程式註解裡提到的 `docs/…`、`tools/build_front.py` 目前不存在。
