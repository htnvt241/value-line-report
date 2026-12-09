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
const files = fs.readdirSync(DIR).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'))).filter((s) => s.w && s.w.length && s.steps.length);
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
  series[s.id] = new Map(rows.map((r) => [r.d.slice(0, 10), r]));
}
// 市場寬度：每檔每週是否站上自己的 40 週均線（約 200 日線）。用候選池全部有股價的股票（含算不出淑貴價的），每週取當時市值前 TOP 名
const MA = 40;
const breadth = {};
for (const f of fs.readdirSync(DIR).filter((f) => f.endsWith('.json'))) {
  const s = JSON.parse(fs.readFileSync(path.join(DIR, f), 'utf8'));
  if (!s.w || s.w.length <= MA || !s.shares || !s.shares.length) continue;
  const m = new Map(); let qi = -1, sum = 0;
  s.w.forEach(([d, c], i) => {
    sum += c; if (i >= MA) sum -= s.w[i - MA][1];
    while (qi + 1 < s.shares.length && days(s.shares[qi + 1][0], d) >= 45) qi++;
    if (i >= MA - 1 && qi >= 0) m.set(d, { mcap: c * s.shares[qi][1], ab: c > sum / MA });
  });
  breadth[s.id] = m;
}
// 週的日期：用台積電（或第一檔）的週收盤日期當基準
const ref = files.find((s) => s.id === '2330') || files[0];
const taiexRaw = await fm('TaiwanStockPrice', 'TAIEX', START, TOKEN).catch(() => []);
const taiex = weekly(taiexRaw.filter((p) => p.close > 0).map((p) => [p.date, p.close]));
const tx = new Map(taiex.map(([d, c]) => [d, c]));
const weeks = [];
const names = Object.fromEntries(files.map((s) => [s.id, s.name]));
for (const [d] of ref ? ref.w : []) {
  // 同一週各檔的最後交易日可能不同：往前找 6 天內最近的一筆
  const pick = (m) => { for (let k = 0; k < 7; k++) { const dd = new Date(Date.parse(d) - k * 86400000).toISOString().slice(0, 10); if (m.has(dd)) return m.get(dd); } return null; };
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
  weeks.push({
    d, ix: pick(tx) ?? null, t: temp == null ? null : +temp.toFixed(1), br, n: u.length, np: pcts.length,
    b: +(below.length / u.length * 100).toFixed(1), a: +(above.length / u.length * 100).toFixed(1), er: +(er * 100).toFixed(2),
    bl: below.map((r) => r.id), al: above.map((r) => r.id),
  });
}
const approxBefore = (() => { const ys = files.map((s) => s.xbrlFrom).filter(Boolean).sort((a, b) => a - b); return ys.length ? ys[Math.floor(ys.length / 2)] : null; })();
// 候選池裡已經處理過的檔數（含算不出淑貴價的：上市太短、長期虧損等，這些不計入溫度）
const tried = cand.filter((x) => fs.existsSync(fileOf(x.id))).length;
fs.writeFileSync(OUT, JSON.stringify({ generatedAt: new Date().toISOString(), pool: POOL, top: TOP, built: files.length, tried, approxBefore, names, weeks }));
console.log(`這次建檔 ${built} 檔；已處理 ${tried}／${POOL} 檔，其中可算淑貴價 ${files.length} 檔；溫度計共 ${weeks.length} 週`);
