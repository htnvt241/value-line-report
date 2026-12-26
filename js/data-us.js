// 美股資料：SEC EDGAR（財報）+ Yahoo（股價），都經過自己的 Cloudflare Worker 轉送
import { CONFIG } from './config.js?v=202612260310';
import { isNum, sum, daysBetween, near, addDays } from './util.js?v=202612260310';

// 錯誤訊息寫清楚是哪一個資料來源出問題（Worker 本身、SEC、Yahoo）
const srcName = (path) => (path.startsWith('/sec/') ? 'SEC EDGAR（美股財報）' : path.startsWith('/yahoo/') ? 'Yahoo Finance（美股股價）' : '資料來源');
async function getJSON(path) {
  if (!CONFIG.WORKER_URL) throw new Error('查美股需要先部署 Cloudflare Worker，並把網址填到 js/config.js 的 WORKER_URL。');
  let r;
  try { r = await fetch(CONFIG.WORKER_URL.replace(/\/$/, '') + path); }
  catch { throw new Error('連不上 Cloudflare Worker（美股資料的轉送站）。可能是網路斷線，或 Worker 的免費額度（每天 10 萬次）用完、暫時故障；稍後再試。'); }
  if (!r.ok) {
    const src = srcName(path);
    const hint = r.status === 429 || r.status === 403 ? '查詢太頻繁被暫時擋下，請過幾分鐘再試。'
      : r.status === 404 ? '查不到這筆資料。'
      : r.status >= 500 ? '對方伺服器暫時故障，請稍後再試。' : '';
    throw new Error(`${src}回應錯誤（HTTP ${r.status}）。${hint}`);
  }
  try { return await r.json(); } catch { throw new Error(`${srcName(path)}回傳的資料格式不對，可能是暫時故障，請稍後再試。`); }
}

