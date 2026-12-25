// 大盤溫度計判斷規則（網站、Telegram 通知、批次共用；只做判斷，不碰畫面、不抓資料）
// 規則由上往下看，符合就採用。依據：README「已做過的評估」2026-12-25 三則
export const RULE = { panicBr: 20, panicVix: 35, cold: 25, hot: 75, margin: 30, diverge: 10, rev: 60 };
export const STATES = [
  { key: 'panic', icon: '🟢', name: '極度恐慌', cond: `寬度 < ${RULE.panicBr}%，且 VIX ≥ ${RULE.panicVix}`, text: '歷史上相對好的進場時機，但仍可能再跌' },
  { key: 'low', icon: '🟢', name: '偏低', cond: `寬度 < ${RULE.panicBr}%`, text: '宜分批；若遇大空頭，可能再跌很多' },
  { key: 'cheap', icon: '🟡', name: '便宜但還沒恐慌', cond: `溫度 < ${RULE.cold}`, text: '可能再跌，不急著買' },
  { key: 'hot', icon: '🔴', name: '偏高', cond: `溫度 ≥ ${RULE.hot}`, text: '大盤過熱，小心追高與反轉' },
  { key: 'mid', icon: '⚪', name: '看不出差別', cond: '其他', text: '不冷不熱，不必太在意' },
];
const ok = (v) => typeof v === 'number' && isFinite(v);
// x＝{ t 溫度, br 寬度 %, vx VIX, mg 融資餘額（含 ETF）一年增減 %, dv 寬度背離點數, rd 營收擴散 % }
// 寬度缺少、或寬度 ≥ 20% 而溫度缺少時回傳 null（資料不足不判斷；寬度 < 20% 的兩種判斷用不到溫度）
// alerts＝完整提醒文字，short＝對應的短句（訊息框用）
export function judge(x) {
  if (!x || !ok(x.br) || (x.br >= RULE.panicBr && !ok(x.t))) return null;
  const key = x.br < RULE.panicBr ? (ok(x.vx) && x.vx >= RULE.panicVix ? 'panic' : 'low') : x.t < RULE.cold ? 'cheap' : x.t >= RULE.hot ? 'hot' : 'mid';
  const alerts = [], short = [];
  if (key === 'low' && !ok(x.vx)) { alerts.push('VIX 資料不足，無法判斷是否為極度恐慌'); short.push('VIX 資料不足'); }
  if (ok(x.mg) && x.mg >= RULE.margin) { short.push(`融資餘額一年 +${Math.round(x.mg)}%`); alerts.push(`融資餘額（含 ETF）一年增加 ${Math.round(x.mg)}%（≥ ${RULE.margin}%）：市場偏貪婪，之後一年報酬通常較差，但常提早出現`); }
  if (ok(x.dv) && x.dv >= RULE.diverge) { short.push(`寬度背離 ${Math.round(x.dv)} 點`); alerts.push(`寬度背離 ${Math.round(x.dv)} 點：指數創一年新高，但多數股票沒跟上`); }
  if (ok(x.rd) && x.rd >= RULE.rev) { short.push(`營收擴散 ${Math.round(x.rd)}%`); alerts.push(`營收擴散 ${Math.round(x.rd)}%（≥ ${RULE.rev}%）：中長線高點區警訊，但常提早出現`); }
  return { ...STATES.find((s) => s.key === key), alerts, short };
}
// 最新交易日（now）的營收擴散：用最近一週的值（21 天內），太舊就當作沒有
export function latestRev(weeks, d) {
  const w = [...weeks].reverse().find((x) => x.rd != null);
  return w && (Date.parse(d) - Date.parse(w.d)) / 86400000 <= 21 ? w.rd : null;
}
// 寬度背離：指數創 52 週新高，而寬度比過去 26 週最高點低幾點（該最高點須在 4 週以前）；不符合條件回傳 0，資料不足回傳 null
// prev＝這一週以前的週資料（依日期排序，{ ix, br }）
export function divergence(prev, ix, br) {
  const p51 = prev.slice(-51), p26 = prev.slice(-26);
  if (!ok(ix) || !ok(br) || p51.length < 51 || !p51.every((w) => ok(w.ix)) || !p26.every((w) => ok(w.br))) return null;
  if (ix < Math.max(...p51.map((w) => w.ix))) return 0;
  let j = 0; p26.forEach((w, i) => { if (w.br > p26[j].br) j = i; });
  return 26 - j >= 4 ? Math.max(0, +(p26[j].br - br).toFixed(1)) : 0;
}
