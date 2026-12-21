// ===== 網站設定（要改的東西都集中在這裡） =====
export const CONFIG = {
  // Cloudflare Worker 網址：部署好之後把網址貼在這裡（美股需要；台股不需要）
  // 例如 'https://value-line-report.你的帳號.workers.dev'
  WORKER_URL: 'https://value-line-report.lobogaw.workers.dev',

  FINMIND_URL: 'https://api.finmindtrade.com/api/v4/data',

  YEARS: 10,       // 年度報告顯示幾年
  HISTORY_YEARS: 16, // 實際抓幾年資料：比顯示多 6 年，最早那幾年的「近 5 年」指標才算得出來
  QUARTERS: 12,    // 季度報告顯示幾季
};

// ===== 評分體系 =====
// 五大面向各 20 分，滿分 100。
// 每個指標用「差」與「好」兩個門檻線性給分：到「好」得滿分、到「差」得 0 分，中間按比例。
// （「好」可以比「差」小，例如負債比越低越好。）
// weight = 指標在該面向內的權重。資料缺的指標會自動略過、其餘指標補上權重。
export const SCORING = {
  dimensions: [
    {
      key: 'profit', name: '獲利能力',
      metrics: [
        { key: 'roeTTM', name: 'ROE（近四季）', bad: 0, good: 0.20, weight: 2, fmt: 'pct' },
        { key: 'opMarginTTM', name: '營業利益率（近四季）', bad: 0, good: 0.20, weight: 1, fmt: 'pct' },
        { key: 'roeStable', name: '近5年 ROE > 10% 的年數', bad: 0, good: 5, weight: 1, fmt: 'int' },
      ],
    },
    {
      key: 'growth', name: '成長能力',
      metrics: [
        { key: 'revCagr3', name: '營收 3 年年複合成長率', bad: -0.05, good: 0.20, weight: 1, fmt: 'pct' },
        { key: 'epsCagr3', name: 'EPS 3 年年複合成長率', bad: -0.05, good: 0.20, weight: 1, fmt: 'pct' },
        { key: 'revYoYTTM', name: '近四季營收年增率', bad: -0.10, good: 0.20, weight: 1, fmt: 'pct' },
      ],
    },
    {
      key: 'safety', name: '財務安全',
      metrics: [
        { key: 'debtRatio', name: '負債比', bad: 0.70, good: 0.30, weight: 1, fmt: 'pct' },
        { key: 'currentRatio', name: '流動比率', bad: 1.0, good: 2.0, weight: 1, fmt: 'x' },
        { key: 'fcfPosYears', name: '近5年自由現金流為正的年數', bad: 0, good: 5, weight: 1, fmt: 'int' },
      ],
    },
    {
      key: 'value', name: '價值（估值）',
      metrics: [
        { key: 'peVsHist', name: '目前本益比 ÷ 5 年中位數本益比', bad: 1.4, good: 0.7, weight: 2, fmt: 'x' },
        { key: 'peg', name: 'PEG（本益比 ÷ EPS 成長率%）', bad: 3.0, good: 1.0, weight: 1, fmt: 'x' },
      ],
    },
    {
      key: 'dividend', name: '股利與穩定度',
      metrics: [
        { key: 'divYears', name: '近5年有配息的年數', bad: 0, good: 5, weight: 1, fmt: 'int' },
        { key: 'epsDownYears', name: '近5年 EPS 衰退的年數', bad: 3, good: 0, weight: 1, fmt: 'int' },
        { key: 'yieldTTM', name: '現金殖利率（近一年）', bad: 0, good: 0.05, weight: 1, fmt: 'pct' },
      ],
    },
  ],
  // 金融業（銀行、保險、證券、金控）專用：營收、本益比、營業利益對金融業意義不大，改看 ROE/ROA、淨值、股價淨值比
  financialDimensions: [
    {
      key: 'profit', name: '獲利能力',
      metrics: [
        { key: 'roeTTM', name: 'ROE（近四季）', bad: 0.05, good: 0.13, weight: 2, fmt: 'pct' },
        { key: 'roaTTM', name: 'ROA 資產報酬率（近四季）', bad: 0.003, good: 0.01, weight: 1, fmt: 'pct2' },
        { key: 'roe8Years', name: '近5年 ROE > 8% 的年數', bad: 0, good: 5, weight: 1, fmt: 'int' },
      ],
    },
    {
      key: 'growth', name: '成長能力',
      metrics: [
        { key: 'bvpsCagr5', name: '每股淨值 5 年年複合成長率', bad: 0, good: 0.08, weight: 1, fmt: 'pct' },
        { key: 'epsCagr3', name: 'EPS 3 年年複合成長率', bad: -0.05, good: 0.15, weight: 1, fmt: 'pct' },
      ],
    },
    {
      key: 'safety', name: '財務安全',
      metrics: [
        { key: 'equityRatio', name: '股東權益 ÷ 總資產', bad: 0.05, good: 0.10, weight: 1, fmt: 'pct' },
        { key: 'lossYears5', name: '近5年虧損的年數', bad: 2, good: 0, weight: 1, fmt: 'int' },
      ],
    },
    {
      key: 'value', name: '價值（估值）',
      metrics: [
        { key: 'pbVsHist', name: '目前股價淨值比 ÷ 5 年中位數', bad: 1.4, good: 0.7, weight: 2, fmt: 'x' },
        { key: 'peVsHist', name: '目前本益比 ÷ 5 年中位數本益比', bad: 1.4, good: 0.7, weight: 1, fmt: 'x' },
      ],
    },
    {
      key: 'dividend', name: '股利與穩定度',
      metrics: [
        { key: 'divYears', name: '近5年有配息的年數', bad: 0, good: 5, weight: 1, fmt: 'int' },
        { key: 'yieldTTM', name: '現金殖利率（近一年）', bad: 0.02, good: 0.06, weight: 1, fmt: 'pct' },
        { key: 'epsDownYears', name: '近5年 EPS 衰退的年數', bad: 4, good: 0, weight: 1, fmt: 'int' },
      ],
    },
  ],
  // 總分 → 等級（2026-12 用台股 50 支＋美股 106 支、約 1,200 個年度樣本校準）
  // A＝前 5%、B＝接下來 15%（合計前 20%）、C＝中間 50%、D＝20%、E＝後 10%
  grades: [
    { min: 80, grade: 'A', label: '優' },
    { min: 71, grade: 'B', label: '良' },
    { min: 50, grade: 'C', label: '普通' },
    { min: 36, grade: 'D', label: '偏弱' },
    { min: 0, grade: 'E', label: '弱' },
  ],
};

