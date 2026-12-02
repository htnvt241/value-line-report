# 價值線報告產生器（value-line-report）

輸入股票代號，自動抓公開財報，產生 Value Line（尼莫價值線）格式的 **年度報告** 與 **季度報告**：

- 價值線圖：月股價 vs.「近四季 EPS × 5 年中位數本益比」
- 年度統計表（近 10 年 + 2 年規則推估 + 3–5 年推估）
- 季度統計表（近 12 季 + 規則推估季度）、營收 / EPS / 股利季度矩陣
- 五大面向評分（獲利能力、成長能力、財務安全、價值、股利與穩定度），滿分 100，A–E 等級
- 標示「E」的欄位是**規則推估**（把近期數字往後外推），不是分析師預估

## 資料來源

| 市場 | 財報 | 股價 | 需要 Worker？ |
|---|---|---|---|
| 台股 | FinMind | FinMind | 不需要（瀏覽器直接讀） |
| 美股 | SEC EDGAR XBRL | Yahoo Finance | 需要（這兩個來源不允許瀏覽器直接讀） |

## 檔案

```
index.html, style.css      網頁
js/config.js               ★ 設定：Worker 網址、評分門檻、推估參數都在這裡
js/data-tw.js / data-us.js 抓資料、整理成統一格式
js/metrics.js              算比率
js/estimate.js             規則推估
js/scoring.js              評分
js/render.js / main.js     畫面
worker/                    Cloudflare Worker（美股用的資料轉送）
```

## 部署

1. **網站**：GitHub repo → Settings → Pages → Source 選 `Deploy from a branch`，Branch 選 `main`、資料夾 `/ (root)`。
2. **Worker**（美股才需要）：Cloudflare 後台 → Workers & Pages → Create → Worker → 名稱 `value-line-report` → 把 `worker/worker.js` 的內容貼進編輯器 → Deploy。
   - 建議到 Worker 的 Settings → Variables 新增 `SEC_UA`，值填 `value-line-report 你的email`（SEC 要求附聯絡方式）。
3. 把 Worker 網址（`https://value-line-report.xxx.workers.dev`）填進 `js/config.js` 的 `WORKER_URL`。

## 已知限制

- 金融股（銀行、保險）財報科目不同，部分欄位會是「—」。
- 外國公司在美上市（用 20-F / IFRS 申報，例如 TSM）SEC 沒有 US-GAAP 資料。
- FinMind 免費版每小時約 300 次查詢，一次報告約 7 次；不夠時可在網站「設定」填 FinMind token。
- 僅供研究參考，不構成投資建議。
