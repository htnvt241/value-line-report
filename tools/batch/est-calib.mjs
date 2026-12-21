// 規則推估誤差提醒的允差校準（只在需要時手動執行，GitHub Actions：est-calib）
// 對台股市值前 TW_N 名、美股 US 清單，用網站同一套回頭驗證（js/backtest-est.js）算推估誤差，
// 統計各指標在所有股票裡的分布（中位數、75／85／90 百分位），結果寫進 data/est-calib.json。
// FinMind：一檔約 7 次查詢；和 tw-alerts 同一個 concurrency group，不會同時跑、搶額度。
import fs from 'node:fs';
import path from 'node:path';

globalThis.window = {};
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const imp = (f) => import(path.join(ROOT, 'js', f));
const { loadTW } = await imp('data-tw.js');
const { loadUS } = await imp('data-us.js');
const { buildAnnual, buildQuarterly, summarize } = await imp('metrics.js');
const { hindcastQuarters, hindcastAnnual, errSummary } = await imp('backtest-est.js');

const TOKEN = process.env.FINMIND_TOKEN || '';
const TW_N = +(process.env.TW_N || 80);
const US_LIST = (process.env.US_LIST || [
  'AAPL', 'MSFT', 'NVDA', 'AMZN', 'GOOGL', 'META', 'AVGO', 'ORCL', 'CSCO', 'IBM', 'INTC', 'AMD', 'QCOM', 'TXN', 'ADBE', 'CRM',
  'JPM', 'BAC', 'WFC', 'GS', 'MS', 'BLK', 'SCHW', 'V', 'MA', 'AXP',
  'JNJ', 'PFE', 'MRK', 'ABBV', 'LLY', 'TMO', 'ABT', 'DHR', 'MDT', 'BMY', 'AMGN', 'GILD', 'UNH',
  'PG', 'KO', 'PEP', 'MCD', 'WMT', 'COST', 'HD', 'LOW', 'NKE', 'SBUX', 'TGT', 'CL', 'KMB', 'GIS', 'MO', 'PM', 'MDLZ', 'HSY', 'YUM', 'CMG',
  'DIS', 'CMCSA', 'VZ', 'T', 'CVX', 'CAT', 'DE', 'HON', 'MMM', 'GE', 'UPS', 'UNP', 'LMT', 'RTX', 'BA', 'NEE', 'DUK', 'SO',
].join(',')).split(',');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// 台股市值排名：用 tw-alerts 存下的全市場收盤價 × 已發行股數（不另外查詢）
function twTop(n) {
  const src = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/tw-universe-src.json'), 'utf8'));
  const sh = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/tw-shares.json'), 'utf8'));
  const px = {};
  for (const r of src.twDay || []) px[r.Code] = r.ClosingPrice;
  for (const r of src.otcDay || []) px[r.SecuritiesCompanyCode] = r.Close;
  return Object.entries(sh)
    .filter(([c]) => /^[1-9]\d{3}$/.test(c))
    .map(([c, s]) => ({ id: c, shares: s, cap: s * +String(px[c] || '').replace(/,/g, '') }))
    .filter((x) => x.cap > 0).sort((a, b) => b.cap - a.cap).slice(0, n);
}

const pick = {
  qRev: (r) => r.errRev, qEps: (r) => r.errEps,
  aRev: (r) => r.start && r.start.errRev, aEps: (r) => r.start && r.start.errEps,
  a3Rev: (r) => r.q3 && r.q3.errRev, a3Eps: (r) => r.q3 && r.q3.errEps,
};
function analyze(stock) {
  const A = buildAnnual(stock), Q = buildQuarterly(stock);
  const S = summarize(stock, A, Q);
  const hq = hindcastQuarters(stock, A, Q), ha = hindcastAnnual(stock, A, Q);
  const out = { id: stock.ticker, mk: stock.market, name: stock.name, industry: stock.industry, financial: S.financial };
  for (const [k, f] of Object.entries(pick)) {
    const s = errSummary((k[0] === 'q' ? hq : ha).map(f));
    if (s) out[k] = { mae: +s.mae.toFixed(4), n: s.n, lean: +(Math.max(s.high, s.low) / s.n).toFixed(2), dir: s.high > s.low ? 'high' : s.low > s.high ? 'low' : '' };
  }
  return out;
}

const rows = [], errors = [];
const t0 = Date.now();
for (const x of twTop(TW_N)) {
  try { rows.push(analyze(await loadTW(x.id, TOKEN, x.shares))); console.log('TW', x.id, 'ok'); }
  catch (e) { errors.push({ id: x.id, err: e.message }); console.log('TW', x.id, e.message); if (/上限|額度|limit/i.test(e.message)) break; }
  await sleep(TOKEN ? 2000 : 8000);
}
for (const id of US_LIST) {
  try { rows.push(analyze(await loadUS(id))); console.log('US', id, 'ok'); }
  catch (e) { errors.push({ id, err: e.message }); console.log('US', id, e.message); }
  await sleep(1500);
}

// 分布：每個指標取「樣本數夠」的股票（季度 ≥ 4 次、年度 ≥ 3 次）
const q = (arr, p) => { const a = [...arr].sort((x, y) => x - y); if (!a.length) return null; const i = (a.length - 1) * p; const lo = Math.floor(i); return +(a[lo] + (a[Math.ceil(i)] - a[lo]) * (i - lo)).toFixed(4); };
const dist = {};
for (const grp of ['ALL', 'TW', 'US']) {
  dist[grp] = {};
  for (const k of Object.keys(pick)) {
    const v = rows.filter((r) => (grp === 'ALL' || r.mk === grp) && r[k] && r[k].n >= (k[0] === 'q' ? 4 : 3));
    const m = v.map((r) => r[k].mae);
    dist[grp][k] = { n: v.length, p50: q(m, 0.5), p75: q(m, 0.75), p85: q(m, 0.85), p90: q(m, 0.9),
      lean75: +(v.filter((r) => r[k].lean >= 0.75).length / (v.length || 1)).toFixed(2) };
  }
}
const out = { updated: new Date().toISOString().slice(0, 10), minutes: Math.round((Date.now() - t0) / 60000), count: { ok: rows.length, err: errors.length }, dist, rows, errors };
fs.writeFileSync(path.join(ROOT, 'data/est-calib.json'), JSON.stringify(out, null, 1));
console.log(JSON.stringify(dist, null, 1));