// 各欄位可能用到的 XBRL 科目，依優先順序
const DUR = {
  revenue: ['RevenueFromContractWithCustomerExcludingAssessedTax', 'Revenues', 'SalesRevenueNet', 'RevenueFromContractWithCustomerIncludingAssessedTax', 'SalesRevenueGoodsNet', 'RevenuesNetOfInterestExpense'],
  grossProfit: ['GrossProfit'],
  cogs: ['CostOfRevenue', 'CostOfGoodsAndServicesSold', 'CostOfGoodsSold'],
  opIncome: ['OperatingIncomeLoss'],
  pretax: ['IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest', 'IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments', 'IncomeLossFromContinuingOperationsBeforeIncomeTaxesDomestic'],
  tax: ['IncomeTaxExpenseBenefit'],
  netIncome: ['NetIncomeLoss', 'NetIncomeLossAvailableToCommonStockholdersBasic', 'ProfitLoss'],
  eps: ['EarningsPerShareDiluted', 'EarningsPerShareBasicAndDiluted', 'EarningsPerShareBasic'],
  ocf: ['NetCashProvidedByUsedInOperatingActivities', 'NetCashProvidedByUsedInOperatingActivitiesContinuingOperations'],
  capex: ['PaymentsToAcquirePropertyPlantAndEquipment', 'PaymentsToAcquireProductiveAssets', 'PaymentsForCapitalImprovements',
    'PaymentsToAcquireOtherProductiveAssets', 'PaymentsToAcquireOtherPropertyPlantAndEquipment', 'PaymentsForProceedsFromProductiveAssets'],
  interest: ['InterestExpense', 'InterestExpenseNonoperating', 'InterestExpenseDebt', 'InterestPaidNet'],
  dep: ['DepreciationDepletionAndAmortization', 'DepreciationAmortizationAndAccretionNet', 'DepreciationAndAmortization', 'Depreciation'],
  dps: ['CommonStockDividendsPerShareDeclared', 'CommonStockDividendsPerShareCashPaid'],
  wShares: ['WeightedAverageNumberOfDilutedSharesOutstanding', 'WeightedAverageNumberOfSharesOutstandingBasic'],
  buyback: ['PaymentsForRepurchaseOfCommonStock'],
  niCommon: ['NetIncomeLossAvailableToCommonStockholdersBasic'],
  // 三表勾稽檢查用（checks.js）：本期現金增減。含受限制現金（2018 年起的新準則）與舊定義分開，各自和對應的資產負債表科目比
  cashChgR: ['CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalentsPeriodIncreaseDecreaseIncludingExchangeRateEffect'],
  cashChgC: ['CashAndCashEquivalentsPeriodIncreaseDecrease'],
};
const INST = {
  assets: ['Assets'],
  liab: ['Liabilities'],
  equity: ['StockholdersEquity', 'StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest'],
  liabEq: ['LiabilitiesAndStockholdersEquity'],
  curA: ['AssetsCurrent'],
  curL: ['LiabilitiesCurrent'],
  cash: ['CashAndCashEquivalentsAtCarryingValue', 'CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents', 'Cash'],
  ltDebt: ['LongTermDebtNoncurrent', 'LongTermDebt', 'LongTermDebtAndCapitalLeaseObligations'],
  sharesOut: ['CommonStockSharesOutstanding'],
  // 盈再表用：固定資產＋長期投資＋營業租賃使用權資產
  // 洪瑞泰 Excel 用 MarketWatch（FactSet）的 Net PP&E ＋ Total Investments and Advances；FactSet 的 PP&E 含營業租賃使用權資產。
  // 'Investments' 放最後：只有沒申報其他長期投資科目的期間才用（例如 TROW 的投資組合）
  ppe: ['PropertyPlantAndEquipmentNet', 'PropertyPlantAndEquipmentAndFinanceLeaseRightOfUseAssetAfterAccumulatedDepreciationAndAmortization'],
  pref: ['PreferredStockValue', 'PreferredStockValueOutstanding', 'PreferredStockIncludingAdditionalPaidInCapitalNetOfDiscount'],
  ltInv: ['LongTermInvestments', 'MarketableSecuritiesNoncurrent', 'AvailableForSaleSecuritiesDebtSecuritiesNoncurrent', 'EquityMethodInvestments', 'Investments'],
  rou: ['OperatingLeaseRightOfUseAsset'],
  // 三表勾稽檢查用：含受限制現金的期末現金、舊定義的現金、含非控制權益的權益總額
  cashR: ['CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents'],
  cashC: ['CashAndCashEquivalentsAtCarryingValue'],
  equityAll: ['StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest'],
};

// 盈再表「常利」用的一次性損益科目（依原站校準：YUM、SBUX、MOH 2021–2026）
// 原站做法：淨利 − 一次性利益 ＋ 一次性費用，都用稅前金額直接加減（不做稅後換算）。
// 同一組裡的科目常是同一筆錢的不同揭露（例如 SBUX 的出售業務利益同時申報兩個科目、MOH 的減損也是），
// 所以每組只取絕對值最大的一個，不相加。
const ONE_TIME = {
  saleGain: ['GainLossOnSaleOfBusiness', 'DeconsolidationGainOrLossAmount', 'DisposalGroupNotDiscontinuedOperationGainLossOnDisposal',
    'GainLossOnDispositionOfIntangibleAssets'],
  assetGain: ['GainLossOnDispositionOfAssets1', 'GainLossOnDispositionOfAssets', 'GainLossOnSaleOfPropertyPlantEquipment'],
  // 「重整＋減損」合併申報的科目；和下面兩組分開申報的加總取大者
  combo: ['RestructuringSettlementAndImpairmentProvisions', 'RestructuringCostsAndAssetImpairmentCharges'],
  restr: ['RestructuringCharges', 'RestructuringCosts', 'RestructuringAndRelatedCostIncurredCost'],
  impair: ['AssetImpairmentCharges', 'GoodwillImpairmentLoss', 'GoodwillAndIntangibleAssetImpairment', 'ImpairmentOfIntangibleAssetsFinitelived',
    'ImpairmentOfIntangibleAssetsExcludingGoodwill', 'ImpairmentOfIntangibleAssetsIndefinitelivedExcludingGoodwill', 'ImpairmentOfLongLivedAssetsHeldForUse'],
};

