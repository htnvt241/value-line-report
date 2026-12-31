// 當天收盤資料來源（證交所、櫃買中心「網站版」；OpenAPI 的 STOCK_DAY_ALL 隔天早上才更新，見 README 2026-12-31）
// 回傳格式和 OpenAPI 相同（Date 為民國年 7 碼），讓 tw-alerts.mjs 直接替換。
// 每個函式：有當天資料 → { ok: true, rows }；來源正常但沒有那一天 → { ok: true, rows: [] }；連不上 → { ok: false }
const UA = { 'User-Agent': 'Mozilla/5.0 (value-line-report batch)' };
export const twNow = () => new Date(Date.now() + 8 * 3600000); // 用 UTC 方法讀，就是台灣時間
export const twToday = () => twNow().toISOString().slice(0, 10);
export const toRoc = (d) => `${+d.slice(0, 4) - 1911}${d.slice(5, 7)}${d.slice(8, 10)}`;
const strip = (s) => String(s ?? '').replace(/<[^>]*>/g, '').replace(/[,\s]/g, '');
async function get(u, ms = 40000) {
  const r = await fetch(u, { headers: UA, signal: AbortSignal.timeout(ms) });
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return r.json();
}
async function safe(name, f) { try { return { ok: true, rows: await f() }; } catch (e) { console.log(`${name} 抓取失敗：${e.message}`); return { ok: false, rows: [] }; } }

// 上市每日收盤行情（不含權證）
export const twseClose = (d) => safe('證交所網站收盤行情', async () => {
  const j = await get(`https://www.twse.com.tw/rwd/zh/afterTrading/MI_INDEX?date=${d.replace(/-/g, '')}&type=ALLBUT0999&response=json`);
  if (j.stat !== 'OK') { if (/沒有符合/.test(j.stat || '')) return []; throw new Error('回應異常 ' + j.stat); }
  if (j.date !== d.replace(/-/g, '')) return [];
  const t = (j.tables || []).find((x) => /每日收盤行情/.test(x.title || ''));
  if (!t || !t.data) return [];
  const a = t.fields.indexOf('證券代號'), c = t.fields.indexOf('收盤價');
  if (a < 0 || c < 0) throw new Error('欄位改版');
  return t.data.map((x) => ({ Date: toRoc(d), Code: x[a].trim(), ClosingPrice: strip(x[c]) }));
});
// 上櫃每日收盤行情
export const tpexClose = (d) => safe('櫃買中心網站收盤行情', async () => {
  const j = await get(`https://www.tpex.org.tw/www/zh-tw/afterTrading/otc?date=${encodeURIComponent(d.replace(/-/g, '/'))}&type=EW&response=json`);
  if (j.date !== d.replace(/-/g, '')) return [];
  const t = (j.tables || []).find((x) => /每日收盤行情/.test(x.title || ''));
  if (!t || !t.data) return [];
  const f = t.fields.map((x) => x.trim()), a = f.indexOf('代號'), c = f.indexOf('收盤');
  if (a < 0 || c < 0) throw new Error('欄位改版');
  return t.data.map((x) => ({ Date: toRoc(d), SecuritiesCompanyCode: x[a].trim(), Close: strip(x[c]) }));
});
// 大盤融資餘額（含 ETF），單位元；和 FinMind TaiwanStockTotalMarginPurchaseShortSale 的 MarginPurchaseMoney 相同
export const twseMargin = (d) => safe('證交所網站融資', async () => {
  const j = await get(`https://www.twse.com.tw/rwd/zh/marginTrading/MI_MARGN?date=${d.replace(/-/g, '')}&selectType=MS&response=json`);
  if (j.stat !== 'OK') { if (/沒有符合/.test(j.stat || '')) return []; throw new Error('回應異常 ' + j.stat); }
  const t = (j.tables || [])[0];
  if (j.date !== d.replace(/-/g, '') || !t || !t.data) return [];
  const row = t.data.find((x) => /^融資金額/.test(x[0])), c = t.fields.indexOf('今日餘額');
  if (!row || c < 0) return [];
  const v = +strip(row[c]) * 1000;
  return v > 0 ? [[d, v]] : [];
});
