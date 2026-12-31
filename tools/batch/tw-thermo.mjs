// 大盤盈再表溫度計（GitHub Actions 分批跑）
// (A) 建檔（預設不做，由 tw-alerts.mjs 建；設 BUDGET 才在這裡建）：候選池＝目前市值前 POOL 名（上市＋上櫃普通股），逐檔用網站同一套盈再表算出「每一季」的淑價、貴價
//     （和個股圖的歷史線相同：財報公布後才更新），再存週收盤價與每季股數 → data/thermo/代號.json
// (B) 彙總：每週取「當時」市值前 TOP 名，算溫度、低於淑價／高於貴價比例、大盤預期報酬 → data/thermo-index.json
import fs from 'node:fs';
import path from 'node:path';

globalThis.window = {};
const warn = console.warn;
console.warn = (...a) => { if (String(a[0]).includes('IndexedDB')) return; warn(...a); };

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const { loadTW, fm } = await import(path.join(ROOT, 'js/data-tw.js'));
const { attachTwUnusual } = await import(path.join(ROOT, 'js/twxbrl.js'));
const { historySteps } = await import(path.join(ROOT, 'js/yrz.js'));
const { splitMismatch } = await import(path.join(ROOT, 'js/twsplit.js'));
const { twseMargin } = await import(path.join(ROOT, 'tools/batch/close-src.mjs'));
const { divergence } = await import(path.join(ROOT, 'js/thermo-signal.js'));

const POOL = +(process.env.POOL || 500);
const TOP = +(process.env.TOP || 300);
const TOKEN = process.env.FINMIND_TOKEN || '';
const BUDGET = +(process.env.BUDGET || 0); // 平常建檔由 tw-alerts.mjs 順便做（共用同一份財報）；這裡預設只彙總
const MAX_MINUTES = +(process.env.MAX_MINUTES || 20);
const REBUILD_DAYS = 35; // 一檔建好後多久重建一次（新財報進來才有新的一季）
const START = '2013-01-01';
const DIR = path.join(ROOT, 'data/thermo');
const OUT = path.join(ROOT, 'data/thermo-index.json');
fs.mkdirSync(DIR, { recursive: true });

const num = (s) => { const v = +String(s ?? '').replace(/,/g, ''); return isFinite(v) ? v : null; };
const today = new Date().toISOString().slice(0, 10);
const days = (a, b) => (Date.parse(b) - Date.parse(a)) / 86400000;
// 每週最後一個交易日
function weekly(daily) {
  const out = [];
  for (const [d, c] of daily) {
    if (d < START) continue;
    const t = new Date(d + 'T00:00:00Z'), wk = Math.floor((t.getTime() / 86400000 + 3) / 7); // 以週四為界的週序號
    if (out.length && out[out.length - 1][2] === wk) out[out.length - 1] = [d, c, wk]; else out.push([d, c, wk]);
  }
  return out.map(([d, c]) => [d, +c.toFixed(2)]);
}

// ===== (A) 建檔 =====
const src = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/tw-universe-src.json'), 'utf8'));
const common = (id) => /^[1-9]\d{3}$/.test(id) && !id.startsWith('91');
const close = {};
for (const x of src.twDay || []) close[x.Code] = num(x.ClosingPrice);
for (const x of src.otcDay || []) close[x.SecuritiesCompanyCode] = num(x.Close);
const pool = [];
for (const b of src.twBasic || []) { const id = b['公司代號'], sh = num(b['已發行普通股數或TDR原股發行股數']); if (common(id) && close[id] && sh) pool.push({ id, sh, name: String(b['公司簡稱']).replace(/\*$/, ''), mcap: close[id] * sh }); }
for (const b of src.otcBasic || []) { const id = b.SecuritiesCompanyCode, sh = num(b.IssueShares); if (common(id) && close[id] && sh) pool.push({ id, sh, name: String(b.CompanyAbbreviation).replace(/\*$/, ''), mcap: close[id] * sh }); }
pool.sort((a, b) => b.mcap - a.mcap);
const cand = pool.slice(0, POOL);

const fileOf = (id) => path.join(DIR, `${id}.json`);
const ageOf = (id) => { try { return days(JSON.parse(fs.readFileSync(fileOf(id), 'utf8')).upd, today); } catch { return Infinity; } };
const todo = cand.map((x, i) => ({ ...x, i, age: ageOf(x.id) })).filter((x) => x.age >= REBUILD_DAYS)
  .sort((a, b) => (b.age === Infinity) - (a.age === Infinity) || a.i - b.i); // 還沒建過的先建，再依市值排名
