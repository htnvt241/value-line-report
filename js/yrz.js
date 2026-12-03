// 盈再表：淑價／貴價估值引擎（只做計算，不碰畫面）
// 方法出處：洪瑞泰 blog（mikeon88.blogspot.com）2018/08、2020/08 兩篇；細節見 Claude 專案文件「盈再表規格」
import { isNum, median, mean, addDays } from './util.js?v=202612030433';

// ===== 參數（要調整改這裡） =====
// 公式依洪瑞泰「盈再表」Excel（盈再表250702，美股／台股工作表 V2:AA20）逐格對照（2026-12-03）
export const YRZ = {
  years: 8,          // 持有年數
  cheapR: 0.15,      // 淑價＝預期報酬 15%
  pricePE: 30,       // 本益比法：貴價＝預期 EPS × 30（Excel W15＝30×FnPER/12）
  termPE: 12,        // IRR 法：第 8 年賣出價＝第 8 年 EPS × 12（Excel K10「FnPER」）
  switchTol: 0.20,   // IRR 法淑貴均價落在本益比法的 ±20% 以內 → 用 IRR 法；超出 → 用本益比法（Excel V20）
  divTaxUS: 0.30,    // 美股股利預扣稅 30%（Excel 美股 K12；L.P. 37%）。台股不扣。
  divTaxLP: 0.37,
  payoutDefault: 0.65, // 算不出預期配息率時用 65%（Excel X13 的 IFERROR）
  payoutFloor: 0.9,  // 預期配息率不低於近 3 個完整年度配息率最小值的 90%（沒有上限）
  rows: 5,           // 盈再表顯示幾個完整年度
};

// 常利：普通股股東淨利（美股扣特別股股利；台股用歸屬母公司淨利），再排除一次性損益：
//   台股：oneTimeGains（只扣業外的一次性收益）
//   美股：data-us.js 算好的 nonRec（出售業務／資產利益扣掉、重整與減損費用加回，稅前金額直接加減，與原站一致）
// ROE 的分母、每股淨值（NAV）都用普通股權益（扣掉特別股與少數股權，Excel D 欄＝Total Equity − Minority − Preferred）
const NI = (q) => (q ? (isNum(q.niCommon) ? q.niCommon : q.netIncome) : null);
const EQ = (q) => (q ? q.equity : null);
const EQC = (q) => (q ? (isNum(q.equityCommon) ? q.equityCommon : q.equity) : null);
// 一次性業外收益（台股）：某季業外收支明顯高於平常（近 8 季中位數、去年同季兩者較高者），
// 超出的部分視為一次性收益（例如處分投資利益），依該季「淨利 ÷ 稅前」換算成稅後歸屬母公司後扣除。
// 只扣收益、不加回損失（保守）。只用該季以前的資料判斷，畫歷史線時不會偷看未來。
export function oneTimeGains(quarters) {
  const adj = {};
  quarters.forEach((q, i) => {
    if (!isNum(q.nonop) || !isNum(q.pretax) || q.pretax <= 0 || !isNum(q.netIncome)) return;
    const prev = quarters.slice(Math.max(0, i - 8), i).map((x) => x.nonop).filter(isNum);
    if (prev.length < 4) return;
    const ly = quarters[i - 4] && quarters[i - 4].fq === q.fq ? quarters[i - 4].nonop : null;
    const base = Math.max(median(prev), isNum(ly) ? ly : -Infinity);
    const excess = q.nonop - Math.max(0, base);
    if (excess > 0.05 * q.pretax) adj[q.key] = excess * Math.min(1, Math.max(0, q.netIncome / q.pretax));
  });
  return adj;
}
const ttmOf = (qs, k) => (qs.length === 4 && qs.every((q) => isNum(q[k])) ? qs.reduce((a, q) => a + q[k], 0) : null);
const sharesOf = (q) => (q ? (isNum(q.sharesOut) ? q.sharesOut : q.shares) : null);