// 同一期間有多個申報版本時（例如 AMP 2022 年淨利：2023 年報 2,559，2024 年因保險新準則追溯改成 3,149），
// 用「最早申報」的版本＝當年第一次公布的數字（原站背後的資料商也是這樣）。dur＝損益／現金流，inst＝資產負債表。
export const US_OPTS = { original: { dur: true, inst: false } };

function factsOf(gaap, concept) {
  const c = gaap[concept];
  if (!c) return [];
  // 有些公司同一科目分在多個單位（例如 EPS 同時有 pure 和 USD/shares），全部合併
  return Object.values(c.units).flat().filter((f) => isNum(f.val));
}
// 依優先順序合併：同一期間取第一個有值的科目；同科目同期間取最新申報
function merged(gaap, concepts, instant, pickMax) {
  const out = new Map();
  const orig = instant ? US_OPTS.original.inst : US_OPTS.original.dur;
  for (const concept of concepts) {
    const seen = new Map();
    for (const f of factsOf(gaap, concept)) {
      if (instant ? f.start : !f.start) continue;
      const k = (f.start || '') + '|' + f.end;
      const prev = seen.get(k);
      // 同期間優先用 10-K／10-Q 的數字：8-K 等其他表格重複揭露的同一數字（例如 KO 2022 年報數字也出現在 8-K）不可蓋掉正式財報，
      // 否則會因為「不是 10-K」而整個會計年度被略過
      const rank = (x) => (/^10-[KQ]/.test(x.form || '') ? 1 : 0);
      if (!prev || rank(f) > rank(prev) || (rank(f) === rank(prev) && (orig ? f.filed < prev.filed : f.filed > prev.filed))) seen.set(k, f);
    }
    for (const [k, f] of seen) if (!out.has(k) || (pickMax && Math.abs(f.val) > Math.abs(out.get(k).val))) out.set(k, f);
  }
  return [...out.values()];
}
const findDur = (facts, s, e) => {
  let best = null;
  for (const f of facts) if (near(f.start, s) && near(f.end, e) && (!best || f.filed > best.filed)) best = f;
  return best ? best.val : null;
};
const findInst = (facts, e) => {
  let best = null;
  for (const f of facts) if (near(f.end, e, 10) && (!best || Math.abs(daysBetween(f.end, e)) < Math.abs(daysBetween(best.end, e)))) best = f;
  return best ? best.val : null;
};
const fyLabel = (end) => {
  const y = +end.slice(0, 4), m = +end.slice(5, 7), d = +end.slice(8, 10);
  return m === 1 && d <= 10 ? y - 1 : y; // 52/53 週制在 1 月初結束的，算前一年
};

// 股數單位錯誤修正：有些公司申報時把「751.8 百萬股」寫成 751.8（例如 MCD 2024 年起）。
// 用「淨利 ÷ EPS」推算的股數交叉檢查，差到 1000 倍以上就把單位補回去。
function fixShareScale(rows) {
  const implied = (r) => (isNum(r.netIncome) && isNum(r.eps) && Math.abs(r.eps) > 0.01 ? Math.abs(r.netIncome / r.eps) : null);
  // 找一個可信的參考股數（有 implied 的列取中位數）
  const refs = rows.map(implied).filter(isNum).sort((a, b) => a - b);
  const ref = refs.length ? refs[Math.floor(refs.length / 2)] : null;
  for (const r of rows) {
    const base = implied(r) || ref;
    for (const k of ['shares', 'sharesOut']) {
      const v = r[k];
      if (!isNum(v) || !isNum(base) || v <= 0) continue;
      const ratio = base / v;
      if (ratio > 300) r[k] = v * Math.pow(10, Math.round(Math.log10(ratio) / 3) * 3);
      else if (ratio < 1 / 300) r[k] = v / Math.pow(10, Math.round(Math.log10(1 / ratio) / 3) * 3);
    }
  }
}

