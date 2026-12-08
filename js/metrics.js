// 把原始財報數字算成 Value Line 式的各項比率
import { isNum, div, sub, sum, median, mean, cagr, growth } from './util.js?v=202612081500';

// 某段期間內的月股價：平均、最高、最低
function priceStats(monthly, start, end) {
  const ms = monthly.filter((m) => m.date >= start && m.date <= end + '~');
  if (!ms.length) return {};
  return {
    avgPrice: mean(ms.map((m) => m.close)),
    high: Math.max(...ms.map((m) => m.high).filter(isNum)),
    low: Math.min(...ms.map((m) => m.low).filter(isNum)),
  };
}

export function deriveRow(r) {
  const fcf = sub(r.ocf, r.capex);
  const cashFlow = isNum(r.netIncome) ? r.netIncome + (isNum(r.dep) ? r.dep : 0) : null;
  return {
    ...r,
    revPS: div(r.revenue, r.shares),
    cfPS: div(cashFlow, r.shares),
    capexPS: div(r.capex, r.shares),
    bvps: div(r.equity, r.shares),
    negEquity: isNum(r.equity) && r.equity <= 0,
    grossMargin: div(r.grossProfit, r.revenue),
    opMargin: div(r.opIncome, r.revenue),
    netMargin: div(r.netIncome, r.revenue),
    taxRate: div(r.tax, r.pretax),
    workingCap: sub(r.curA, r.curL),
    // 股東權益為負（例如長年大量庫藏股）時 ROE 沒有意義
    roe: isNum(r.equity) && r.equity > 0 ? div(r.netIncome, r.equity) : null,
    rotc: isNum(r.equity) && r.equity + (r.ltDebt || 0) > 0 ? div(r.netIncome, r.equity + (r.ltDebt || 0)) : null,
    payout: isNum(r.dps) && isNum(r.eps) && r.eps > 0 ? r.dps / r.eps : null,
    retainedToEq: isNum(r.dps) && isNum(r.eps) && isNum(r.bvps ?? div(r.equity, r.shares))
      ? div(r.eps - r.dps, div(r.equity, r.shares)) : null,
    debtRatio: div(r.liab, r.assets),
    currentRatio: div(r.curA, r.curL),
    fcf,
    fcfPS: div(fcf, r.shares),
  };
}

export function buildAnnual(stock) {
  const rows = stock.annual.map((a) => {
    const d = deriveRow(a);
    const ps = priceStats(stock.monthly, a.start, a.end);
    d.avgPrice = ps.avgPrice; d.high = ps.high; d.low = ps.low;
    d.avgPE = isNum(d.avgPrice) && isNum(d.eps) && d.eps > 0 ? d.avgPrice / d.eps : null;
    d.avgYield = div(d.dps, d.avgPrice);
    d.avgPB = isNum(d.bvps) && d.bvps > 0 ? div(d.avgPrice, d.bvps) : null;
    return d;
  });
  rows.forEach((r, i) => {
    const p = rows[i - 1];
    r.revYoY = p ? growth(p.revenue, r.revenue) : null;
    r.epsYoY = p ? growth(p.eps, r.eps) : null;
  });
  return rows;
}

export function buildQuarterly(stock) {
  const qs = stock.quarters.map(deriveRow);
  const byKey = Object.fromEntries(qs.map((q) => [q.key, q]));
  qs.forEach((q, i) => {
    const ly = byKey[`${q.fy - 1}Q${q.fq}`];
    q.revYoY = ly ? growth(ly.revenue, q.revenue) : null;
    q.epsYoY = ly && isNum(ly.eps) && ly.eps > 0 && isNum(q.eps) ? q.eps / ly.eps - 1 : null;
    q.revQoQ = i > 0 ? growth(qs[i - 1].revenue, q.revenue) : null;
    const last4 = qs.slice(Math.max(0, i - 3), i + 1);
    q.epsTTM = last4.length === 4 ? sum(last4.map((x) => x.eps)) : null;
    // 近四季每股現金流（淨利＋折舊攤銷）
    const cf4 = last4.length === 4 ? sum(last4.map((x) => (isNum(x.netIncome) && isNum(x.dep) ? x.netIncome + x.dep : null))) : null;
    q.cfTTMps = div(cf4, q.sharesOut || q.shares);
  });
  return qs;
}