const t0 = Date.now();
let built = 0;
for (const x of todo.slice(0, BUDGET)) {
  if ((Date.now() - t0) / 60000 > MAX_MINUTES) { console.log(`已超過 ${MAX_MINUTES} 分鐘，其餘下次再建`); break; }
  const ts = Date.now();
  try {
    const st = await loadTW(x.id, TOKEN, x.sh);
    await attachTwUnusual(st, 180000, true, 7);
    const steps = historySteps(st, START).filter((s) => s.cheap && s.pricey)
      .map((s) => [s.from, +s.cheap.toFixed(2), +s.pricey.toFixed(2), s.method === 'IRR' ? 1 : 0]);
    const shares = st.quarters.filter((q) => q.shares > 0).map((q) => [q.end, Math.round(q.shares)]);
    const xbrlFrom = st.twUnusual ? Math.min(...Object.keys(st.twUnusual).map((k) => +k.slice(0, 4))) : null;
    fs.writeFileSync(fileOf(x.id), JSON.stringify({ id: x.id, name: x.name, ind: st.industry || '', upd: today, xbrlFrom, steps, shares, w: weekly(st.daily) }));
    built++;
    console.log(`${x.i + 1}. ${x.id} ${x.name}：${steps.length} 季淑貴價、XBRL 自 ${xbrlFrom || '—'}　${Math.round((Date.now() - ts) / 1000)} 秒`);
  } catch (e) {
    console.log(`${x.id} ${x.name} 失敗：${e.message}`);
    if (/上限|額度|limit/i.test(e.message)) break;
    fs.writeFileSync(fileOf(x.id), JSON.stringify({ id: x.id, name: x.name, upd: today, error: e.message, steps: [], shares: [], w: [] }));
  }
}