// ===== 規則推估參數 =====
export const ESTIMATE = {
  revGrowthMin: -0.15,   // 年營收成長率推估的下限
  revGrowthMax: 0.30,    // 上限
  qGrowthMin: -0.20,     // 季營收年增率推估的下限
  qGrowthMax: 0.40,
  year2Decay: 0.8,       // 第二年成長率 = 第一年 × 0.8
  epsGrowthMin: -0.10,   // 3–5 年 EPS 成長率推估的範圍
  epsGrowthMax: 0.25,
};

// ===== 規則推估準確度提醒（年度／季度報告的「E＝規則推估」說明框） =====
// 用「資料檢查」分頁的回頭驗證結果，平均差超過允差才加一行橘字，允差內不顯示。
// 季度看最近 8 季的「下一季」推估；年度看最近 5 年的「年初推估」。樣本太少（季度 < 4 次、年度 < 3 次）不提醒。
// 允差＝2026-12-21 校準（tools/batch/est-calib.mjs、data/est-calib.json：台股市值前 80、美股 77 檔大型股）
// 各市場的 85 百分位，也就是只有誤差最大的約 15% 會提醒。參考：中位數 季營收 5%、季 EPS 23%、年初營收 13%、年初 EPS 32%。
export const EST_HINT = {
  enabled: true,
  TW: { quarter: { rev: 0.10, eps: 1.00 }, annual: { rev: 0.30, eps: 1.00 } },
  US: { quarter: { rev: 0.09, eps: 0.65 }, annual: { rev: 0.18, eps: 0.65 } },
  minN: { quarter: 4, annual: 3 },
};
