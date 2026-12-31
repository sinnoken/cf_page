# cf_page

sinnoken 的個人網站，用 Cloudflare Pages 部署：推送到 `main` 後，Cloudflare 會自動建置並上線。

## 結構

- `index.html`：首頁，底片 reel 風格，作品依章節排列。
- `apps/<名稱>/index.html`：工具（SPA），每個工具一個資料夾，大多是單一檔案。`apps/segmenter/` 另有 `models/`：演出分段器原本內建在單一 HTML 裡的模型和 ONNX Runtime，拆成獨立檔案，因為 Cloudflare Pages 每個檔案上限 25 MiB。
- `src/segmenter/`：演出分段器的原始碼，打包成 `apps/segmenter/index.html`，說明見該資料夾的 README。
- `src/squirrel-safe/`、`src/treehollow-post/`：兩款 3D 列印玩具「健忘松鼠的保險箱」和「樹洞郵局」的封存，含零件原始檔、列印檔、任務卡和模擬程式。線上試玩在 `apps/` 的同名資料夾，說明見各自的 README。
- `pages/<名稱>.html`：一般頁面。
- `fonts/`：抽字後的字體（思源宋體 900、霞鶩文楷 TC、Big Shoulders），由 `tools/subset_fonts.py` 產生。
- `tools/`：抽字腳本 `subset_fonts.py`，以及 Cloudflare 的建置腳本 `build.sh`。
- `_redirects`：頁面搬進資料夾前的舊網址，在這裡轉到新位置。

## 新增作品

在 `index.html` 的 `CHAPTERS` 對應章節加一筆，`href` 依作品放在哪裡填：

- 放在本站：本站路徑，例如 `/apps/xxx/`
- 有自己的網站：網站網址
- 只有原始碼：GitHub repo 網址

標籤和按鈕上的文字，依 `link` 欄位決定：`site` 是本站、`web` 是網站、`repo` 是 GitHub。

## 抽字

Cloudflare 的組建命令設為 `bash tools/build.sh`，每次部署都會只抽出 `index.html` 用到的字，所以新增作品時不用另外處理字體。在自己電腦上手動抽字的步驟，寫在 `tools/subset_fonts.py` 開頭的說明裡。

## Cloudflare 設定

- 生產分支：`main`
- 組建命令：`bash tools/build.sh`
- 組建輸出：空白
- 建置系統：版本 3