// 預期常利：0.7×近 2 年平均＋0.3×近 5 年中位數；近 2 年平均 > 2×中位數 時改 0.9／0.1
export function expectedProfit(last5) {
  if (last5.length < 5 || !last5.every(isNum)) return null;
  const two = mean(last5.slice(-2)), five = median(last5);
  return two > 2 * five ? 0.9 * two + 0.1 * five : 0.7 * two + 0.3 * five;
}

// 預期配息率（Excel X13）：max((近 3 個完整年度 (A+B)/2 的中位數 ＋ (1 − t 列盈再率)) ÷ 2, 近 3 個完整年度 B 的最小值 × 90%)
//   盈再率 < 0 當 0、> 100% 當 100%；沒有上限；算不出來用 65%
export function expectedPayout(mids, Bs, reinvest) {
  if (mids.length < 3 || !mids.every(isNum) || !Bs.every(isNum)) return { payout: YRZ.payoutDefault, defaulted: true };
  const pr = isNum(reinvest) ? Math.min(1, Math.max(0, reinvest)) : 0;
  const p = Math.max((median(mids) + (1 - pr)) / 2, Math.min(...Bs) * YRZ.payoutFloor);
  return { payout: Math.max(0, p), defaulted: false };
}

// 本益比法：貴價＝預期 EPS × 30（Excel W15＝30×FnPER/12）
  termPE: 12,        // IRR 法：第 8 年賣出價＝第 8 年 EPS × 12（Excel K10「FnPER」）
  switchTol: 0.20,   // IRR 法淑貴均價落在本益比法的 ±20% 以內 → 用 IRR 法；超出 → 用本益比法（Excel V20）
  divTaxUS: 0.30,    // 美股股利預扣稅 30%（Excel 美股 K12；L.P. 37%）。台股不扣。
  divTaxLP: 0.37,
  payoutDefault: 0.65, // 算不出預期配息率時用 65%（Excel X13 的 IFERROR）
  payoutFloor: 0.9,  // 預期配息率不低於近 3 個完整年度配息率最小值的 90%（沒有上限）
  rows: 5,           // 盈再表顯示幾個完整年度
};

// 常利：普通股股東淨利（美股扣特別股股利；台股用歸屬母公司淨利），再排除一次性損益：
//   台股：oneTimeGains（只扣業外的一次性收益）
//   美股：data-us.js 算好的 nonRec（出售業務／資產利益扣掉、重整與減損費用加回，稅前金額直接加減，與原站一致）
// ROE 的分母、每股淨值（NAV）都用普通股權益（扣掉特別股與少數股權，Excel D 欄＝Total Equity − Minority − Preferred）
const NI = (q) => (q ? (isNum(q.niCommon) ? q.niCommon : q.netIncome) : null);
const EQ = (q) => (q ? q.equity : null);
const EQC = (q) => (q ? (isNum(q.equityCommon) ? q.equityCommon : q.equity) : null);
// 一次性業外收益（台股）：某季業外收支明顯高於平常（近 8 季中位數、去年同季兩者較高者），
// 超出的部分視為一次性收益（例如處分投資利益），依該季「淨利 ÷ 稅前」換算成稅後歸屬母公司後扣除。
// 只扣收益、不加回損失（保守）。只用該季以前的資料判斷，畫歷史線時不會偷看未來。
export function oneTimeGains(quarters) {
  const adj = {};
  quarters.forEach((q, i) => {
    if (!isNum(q.nonop) || !isNum(q.pretax) || q.pretax <= 0 || !isNum(q.netIncome)) return;
    const prev = quarters.slice(Math.max(0, i - 8), i).map((x) => x.nonop).filter(isNum);
    if (prev.length < 4) return;
    const ly = quarters[i - 4] && quarters[i - 4].fq === q.fq ? quarters[i - 4].nonop : null;
    const base = Math.max(median(prev), isNum(ly) ? ly : -Infinity);
    const excess = q.nonop - Math.max(0, base);
    if (excess > 0.05 * q.pretax) adj[q.key] = excess * Math.min(1, Math.max(0, q.netIncome / q.pretax));
  });
  return adj;
}
const ttmOf = (qs, k) => (qs.length === 4 && qs.every((q) => isNum(q[k])) ? qs.reduce((a, q) => a + q[k], 0) : null);
const sharesOf = (q) => (q ? (isNum(q.sharesOut) ? q.sharesOut : q.shares) : null);

