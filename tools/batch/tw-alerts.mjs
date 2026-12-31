// 台股盈再表到價清單（GitHub Actions 每天跑）
// (1) 抓證交所、櫃買中心全市場收盤價與發行股數 → 依市值排名，取前 TOP 名普通股
// (2) 前 TOP 名逐檔用網站同一套盈再表計算（js/yrz.js）算淑價、貴價；財報一季才變，所以結果存在 data/tw-fund.json，
//     每次只更新最舊的 BUDGET 檔（FinMind 額度：有 token 每小時約 600 次，一檔約 7 次）
// (3) 用最新收盤價判斷：買點＝作者「合格」條件；賣點＝股價 ≥ 貴價 → 寫 data/tw-alerts.json（網站「台股到價清單」讀這個檔）
import fs from 'node:fs';
import path from 'node:path';

globalThis.window = {}; // 網站的 store.js 會檢查 IndexedDB；Node 沒有，讓它安靜地略過
const warn = console.warn;
console.warn = (...a) => { if (String(a[0]).includes('IndexedDB')) return; warn(...a); };

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const { loadTW } = await import(path.join(ROOT, 'js/data-tw.js'));
const { attachTwUnusual } = await import(path.join(ROOT, 'js/twxbrl.js'));
const { buildYrz, YRZ, historySteps } = await import(path.join(ROOT, 'js/yrz.js'));

const { splitMismatch } = await import(path.join(ROOT, 'js/twsplit.js'));
const { cycleRisk } = await import(path.join(ROOT, 'tools/batch/cycle-risk.mjs'));

const { twNow, twToday, twseClose, tpexClose } = await import(path.join(ROOT, 'tools/batch/close-src.mjs'));

const TOP = +(process.env.TOP || 200);          // 到價清單看市值前幾名
const UNIVERSE = +(process.env.UNIVERSE || 500); // 財報資料準備到前幾名（大盤溫度計的候選池）
const TOKEN = process.env.FINMIND_TOKEN || '';
const BUDGET = /^\d+$/.test(process.env.BUDGET || '') ? +process.env.BUDGET : TOKEN ? 60 : 20; // 傍晚通知填 0：只更新股價與清單，不重算財報
const TRIES = +(process.env.TRIES || 5);
const MAX_MINUTES = +(process.env.MAX_MINUTES || 28); // 超過這個時間就不再開始算新的一檔（避免一次跑太久） // 這次最多更新幾檔財報
const STALE_DAYS = +(process.env.STALE_DAYS || 7);        // 財報資料超過幾天就重算
const FUND = path.join(ROOT, 'data/tw-fund.json');
const OUT = path.join(ROOT, 'data/tw-alerts.json');

// 「合格」條件（洪瑞泰 Excel 台股工作表 K1）
const RULE = { minRet: YRZ.cheapR, maxReinvest: 0.8, minPayout: 0.4, minProfit: 5e8, minListedDays: 730 };

const num = (s) => { const v = +String(s ?? '').replace(/,/g, ''); return isFinite(v) ? v : null; };
const rocDate = (s) => (s && /^\d{7}$/.test(s) ? `${+s.slice(0, 3) + 1911}-${s.slice(3, 5)}-${s.slice(5, 7)}` : null);
const ymd = (s) => (s && /^\d{8}$/.test(s) ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : null);
// 證交所／櫃買中心的 OpenAPI 偶爾會暫時連不上：最多試 5 次（間隔 5、10、20、40 秒），每次最多等 60 秒
async function getJSON(u) {
  for (let i = 0; i < TRIES; i++) {
    try {
      const r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0 (value-line-report batch)' }, signal: AbortSignal.timeout(60000) });
      if (r.ok) { const j = await r.json(); if (Array.isArray(j) && j.length) return j; }
    } catch {}
    if (i < TRIES - 1) await new Promise((res) => setTimeout(res, 5000 * 2 ** i));
  }
  throw new Error('抓不到 ' + u);
}
// 每次成功都存一份；某個來源整個抓不到時，改用上次存的（收盤價會是舊的，清單日期也會顯示舊日期）
const SNAP = path.join(ROOT, 'data/tw-universe-src.json');
const snap = fs.existsSync(SNAP) ? JSON.parse(fs.readFileSync(SNAP, 'utf8')) : {};
const stale = [];
const maxDate = (a) => (a || []).reduce((m, x) => (x.Date > m ? x.Date : m), '');
// site＝交易所網站版（收盤後當天就有）；下午 2 點以後先試它，沒有再用 OpenAPI（證交所 OpenAPI 隔天早上才更新）
async function src(key, u, site) {
  if (site && twNow().getUTCHours() >= 14) {
    const r = await site(twToday());
    if (r.rows.length > 500) { snap[key] = r.rows; return r.rows; }
  }
  try {
    const j = await getJSON(u);
    // OpenAPI 比上次存的還舊（例如半夜還沒更新）→ 保留較新的，不倒退
    if (site && snap[key] && maxDate(j) < maxDate(snap[key])) return snap[key];
    snap[key] = j; return j;
  }
  catch (e) { if (snap[key]) { stale.push(key); console.log(`${u} 抓不到，改用上次的資料`); return snap[key]; } throw e; }
}

