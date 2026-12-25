// 景氣風險標示（只提醒，不影響「合格」條件）。回測：README「已做過的評估」、tools/research/cyclical-backtest.py（兩邊公式要一致）
//   hot   🔥 獲利暴衝中：目前貴價 ≥ 過去 5 年（不含近一年）中位數 × 2，且近 3 個月營收年增 ≥ 50%
//   swing 🎢 獲利大起大落：近 8 年貴價最高 ÷ 最低 ≥ 15 倍（同時符合時標 hot）
//   none  都不符合；na 資料不足、無法判斷（不硬算）
export const RISK = { infl: 2, yoy: 0.5, swing: 15 };
const add = (d, n) => new Date(Date.parse(d) + n * 86400000).toISOString().slice(0, 10);
const median = (a) => { const s = [...a].sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const nextMonth11 = (ym) => { const y = +ym.slice(0, 4), m = +ym.slice(5); return `${m === 12 ? y + 1 : y}-${String(m % 12 + 1).padStart(2, '0')}-11`; }; // 月營收次月 11 日起才算已公布

// s＝data/thermo/代號.json 的內容，d＝收盤日期
export function cycleRisk(s, d) {
  const out = { kind: 'na', infl: null, yoy: null, swing: null };
  const st = ((s && s.steps) || []).filter((x) => x[0] <= d);
  if (!st.length || add(st[st.length - 1][0], 460) < d) return out;
  const [ld, , lp] = st[st.length - 1];
  const h = st.slice(0, -1).filter((x) => x[0] >= add(ld, -1845) && x[0] <= add(ld, -350)).map((x) => x[2]);
  if (h.length >= 6) out.infl = lp / median(h);
  const k8 = st.filter((x) => x[0] >= add(d, -2920)).map((x) => x[2]);
  if (k8.length >= 12) out.swing = Math.max(...k8) / Math.min(...k8);
  const mr = new Map(s.mr || []);
  const ks = [...mr.keys()].sort().filter((k) => nextMonth11(k) <= d);
  const l3 = ks.slice(-3), b3 = l3.map((k) => `${+k.slice(0, 4) - 1}${k.slice(4)}`);
  if (ks.length >= 12 && b3.every((k) => mr.get(k) > 0)) out.yoy = l3.reduce((a, k) => a + mr.get(k), 0) / b3.reduce((a, k) => a + mr.get(k), 0) - 1;
  if (out.infl != null && out.yoy != null && out.infl >= RISK.infl && out.yoy >= RISK.yoy) out.kind = 'hot';
  else if (out.swing != null && out.swing >= RISK.swing) out.kind = 'swing';
  else if (out.infl != null && out.yoy != null && out.swing != null) out.kind = 'none';
  for (const k of ['infl', 'yoy', 'swing']) if (out[k] != null) out[k] = +out[k].toFixed(3);
  return out;
}