// 預期常利：0.7×近 2 年平均＋0.3×近 5 年中位數；近 2 年平均 > 2×中位數 時改 0.9／0.1
export function expectedProfit(last5) {
  if (last5.length < 5 || !last5.every(isNum)) return null;
  const two = mean(last5.slice(-2)), five = median(last5);
  return two > 2 * five ? 0.9 * two + 0.1 * five : 0.7 * two + 0.3 * five;
}

// 預期配息率：(過去配息率 + (1 − 盈再率)) ÷ 2，下限＝過去 × 90%，上限 100%
export function expectedPayout(pastPayout, reinvest) {
  if (!isNum(pastPayout)) return { payout: YRZ.payoutDefault, defaulted: true };
  const pr = isNum(reinvest) ? reinvest : 0;
  let p = (pastPayout + (1 - pr)) / 2;
  p = Math.max(p, pastPayout * YRZ.payoutFloor);
  p = Math.min(p, YRZ.payoutCap);
  return { payout: Math.max(0, p), defaulted: false };
}

// 本益比法
export function perMethod(eps) {
  if (!isNum(eps) || eps <= 0) return null;
  const pricey = eps * YRZ.pricePE;
  return { method: 'PER', pricey, cheap: pricey / Math.pow(1 + YRZ.cheapR, YRZ.years) };
}

// IRR 法（Excel V2:AA10）：
//   第 0 年：NAV0＝去年底普通股淨值 ÷ 今天股數，EPS0＝ROE × NAV0
//   第 1 年：NAV1＝NAV0 ＋ EPS0 − 近 3 個完整年度「股利＋庫藏股」總額中位數 ÷ 股數
//   第 k 年（k≥2）：NAVk＝NAV(k−1) ＋ EPS(k−1) − EPS(k−2) × 配息率
//   EPSk＝ROE × NAVk；第 k 年股利＝EPS(k−1) × 配息率 × (1 − 股利稅)
//   第 8 年另以 EPS8 × 12 賣出；貴價＝現金流不折現的總和，淑價＝以 15% 折現
export function irrFlows(nav0, roe, payout, paid0, tax = 0) {
  if (!isNum(nav0) || nav0 <= 0 || !isNum(roe) || roe <= 0 || !isNum(payout)) return null;
  const nav = [nav0], eps = [roe * nav0];
  nav[1] = nav0 + eps[0] - (isNum(paid0) ? paid0 : eps[0] * payout);
  eps[1] = roe * nav[1];
  for (let k = 2; k <= YRZ.years; k++) { nav[k] = nav[k - 1] + eps[k - 1] - eps[k - 2] * payout; eps[k] = roe * nav[k]; }
  const divs = [];
  for (let k = 1; k <= YRZ.years; k++) divs.push(eps[k - 1] * payout * (1 - tax));
  return { divs, terminal: eps[YRZ.years] * YRZ.termPE };
}
const pv = (f, r) => f.divs.reduce((a, d, i) => a + d / Math.pow(1 + r, i + 1), 0) + f.terminal / Math.pow(1 + r, f.divs.length);
export function irrMethod(nav0, roe, payout, paid0, tax) {
  const f = irrFlows(nav0, roe, payout, paid0, tax);
  if (!f) return null;
  return { method: 'IRR', pricey: pv(f, 0), cheap: pv(f, YRZ.cheapR), flows: f };
}
// 用現價反推年化報酬（二分法）
function solveIRR(f, price) {
  if (!isNum(price) || price <= 0) return null;
  let lo = -0.5, hi = 2;
  if (pv(f, lo) < price || pv(f, hi) > price) return null;
  for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (pv(f, m) > price) lo = m; else hi = m; }
  return (lo + hi) / 2;
}

