// 盈再表比對用的「標準答案」：原始盈再表網站（stocks.ddns.net）的截圖數字
// cheap＝淑價、pricey＝貴價、exp＝預期常利（百萬，原站顯示的數字；JPM 等有特別股的公司含特別股股利）
// date＝原站截圖日期；asOf＝原站財報截至；note＝已知差距原因
// 原站用哪種方法沒有直接顯示：貴價 ÷ 淑價 ≈ 1.15⁸ ＝ 3.06 是本益比法，明顯較小是 IRR 法（compare.js 會自動判斷）
// 新增股票：照格式加一行即可
export const GOLDEN = [
  // ===== 美股（2026-12-03 截圖）=====
  { t: 'ADP', cheap: 108, pricey: 331, exp: 4351, date: '2026-12-03' },
  { t: 'MOH', cheap: 90.7, pricey: 278, exp: 481, date: '2026-12-03' },
  { t: 'EXEL', cheap: 31.1, pricey: 95.0, exp: 773, date: '2026-12-03' },
  { t: 'CASY', cheap: 182, pricey: 555, exp: 684, date: '2026-12-03' },
  { t: 'BJ', cheap: 46.9, pricey: 144, exp: 604, date: '2026-12-03' },
  { t: 'FIS', cheap: 35.6, pricey: 109, exp: 1875, date: '2026-12-03' },
  { t: 'CQP', cheap: 62.7, pricey: 192, exp: 3093, date: '2026-12-03' },
  { t: 'AMP', cheap: 490, pricey: 1310, exp: 3724, date: '2026-12-03' },
  { t: 'BLK', cheap: 407, pricey: 1245, exp: 6408, date: '2026-12-03', note: '收購費用等公司自訂科目抓不到' },
  { t: 'MS', cheap: 104, pricey: 317, exp: 17136, date: '2026-12-03' },
  { t: 'GS', cheap: 589, pricey: 1803, exp: 18206, date: '2026-12-03' },
  { t: 'TROW', cheap: 102, pricey: 275, exp: 2353, date: '2026-12-03' },
  { t: 'YUM', cheap: 58.6, pricey: 179, exp: 1604, date: '2026-12-03' },
  { t: 'SBUX', cheap: 23.2, pricey: 71.0, exp: 2700, date: '2026-12-03' },
  { t: 'KO', cheap: 37.0, pricey: 99.8, exp: 13878, date: '2026-12-03', note: '其他營業費用 2024 起改自訂科目，配息率偏高' },
  { t: 'JPM', cheap: 185, pricey: 498, exp: 57501, date: '2026-12-03', asOf: '2026Q2', note: '原站財報只到 2026/6；一次性項目抓不到' },
  // ===== 台股（待補 2026-12 截圖）=====
];
