// 規則推估：完全依近期數字外推，不是分析師預估
import { ESTIMATE as E } from './config.js?v=202612030433';
import { isNum, clamp, median, mean, sum, growth, quantile, addDays } from './util.js?v=202612030433';

// 季配息公司：沿用最近一次已公布的季股利；其他：沿用去年同期
function estDps(all, ly, eps, payoutQ) {
  const known = all.filter((q) => !q.est && isNum(q.dps) && q.dps > 0);
  const recent = all.filter((q) => !q.est).slice(-5);
  const quarterlyPayer = recent.filter((q) => isNum(q.dps) && q.dps > 0).length >= 3;
  if (quarterlyPayer && known.length) return known[known.length - 1].dps;
  if (ly && isNum(ly.dps)) return ly.dps;
  return isNum(payoutQ) && isNum(eps) ? eps * payoutQ : null;
}

// 季度推估：補滿「當前會計年度」，且至少往後推 2 季
export function estimateQuarters(stock, Q, S) {
  const out = [];
  if (Q.length < 5) return out;
  const last = Q[Q.length - 1];
  const gq = clamp(isNum(S.revYoYTTM) ? S.revYoYTTM : 0, E.qGrowthMin, E.qGrowthMax);
  const margin = S.netMarginTTM;
  const shares = S.shares;
  const payoutQ = median(Q.slice(-8).map((q) => q.payout));
  const all = [...Q];
  const byKey = (k) => all.find((q) => q.key === k);

  let fy = last.fy, fq = last.fq;
  const need = Math.max(2, 4 - last.fq);
  for (let i = 0; i < need; i++) {
    fq++; if (fq > 4) { fq = 1; fy++; }
    const ly = byKey(`${fy - 1}Q${fq}`);
    let revenue = ly && isNum(ly.revenue) ? ly.revenue * (1 + gq) : null;
    let basis = '去年同季 × (1 + 近四季營收年增率)';
    // 台股：已公布的月營收直接用
    if (stock.monthRevenue && stock.market === 'TW') {
      const months = [fq * 3 - 2, fq * 3 - 1, fq * 3];
      const known = months.map((m) => stock.monthRevenue.find((r) => r.y === fy && r.m === m)).filter(Boolean);
      if (known.length) {
        const knownSum = known.reduce((s, r) => s + r.revenue, 0);
        const lyMonths = months.map((m) => stock.monthRevenue.find((r) => r.y === fy - 1 && r.m === m));
        // 未公布月份：用去年同月 × 已公布月份的年增率；沒有去年資料就用已公布月平均
        let rest = 0;
        const knownLy = known.map((r) => lyMonths[months.indexOf(r.m)]);
        const yoyKnown = knownLy.every(Boolean) ? knownSum / knownLy.reduce((s, r) => s + r.revenue, 0) : null;
        for (let k = 0; k < 3; k++) {
          if (known.find((r) => r.m === months[k])) continue;
          rest += lyMonths[k] && isNum(yoyKnown) ? lyMonths[k].revenue * yoyKnown : knownSum / known.length;
        }
        revenue = knownSum + rest;
        basis = known.length === 3 ? '已公布 3 個月營收加總' : `已公布 ${known.length} 個月營收 + 其餘月份外推`;
      }
    }
    const netIncome = isNum(revenue) && isNum(margin) ? revenue * margin : null;
    const eps = isNum(netIncome) && isNum(shares) && shares > 0 ? netIncome / shares : null;
    const prevEnd = all[all.length - 1].end;
    const end = stock.market === 'TW' ? `${fy}-${['03-31', '06-30', '09-30', '12-31'][fq - 1]}` : addDays(prevEnd, 91);
    const row = {
      key: `${fy}Q${fq}`, fy, fq, end, est: true, basis,
      revenue, netIncome, eps,
      netMargin: margin, grossMargin: S.grossMarginTTM, opMargin: S.opMarginTTM,
      revYoY: ly ? growth(ly.revenue, revenue) : null,
      epsYoY: ly && isNum(ly.eps) && ly.eps > 0 && isNum(eps) ? eps / ly.eps - 1 : null,
      dps: estDps(all, ly, eps, payoutQ),
    };
    all.push(row);
    const l4 = all.slice(-4);
    row.epsTTM = sum(l4.map((q) => q.eps));
    // 近四季每股現金流：用最後一個實際季度的「現金流 ÷ EPS」比例換算
    const lastAct = Q[Q.length - 1];
    const ratio = isNum(lastAct.cfTTMps) && isNum(lastAct.epsTTM) && lastAct.epsTTM > 0 ? lastAct.cfTTMps / lastAct.epsTTM : null;
    row.cfTTMps = isNum(ratio) && isNum(row.epsTTM) ? row.epsTTM * ratio : null;
    out.push(row);
  }
  return out;
}