// 選方法（Excel V17:V20）：近 5 年底普通股淨值都 > 0 且預期 ROE > 0 才算 IRR 法；
// IRR 法的淑貴均價落在本益比法的 ±20% 以內 → 用 IRR 法，否則用本益比法
export function valuate({ eps, nav0, roe, payout, price, paid0, tax, eqOK }) {
  const per = perMethod(eps);
  if (!per) return { na: true, reason: isNum(eps) ? '預期常利 ≤ 0' : '資料不足' };
  const irr = eqOK ? irrMethod(nav0, roe, payout, paid0, tax) : null;
  let v = per, why = '';
  if (irr) {
    const a = (per.pricey + per.cheap) / 2, b = (irr.pricey + irr.cheap) / 2;
    const diff = (b - a) / a;
    const pct = `${diff > 0 ? '高' : '低'} ${Math.round(Math.abs(diff) * 100)}%`;
    if (Math.abs(diff) <= YRZ.switchTol) { v = irr; why = `IRR 法比本益比法${pct}，在 ±20% 內用 IRR 法`; }
    else why = `IRR 法比本益比法${pct}，超過 ±20% 改用本益比法`;
    v = { ...v, diff };
  } else why = !eqOK ? '近 5 年淨值有負值，IRR 法不適用，用本益比法' : 'IRR 法資料不足，用本益比法';
  let ret = null;
  if (isNum(price) && price > 0) {
    ret = v.method === 'PER' ? Math.pow(v.pricey / price, 1 / YRZ.years) - 1 : solveIRR(v.flows, price);
  }
  return { ...v, ret, why, per, irr };
}