// ===== (1) 全市場名單與市值 =====
async function universe() {
  const [twDay, twBasic, otcDay, otcBasic] = await Promise.all([
    src('twDay', 'https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL', twseClose),
    src('twBasic', 'https://openapi.twse.com.tw/v1/opendata/t187ap03_L'),
    src('otcDay', 'https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes', tpexClose),
    src('otcBasic', 'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O'),
  ]);
  // 只存需要的欄位，檔案小一點
  const keep = { twDay: ['Date', 'Code', 'ClosingPrice'], twBasic: ['公司代號', '公司簡稱', '已發行普通股數或TDR原股發行股數', '上市日期'],
    otcDay: ['Date', 'SecuritiesCompanyCode', 'Close'], otcBasic: ['SecuritiesCompanyCode', 'CompanyAbbreviation', 'IssueShares', 'DateOfListing'] };
  const slim = Object.fromEntries(Object.entries(snap).map(([k, arr]) => [k, arr.map((x) => Object.fromEntries(keep[k].map((f) => [f, x[f]])))]));
  fs.mkdirSync(path.dirname(SNAP), { recursive: true });
  fs.writeFileSync(SNAP, JSON.stringify(slim));
  const list = [];
  const common = (id) => /^[1-9]\d{3}$/.test(id) && !id.startsWith('91'); // 普通股；排除 ETF（0 開頭）、TDR（91 開頭）
  const twClose = Object.fromEntries(twDay.map((x) => [x.Code, { close: num(x.ClosingPrice), date: rocDate(x.Date) }]));
  for (const b of twBasic) {
    const id = b['公司代號'];
    const p = twClose[id], shares = num(b['已發行普通股數或TDR原股發行股數']);
    if (!common(id) || !p || !p.close || !shares) continue;
    list.push({ id, name: String(b['公司簡稱'] || '').replace(/\*$/, ''), market: '上市', close: p.close, date: p.date, shares, listed: ymd(b['上市日期']) });
  }
  const otcClose = Object.fromEntries(otcDay.map((x) => [x.SecuritiesCompanyCode, { close: num(x.Close), date: rocDate(x.Date) }]));
  for (const b of otcBasic) {
    const id = b.SecuritiesCompanyCode;
    const p = otcClose[id], shares = num(b.IssueShares);
    if (!common(id) || !p || !p.close || !shares) continue;
    list.push({ id, name: String(b.CompanyAbbreviation || '').replace(/\*$/, ''), market: '上櫃', close: p.close, date: p.date, shares, listed: ymd(b.DateOfListing) });
  }
  for (const x of list) x.mcap = x.close * x.shares;
  list.sort((a, b) => b.mcap - a.mcap);
  list.forEach((x, i) => { x.rank = i + 1; });
  return list;
}

// ===== (2) 單檔盈再表 =====
function summarize(stock, y) {
  const v = y && y.val;
  const t = y && y.rows.find((r) => r.isT);
  const full3 = y ? y.rows.filter((r) => !r.isT).slice(-3) : [];
  const pays = full3.map((r) => r.payout).filter((p) => typeof p === 'number');
  const prRow = y ? [...y.rows].reverse().find((r) => typeof r.reinvest === 'number') : null;
  const base = {
    industry: stock.industry || '', lastQ: y ? y.lastQ.key : null, updated: new Date().toISOString().slice(0, 10),
    profitT: t ? t.profit : null, reinvest: prRow ? prRow.reinvest : null,
    payMin: pays.length === 3 ? Math.min(...pays) : null, roe: y ? y.expected.roe : null, expProfit: y ? y.expected.profit : null,
  };
  if (!v || v.na) return { ...base, na: true, reason: v ? v.reason : '財報不足' };
  return {
    ...base, method: v.method, cheap: v.cheap, pricey: v.pricey,
    flows: v.method === 'IRR' ? { divs: v.flows.divs, terminal: v.flows.terminal } : null,
  };
}
const pv = (f, r) => f.divs.reduce((a, d, i) => a + d / Math.pow(1 + r, i + 1), 0) + f.terminal / Math.pow(1 + r, f.divs.length);
function expReturn(f, price) {
  if (!f.cheap || !price) return null;
  if (f.method === 'PER') return Math.pow(f.pricey / price, 1 / YRZ.years) - 1;
  let lo = -0.5, hi = 2;
  if (pv(f.flows, lo) < price || pv(f.flows, hi) > price) return null;
  for (let i = 0; i < 80; i++) { const m = (lo + hi) / 2; if (pv(f.flows, m) > price) lo = m; else hi = m; }
  return (lo + hi) / 2;
}