// 年度推估：第 1 欄＝尚未結束的會計年度（已公布季度 + 推估季度），第 2 欄再往後一年
export function estimateAnnual(stock, A, Q, QE, S) {
  if (A.length < 3) return { years: [], longTerm: null, g: null };
  const lastA = A[A.length - 1];
  const yoyLast = growth(A[A.length - 2].revenue, lastA.revenue);
  const g = clamp(median([S.revCagr3, yoyLast, S.revYoYTTM].filter(isNum)) ?? 0, E.revGrowthMin, E.revGrowthMax);
  const margin3 = mean(A.slice(-3).map((a) => a.netMargin));
  const payout = clamp(median(A.slice(-3).map((a) => a.payout)) ?? 0, 0, 1);
  const pe5 = A.slice(-5).map((a) => a.avgPE);
  const peMid = median(pe5);
  const shares = S.shares;

  const years = [];
  // 第一年
  const fy1 = lastA.fy + 1;
  const qsAll = [...Q.filter((q) => q.fy === fy1), ...QE.filter((q) => q.fy === fy1)];
  let y1;
  if (qsAll.length === 4) {
    const revenue = sum(qsAll.map((q) => q.revenue));
    const eps = sum(qsAll.map((q) => q.eps));
    const actualQ = qsAll.filter((q) => !q.est).length;
    y1 = { fy: fy1, revenue, eps, netIncome: sum(qsAll.map((q) => q.netIncome)), basis: `已公布 ${actualQ} 季 + 推估 ${4 - actualQ} 季` };
  }
  if (!y1 || !isNum(y1.revenue) || !isNum(y1.eps)) {
    const revenue = lastA.revenue * (1 + g);
    const netIncome = isNum(margin3) ? revenue * margin3 : null;
    y1 = { fy: fy1, revenue, netIncome, eps: isNum(netIncome) && shares ? netIncome / shares : null, basis: '去年營收 × (1 + 成長率) × 近 3 年平均淨利率' };
  }
  const g2 = g * E.year2Decay;
  const rev2 = y1.revenue * (1 + g2);
  // 第二年淨利率：沿用第一年（第一年含實際季度時較貼近現況），否則用近 3 年平均
  const m1 = isNum(y1.netIncome) && y1.revenue ? y1.netIncome / y1.revenue : null;
  const m2 = isNum(m1) ? m1 : margin3;
  const ni2 = isNum(m2) ? rev2 * m2 : null;
  const y2 = { fy: fy1 + 1, revenue: rev2, netIncome: ni2, eps: isNum(ni2) && shares ? ni2 / shares : null, basis: `營收成長 ${(g2 * 100).toFixed(1)}% × ${isNum(m1) ? fy1 + ' 年推估淨利率' : '近 3 年平均淨利率'}` };

  const cfRatio = median(A.slice(-3).map((a) => (isNum(a.cfPS) && isNum(a.eps) && a.eps > 0 ? a.cfPS / a.eps : null)));
  let bv = lastA.bvps;
  for (const y of [y1, y2]) {
    y.est = true;
    y.dps = isNum(y.eps) ? Math.max(0, y.eps * payout) : null;
    y.revPS = shares ? y.revenue / shares : null;
    y.netMargin = isNum(y.netIncome) ? y.netIncome / y.revenue : null;
    // 股東權益為負的公司（大量庫藏股）每股淨值無法用「淨值＋EPS−股利」推估
    if (isNum(bv) && bv > 0 && isNum(y.eps)) { bv = bv + y.eps - (y.dps || 0); y.bvps = bv; }
    y.avgPE = peMid;
    y.cfPS = isNum(cfRatio) && isNum(y.eps) ? y.eps * cfRatio : null;
    y.payout = payout;
    y.roe = isNum(y.eps) && isNum(y.bvps) ? y.eps / y.bvps : null;
    y.revYoY = years.length ? growth(years[years.length - 1].revenue, y.revenue) : growth(lastA.revenue, y.revenue);
    years.push(y);
  }

  // 3–5 年（以 4 年後為基準）
  const gEps = clamp(median([S.epsCagr3, g].filter(isNum)) ?? g, E.epsGrowthMin, E.epsGrowthMax);
  const baseEps = isNum(y1.eps) && y1.eps > 0 ? y1.eps : lastA.eps;
  let longTerm = null;
  if (isNum(baseEps) && baseEps > 0 && isNum(peMid)) {
    const eps4 = baseEps * Math.pow(1 + gEps, 3);
    const peLo = quantile(pe5, 0), peHi = quantile(pe5, 1); // 近 5 年最低～最高年均本益比
    const price = stock.price;
    const lo = eps4 * peLo, hi = eps4 * peHi, mid = eps4 * peMid;
    const ret = isNum(price) && price > 0 ? Math.pow(mid / price, 1 / 4) - 1 + (S.yieldTTM || 0) : null;
    // 三種情境（4 年）：樂觀＝成長率 +5 個百分點、本益比取近 5 年最高；悲觀＝成長率 −8 個百分點、本益比取最低
    const scen = (name, gg, pe) => {
      const e = baseEps * Math.pow(1 + gg, 3);
      const target = e * pe;
      return { name, eps: e, pe, target, g: gg,
        annual: isNum(price) && price > 0 && target > 0 ? Math.pow(target / price, 1 / 4) - 1 + (S.yieldTTM || 0) : null };
    };
    const scenarios = [
      scen('樂觀', gEps + 0.05, peHi),
      scen('基本', gEps, peMid),
      scen('悲觀', Math.max(gEps - 0.08, -0.15), peLo),
    ];
    longTerm = {
      scenarios,
      label: `${lastA.fy + 4}–${lastA.fy + 6}`,
      eps: eps4, dps: eps4 * payout, revPS: shares ? lastA.revenue * Math.pow(1 + g, 4) / shares : null,
      pe: peMid, priceLo: lo, priceHi: hi, priceMid: mid, annualReturn: ret, gEps,
    };
  }
  return { years, longTerm, g, margin3, payout, peMid };
}
