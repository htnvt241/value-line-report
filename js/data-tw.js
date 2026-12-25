// 台股資料：直接從 FinMind 抓（FinMind 允許瀏覽器直接呼叫，不需要 Worker）
import { CONFIG } from './config.js?v=202612250715';
import { isNum, sum, addDays } from './util.js?v=202612250715';
import { issuedShares, detectSplit, adjustQuarters, splitFactor } from './twsplit.js?v=202612250715';

export async function fm(dataset, id, start, token) {
  const u = new URL(CONFIG.FINMIND_URL);
  u.searchParams.set('dataset', dataset);
  if (id) u.searchParams.set('data_id', id);
  if (start) u.searchParams.set('start_date', start);
  if (token) u.searchParams.set('token', token);
  let r;
  try { r = await fetch(u); }
  catch {
    // 額度用完時 FinMind 回應沒有允許跨網站讀取的標頭，瀏覽器只會顯示 Failed to fetch
    throw new Error('連不上 FinMind，最常見的原因是免費查詢額度用完了（每小時約 300 次，一份報告用 7 次），通常一小時內會恢復。若常遇到，可到 FinMind 註冊免費帳號，在右上角「設定」填入 token。');
  }
  let j;
  try { j = await r.json(); } catch { throw new Error(`FinMind ${dataset} 回傳格式錯誤（HTTP ${r.status}）`); }
  if (j.status !== 200) {
    const msg = String(j.msg || '');
    if (/limit|upper/i.test(msg)) throw new Error('FinMind 免費查詢次數已達上限（每小時約 300 次）。可稍後再試，或到 FinMind 註冊免費帳號後在「設定」填入 token。');
    throw new Error(`FinMind ${dataset}：${msg}`);
  }
  return j.data || [];
}

function pivot(rows) {
  const m = new Map();
  for (const r of rows) {
    if (!m.has(r.date)) m.set(r.date, {});
    m.get(r.date)[r.type] = r.value;
  }
  return m;
}

const qOf = (date) => ({ fy: +date.slice(0, 4), fq: Math.round(+date.slice(5, 7) / 3) });
const pick = (o, ...keys) => { for (const k of keys) if (o && isNum(o[k])) return o[k]; return null; };
// 各項有一個以上有值就加總（缺的當 0），全部沒有就是 null
const sumAny = (vals) => (vals.some(isNum) ? vals.reduce((a, v) => a + (isNum(v) ? v : 0), 0) : null);
const LT_KEYS = ['PropertyPlantAndEquipment', 'InvestmentAccountedForUsingEquityMethod',
  'NonCurrentFinancialAssetsAtFairvalueThroughProfitOrLoss', 'FinancialAssetsAtFairvalueThroughOtherComprehensiveIncomeNonCurrent',
  'FinancialAssetsAtAmortizedCostNonCurrent'];