// 股票分割調整：SEC 舊年度的 EPS、股利、股數是「當時」的數字（例如 Apple 2020 年 1 拆 4 前）。
// 偵測股數突然跳成約 1.5 倍以上（或縮成 2/3 以下），把之前的每股數字換算成現在的基準。
const SPLITS = [1.5, 2, 3, 4, 5, 7, 8, 10, 15, 20];
function adjustSplits(rows) {
  for (let i = rows.length - 1; i > 0; i--) {
    const a = rows[i - 1].shares, b = rows[i].shares;
    if (!isNum(a) || !isNum(b) || a <= 0) continue;
    const r = b / a;
    let f = null;
    if (r >= 1.4) f = SPLITS.find((x) => Math.abs(r / x - 1) < 0.15);
    else if (r <= 0.7) { const x = SPLITS.find((x) => Math.abs((1 / r) / x - 1) < 0.15); if (x) f = 1 / x; }
    if (!f) continue;
    for (let j = 0; j < i; j++) {
      const row = rows[j];
      if (isNum(row.shares)) row.shares *= f;
      if (isNum(row.eps)) row.eps /= f;
      if (isNum(row.dps)) row.dps /= f;
      if (isNum(row.sharesOut)) row.sharesOut *= f;
    }
  }
}

// 近 11 年日股價（Yahoo 的收盤價、配息都已按分割調整）＋除息、分割事件
async function loadUSDaily(sym) {
  const j = await getJSON(`/yahoo/chart/${encodeURIComponent(sym)}?range=10y&interval=1d&events=div%7Csplit`);
  const res = j && j.chart && j.chart.result && j.chart.result[0];
  if (!res) return null;
  const d10 = (t) => new Date(t * 1000).toISOString().slice(0, 10);
  const qd = res.indicators.quote[0];
  const daily = [];
  (res.timestamp || []).forEach((t, i) => { if (qd.close[i] > 0) daily.push([d10(t), +qd.close[i].toFixed(4)]); });
  const ev = res.events || {};
  const divEvents = [
    ...Object.values(ev.dividends || {}).map((d) => ({ date: d10(d.date), cash: d.amount, ratio: 1 })),
    // 分割只做標示（價格、配息已調整過，不再乘倍數）
    ...Object.values(ev.splits || {}).map((s) => ({ date: d10(s.date), cash: 0, ratio: 1, split: `${s.numerator}:${s.denominator}` })),
  ].sort((a, b) => (a.date < b.date ? -1 : 1));
  return { daily, divEvents };
}

