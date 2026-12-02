# 價值線報告產生器（value-line-report）

輸入股票代號，自動抓公開財報，產生 Value Line（尼莫價值線）格式的 **年度報告** 與 **季度報告**：

- 價值線圖：月股價 vs.「近四季 EPS × 5 年中位數本益比」
- 年度統計表（近 10 年 + 2 年規則推估 + 3–5 年推估）
- 季度統計表（近 12 季 + 規則推估季度）、營收 / EPS / 股利季度矩陣
- 五大面向評分（獲利能力、成長能力、財務安全、價值、股利與穩定度），滿分 100，A–E 等級
- **治理警訊**（圖的上方，亮橘色）：官方公告近 12 個月＋新聞標題近 90 天，關鍵字命中就列出，不評分
- 標示「E」的欄位是**規則推估**（把近期數字往後外推），不是分析師預估

## 資料來源

| 市場 | 財報 | 股價 | 需要 Worker？ |
|---|---|---|---|
| 台股 | FinMind | FinMind | 不需要（瀏覽器直接讀） |
| 美股 | SEC EDGAR XBRL | Yahoo Finance | 需要（這兩個來源不允許瀏覽器直接讀） |
| 治理警訊 | 台股：公開資訊觀測站重大訊息；美股：SEC 8-K／NT 表格；新聞：Google News RSS（失敗改用 Bing News） | — | 需要 |

## 檔案

```
index.html, style.css      網頁
js/config.js               ★ 設定：Worker 網址、評分門檻、推估參數都在這裡
js/data-tw.js / data-us.js 抓資料、整理成統一格式
js/metrics.js              算比率
js/estimate.js             規則推估
js/scoring.js              評分
js/governance.js           治理警訊（關鍵字規則都在檔案上方，要調整改這裡）
js/render.js / main.js     畫面
worker/                    Cloudflare Worker（美股用的資料轉送）
```

## 部署

1. **網站**：GitHub repo → Settings → Pages → Source 選 `Deploy from a branch`，Branch 選 `main`、資料夾 `/ (root)`。
2. **Worker**（美股才需要）：Cloudflare 後台 → Workers & Pages → Create → Worker → 名稱 `value-line-report` → 把 `worker/worker.js` 的內容貼進編輯器 → Deploy。
   - 建議到 Worker 的 Settings → Variables 新增 `SEC_UA`，值填 `value-line-report 你的email`（SEC 要求附聯絡方式）。
3. 把 Worker 網址（`https://value-line-report.xxx.workers.dev`）填進 `js/config.js` 的 `WORKER_URL`。

## 治理警訊規則摘要

- 依「子項目」（高層異動、重編財報、財報延遲遞交、會計師意見、內控缺失、更換會計師、調查／訴訟、交易／上市狀態、財務危機、經營權爭奪）分類，同子項目 30 天內的公告與新聞合併成一行。
- ‼ 粗體＝重大，一般橘字＝一般；例行公事（退休、任期屆滿、會計師事務所內部輪調、只有新任、薪酬公告、律師事務所集體訴訟招攬稿）不顯示。
- 新聞只比對標題，且標題必須含公司名稱或代號；可能誤判，請點連結自行判斷。
- 完整規格見 Claude 專案文件「治理警訊規格」。

## 已知限制

- 金融股（銀行、保險）財報科目不同，部分欄位會是「—」。
- 外國公司在美上市（用 20-F / IFRS 申報，例如 TSM）SEC 沒有 US-GAAP 資料。
- FinMind 免費版每小時約 300 次查詢，一次報告約 7 次；不夠時可在網站「設定」填 FinMind token。
- 治理警訊的新聞來源是非正式的 RSS，可能被來源限制或改格式；取得失敗時網站會標示「資料取得失敗」，不會顯示成「沒事」。
- 僅供研究參考，不構成投資建議。