// issued：已發行股數（批次直接傳入；網頁沒傳就讀 data/tw-shares.json）
// opts.revStart：月營收從哪一天開始抓（批次用來抓長期歷史；網頁預設只抓近 7 年）
export async function loadTW(id, token, issued, opts = {}) {
  const y0 = new Date().getFullYear() - CONFIG.HISTORY_YEARS;
  const start = `${y0}-01-01`;
  if (issued === undefined) issued = await issuedShares(id);
  const [info, is, bs, cf, priceRaw, dvRaw, mrev] = await Promise.all([
    fm('TaiwanStockInfo', id, null, token),
    fm('TaiwanStockFinancialStatements', id, start, token),
    fm('TaiwanStockBalanceSheet', id, start, token),
    fm('TaiwanStockCashFlowsStatement', id, `${y0 - 1}-01-01`, token),
    fm('TaiwanStockPrice', id, start, token),
    fm('TaiwanStockDividend', id, start, token),
    // 近 7 年：規則推估回頭驗證（backtest-est.js）要驗證 5 個年度，需要「被驗證那一期」和「去年同期」的月營收（同一次查詢，不多耗額度）
    fm('TaiwanStockMonthRevenue', id, opts.revStart || `${new Date().getFullYear() - 7}-01-01`, token),
  ]);
  if (!is.length) throw new Error(`找不到 ${id} 的財報資料。請確認代號正確（例如 2330）。ETF、權證沒有財報。`);

  const ISm = pivot(is), BSm = pivot(bs), CFm = pivot(cf);

  // 現金流量表是「當年度累計」→ 拆成單季
  const cfCum = (date, key) => pick(CFm.get(date), key);
  const cfQ = (date, key) => {
    const v = cfCum(date, key);
    if (!isNum(v)) return null;
    const { fy, fq } = qOf(date);
    if (fq === 1) return v;
    const prevDate = `${fy}-${['03-31', '06-30', '09-30'][fq - 2]}`;
    const pv = cfCum(prevDate, key);
    return isNum(pv) ? v - pv : null;
  };

  const dates = [...ISm.keys()].sort();
  const quarters = dates.map((date) => {
    const I = ISm.get(date), B = BSm.get(date) || {};
    const { fy, fq } = qOf(date);
    const ordinary = pick(B, 'OrdinaryShare', 'CapitalStock');
    const capex = cfQ(date, 'PropertyAndPlantAndEquipment');
    const depr = cfQ(date, 'Depreciation'), amort = cfQ(date, 'AmortizationExpense');
    return {
      key: `${fy}Q${fq}`, fy, fq, end: date,
      revenue: pick(I, 'Revenue'),
      grossProfit: pick(I, 'GrossProfit'),
      opIncome: pick(I, 'OperatingIncome'),
      pretax: pick(I, 'PreTaxIncome'),
      nonop: pick(I, 'TotalNonoperatingIncomeAndExpense'),
      tax: pick(I, 'TAX'),
      netIncome: pick(I, 'EquityAttributableToOwnersOfParent', 'IncomeAfterTaxes'),
      eps: pick(I, 'EPS'),
      ocf: cfQ(date, 'CashFlowsFromOperatingActivities'),
      capex: isNum(capex) ? -capex : null,
      dep: isNum(depr) ? depr + (isNum(amort) ? amort : 0) : null,
      assets: pick(B, 'TotalAssets'),
      liab: pick(B, 'Liabilities'),
      equity: pick(B, 'EquityAttributableToOwnersOfParent', 'Equity'),
      curA: pick(B, 'CurrentAssets'),
      curL: pick(B, 'CurrentLiabilities'),
      cash: pick(B, 'CashAndCashEquivalents'),
      ltDebt: (pick(B, 'LongtermBorrowings') || 0) + (pick(B, 'BondsPayable') || 0),
      shares: isNum(ordinary) ? ordinary / 10 : null, // 先當面額 10 元；面額不同的在下面 adjustQuarters 換算
      dps: null,
      // 盈再表用：長期投資＋固定資產（不動產廠房設備、權益法投資、非流動金融資產）
      ltAssets: sumAny(LT_KEYS.map((k) => pick(B, k))),
      // 三表勾稽檢查用（checks.js）：權益總額（含非控制權益）、營業成本、稅後淨利（含非控制權益）、
      // 現金流量表的稅前淨利與本期現金增減（單季）
      chk: {
        equityAll: pick(B, 'Equity', 'TotalEquity'),
        cogs: pick(I, 'CostOfGoodsSold'),
        niAll: pick(I, 'IncomeAfterTaxes'),
        cfPretax: cfQ(date, 'NetIncomeBeforeTax'),
        cfCashChg: cfQ(date, 'CashBalancesIncrease'),
      },
    };
  });
  // 台股報表會省略金額為 0 的科目：有營業現金流、卻沒有「取得不動產廠房設備」這行（例如營建業），資本支出視為 0
  for (const q of quarters) if (isNum(q.ocf) && !isNum(q.capex) && CFm.has(q.end)) q.capex = 0;
  // 股數缺的話用 淨利 ÷ EPS 估
  for (const q of quarters) {
    if (!isNum(q.shares) && isNum(q.netIncome) && isNum(q.eps) && q.eps !== 0) q.shares = q.netIncome / q.eps;
  }

  // 面額不是 10 元（股票分割）：股數、EPS、股價、股利都換成今天的面額（twsplit.js）
  const sp = detectSplit(quarters, priceRaw.filter((p) => p.close > 0), issued);
  adjustQuarters(quarters, sp);
  const price = sp.splits.length ? priceRaw.map((p) => {
    const f = splitFactor(sp.splits, p.date);
    return f === 1 ? p : { ...p, close: p.close / f, max: p.max / f, min: p.min / f };
  }) : priceRaw;
  const exDate = (d) => [d.CashExDividendTradingDate, d.StockExDividendTradingDate, d.date].find((x) => /^\d{4}-\d\d-\d\d$/.test(x || '')) || '';
  const dv = sp.splits.length ? dvRaw.map((d) => {
    const f = splitFactor(sp.splits, exDate(d));
    return { ...d, CashEarningsDistribution: (d.CashEarningsDistribution || 0) / f, CashStatutorySurplus: (d.CashStatutorySurplus || 0) / f };
  }) : dvRaw;
  // 除權當時的面額（股票股利 X 元＝每股配 X ÷ 面額 股）
  const parAt = (date) => (10 / sp.k) * splitFactor(sp.splits, date);

  // 股利：依「股利所屬期間」歸到年度 / 季度
  const dpsFY = {}, dpsQ = {};
  for (const d of dv) {
    const cash = (d.CashEarningsDistribution || 0) + (d.CashStatutorySurplus || 0);
    const stock = (d.StockEarningsDistribution || 0) + (d.StockStatutorySurplus || 0);
    const m = String(d.year || '').match(/(\d+)年/);
    if (!m) continue;
    const fy = +m[1] + 1911;
    dpsFY[fy] = dpsFY[fy] || { cash: 0, stock: 0 };
    dpsFY[fy].cash += cash; dpsFY[fy].stock += stock;
    const s = String(d.year);
    let fq = null;
    const qm = s.match(/第(\d)季/);
    if (qm) fq = +qm[1]; else if (/上半年/.test(s)) fq = 2; else if (/下半年/.test(s)) fq = 4;
    if (fq) dpsQ[`${fy}Q${fq}`] = (dpsQ[`${fy}Q${fq}`] || 0) + cash;
  }
  for (const q of quarters) if (q.key in dpsQ) q.dps = dpsQ[q.key];

  // 除權息事件（盈再表的還原股價、配息率用）：現金股利看除息日、股票股利看除權日
  const divEvents = [];
  for (const d of dv) {
    const cash = (d.CashEarningsDistribution || 0) + (d.CashStatutorySurplus || 0);
    const stk = (d.StockEarningsDistribution || 0) + (d.StockStatutorySurplus || 0);
    const cd = /^\d{4}-\d\d-\d\d$/.test(d.CashExDividendTradingDate || '') ? d.CashExDividendTradingDate : null;
    const sd = /^\d{4}-\d\d-\d\d$/.test(d.StockExDividendTradingDate || '') ? d.StockExDividendTradingDate : null;
    // pay＝發放日：盈再表的配息率依發放日歸年度（和 Excel 現金流量表、原站一致）；還原股價仍用除息日 date
    const pd = /^\d{4}-\d\d-\d\d$/.test(d.CashDividendPaymentDate || '') ? d.CashDividendPaymentDate : null;
    if (cash > 0 && cd) divEvents.push({ date: cd, cash, ratio: 1, pay: pd });
    // 股票股利 X 元＝每股配 X ÷ 面額 股（一般面額 10 元）
    if (stk > 0 && sd) divEvents.push({ date: sd, cash: 0, ratio: 1 + stk / parAt(sd), stockDiv: stk });
  }
  divEvents.sort((a, b) => (a.date < b.date ? -1 : 1));

  // 年度：四季加總（流量）、第四季數字（存量）
  const annual = [];
  const fys = [...new Set(quarters.map((q) => q.fy))].sort();
  for (const fy of fys) {
    const qs = quarters.filter((q) => q.fy === fy);
    if (qs.length !== 4) continue;
    const q4 = qs.find((q) => q.fq === 4);
    const flow = (k) => sum(qs.map((q) => q[k]));
    annual.push({
      fy, start: `${fy}-01-01`, end: `${fy}-12-31`,
      revenue: flow('revenue'), grossProfit: flow('grossProfit'), opIncome: flow('opIncome'),
      pretax: flow('pretax'), tax: flow('tax'), netIncome: flow('netIncome'), eps: flow('eps'),
      ocf: flow('ocf'), capex: flow('capex'), dep: flow('dep'),
      assets: q4.assets, liab: q4.liab, equity: q4.equity, curA: q4.curA, curL: q4.curL,
      cash: q4.cash, ltDebt: q4.ltDebt, shares: q4.shares,
      dps: dpsFY[fy] ? dpsFY[fy].cash : (fy < new Date().getFullYear() - 1 ? 0 : null),
      stockDiv: dpsFY[fy] ? dpsFY[fy].stock : 0,
    });
  }

  // 股價 → 月資料
  const monthly = [];
  for (const p of price) {
    if (!(p.close > 0)) continue;
    const ym = p.date.slice(0, 7);
    let m = monthly[monthly.length - 1];
    if (!m || m.ym !== ym) { m = { ym, date: p.date, close: p.close, high: p.max, low: p.min }; monthly.push(m); }
    else { m.date = p.date; m.close = p.close; m.high = Math.max(m.high, p.max); m.low = Math.min(m.low, p.min); }
  }
  const last = price.filter((p) => p.close > 0).pop();
  // 日股價（盈再表的股價圖、還原股價用）：保留抓到的全部（約 16 年）
  const daily = price.filter((p) => p.close > 0).map((p) => [p.date, p.close]);

  const inf = info.find((r) => !/電子工業/.test(r.industry_category)) || info[0] || {};
  return {
    market: 'TW', ticker: id, name: inf.stock_name || id,
    industry: inf.industry_category || '', exchange: inf.type === 'tpex' ? '上櫃' : inf.type === 'twse' ? '上市' : (inf.type || ''),
    currency: 'TWD', moneyUnit: 'yi', // 金額以「億元」顯示
    price: last ? last.close : null, priceDate: last ? last.date : null,
    monthly, quarters, annual, daily, divEvents, priceSplitAdjusted: false, parK: sp.k, splits: sp.splits,
    lastDivDate: dv.map((d) => d.date).filter(Boolean).sort().pop() || null,
    monthRevenue: mrev.map((r) => ({ y: r.revenue_year, m: r.revenue_month, revenue: r.revenue })),
    notes: ['資料來源：FinMind（台灣證交所 / 公開資訊觀測站）。', '淨利、EPS、每股淨值以「歸屬母公司業主」為準。', ...(sp.k !== 1 ? [`每股面額 ${10 / sp.k} 元（不是 10 元）；分割前的股價、EPS、股利已換算成目前面額。`] : []), '股利依「股利所屬年度」歸類（例如 2025 年的盈餘在 2026 年發放，算在 2025 年）。'],
  };
}

