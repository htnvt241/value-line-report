// 個股長期股價 → 只留週資料（研究用）。w=[週最後交易日, 收盤, 還原係數累積後的收盤, 週成交值(百萬)]
// 還原：參考價＝收盤−漲跌；參考價與前日收盤不同時（除權息、減資）用比例還原；除權息日漲跌常記為 0，等於當天報酬視為 0（近似）
import fs from 'node:fs';
import { fm } from '../../js/data-tw.js';
const T = process.env.FINMIND_TOKEN, OUT = 'research-data/px'; fs.mkdirSync(OUT, { recursive: true });
const src = JSON.parse(fs.readFileSync('data/tw-universe-src.json')), de = JSON.parse(fs.readFileSync('research-data/delisting.json'));
const n = (v) => +String(v ?? '').replace(/,/g, '') || 0, ok = (i) => /^[1-9]\d{3}$/.test(i) && !i.startsWith('91');
const px = {}; for (const x of src.twDay) px[x.Code] = n(x.ClosingPrice); for (const x of src.otcDay) px[x.SecuritiesCompanyCode] = n(x.Close);
const L = [...src.twBasic.map((b) => ({ id: b['公司代號'], l: b['上市日期'], m: n(b['已發行普通股數或TDR原股發行股數']) * (px[b['公司代號']] || 0) })),
  ...src.otcBasic.map((b) => ({ id: b.SecuritiesCompanyCode, l: b.DateOfListing, m: n(b.IssueShares) * (px[b.SecuritiesCompanyCode] || 0) }))].filter((x) => ok(x.id));
L.sort((a, b) => b.m - a.m);
const live = L.slice(0, 500).filter((x) => x.l < '20120101').map((x) => ({ id: x.id, k: 'live' }));
const dl = de.filter((x) => ok(x.stock_id) && x.date >= '2000').sort((a, b) => (a.date < b.date ? 1 : -1)).map((x) => ({ id: x.stock_id, k: 'dead', date: x.date }));
const early = dl.filter((x) => x.date < '2004-02-11'), late = dl.filter((x) => x.date >= '2004-02-11');
let calls = 0, stop = false;
async function get(x) {
  const f = `${OUT}/${x.id}.json`; if (fs.existsSync(f)) return JSON.parse(fs.readFileSync(f)).w.length;
  await new Promise((r) => setTimeout(r, 7500)); calls++;
  let r; try { r = await fm('TaiwanStockPrice', x.id, '1999-01-01', T); } catch (e) { console.log(x.id, e.message.slice(0, 80)); if (/上限|額度|limit/i.test(e.message)) stop = true; return null; }
  r = r.filter((p) => p.close > 0 && p.date < '2014-07-01');
  const w = []; let fac = 1, prev = null;
  const adj = [];
  for (const p of r) { const ref = p.close - p.spread; if (prev && ref > 0 && Math.abs(ref / prev - 1) > 0.003) fac *= prev / ref; adj.push(p.close * fac); prev = p.close; }
  r.forEach((p, i) => { const wk = Math.floor((Date.parse(p.date + 'T00:00:00Z') / 864e5 + 3) / 7), m = p.Trading_money / 1e6, l = w.at(-1);
    if (l && l[4] === wk) { l[0] = p.date; l[1] = p.close; l[2] = +adj[i].toPrecision(6); l[3] = +(l[3] + m).toFixed(1); } else w.push([p.date, p.close, +adj[i].toPrecision(6), +m.toFixed(1), wk]); });
  fs.writeFileSync(f, JSON.stringify({ id: x.id, k: x.k, delist: x.date || null, w: w.map((a) => a.slice(0, 4)) }));
  return w.length;
}
let e5 = 0; for (const x of early.slice(0, 5)) if (await get(x)) e5++;
console.log('2004-02 前下市：試 5 檔有資料', e5, '／共', early.length);
const list = [...live, ...late, ...(e5 ? early.slice(5) : [])]; console.log('要抓', list.length);
const t0 = Date.now(); let got = 0, emp = 0;
for (const x of list) { if (stop || Date.now() - t0 > 130 * 6e4) break; const k = await get(x); if (k) got++; else emp++; }
console.log('呼叫', calls, '有資料', got, '空', emp, '中斷', stop);