// ===== (B) 彙總 =====
const rocYmd = (v) => (/^\d{7}$/.test(String(v ?? '')) ? `${+String(v).slice(0, 3) + 1911}-${String(v).slice(3, 5)}-${String(v).slice(5, 7)}` : null);
const wkOf = (d) => Math.floor((Date.parse(d + 'T00:00:00Z') / 86400000 + 3) / 7);
const lastDate = (arr) => (arr || []).map((x) => rocYmd(x.Date)).filter(Boolean).sort().pop() || null;
// 各檔股價隨財報輪流更新（最多落後約 7 天），最近一週會新舊混用。所以每次把全市場收盤價存一份（data/week-close.json，只留最近 3 週、每週最新一天），
// 彙總時在記憶體裡補到各檔的週收盤，讓所有股票都用同一天的價格（不改 data/thermo 檔案）。
const SNAPW = path.join(ROOT, 'data/week-close.json');
const snapW = (() => { try { return JSON.parse(fs.readFileSync(SNAPW, 'utf8')); } catch { return {}; } })();
const dTw = lastDate(src.twDay), dOtc = lastDate(src.otcDay);
if (dTw && dTw === dOtc) {
  const k = wkOf(dTw);
  if (!snapW[k] || snapW[k].d <= dTw) snapW[k] = { d: dTw, c: Object.fromEntries(cand.map((x) => [x.id, close[x.id]])) };
  for (const x of Object.keys(snapW).map(Number).sort((a, b) => b - a).slice(3)) delete snapW[x];
  fs.writeFileSync(SNAPW, JSON.stringify(snapW));
}
const shNow = Object.fromEntries(pool.map((x) => [x.id, x.sh]));
function overlay(s) {
  if (!s.w || !s.w.length || !s.shares || !s.shares.length || !shNow[s.id] || splitMismatch(s.shares[s.shares.length - 1][1], shNow[s.id])) return s;
  for (const k of Object.keys(snapW).map(Number).sort((a, b) => a - b)) {
    const { d, c } = snapW[k], l = s.w[s.w.length - 1], v = c[s.id];
    if (!v) continue;
    if (wkOf(l[0]) === k) { if (l[0] < d) s.w[s.w.length - 1] = [d, v]; } else if (wkOf(l[0]) < k) s.w.push([d, v]);
  }
  return s;
}
const allStocks = fs.readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => overlay(JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'))));
const files = allStocks.filter((s) => s.w && s.w.length && s.steps.length);
// 每檔：週 → { 收盤、淑、貴、市值 }
const LN = Math.log;
const pos = (c, ch, pr) => LN(c / ch) / LN(pr / ch);            // 0＝淑價、1＝貴價（對數尺度）
const retOf = (c, ch, pr) => Math.pow(1.15, LN(pr / c) / LN(pr / ch)) - 1; // 本益比法為精確值；IRR 法為近似
const series = {};
for (const s of files) {
  let si = -1, qi = -1;
  const rows = [];
  for (const [d, c] of s.w) {
    while (si + 1 < s.steps.length && s.steps[si + 1][0] <= d) si++;
    while (qi + 1 < s.shares.length && days(s.shares[qi + 1][0], d) >= 45) qi++;
    if (si < 0 || qi < 0 || days(s.steps[si][0], d) > 460) continue; // 財報太舊（超過約 15 個月沒更新）就不算
    const [, ch, pr] = s.steps[si];
    rows.push({ d, c, ch, pr, mcap: c * s.shares[qi][1], p: pos(c, ch, pr) });
  }
  // 每檔和自己的歷史比：目前位置在「過去 8 年（至少 2 年）」位置中的百分位，只用當時以前的資料
  for (let i = 0; i < rows.length; i++) {
    const lo = Math.max(0, i - 416);
    if (i - lo < 104) continue;
    let below = 0;
    for (let k = lo; k < i; k++) if (rows[k].p < rows[i].p) below++;
    rows[i].pct = (below / (i - lo)) * 100;
  }
  series[s.id] = new Map(rows.map((r) => [wkOf(r.d), r])); // 以「週」對應，不用日期（停牌股的最後交易日可能不同）
}
// 市場寬度：每檔每週是否站上自己的 40 週均線（約 200 日線）。用候選池全部有股價的股票（含算不出淑貴價的），每週取當時市值前 TOP 名
const MA = 40;
const breadth = {};
for (const s of allStocks) {
  if (!s.w || s.w.length <= MA || !s.shares || !s.shares.length) continue;
  const m = new Map(); let qi = -1, sum = 0;
  s.w.forEach(([d, c], i) => {
    sum += c; if (i >= MA) sum -= s.w[i - MA][1];
    while (qi + 1 < s.shares.length && days(s.shares[qi + 1][0], d) >= 45) qi++;
    if (i >= MA - 1 && qi >= 0) m.set(wkOf(d), { id: s.id, mcap: c * s.shares[qi][1], ab: c > sum / MA });
  });
  breadth[s.id] = m;
}
// 月營收擴散指數：每檔每月判斷「近 3 個月營收年增率 > 近 12 個月營收年增率」（短期成長快過長期＝營收動能轉強）。
// 月營收最晚次月 10 日公布，所以 Y 年 M 月的結果從次月 11 日起才能用（避免偷看未來）。
const revMom = {}; // id → [[可用日期, 是否轉強], ...]（依日期排序）
const ymAdd = (ym, k) => { let [y, m] = ym.split('-').map(Number); m += k; while (m > 12) { m -= 12; y++; } while (m < 1) { m += 12; y--; } return `${y}-${String(m).padStart(2, '0')}`; };
for (const s of allStocks) {
  if (!s.mr || s.mr.length < 24) continue;
  const rv = new Map(s.mr);
  const sum = (ym, n) => { let t = 0; for (let k = 0; k < n; k++) { const v = rv.get(ymAdd(ym, -k)); if (!(v > 0)) return null; t += v; } return t; };
  const out = [];
  for (const [ym] of s.mr) {
    const r3 = sum(ym, 3), r3l = sum(ymAdd(ym, -12), 3), r12 = sum(ym, 12), r12l = sum(ymAdd(ym, -12), 12);
    if (r3 == null || r3l == null || r12 == null || r12l == null) continue;
    out.push([`${ymAdd(ym, 1)}-11`, r3 / r3l > r12 / r12l]);
  }
  if (out.length) revMom[s.id] = out;
}
const revAt = (arr, d) => { let lo = 0, hi = arr.length - 1, ans = null; while (lo <= hi) { const mid = (lo + hi) >> 1; if (arr[mid][0] <= d) { ans = arr[mid]; lo = mid + 1; } else hi = mid - 1; } return ans && days(ans[0], d) <= 70 ? ans[1] : null; };
// 週的日期：用台積電（或第一檔）的週收盤日期當基準
const ref = files.find((s) => s.id === '2330') || files[0];
const taiexRaw = await fm('TaiwanStockPrice', 'TAIEX', START, TOKEN).catch(() => []);
const taiex = taiexRaw.filter((p) => p.close > 0).map((p) => [p.date, p.close]);
// 融資餘額（金額）一年增減 % 與美國 VIX：判斷貪婪／恐慌用。各抓 1 次；抓不到時沿用上次存檔的週資料
const old = (() => { try { return JSON.parse(fs.readFileSync(OUT, 'utf8')); } catch { return {}; } })();
const oldWk = new Map((old.weeks || []).map((w) => [w.d, w]));
const mgRaw = (await fm('TaiwanStockTotalMarginPurchaseShortSale', null, '2012-01-01', TOKEN).catch((e) => { console.log('融資抓取失敗：' + e.message); return []; }))
  .filter((r) => r.name === 'MarginPurchaseMoney' && r.TodayBalance > 0).map((r) => [r.date, r.TodayBalance]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
// FinMind 還沒有最新交易日的融資時，改向證交所網站要（數字相同，單位都是元）
if (dTw && mgRaw.length && mgRaw[mgRaw.length - 1][0] < dTw && Date.parse(dTw + 'T20:00:00+08:00') <= Date.now()) mgRaw.push(...(await twseMargin(dTw)).rows);
const vxRaw = await fetch('https://cdn.cboe.com/api/global/us_indices/daily_prices/VIX_History.csv', { signal: AbortSignal.timeout(60000) })
  .then((r) => (r.ok ? r.text() : Promise.reject(new Error('HTTP ' + r.status))))
  .then((t) => t.trim().split(/\r?\n/).slice(1).map((l) => { const c = l.split(','), [m, dd, y] = c[0].split('/'); return [`${y}-${m}-${dd}`, +c[4]]; }).filter((x) => /^\d{4}-\d\d-\d\d$/.test(x[0]) && x[1] > 0))
  .catch((e) => { console.log('VIX 抓取失敗：' + e.message); return []; });
// arr 中日期 ≤ d 的最後一筆，超過 lim 天就當作沒有
const lastLE = (arr, d, lim) => { let lo = 0, hi = arr.length - 1, a = null; while (lo <= hi) { const m = (lo + hi) >> 1; if (arr[m][0] <= d) { a = arr[m]; lo = m + 1; } else hi = m - 1; } return a && days(a[0], d) <= lim ? a : null; };
const back = (d, n) => new Date(Date.parse(d) - n * 86400000).toISOString().slice(0, 10);
const mgAt = (d) => { const a = lastLE(mgRaw, d, 10), b = lastLE(mgRaw, back(d, 364), 14); return a && b ? +((a[1] / b[1] - 1) * 100).toFixed(1) : null; };
// 美股收盤比台股晚：台股 d 日收盤時，只知道 d 日「以前」的 VIX，所以用前一個美股交易日（避免偷看未來）
// FinMind 完全抓不到（例如額度用完）→ 只算最新交易日：向證交所要「最近一天」與「364 天前」的融資
const mgAlt = await (async () => {
  if (mgRaw.length || !dTw) return null;
  const find = async (d, n) => { for (let i = 0; i < n; i++) { const r = await twseMargin(back(d, i)); if (r.rows.length) return r.rows[0]; if (!r.ok) return null; } return null; };
  const a = await find(dTw, 6), b = a && await find(back(dTw, 364), 8);
  return a && b ? { d: a[0], v: +((a[1] / b[1] - 1) * 100).toFixed(1) } : null;
})();
const vxAt = (d) => lastLE(vxRaw, back(d, 1), 10);
const hist = (() => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'data/thermo-hist.json'), 'utf8')).weeks; } catch { return []; } })(); // 2000～2017/3（研究資料，固定不變）
const weeks = [];
const names = Object.fromEntries(files.map((s) => [s.id, s.name]));
for (const [d] of ref ? ref.w : []) {
  const pick = (m) => m.get(wkOf(d)) ?? null; // 同一週
  const live = [];
  for (const id in series) { const r = pick(series[id]); if (r) live.push({ id, ...r }); }
  live.sort((a, b) => b.mcap - a.mcap);
  const u = live.slice(0, TOP);
  if (u.length < 50) continue;
  const pcts = u.map((r) => r.pct).filter((v) => v != null).sort((a, b) => a - b);
  const temp = pcts.length >= 30 ? pcts[Math.floor(pcts.length / 2)] : null;
  const capSum = u.reduce((a, r) => a + r.mcap, 0);
  const er = u.reduce((a, r) => a + retOf(r.c, r.ch, r.pr) * r.mcap, 0) / capSum;
  const below = u.filter((r) => r.c <= r.ch), above = u.filter((r) => r.c >= r.pr);
  const bu = []; for (const id in breadth) { const r = pick(breadth[id]); if (r) bu.push(r); }
  bu.sort((a, b) => b.mcap - a.mcap); const bt = bu.slice(0, TOP);
  const br = bt.length >= 100 ? +(bt.filter((r) => r.ab).length / bt.length * 100).toFixed(1) : null;
  const rvs = bt.map((r) => (revMom[r.id] ? revAt(revMom[r.id], d) : null)).filter((v) => v != null);
  const rd = rvs.length >= 100 ? +(rvs.filter(Boolean).length / rvs.length * 100).toFixed(1) : null;
  const x0 = lastLE(taiex, d, 6), ix = x0 && wkOf(x0[0]) === wkOf(d) ? x0[1] : (oldWk.get(d) || {}).ix ?? null; // 加權指數抓不到時沿用上次存檔
  const mg = mgRaw.length ? mgAt(d) : (d === dTw && mgAlt ? mgAlt.v : (oldWk.get(d) || {}).mg ?? null), vx = vxRaw.length ? (vxAt(d) || [])[1] ?? null : (oldWk.get(d) || {}).vx ?? null;
  weeks.push({
    d, ix, mg, vx, dv: divergence([...hist, ...weeks].slice(-60), ix, br), t: temp == null ? null : +temp.toFixed(1), br, rd, n: u.length, np: pcts.length,
    b: +(below.length / u.length * 100).toFixed(1), a: +(above.length / u.length * 100).toFixed(1), er: +(er * 100).toFixed(2),
    bl: below.map((r) => r.id), al: above.map((r) => r.id),
  });
}
// 今日＝最新交易日（給 Telegram 與「今日判斷」用）：就是週資料的最後一筆（已用當天全市場收盤價補齊）；可算檔數不足、或日期對不上就不給數字
const now = (() => {
  const w = weeks[weeks.length - 1], v = w && (vxRaw.length ? vxAt(w.d) : null);
  if (!w || !dTw || (snapW[wkOf(dTw)] || {}).d !== dTw || w.d !== dTw || w.t == null || w.n < TOP * 0.9 || w.np < TOP * 0.8) return null;
  const { d, t, br, ix, vx, mg, dv, rd, n, np, b, a } = w;
  // mgD、ixD＝融資、加權指數實際是哪一天的資料（通知用來註明不是當天的）
  const mgD = (mg != null && mgRaw.length && (lastLE(mgRaw, d, 10) || [])[0]) || (mgAlt && mgAlt.d) || (old.now && old.now.d === d && old.now.mgD) || null, ixD = (lastLE(taiex, d, 6) || [])[0] || null;
  return { d, t, br, ix, vx, vxD: v ? v[0] : (old.now || {}).vxD ?? null, mg, mgD, ixD, dv, rd, n, np, b, a };
})();
console.log('今日溫度：', JSON.stringify(now));
const approxBefore = (() => { const ys = files.map((s) => s.xbrlFrom).filter(Boolean).sort((a, b) => a - b); return ys.length ? ys[Math.floor(ys.length / 2)] : null; })();
// 候選池裡已經處理過的檔數（含算不出淑貴價的：上市太短、長期虧損等，這些不計入溫度）
const tried = cand.filter((x) => fs.existsSync(fileOf(x.id))).length;
fs.writeFileSync(OUT, JSON.stringify({ generatedAt: new Date().toISOString(), pool: POOL, top: TOP, built: files.length, tried, approxBefore, now, names, weeks }));
console.log(`這次建檔 ${built} 檔；已處理 ${tried}／${POOL} 檔，其中可算淑貴價 ${files.length} 檔；溫度計共 ${weeks.length} 週`);