// ===== 主流程 =====
const all = await universe();
// 全市場已發行股數：網站判斷面額（股票分割）用
fs.writeFileSync(path.join(ROOT, 'data/tw-shares.json'), JSON.stringify(Object.fromEntries([...all].sort((a, b) => (a.id < b.id ? -1 : 1)).map((x) => [x.id, x.shares]))));
// 上次算的股數和交易所差了面額倍數（剛分割）→ 舊的淑貴價不能用：優先重算，重算前不列入清單
const splitBad = (x) => {
  try { const s = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/thermo', `${x.id}.json`), 'utf8')).shares; return s.length > 0 && splitMismatch(s[s.length - 1][1], x.shares); }
  catch { return false; }
};
const uni = all.slice(0, UNIVERSE);
const fund = fs.existsSync(FUND) ? JSON.parse(fs.readFileSync(FUND, 'utf8')) : {};
const today = new Date().toISOString().slice(0, 10);
const age = (d) => (d ? (Date.parse(today) - Date.parse(d)) / 86400000 : Infinity);
// 先補前 TOP 名，再補到 UNIVERSE；同一層內最舊的先算
const hasThermo = (id) => fs.existsSync(path.join(ROOT, 'data/thermo', `${id}.json`));
const badIds = new Set(uni.filter(splitBad).map((x) => x.id));
if (badIds.size) console.log('面額／股數變更，優先重算：' + [...badIds].join('、'));
const todo = uni.filter((x) => !fund[x.id] || badIds.has(x.id) || age(fund[x.id].updated) >= STALE_DAYS || (!fund[x.id].error && !hasThermo(x.id)))
  .map((x) => ({ x, tier: badIds.has(x.id) ? -1 : x.rank <= TOP ? 0 : 1, age: age(fund[x.id] && fund[x.id].updated) }))
  .sort((a, b) => a.tier - b.tier || (b.age === a.age ? 0 : b.age > a.age ? 1 : -1))
  .map((o) => o.x);
// 大盤溫度計用：每季淑貴價（和個股圖歷史線相同）、每季股數、週收盤 → data/thermo/代號.json（同一份財報，不必再抓 FinMind）
const TSTART = '2013-01-01';
function weeklyOf(daily) {
  const out = [];
  for (const [d, c] of daily) {
    if (d < TSTART) continue;
    const wk = Math.floor((Date.parse(d + 'T00:00:00Z') / 86400000 + 3) / 7);
    if (out.length && out[out.length - 1][2] === wk) out[out.length - 1] = [d, c, wk]; else out.push([d, c, wk]);
  }
  return out.map(([d, c]) => [d, +(+c).toFixed(2)]);
}
function writeThermo(x, st) {
  try {
    const steps = historySteps(st, TSTART).filter((s) => s.cheap && s.pricey)
      .map((s) => [s.from, +s.cheap.toFixed(2), +s.pricey.toFixed(2), s.method === 'IRR' ? 1 : 0]);
    const shares = st.quarters.filter((q) => q.shares > 0).map((q) => [q.end, Math.round(q.shares)]);
    const xbrlFrom = st.twUnusual ? Math.min(...Object.keys(st.twUnusual).map((k) => +k.slice(0, 4))) : null;
    // 月營收：[年月, 營收]，例如 ['2026-10', 123456789]
    const mr = (st.monthRevenue || []).filter((r) => r.revenue > 0).map((r) => [`${r.y}-${String(r.m).padStart(2, '0')}`, r.revenue]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
    const dir = path.join(ROOT, 'data/thermo');
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${x.id}.json`), JSON.stringify({ id: x.id, name: x.name, ind: st.industry || '', upd: today, xbrlFrom, steps, shares, w: weeklyOf(st.daily), mr }));
  } catch (e) { console.log(`${x.id} 溫度計資料失敗：${e.message}`); }
}
let done = 0, failed = [];
const t0 = Date.now();
const saveFund = () => { fs.mkdirSync(path.dirname(FUND), { recursive: true }); fs.writeFileSync(FUND, JSON.stringify(fund)); };
for (const x of todo.slice(0, BUDGET)) {
  if ((Date.now() - t0) / 60000 > MAX_MINUTES) { console.log(`已超過 ${MAX_MINUTES} 分鐘，其餘下次再算`); break; }
  const ts = Date.now();
  try {
    const stock = await loadTW(x.id, TOKEN, x.shares, { revStart: '2013-01-01' }); // 月營收抓長期歷史（同一次呼叫，不多耗額度），給溫度計的營收擴散指數用
    await attachTwUnusual(stock, 180000, true, 7); // 7 份年報＝14 年（溫度計的歷史淑貴價也要用）
    const y = buildYrz(stock, { price: x.close });
    const rec = { name: x.name, ...summarize(stock, y), xbrl: !!stock.twUnusual };
    // 觀測站 XBRL 偶爾逾時：非金融股沒抓到就下次再試（最多 3 次），不要等 7 天
    if (!rec.xbrl && !/金融/.test(stock.industry || '')) {
      rec.xbrlFails = ((fund[x.id] && fund[x.id].xbrlFails) || 0) + 1;
      if (rec.xbrlFails < 3) rec.updated = '2000-01-01';
    }
    fund[x.id] = rec;
    done++;
    writeThermo(x, stock);
    console.log(`${x.rank}. ${x.id} ${x.name}：${rec.na ? 'NA' : `${rec.method} 淑 ${rec.cheap.toFixed(1)}／貴 ${rec.pricey.toFixed(1)}`}${rec.xbrl ? '' : '（XBRL 沒抓到，用近似法）'}　${Math.round((Date.now() - ts) / 1000)} 秒`);
  } catch (e) {
    failed.push(`${x.id} ${e.message}`);
    if (/上限|額度|limit/i.test(e.message)) break; // FinMind 額度用完：下次再繼續
    fund[x.id] = { ...(fund[x.id] || {}), name: x.name, updated: today, error: e.message };
  }
  saveFund(); // 每算完一檔就存，中途被取消也不會白算
}
saveFund();

// ===== (3) 到價清單 =====
const riskOf = (x) => {
  let s = null;
  try { s = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/thermo', `${x.id}.json`), 'utf8')); } catch {}
  return cycleRisk(s, x.date || today);
};
const buy = [], sell = [], near = [];
let covered = 0;
for (const x of all.slice(0, TOP)) {
  const f = fund[x.id];
  if (!f || f.na || !f.cheap || splitBad(x)) continue;
  covered++;
  const ret = expReturn(f, x.close);
  const listedDays = x.listed ? (Date.parse(today) - Date.parse(x.listed)) / 86400000 : null;
  const row = {
    id: x.id, name: x.name, market: x.market, rank: x.rank, mcap: Math.round(x.mcap / 1e8), close: x.close,
    cheap: +f.cheap.toFixed(2), pricey: +f.pricey.toFixed(2), method: f.method, ret: ret == null ? null : +ret.toFixed(4),
    reinvest: f.reinvest == null ? null : +f.reinvest.toFixed(3), payMin: f.payMin == null ? null : +f.payMin.toFixed(3),
    profitT: f.profitT == null ? null : Math.round(f.profitT / 1e6), roe: f.roe == null ? null : +f.roe.toFixed(3),
    lastQ: f.lastQ, industry: f.industry,
  };
  if (x.close <= f.cheap) {
    row.risk = riskOf(x); // 景氣風險標示：只提醒，不影響合格條件
    const fails = [];
    if (!(f.reinvest != null && f.reinvest < RULE.maxReinvest)) fails.push('盈再率');
    if (!(f.payMin != null && f.payMin > RULE.minPayout)) fails.push('配息率');
    if (!(f.profitT != null && f.profitT > RULE.minProfit)) fails.push('常利');
    if (!(listedDays != null && listedDays > RULE.minListedDays)) fails.push('上市未滿2年');
    if (fails.length) near.push({ ...row, fails }); else buy.push(row);
  } else if (x.close >= f.pricey) sell.push(row);
}
buy.sort((a, b) => (b.ret ?? -9) - (a.ret ?? -9));
near.sort((a, b) => (b.ret ?? -9) - (a.ret ?? -9));
sell.sort((a, b) => (a.ret ?? 9) - (b.ret ?? 9));
const out = {
  generatedAt: new Date().toISOString(),
  priceDate: { 上市: (all.find((x) => x.market === '上市') || {}).date, 上櫃: (all.find((x) => x.market === '上櫃') || {}).date },
  top: TOP, covered, rule: RULE, staleSources: stale,
  buy, sell, near,
  pending: all.slice(0, TOP).filter((x) => !fund[x.id] || (!fund[x.id].cheap && !fund[x.id].na) || splitBad(x)).map((x) => x.id),
  na: all.slice(0, TOP).filter((x) => fund[x.id] && fund[x.id].na).map((x) => ({ id: x.id, name: x.name, reason: fund[x.id].reason })),
};
fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
console.log(`更新財報 ${done} 檔、失敗 ${failed.length} 檔；前 ${TOP} 名已涵蓋 ${covered} 檔；買點 ${buy.length}、賣點 ${sell.length}、接近 ${near.length}`);
if (failed.length) console.log('失敗：\n' + failed.join('\n'));