// ===== 盈再表主體 =====
// quarters：依時間排序的季資料（netIncome、equity、shares、ltAssets、buyback）
// opts.cutoff：只用這一季（含）以前的資料（畫歷史線用）
export function buildYrz(stock, opts = {}) {
  const gains = stock.market === 'TW' ? oneTimeGains(stock.quarters)
    : Object.fromEntries(stock.quarters.filter((q) => isNum(q.nonRec) && q.nonRec !== 0).map((q) => [q.key, q.nonRec]));
  let Q = stock.quarters.filter((q) => isNum(NI(q))).map((q) => ({ ...q, ni: NI(q) - (gains[q.key] || 0), oneTime: gains[q.key] || 0, eq: EQ(q), eqc: EQC(q) }));
  if (opts.cutoff) Q = Q.filter((q) => q.key <= opts.cutoff);
  if (Q.length < 4) return null;
  const lastQ = Q[Q.length - 1];
  const byKey = Object.fromEntries(Q.map((q) => [q.key, q]));
  const lastKey = Q[Q.length - 1].key;
  // 年報（美股來自 10-K；有些公司某一季抓不到時用年報補）
  const annByFy = Object.fromEntries((stock.annual || []).map((a) => [a.fy, a]));
  const annOK = (fy) => annByFy[fy] && `${fy}Q4` <= lastKey;
  const q4 = (fy) => byKey[`${fy}Q4`] || (annOK(fy) ? { key: `${fy}Q4`, fy, fq: 4, end: annByFy[fy].end, eq: EQ(annByFy[fy]), eqc: EQC(annByFy[fy]), shares: annByFy[fy].shares, ltAssets: annByFy[fy].ltAssets } : undefined);
  // 完整年度：四季淨利都有；缺季時用年報
  const yearProfit = (fy) => {
    const qs = [1, 2, 3, 4].map((n) => byKey[`${fy}Q${n}`]);
    if (qs.every((q) => q && isNum(q.ni))) return qs.reduce((a, q) => a + q.ni, 0);
    const a = annByFy[fy];
    return annOK(fy) && isNum(NI(a)) ? NI(a) - (stock.market === 'US' && isNum(a.nonRec) ? a.nonRec : 0) : null;
  };
  const lastFY = lastQ.fq === 4 ? lastQ.fy : lastQ.fy - 1;
  const last4 = Q.slice(-4);
  const ttm = ttmOf(last4, 'ni');
  const lastShares = sharesOf(lastQ);
  const divs = stock.divEvents || [];
  // 每股現金股利：某段期間內除息的加總
  const cashBetween = (from, to) => divs.filter((d) => d.date > from && d.date <= to).reduce((a, d) => a + (d.cash || 0), 0);
  const haveDivData = divs.length > 0 || (stock.market === 'US' && (stock.daily || []).length > 0);

  // 單一列
  const mkRow = (fy, isT) => {
    const profit = isT ? ttm : yearProfit(fy);
    const endQ = isT ? lastQ : q4(fy);
    const shares = sharesOf(endQ);
    const eqStart = isT ? (q4(lastFY) || {}).eqc : (q4(fy - 1) || {}).eqc;
    const roe = isNum(profit) && isNum(eqStart) && eqStart > 0 ? profit / eqStart : null;
    const negEq = isNum(eqStart) && eqStart <= 0;
    // 盈再率：近 4 年（固定資產＋長期投資）增加 ÷ 近 16 季常利
    let reinvest = null, reinvestLoss = false;
    const baseQ = q4((isT ? lastFY : fy) - (isT ? 3 : 4));
    const idx = Q.indexOf(endQ);
    const q16 = idx >= 15 ? Q.slice(idx - 15, idx + 1) : null;
    if (endQ && baseQ && isNum(endQ.ltAssets) && isNum(baseQ.ltAssets) && q16 && q16.every((q) => isNum(q.ni))) {
      const p16 = q16.reduce((a, q) => a + q.ni, 0);
      if (p16 > 0) reinvest = (endQ.ltAssets - baseQ.ltAssets) / p16; else reinvestLoss = true;
    }
    // 配息率：A＝今年股利 ÷ 去年常利；B＝(股利＋庫藏股買回) ÷ 去年常利
    // 表格顯示 B（Excel F 欄）；預期配息率另用 (A+B)/2（Excel V14:X14）；paid＝股利＋庫藏股總額（IRR 法第 1 年用）
    let payout = null, payoutMid = null, paid = null;
    const prevProfit = isT ? yearProfit(lastFY) : yearProfit(fy - 1);
    const prevShares = sharesOf(isT ? q4(lastFY) : q4(fy - 1)) || shares;
    if (haveDivData && isNum(prevProfit) && prevProfit > 0 && isNum(prevShares)) {
      const from = isT ? addDays(lastQ.end, -365) : `${fy - 1}-12-31`;
      const to = isT ? lastQ.end : `${fy}-12-31`;
      // 美股會計年度不一定是曆年：用該會計年度的起訖
      const fyStart = stock.market === 'US' && !isT && byKey[`${fy}Q1`] ? addDays(byKey[`${fy}Q1`].end, -91) : from;
      const fyEnd = stock.market === 'US' && !isT && endQ ? endQ.end : to;
      const dps = cashBetween(fyStart, fyEnd);
      const A = (dps * prevShares) / prevProfit;
      const bbQs = isT ? last4 : [1, 2, 3, 4].map((n) => byKey[`${fy}Q${n}`]);
      const bb = bbQs.every((q) => q) ? bbQs.reduce((a, q) => a + (isNum(q.buyback) ? q.buyback : 0), 0) : 0;
      const B = (dps * prevShares + bb) / prevProfit;
      payout = B; payoutMid = (A + B) / 2; paid = dps * prevShares + bb;
    }
    return { label: isT ? `${fy}t` : String(fy), fy, isT, profit, roe, negEq, reinvest, reinvestLoss, payout, payoutMid, paid, shares, endQ };
  };

  const rows = [];
  for (let fy = lastFY - (opts.rows || YRZ.rows) + 1; fy <= lastFY; fy++) if (isNum(yearProfit(fy))) rows.push(mkRow(fy, false));
  const tRow = isNum(ttm) ? mkRow(lastFY + 1, true) : null;
  if (tRow) rows.push(tRow);

  // 預期列
  const last5 = [lastFY - 3, lastFY - 2, lastFY - 1, lastFY].map(yearProfit).concat([ttm]);
  const expProfit = expectedProfit(last5);
  const eqcLastFY = (q4(lastFY) || {}).eqc;
  const expRoe = isNum(expProfit) && isNum(eqcLastFY) && eqcLastFY > 0 ? expProfit / eqcLastFY : null;
  const expEps = isNum(expProfit) && isNum(lastShares) && lastShares > 0 ? expProfit / lastShares : null;
  // 預期配息率：只看近 3 個完整年度（不含 t 列）；盈再率用 t 列（沒有就用最近一個有值的）
  const full3 = rows.filter((r) => !r.isT).slice(-3);
  const past = median(full3.map((r) => r.payoutMid));
  const prRow = [...rows].reverse().find((r) => isNum(r.reinvest));
  const { payout: expPayout, defaulted } = expectedPayout(full3.map((r) => r.payoutMid), full3.map((r) => r.payout), prRow ? prRow.reinvest : null);
  const nav0 = isNum(eqcLastFY) && isNum(lastShares) && lastShares > 0 ? eqcLastFY / lastShares : null;
  const nav = isNum(lastQ.eqc) && isNum(lastShares) && lastShares > 0 ? lastQ.eqc / lastShares : null;
  // IRR 法第 1 年扣掉的「股利＋庫藏股」：近 3 個完整年度總額的中位數 ÷ 今天股數
  const paids = full3.map((r) => r.paid).filter(isNum);
  const paid0 = paids.length && isNum(lastShares) && lastShares > 0 ? median(paids) / lastShares : null;
  // 近 5 年底普通股淨值都要 > 0 才能用 IRR 法
  const eq5 = [0, 1, 2, 3, 4].map((k) => (q4(lastFY - k) || {}).eqc).filter(isNum);
  const eqOK = eq5.length > 0 && isNum(eqcLastFY) && eq5.every((e) => e > 0);
  const tax = stock.market === 'US' ? (/\bL\.?P\.?$|\bL\.P\./i.test(stock.name || '') ? YRZ.divTaxLP : YRZ.divTaxUS) : 0;

  const price = opts.price !== undefined ? opts.price : stock.price;
  const val = valuate({ eps: expEps, nav0, roe: expRoe, payout: expPayout, price, paid0, tax, eqOK });

  return {
    rows, lastQ, lastFY,
    expected: { profit: expProfit, roe: expRoe, eps: expEps, payout: expPayout, payoutDefaulted: defaulted, pastPayout: past },
    nav, nav0, price, val,
    dataNote: rows.length < 4 ? '財報年數不足，數字僅供參考' : '',
  };
}

