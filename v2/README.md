# CADVIS v2 (Refactored SPA)

`v2/` 是獨立重構的新版 CADVIS 前端應用，**完全不覆蓋**根目錄原本的 `index.html`、`Html/`、`Js/` 與 `wordcloud/`，直接共用根目錄既有的 `Json/` 與 `Csv/` 資料集。

## 主要改進

- **架構收斂**：將原本 999 個重複 HTML 與 1,117 個重複 JS 收斂為 1 個 SPA 入口與 5 支 ES Module JS（總計 < 60 KB）。
- **零 404 與修復原版 Bug**：
  - 自動限制不同網路的合法年份區間（Author/Paper：`1996–2022`、Keyword / Word Cloud：`2008–2022`），徹底消除原版 3,470 處壞連結。
  - 修復原版 `graph.links.forEach` 載入即報錯、`text.style` 未定義、碰撞半徑滑桿失效、切回 `Static` 產生 `NaN`、節點點擊雙重跳轉、SVG 匯出 `this` 指向錯誤等問題。
- **Canvas 高效能網路圖（D3 v7）**：
  - 改以 HTML5 Canvas 繪製力導向網路，支援 3,700+ 節點與 13,000+ 邊順暢縮放與拖曳。
  - 新增即時節點搜尋、中心性 Top-N / 邊權重篩選、鄰居高亮與右側資訊卡（含 CumInCAD 外部連結）、暫停模擬、Fit View，以及 SVG / PNG 匯出。
- **關鍵字文字雲**：
  - 移除 Observable Inspector 與無關停用詞（`SDG 1–17`），新增關鍵字頻率排行榜、大小寫合併選項、可收合停用詞編輯器與 SVG 匯出。
- **作者趨勢折線圖**：
  - 支援 Betweenness / Publication 切換、多作者同圖比較（含跨年份十字游標 Tooltip）、可搜尋排序的 64 位作者 Small Multiples 總覽，並修正 X 軸年份格式（`1996` 而非 `1,996`）。

- **Domain & Conference Analysis（多研討會領域類別與人物關聯）**：
  - 涵蓋 **CAADRIA（749 篇）、eCAADe（694 篇）、ACADIA（434 篇）、SIGraDi（404 篇）** 共 **2,281 篇** 2023–2026 論文，自動分類為 10 大 CAD 研究領域。
  - 提供 **Yearly Trends**、**Domain Share**、**Conference Compare（4 大研討會跨洲對照）**、跨研討會橋接學者、頂尖機構與代表論文（含 OpenAlex 摘要、被引用數、CumInCAD 與 DOI 連結）。
- **Citation & Bibliographic Coupling Network（OpenAlex 引用關係圖）**：
  - 在 Network Explorer 新增 **Citation** 頁籤，視覺化區分直接引用（Direct Citations）與書目耦合（Bibliographic Coupling），點擊節點即可檢視論文摘要、機構、作者與 DOI。
- **自動化多研討會資料管線（`v2/pipeline/`）**：
  - 結合 **Crossref REST API**（CumInCAD DOI 前綴 `10.52842`）與 **OpenAlex REST API**（摘要、引用、機構），零外部 pip 套件依賴，詳見 [v2/pipeline/README.md](./pipeline/README.md)。

## 本機啟動方式

請在**專案根目錄**（`CADVIS/`）啟動靜態伺服器（因 `v2/` 會讀取 `./data/` 與上層 `../Json/`、`../Csv/`）：

```bash
# （選用）更新 4 大研討會資料並執行 OpenAlex 補齊與建圖
python3 v2/pipeline/run_pipeline.py

# 啟動靜態伺服器
python3 -m http.server 8080
```

接著開啟：
- 新版：`http://localhost:8080/v2/`
- 原版：`http://localhost:8080/`