// ===== 快取檢查：最後一季之後有沒有新財報、新的股利公告 =====
// 回傳 true＝沒有新資料，可以繼續用快取（只補股價）
export async function probeTW(stock, token) {
  const lastQ = stock.quarters[stock.quarters.length - 1];
  const is = await fm('TaiwanStockFinancialStatements', stock.ticker, addDays(lastQ.end, 1), token);
  if (is.length) return false;
  const dv = await fm('TaiwanStockDividend', stock.ticker, addDays(stock.lastDivDate || lastQ.end, 1), token);
  return !dv.some((d) => d.date && (!stock.lastDivDate || d.date > stock.lastDivDate));
}
// 補抓最近的股價
export async function refreshTWPrice(stock, token) {
  const lastD = stock.daily.length ? stock.daily[stock.daily.length - 1][0] : addDays(new Date().toISOString().slice(0, 10), -30);
  const rows = (await fm('TaiwanStockPrice', stock.ticker, addDays(lastD, -10), token)).filter((p) => p.close > 0)
    .map((p) => { const f = splitFactor(stock.splits, p.date); return f === 1 ? p : { ...p, close: p.close / f, max: p.max / f, min: p.min / f }; });
  if (!rows.length) return;
  const have = new Map(stock.daily.map((d, i) => [d[0], i]));
  for (const p of rows) {
    if (have.has(p.date)) stock.daily[have.get(p.date)][1] = p.close; else stock.daily.push([p.date, p.close]);
    const ym = p.date.slice(0, 7);
    let m = stock.monthly[stock.monthly.length - 1];
    if (!m || m.ym < ym) { m = { ym, date: p.date, close: p.close, high: p.max, low: p.min }; stock.monthly.push(m); }
    else if (m.ym === ym) { if (p.date >= m.date) { m.date = p.date; m.close = p.close; } m.high = Math.max(m.high, p.max); m.low = Math.min(m.low, p.min); }
  }
  stock.daily.sort((a, b) => (a[0] < b[0] ? -1 : 1));
  const last = rows[rows.length - 1];
  stock.price = last.close; stock.priceDate = last.date;
}