// ===== 歷史淑價／貴價／ROE：每一季財報公布後才更新 =====
// 公布日推估：台股 Q1–Q3 季底後 45 天、Q4 後 90 天；美股 Q1–Q3 後 45 天、Q4 後 75 天
export function availableDate(stock, q) {
  const lag = q.fq === 4 ? (stock.market === 'TW' ? 90 : 75) : 45;
  return addDays(q.end, lag);
}
export function historySteps(stock, fromDate) {
  const steps = [];
  const Q = stock.quarters.filter((q) => isNum(NI(q)));
  for (const q of Q) {
    const on = availableDate(stock, q);
    if (on < addDays(fromDate, -400)) continue;
    const y = buildYrz(stock, { cutoff: q.key, price: null });
    if (!y) continue;
    steps.push({ from: on, key: q.key, cheap: y.val.na ? null : y.val.cheap, pricey: y.val.na ? null : y.val.pricey, roe: y.expected.roe, method: y.val.method });
  }
  return steps;
}

// ===== 還原股價：某日買 1 股，到今天的價值（股價＋領到的現金股利；台股股票股利會增加股數） =====
// 某日（含）之後第一個交易日的收盤價；日股價沒涵蓋的較早日期，用前一個月的月底收盤近似
function priceOnOrAfter(stock, date) {
  const daily = stock.daily || [];
  if (daily.length && date >= daily[0][0]) {
    const d = daily.find((x) => x[0] >= date);
    return d ? { date: d[0], price: d[1] } : null;
  }
  const m = stock.monthly || [];
  const ym = date.slice(0, 7);
  const prev = m.filter((x) => x.ym < ym).pop();
  if (prev) return { date, price: prev.close, approx: true };
  const first = m.find((x) => x.ym >= ym);
  return first ? { date: first.date, price: first.close, approx: true } : null;
}
export function totalReturn(stock, buyDate) {
  const daily = stock.daily || [];
  if (!daily.length) return null;
  const p0 = priceOnOrAfter(stock, buyDate);
  if (!p0) return null;
  const d0 = p0.date;
  const [dN, pN] = daily[daily.length - 1];
  let shares = 1, cash = 0;
  for (const e of stock.divEvents || []) {
    if (e.date <= d0 || e.date > dN) continue;
    cash += shares * (e.cash || 0);
    if (!stock.priceSplitAdjusted && e.ratio && e.ratio !== 1) shares *= e.ratio;
  }
  const end = shares * pN + cash;
  const years = (new Date(dN) - new Date(d0)) / (365.25 * 86400000);
  return { buyDate: d0, start: p0.price, approx: !!p0.approx, end, years, cagr: years > 0.2 ? Math.pow(end / p0.price, 1 / years) - 1 : null, gain: end / p0.price - 1 };
}