export async function loadUS(input) {
  const sym = input.toUpperCase().replace(/\./g, '-');
  const tickers = await getJSON('/sec/tickers');
  const hit = Object.values(tickers).find((t) => t.ticker.toUpperCase() === sym);
  if (!hit) throw new Error(`在 SEC 名單裡找不到 ${input}。請確認是美股代號（例如 AAPL、MSFT）。`);
  const cik = String(hit.cik_str).padStart(10, '0');
  const [factsJ, subs, chart, dchart] = await Promise.all([
    getJSON(`/sec/facts/CIK${cik}`),
    getJSON(`/sec/submissions/CIK${cik}`).catch(() => ({})),
    getJSON(`/yahoo/chart/${encodeURIComponent(sym)}?range=max&interval=1mo&events=div%7Csplit`).catch(() => null),
    loadUSDaily(sym).catch(() => null),
  ]);
  const gaap = (factsJ.facts && factsJ.facts['us-gaap']) || {};
  const dei = (factsJ.facts && factsJ.facts.dei) || {};
  if (!Object.keys(gaap).length) throw new Error(`${input} 在 SEC 沒有 US-GAAP 財報資料（可能是外國公司，用 20-F / IFRS 申報）。`);

  const D = {}, I = {};
  // 折舊攤銷：有些公司另有只含部分項目的科目（例如 MCD），同期間取最大的那個
  // 資本支出：不同年度可能換科目名稱（例如 Verizon、Lilly 用 Other 開頭的科目），同期間取最大的
  for (const k in DUR) D[k] = merged(gaap, DUR[k], false, k === 'dep' || k === 'capex');
  for (const k in INST) I[k] = merged(gaap, INST[k], true);
  const deiShares = merged(dei, ['EntityCommonStockSharesOutstanding'], true);

  // 1) 找出各會計年度（約一年期的期間）
  const fyMap = new Map();
  for (const k of ['revenue', 'netIncome', 'eps', 'ocf']) {
    for (const f of D[k]) {
      const len = daysBetween(f.start, f.end);
      if (len < 350 || len > 380) continue;
      // 只採用年報（10-K）裡的全年數字；季報裡的「近十二個月」數字（例如 Amazon 揭露的 TTM 現金流）不能當成會計年度
      if (!(f.fp === 'FY' && /^10-K/.test(f.form || ''))) continue;
      const label = fyLabel(f.end);
      if (!fyMap.has(label)) fyMap.set(label, { fy: label, start: f.start, end: f.end });
    }
  }
  const fiscal = [...fyMap.values()].sort((a, b) => a.fy - b.fy);
  if (!fiscal.length) {
    const anyQ = D.revenue.length || D.netIncome.length;
    throw new Error(anyQ
      ? `${input} 在 SEC 的申報主體只有不到一年的資料，通常是公司剛重組、改由新的母公司申報（例如 2026 年的 ExxonMobil），舊年度的財報在原本的主體名下，目前無法自動銜接。`
      : 'SEC 資料裡找不到年度財報。');
  }
  // 尚未結束的當前年度
  const lastFY = fiscal[fiscal.length - 1];
  const curStart = addDays(lastFY.end, 1);
  fiscal.push({ fy: lastFY.fy + 1, start: curStart, end: addDays(curStart, 364), partial: true });

  // 2) 每個年度裡的季底日期（用 3/6/9 個月期間推出來）
  for (const F of fiscal) {
    F.qEnd = {};
    for (const k of ['revenue', 'netIncome', 'eps', 'ocf']) {
      for (const f of D[k]) {
        const len = daysBetween(f.start, f.end);
        const inFY = daysBetween(F.start, f.end) > 0 && daysBetween(f.end, F.end) >= -7;
        if (!inFY) continue;
        let q = null;
        if (near(f.start, F.start)) q = Math.round(len / 91.3);
        else if (len >= 80 && len <= 100) q = Math.round(daysBetween(F.start, f.end) / 91.3);
        if (q >= 1 && q <= 3 && !F.qEnd[q]) F.qEnd[q] = f.end;
      }
    }
    if (!F.partial) F.qEnd[4] = F.end;
  }

  // 3) 單季數值：有 3 個月期間就直接用，否則用累計數相減
  const qVal = (facts, F, q, noDiff) => {
    const e = F.qEnd[q];
    if (!e) return null;
    const s = q === 1 ? F.start : F.qEnd[q - 1] ? addDays(F.qEnd[q - 1], 1) : null;
    if (s) { const v = findDur(facts, s, e); if (isNum(v)) return v; }
    const ytd = findDur(facts, F.start, e);
    if (q === 1 || noDiff) return ytd; // 股數是平均值，不能相減
    const prevE = F.qEnd[q - 1];
    if (!isNum(ytd) || !prevE) return null;
    // 前面各季加總
    const prevYtd = findDur(facts, F.start, prevE);
    if (isNum(prevYtd)) return ytd - prevYtd;
    const parts = [];
    for (let k = 1; k < q; k++) parts.push(qVal(facts, F, k));
    const p = sum(parts);
    return isNum(p) ? ytd - p : null;
  };

  const instRow = (e) => {
    const r = {};
    for (const k in I) r[k] = findInst(I[k], e);
    r.liabRep = isNum(r.liab);
    if (!isNum(r.liab) && isNum(r.liabEq) && isNum(r.equity)) r.liab = r.liabEq - r.equity;
    return r;
  };
  const durRow = (get) => {
    const r = {};
    for (const k in DUR) r[k] = get(D[k], k === 'wShares');
    r.gpReported = isNum(r.grossProfit); // 勾稽檢查只檢查公司自己申報的毛利（下面推算的不算）
    if (!isNum(r.grossProfit) && isNum(r.revenue) && isNum(r.cogs)) r.grossProfit = r.revenue - r.cogs;
    // 沒有申報「營業利益」的公司（例如嬌生、Lilly）：用 稅前淨利＋利息費用 估算（即稅前息前利益）
    if (!isNum(r.opIncome) && isNum(r.pretax)) r.opIncome = r.pretax + (isNum(r.interest) ? Math.abs(r.interest) : 0);
    return r;
  };
  const build = (base, dur, inst) => ({
    ...base,
    revenue: dur.revenue, grossProfit: dur.grossProfit, opIncome: dur.opIncome, pretax: dur.pretax, tax: dur.tax,
    netIncome: dur.netIncome, eps: dur.eps, ocf: dur.ocf, capex: dur.capex, dep: dur.dep, dps: dur.dps,
    assets: inst.assets, liab: inst.liab, equity: inst.equity, curA: inst.curA, curL: inst.curL,
    cash: inst.cash, ltDebt: inst.ltDebt,
    shares: isNum(dur.wShares) ? dur.wShares : inst.sharesOut,
    buyback: dur.buyback,
    // 盈再表用：普通股股東的淨利與權益（扣除特別股，例如 JPM）
    niCommon: isNum(dur.niCommon) ? dur.niCommon : null,
    equityCommon: isNum(inst.equity) ? inst.equity - (isNum(inst.pref) ? inst.pref : 0) : null,
    ltAssets: isNum(inst.ppe) || isNum(inst.ltInv) ? (inst.ppe || 0) + (inst.ltInv || 0) + (inst.rou || 0) : null,
    rou: isNum(inst.rou) ? inst.rou : null, // 2019 年新租賃會計準則才開始有，盈再率兩端都有才算進去（yrz.js）
    chk: {
      liabEq: inst.liabEq, equityAll: inst.equityAll, liabReported: !!inst.liabRep,
      cogs: dur.cogs, gpReported: dur.gpReported,
      cashR: inst.cashR, cashC: inst.cashC, cashChgR: dur.cashChgR, cashChgC: dur.cashChgC,
    },
  });

  // 一次性損益（盈再表常利用）：正數＝要從淨利扣掉的金額（利益為正、費用為負）
  const OT = {};
  for (const g in ONE_TIME) OT[g] = ONE_TIME[g].map((c) => merged(gaap, [c], false)).filter((a) => a.length);
  const nonRecurring = (get) => {
    const pick = (g) => {
      let best = null;
      for (const facts of OT[g]) { const v = get(facts); if (isNum(v) && (best === null || Math.abs(v) > Math.abs(best))) best = v; }
      return best || 0;
    };
    const charges = Math.max(pick('combo'), pick('restr') + pick('impair'));
    return pick('saleGain') + pick('assetGain') - charges;
  };
  // 年初到第 q 季的累計一次性損益。完整年度的第 4 季用年報（10-K）全年數字：季報有、年報沒列的項目不算（與原站一致）。
  // 季報某季沒申報的科目：沿用前一季的累計數，再加上該季單季數字（若有）。
  const otCum = (F, q) => {
    if (q === 0) return 0;
    if (q === 4 && !F.partial) return nonRecurring((facts) => findDur(facts, F.start, F.end));
    return nonRecurring((facts) => {
      let cum = 0;
      for (let k = 1; k <= q; k++) {
        const e = F.qEnd[k];
        if (!e) return null;
        const ytd = findDur(facts, F.start, e);
        const s = k === 1 ? F.start : F.qEnd[k - 1] ? addDays(F.qEnd[k - 1], 1) : null;
        const m = s ? findDur(facts, s, e) : null;
        cum = isNum(ytd) ? ytd : cum + (isNum(m) ? m : 0);
      }
      return cum;
    });
  };

  const quarters = [];
  for (const F of fiscal) {
    for (let q = 1; q <= 4; q++) {
      if (!F.qEnd[q]) continue;
      const row = build({ key: `${F.fy}Q${q}`, fy: F.fy, fq: q, end: F.qEnd[q] },
        durRow((facts, noDiff) => qVal(facts, F, q, noDiff)), instRow(F.qEnd[q]));
      row.nonRec = otCum(F, q) - otCum(F, q - 1);
      if (isNum(row.revenue) || isNum(row.netIncome)) quarters.push(row);
    }
  }
  // 季報常沒申報營業租賃使用權資產（例如 CASY 只在年報申報）：沿用一年內最近一次的數字，盈再率的 t 列才不會漏算
  let lastRou = null;
  for (const q of quarters) {
    if (isNum(q.rou)) { lastRou = q; continue; }
    if (lastRou && daysBetween(lastRou.end, q.end) <= 370 && isNum(q.ltAssets)) { q.rou = lastRou.rou; q.ltAssets += lastRou.rou; }
  }
  const annual = fiscal.filter((F) => !F.partial).map((F) => {
    const row = build({ fy: F.fy, start: F.start, end: F.end }, durRow((facts) => findDur(facts, F.start, F.end)), instRow(F.end));
    row.nonRec = nonRecurring((facts) => findDur(facts, F.start, F.end));
    return row;
  });

  fixShareScale(annual);
  fixShareScale(quarters);
  // EPS 只按股票類別分開申報（例如 Visa 的 A/B/C 股）時，用 淨利 ÷ 股數 推算
  for (const r of [...annual, ...quarters]) if (!isNum(r.eps) && isNum(r.netIncome) && isNum(r.shares) && r.shares > 0) { r.eps = r.netIncome / r.shares; r.epsDerived = true; }
  adjustSplits(annual);
  adjustSplits(quarters);

  // 股價 → 月資料；配息補值
  const monthly = [];
  let price = null, priceDate = null, yDivs = [];
  if (chart && chart.chart && chart.chart.result) {
    const res = chart.chart.result[0];
    const qd = res.indicators.quote[0];
    (res.timestamp || []).forEach((t, i) => {
      if (!(qd.close[i] > 0)) return;
      const d = new Date(t * 1000).toISOString().slice(0, 10);
      monthly.push({ ym: d.slice(0, 7), date: d, close: qd.close[i], high: qd.high[i], low: qd.low[i] });
    });
    price = res.meta.regularMarketPrice; priceDate = new Date(res.meta.regularMarketTime * 1000).toISOString().slice(0, 10);
    yDivs = Object.values((res.events && res.events.dividends) || {}).map((d) => ({ date: new Date(d.date * 1000).toISOString().slice(0, 10), amount: d.amount }));
  }
  for (const a of annual) {
    if (!isNum(a.dps)) {
      const ds = yDivs.filter((d) => d.date >= a.start && d.date <= a.end);
      // Yahoo 抓的是全部歷史配息；有抓到股價資料、該年度卻沒有配息紀錄，就是當年沒配息（例如 Amazon、Tesla）
      a.dps = ds.length ? ds.reduce((s, d) => s + d.amount, 0) : (monthly.length && a.start >= monthly[0].date ? 0 : null);
    }
  }
  // 最新流通股數
  const lastShares = deiShares.sort((a, b) => (a.end < b.end ? 1 : -1))[0];
  if (lastShares && quarters.length) { quarters[quarters.length - 1].sharesOut = lastShares.val; fixShareScale(quarters); }

  const startYear = new Date().getFullYear() - CONFIG.HISTORY_YEARS;
  const lastFiled = (subs.filings && subs.filings.recent && subs.filings.recent.filingDate || [])
    .filter((d, i) => /^10-[KQ]/.test(subs.filings.recent.form[i])).sort().pop() || null;
  // 日股價只有近 10 年；更早的配息、分割用月資料的事件補上（還原股價表往前到 16 年）
  const dc = dchart || { daily: [], divEvents: [] };
  const firstDaily = dc.daily.length ? dc.daily[0][0] : '9999';
  const mev = (chart && chart.chart && chart.chart.result && chart.chart.result[0].events) || {};
  const d10 = (t) => new Date(t * 1000).toISOString().slice(0, 10);
  const olderEvents = [
    ...Object.values(mev.dividends || {}).map((d) => ({ date: d10(d.date), cash: d.amount, ratio: 1 })),
    ...Object.values(mev.splits || {}).map((x) => ({ date: d10(x.date), cash: 0, ratio: 1, split: `${x.numerator}:${x.denominator}` })),
  ].filter((e) => e.date < firstDaily);
  dc.divEvents = [...olderEvents, ...dc.divEvents].sort((a, b) => (a.date < b.date ? -1 : 1));
  const warn = [];
  if (!chart) warn.push('Yahoo Finance 月股價暫時取不到');
  if (!dchart) warn.push('Yahoo Finance 日股價暫時取不到，股價圖、還原股價不完整');
  return {
    ...dc, priceSplitAdjusted: true, lastFiled, warn,
    market: 'US', ticker: sym, cik, name: factsJ.entityName || subs.name || sym,
    industry: subs.sicDescription || '', sic: subs.sic ? +subs.sic : null, exchange: (subs.exchanges || [])[0] || '',
    currency: 'USD', moneyUnit: 'mil',
    // 資產負債表不分流動／非流動的公司（例如 Deere、部分公用事業）：流動比率不適用
    unclassifiedBS: !I.curA.length && !I.curL.length,
    price, priceDate, monthly: monthly.filter((m) => +m.ym.slice(0, 4) >= startYear),
    quarters: quarters.filter((q) => q.fy >= startYear),
    annual: annual.filter((a) => a.fy >= startYear),
    fiscalYearEnd: subs.fiscalYearEnd || '',
    notes: ['資料來源：SEC EDGAR（XBRL 財報）、Yahoo Finance（股價）。', '第 4 季數字＝全年減前三季；現金流量為累計數相減。', '會計年度以年度結束日所在年份標示（例如 Apple 2026 年 9 月結束的年度＝FY2026）。'],
  };
}