// 評分與標頭會用到的彙總指標
export function summarize(stock, A, Q) {
  const last4 = Q.slice(-4), prev4 = Q.slice(-8, -4);
  const lastQ = Q[Q.length - 1] || {};
  const ttm = (k) => (last4.length === 4 ? sum(last4.map((q) => q[k])) : null);
  const ttmPrev = (k) => (prev4.length === 4 ? sum(prev4.map((q) => q[k])) : null);
  const revTTM = ttm('revenue'), niTTM = ttm('netIncome');
  const epsTTM = ttm('eps');
  const shares = lastQ.sharesOut || lastQ.shares;
  const price = stock.price;

  const A5 = A.slice(-5), A3 = A.slice(-4);
  const full5 = A5.length === 5; // 「近 5 年」指標要湊滿 5 年才算，否則標資料不足（不列入計分）
  // 計數型指標：5 年裡每一年的數字都要有，才算得出來
  const cnt5 = (get, test) => (full5 && A5.every((a) => isNum(get(a))) ? A5.filter((a) => test(get(a))).length : null);
  const peHist = full5 && A5.filter((a) => isNum(a.avgPE)).length >= 3 ? median(A5.map((a) => a.avgPE)) : null;
  const peNow = isNum(price) && isNum(epsTTM) && epsTTM > 0 ? price / epsTTM : null;
  const epsCagr3 = A3.length === 4 ? cagr(A3[0].eps, A3[3].eps, 3) : null;
  const revCagr3 = A3.length === 4 ? cagr(A3[0].revenue, A3[3].revenue, 3) : null;

  // 近一年配息：最近已公布的年度股利 or 近四季股利
  const qDiv = last4.every((q) => isNum(q.dps)) ? sum(last4.map((q) => q.dps)) : null;
  const lastADiv = [...A].reverse().find((a) => isNum(a.dps) && a.dps > 0);
  const dpsTTM = isNum(qDiv) && qDiv > 0 ? qDiv : lastADiv ? lastADiv.dps : 0;

  // 近 5 年 EPS 衰退年數：要有 6 個年度的 EPS（5 次比較）
  const A6 = A.slice(-6);
  const epsDownYears = A6.length === 6 && A6.every((a) => isNum(a.eps))
    ? A6.slice(1).filter((a, i) => a.eps < A6[i].eps).length : null;

  const avgEq = mean([lastQ.equity, (Q[Q.length - 5] || {}).equity]);
  // 金融業（銀行、保險、證券）負債比本來就高、也沒有流動比率，這兩項不列入評分
  // 台股看產業別；美股看 SEC 產業代碼 SIC 6000–6799（銀行、保險、證券），不含不動產投資信託 6798
  const financial = stock.market === 'US'
    ? (isNum(stock.sic) ? stock.sic >= 6000 && stock.sic <= 6799 && stock.sic !== 6798 : /bank|insurance|savings institution|security brokers/i.test(stock.industry || ''))
    : /金融/.test(stock.industry || '');
  // 價值線倍數：近 10 年「年均股價 ÷ 每股現金流」的中位數
  const cfMultRaw = median(A.slice(-10).map((a) => (isNum(a.avgPrice) && isNum(a.cfPS) && a.cfPS > 0 ? a.avgPrice / a.cfPS : null)));
  const cfMult = isNum(cfMultRaw) ? Math.round(cfMultRaw) : null;
  const cfTTMps = lastQ.cfTTMps;

  // 近 5 年配息年數：最新年度的股利可能還沒公告（台股多在隔年上半年才決議），這時改用往前推一年的完整 5 年
  let divYears = cnt5((a) => a.dps, (v) => v > 0), divWin = A5;
  if (!isNum(divYears) && A.length >= 6 && !isNum(A[A.length - 1].dps)) {
    divWin = A.slice(-6, -1);
    if (divWin.every((a) => isNum(a.dps))) divYears = divWin.filter((a) => a.dps > 0).length;
  }

  // ===== 金融業專用指標 =====
  const avgAssets = mean([lastQ.assets, (Q[Q.length - 5] || {}).assets]);
  const roaTTM = isNum(avgAssets) && avgAssets > 0 ? div(niTTM, avgAssets) : null;
  const roe8Years = cnt5((a) => a.roe, (v) => v > 0.08);
  const A6b = A.slice(-6);
  const bvpsCagr5 = A6b.length === 6 ? cagr(A6b[0].bvps, A6b[5].bvps, 5) : null;
  const equityRatio = div(lastQ.equity, lastQ.assets);
  const lossYears5 = cnt5((a) => a.eps, (v) => v < 0);
  const pbHist = full5 && A5.filter((a) => isNum(a.avgPB)).length >= 3 ? median(A5.map((a) => a.avgPB)) : null;
  const pbNow = isNum(lastQ.bvps) && lastQ.bvps > 0 && isNum(price) ? price / lastQ.bvps : null;
  const pbVsHist = div(pbNow, pbHist);

  // 「不適用」（na）和「資料不足」不同：不適用的指標不列入、由同面向其他指標補權重；資料不足則整個面向不給分
  const na = [], text = {};
  // 金融業：沒有「營業利益」科目，負債比、流動比率、自由現金流的概念也不適用
  // （金融業改用專用評分標準，見 config.js 的 financialDimensions）
  if (stock.unclassifiedBS) { na.push('currentRatio'); text.currentRatio = '報表未分流動'; }
  if (lastQ.negEquity) { na.push('roeTTM', 'roeStable'); text.roeTTM = '權益為負'; text.roeStable = '權益為負'; }
  let epsG = epsCagr3, revG = revCagr3;
  if (A3.length === 4 && !isNum(epsG) && A3.every((a) => isNum(a.eps))) {
    if (A3[3].eps <= 0) { epsG = -1; text.epsCagr3 = '轉為虧損'; } else { na.push('epsCagr3'); text.epsCagr3 = '由虧轉盈'; }
  }
  if (A3.length === 4 && !isNum(revG) && A3.every((a) => isNum(a.revenue))) { na.push('revCagr3'); text.revCagr3 = '無法計算'; }
  let peVsHist = div(peNow, peHist), peg = null;
  if (isNum(epsTTM) && epsTTM <= 0 && isNum(peHist)) { peVsHist = 99; text.peVsHist = '近四季虧損'; }
  if (isNum(epsTTM) && epsTTM <= 0) { peg = 99; text.peg = '近四季虧損'; }
  else if (na.includes('epsCagr3')) { na.push('peg'); text.peg = '由虧轉盈'; }
  else if (isNum(peNow) && isNum(epsG)) {
    if (epsG > 0) peg = peNow / (epsG * 100); else { peg = 99; text.peg = 'EPS 未成長'; }
  }
  if (isNum(divYears) && divWin !== A5) text.divYears = `${divYears}（${divWin[0].fy}–${divWin[4].fy}，最新年度股利未公告）`;
  return {
    na, text,
    roaTTM, roe8Years, bvpsCagr5, equityRatio, lossYears5, pbHist, pbVsHist,
    financial, cfMult, cfMultRaw, cfTTMps,
    valueLinePrice: isNum(cfTTMps) && isNum(cfMult) ? cfTTMps * cfMult : null,
    price, priceDate: stock.priceDate, shares,
    revTTM, niTTM, epsTTM,
    revYoYTTM: growth(ttmPrev('revenue'), revTTM),
    opMarginTTM: div(ttm('opIncome'), revTTM),
    grossMarginTTM: div(ttm('grossProfit'), revTTM),
    netMarginTTM: div(niTTM, revTTM),
    roeTTM: isNum(avgEq) && avgEq > 0 ? div(niTTM, avgEq) : null,
    negEquity: !!lastQ.negEquity,
    roeStable: cnt5((a) => a.roe, (v) => v > 0.10),
    revCagr3: revG, epsCagr3: epsG,
    debtRatio: lastQ.debtRatio, currentRatio: lastQ.currentRatio,
    fcfPosYears: cnt5((a) => a.fcf, (v) => v > 0),
    peNow, peHist,
    peVsHist, peg,
    pb: isNum(lastQ.bvps) && lastQ.bvps > 0 ? div(price, lastQ.bvps) : null,
    bvps: lastQ.bvps,
    dpsTTM,
    yieldTTM: div(dpsTTM, price),
    divYears,
    epsDownYears,
    years: A.length,
  };
}