// 逐年：最低、最高（月資料的盤中高低）、還原（年初買到今天的價值）、ROE、股息、股子／分割
export function yearlyTable(stock, nYears = 18) {
  const daily = stock.daily || [];
  const monthly = stock.monthly || [];
  if (!daily.length || !monthly.length) return [];
  const lastY = +daily[daily.length - 1][0].slice(0, 4);
  const firstY = +monthly[0].ym.slice(0, 4);
  const roeByFy = {};
  const full = buildYrz(stock, { rows: nYears + 1 });
  if (full) for (const r of full.rows) roeByFy[r.fy] = r.roe;
  const out = [];
  for (let y = lastY; y > lastY - nYears && y >= firstY; y--) {
    const ms = monthly.filter((m) => m.ym.startsWith(String(y)));
    if (!ms.length) continue;
    const highs = ms.map((m) => m.high).filter(isNum), lows = ms.map((m) => m.low).filter(isNum);
    const tr = totalReturn(stock, `${y}-01-01`);
    const ev = (stock.divEvents || []).filter((e) => e.date.startsWith(String(y)));
    const cash = ev.reduce((a, e) => a + (e.cash || 0), 0);
    const stk = ev.reduce((a, e) => a + (e.stockDiv || 0), 0);
    const split = ev.filter((e) => e.split).map((e) => e.split).join(' ');
    out.push({ y, low: lows.length ? Math.min(...lows) : null, high: highs.length ? Math.max(...highs) : null, restored: tr ? tr.end : null, roe: roeByFy[y], cash, stk, split });
  }
  return out;
}