// ===== 快取檢查：SEC 上有沒有比快取更新的 10-K／10-Q =====
export async function probeUS(stock) {
  const subs = await getJSON(`/sec/submissions/CIK${stock.cik}`);
  const r = subs.filings && subs.filings.recent;
  if (!r) return false;
  const latest = r.filingDate.filter((d, i) => /^10-[KQ]/.test(r.form[i])).sort().pop() || null;
  return !!latest && !!stock.lastFiled && latest <= stock.lastFiled;
}
// 重抓股價（日、月）與配息
export async function refreshUSPrice(stock) {
  const sym = stock.ticker;
  const [d, chart] = await Promise.all([
    loadUSDaily(sym),
    getJSON(`/yahoo/chart/${encodeURIComponent(sym)}?range=2y&interval=1mo&events=div`).catch(() => null),
  ]);
  if (d) { stock.daily = d.daily; stock.divEvents = d.divEvents; }
  if (d && chart) stock.warn = [];
  const res = chart && chart.chart && chart.chart.result && chart.chart.result[0];
  if (res) {
    const qd = res.indicators.quote[0];
    (res.timestamp || []).forEach((t, i) => {
      if (!(qd.close[i] > 0)) return;
      const dt = new Date(t * 1000).toISOString().slice(0, 10), ym = dt.slice(0, 7);
      const row = { ym, date: dt, close: qd.close[i], high: qd.high[i], low: qd.low[i] };
      const k = stock.monthly.findIndex((m) => m.ym === ym);
      if (k >= 0) stock.monthly[k] = row; else stock.monthly.push(row);
    });
    stock.price = res.meta.regularMarketPrice;
    stock.priceDate = new Date(res.meta.regularMarketTime * 1000).toISOString().slice(0, 10);
  }
}
