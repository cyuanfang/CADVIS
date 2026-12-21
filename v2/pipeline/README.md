# CADVIS v2 Multi-Conference Automated Data Pipeline (`v2/pipeline/`)

零外部套件依賴（僅使用 Python 3 標準函式庫）的多研討會學術資料管線，涵蓋 **CAADRIA、eCAADe、ACADIA、SIGraDi**（2023–2026，共 2,281+ 篇論文）。

## 雙官方 API 整合架構

1. **Crossref REST API（主資料來源，DOI 前綴 `10.52842`）**：
   - 不觸碰 `papers.cumincad.org` 的人機驗證頁，直接取得 4 大研討會論文的標準化標題、作者、年份、DOI 與精準 CumInCAD 論文連結。
2. **OpenAlex REST API（摘要與引用補齊，`enrich_openalex.py`）**：
   - 自動重建完整 **Abstract**（從 `abstract_inverted_index` 還原）、抓取 **`referenced_works`**（建立 Direct Citation ＋ Bibliographic Coupling 網路）、**全球被引用次數（`cited_by_count`）**、**作者所屬機構（`institutions`）**與主題關鍵字。
   - **自動雙模式**：設定環境變數 `OPENALEX_API_KEY`（或 `--api-key`）時啟用 50 篇批次高速查詢；未設定金鑰時自動使用免費單篇查詢端點並支援 SQLite 斷點續傳快取。

## 執行指令

```bash
# 完整執行：抓 4 大研討會 + OpenAlex 補齊摘要/引用 + 產出全部圖表與領域分析
python3 v2/pipeline/run_pipeline.py

# 只針對單一研討會更新
python3 v2/pipeline/run_pipeline.py --conferences caadria --from-year 2023 --to-year 2026

# 離線重算分類與網路圖（不重打 API）
python3 v2/pipeline/run_pipeline.py --skip-fetch --skip-enrich
```

## 產出結構（全部獨立於 `v2/data/`）

- `v2/data/cumincad.sqlite`：多研討會結構化主資料庫（含 OpenAlex 摘要與引用快取）。
- `v2/data/papers_2023_2026.jsonl`：完整 JSONL 匯出檔。
- `v2/data/manifest.json`：前端自動偵測的多研討會索引檔。
- `v2/data/conferences_comparison.json`：4 大研討會 10 領域佔比對照與跨研討會橋接學者清單。
- `v2/data/conferences/{all,caadria,ecaade,acadia,sigradi}/`：
  - `domains_summary.json`
  - `Json/Author/`、`Json/Work/`、`Json/Keyword/`、`Json/Citation/`
  - `Csv/Keyword/`
