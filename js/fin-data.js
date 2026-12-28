// 財報圖表：讀 tw-stock-data 的共用資料（月營收、單季財報）並計算。只算數字，不畫圖（畫圖在 fin-view.js）
// 原則：null 不可當 0；資料不足就回傳 null，由畫面標「資料不足」。規格見 docs/財報圖表-規格.md
import { isNum, quantile } from './util.js?v=202612280356';
import { snapK } from './twsplit.js?v=202612280356';

export const FIN = {
  BASE: 'https://raw.githubusercontent.com/htnvt241/tw-stock-data/main/data/',
  LIVE: 'https://raw.githubusercontent.com/htnvt241/tw-earnings/main/data/earnings.json', // 即時財報公告（年初累計）
  QUARTERS: 12, MONTHS: 36,
  DAYS_Q: 91,          // 一季以 91 天計：和 XQ 完全相同（台泥 2026Q3 售貨 58.8、收帳 73.7 天）；用 365÷4 會多 0.3%
  STRONG: 0.03,        // 交叉的明顯記號：前後兩季差距都 ≥ 3%（和 README 2026-12-27 的驗證定義相同）
  PE_YEARS: 5, PE_MIN: 24, PE_AXIS: 6, // 本益比河流圖：近 5 年每月一點；至少 24 個月有獲利；縱軸最高到「最高股價 × 6」
  UNTESTED: /金融|保險|證券|銀行|建材|營造/, // 交叉驗證時排除的產業
};
const NEED = ['rev', 'cogs', 'gp', 'op', 'nonop', 'pretax', 'tax', 'ni', 'nip', 'eps', 'cfo', 'capex', 'assets', 'liab', 'cap', 'inv', 'ar'];

// ===== 季、月的加減 =====
export const qAdd = (k, n) => { const t = +k.slice(0, 4) * 4 + (+k[5] - 1) + n; return `${Math.floor(t / 4)}Q${(t % 4) + 1}`; };
export const mAdd = (m, n) => { const t = +m.slice(0, 4) * 12 + (+m.slice(4) - 1) + n; return `${Math.floor(t / 12)}${String((t % 12) + 1).padStart(2, '0')}`; };
// 季報法定公布期限（一般公司）
export const deadline = (k) => { const y = +k.slice(0, 4); return [`${y}-05-15`, `${y}-08-14`, `${y}-11-14`, `${y + 1}-03-31`][+k[5] - 1]; };
// 某一天最晚知道哪個月的營收（次月 11 日起算已知）
export const knownMonth = (d) => mAdd(d.slice(0, 4) + d.slice(5, 7), +d.slice(8, 10) >= 11 ? -1 : -2);

async function getJSON(path) {
  let r;
  try { r = await fetch(FIN.BASE + path); } catch { throw new Error('連不上共用資料（GitHub），請稍後再試'); }
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`共用資料讀取失敗（HTTP ${r.status}）`);
  return r.json();
}
export function parseFin(j) {
  if (j.unit !== '千元' || !Array.isArray(j.fields) || NEED.some((f) => !j.fields.includes(f))) throw new Error('共用財報的格式和預期不同，先不顯示以免算錯');
  const Q = {};
  for (const [k, v] of Object.entries(j.q)) Q[k] = Object.fromEntries(j.fields.map((f, i) => [f, isNum(v[i]) ? v[i] : null]));
  return Q;
}
export function parseRev(j) {
  if (j.unit !== '千元' || String(j.fields) !== '當月營收,去年當月營收') throw new Error('共用月營收的格式和預期不同，先不顯示以免算錯');
  return j.m;
}
export async function loadFin(id) {
  const [f, r] = await Promise.all([getJSON(`financials/co/${id}.json`), getJSON(`revenue/co/${id}.json`)]);
  if (!f && !r) throw new Error(`共用資料裡沒有 ${id}。財報圖表只有上市、上櫃公司，ETF、興櫃沒有資料`);
  return { Q: f ? parseFin(f) : {}, M: r ? parseRev(r) : {} };
}

// ===== 即時公告：正式財報還沒進共用資料前，先用公告的累計數減前幾季，得到最新單季 =====
// 只算營收、毛利、營業利益（給第 3 張圖）。EPS 不能這樣相減（增減資時股數不同），驗證只有 89% 相同，不採用。見 README 2026-12-28
export function liveQuarter(Q, records, id) {
  const last = Object.keys(Q).sort().pop();
  if (!last) return null;
  const key = qAdd(last, 1), y = +key.slice(0, 4), m = +key[5];
  const r = records.find((x) => x.code === id && x.year === y && x.quarter === m);
  if (!r) return null;
  const one = (f) => {
    let v = r[f];
    if (!isNum(v)) return null;
    for (let i = 1; i < m; i++) { const p = Q[`${y}Q${i}`]; if (!p || !isNum(p[f])) return null; v -= p[f]; }
    return v;
  };
  const q = { rev: one('rev'), gp: one('gp'), op: one('op') };
  return q.rev > 0 && (isNum(q.gp) || isNum(q.op)) ? { key, at: r.announced || null, q } : null;
}
// 下一季已經結束才需要去看有沒有即時公告；讀不到就當作沒有，不影響其他圖
export async function loadLive(Q, id, today) {
  const last = Object.keys(Q).sort().pop();
  if (!last) return null;
  const next = qAdd(last, 1), end = `${next.slice(0, 4)}-${['03-31', '06-30', '09-30', '12-31'][+next[5] - 1]}`;
  if (today <= end) return null;
  try {
    const r = await fetch(FIN.LIVE);
    return r.ok ? liveQuarter(Q, (await r.json()).records, id) : null;
  } catch { return null; }
}

// ===== (1) 月營收動能 =====
// 1、2 月合併看（農曆年落在 1 月或 2 月，單月工作天差很多）：兩個月都公布後，各用兩個月的平均。
// 只公布 1 月時先用原值。驗證見 README 2026-12-28：合併後「創新低」少掉很多假訊號，營收加速也略準。
// asOf＝站在哪個月看，避免用到當時還沒公布的 2 月
export function revAt(M, m, asOf) {
  const v = M[m], mo = m.slice(4);
  if (!v || (mo !== '01' && mo !== '02')) return v;
  const a = M[m.slice(0, 4) + '01'], b = M[m.slice(0, 4) + '02'];
  return a && b && m.slice(0, 4) + '02' <= asOf ? [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2] : v;
}
// 近 n 月年增率＝最近 n 個月合計 ÷ 去年同期合計 − 1；中間缺月就是 null
export function revYoY(M, ym, n) {
  let a = 0, b = 0;
  for (let i = 0; i < n; i++) { const v = revAt(M, mAdd(ym, -i), ym); if (!v) return null; a += v[0]; b += v[1]; }
  return b > 0 ? a / b - 1 : null;
}
export function revSeries(M, count = FIN.MONTHS) {
  const last = Object.keys(M).sort().pop();
  if (!last) return [];
  const out = [];
  for (let i = count - 1; i >= 0; i--) {
    const m = mAdd(last, -i), y3 = revYoY(M, m, 3), y12 = revYoY(M, m, 12);
    // 1 月的新高／新低等 2 月公布後一起判斷（兩個月結果相同）；2 月還沒公布就不判斷
    const jan = m.slice(4) === '01', at = jan ? mAdd(m, 1) : m, wait = jan && !!M[m] && !M[at];
    const win = Array.from({ length: 12 }, (_, j) => revAt(M, mAdd(at, -j), at)), ok = !wait && win.every(Boolean), v = ok ? win.map((x) => x[0]) : null;
    const show = revAt(M, m, at);
    out.push({
      m, rev: M[m] ? M[m][0] : null, show: show ? show[0] : null, merged: !!show && show !== M[m], wait, y3, y12,
      acc: isNum(y3) && isNum(y12) ? y3 > y12 : null,
      high: ok ? v[0] > 0 && v[0] >= Math.max(...v) : null,
      low: ok ? v[0] <= Math.min(...v) && v[0] < Math.max(...v) : null,
    });
  }
  while (out.length && out[0].rev === null) out.shift();
  return out;
}

const lastKeys = (Q, n) => {
  const last = Object.keys(Q).sort().pop();
  if (!last) return [];
  const ks = Array.from({ length: n }, (_, i) => qAdd(last, i - n + 1));
  while (ks.length && !Q[ks[0]]) ks.shift();
  return ks;
};

// ===== (2) EPS 拆成本業、業外、所得稅、非控制權益、其他 =====
// 每股金額＝金額 ÷ 股數。股數＝股本 ÷ 面額，再用近年「歸屬母公司淨利 ÷ EPS」校正庫藏股等長期差異。
// 各項加總和財報 EPS 的差額列為「其他」（特別股股利、加權平均股數、四捨五入），所以加總一定等於 EPS。
export function epsSplit(Q, issued) {
  const keys = lastKeys(Q, FIN.QUARTERS), all = Object.keys(Q).sort();
  const lastCap = [...all].reverse().map((k) => Q[k].cap).find((v) => v > 0);
  const k = isNum(issued) && lastCap ? snapK(issued / (lastCap * 100)) : 1; // cap 千元 → 股本 ×1000 ÷ 10 元
  const own = (q) => (isNum(q.nip) ? q.nip : q.ni); // 沒有列歸屬母公司＝沒有非控制權益
  // 分割前公布的 EPS 是舊面額：看淨利 ÷ EPS 接近哪個股數，換算成目前面額
  const parts = (q) => {
    const sh = q.cap > 0 ? (q.cap / 10) * k : null, p = own(q);
    let eps = q.eps, f = 1;
    if (k !== 1 && sh && isNum(eps) && eps !== 0 && isNum(p)) {
      const r = sh / (p / eps);
      f = Math.abs(Math.log(r / k)) < Math.abs(Math.log(r)) ? k : 1;
      eps /= f;
    }
    return { sh, p, eps, f };
  };
  const rs = all.slice(-8).map((x) => parts(Q[x])).filter((x) => x.sh && isNum(x.eps) && isNum(x.p) && Math.abs(x.eps * x.f) >= 0.3)
    .map((x) => x.p / x.eps / x.sh).filter((r) => r > 0);
  const r = rs.length >= 3 ? quantile(rs, 0.5) : 1;
  const adj = Math.abs(r - 1) > 0.05 && r > 0.3 && r < 3 ? r : 1;
  const rows = keys.map((key) => {
    const q = Q[key];
    if (!q) return { key };
    const { sh, p, eps } = parts(q);
    if (!sh || !isNum(eps)) return { key };
    const per = (v) => (isNum(v) ? v / (sh * adj) : null);
    const split = isNum(q.op) && isNum(q.nonop);
    const o = {
      key, eps, split,
      op: split ? per(q.op) : null, nonop: split ? per(q.nonop) : null, pretax: split ? null : per(q.pretax),
      tax: isNum(q.tax) ? -per(q.tax) : null,
      nci: isNum(q.ni) && isNum(p) ? per(p - q.ni) : null,
    };
    const have = [o.op, o.nonop, o.pretax, o.tax, o.nci].filter(isNum);
    // 稅前淨利或所得稅缺資料就不拆，只留 EPS，避免把缺的部分誤當「其他」
    if ((!split && !isNum(o.pretax)) || !isNum(o.tax) || !isNum(o.nci)) return { key, eps, lack: true };
    o.other = eps - have.reduce((a, b) => a + b, 0);
    return o;
  });
  return { rows, k, adj, mode: rows.some((x) => x.split) ? 'op' : 'pretax' };
}

// ===== (3) 營收、毛利率、營益率 =====
// 近 8 季新高（H）／新低（L）：和「財報公告追蹤」同一規則——當季嚴格高於（低於）前 7 季，8 季齊全才判斷，新高另要 ≥ 0
function ext8(at, key) {
  const c = at(key);
  if (!isNum(c)) return '';
  let hi = c >= 0, lo = true;
  for (let i = 1; i < 8; i++) { const p = at(qAdd(key, -i)); if (!isNum(p)) return ''; if (!(c > p)) hi = false; if (!(c < p)) lo = false; }
  return hi ? 'H' : lo ? 'L' : '';
}
export function marginRows(Q) {
  const m = (k, f) => { const q = Q[k]; return q && isNum(q[f]) && q.rev > 0 ? q[f] / q.rev : null; };
  const d = (a, b) => (isNum(a) && isNum(b) ? a - b : null);
  return lastKeys(Q, FIN.QUARTERS).map((key) => {
    const p = qAdd(key, -4), gm = m(key, 'gp'), om = m(key, 'op'), rev = Q[key] ? Q[key].rev : null, r0 = Q[p] ? Q[p].rev : null;
    return { key, rev, revYoY: isNum(rev) && r0 > 0 ? rev / r0 - 1 : null, gm, om, dgm: d(gm, m(p, 'gp')), dom: d(om, m(p, 'op')), xgm: ext8((k) => m(k, 'gp'), key), xom: ext8((k) => m(k, 'op'), key) };
  });
}

// ===== (4) 股價與本益比區間（股價、EPS 用網站既有的台股資料） =====
// 某日的近四季 EPS 只用當時已過公布期限的季報；最新一季若已在資料中，從今天起採用
export function peBand(stock, today) {
  const eps = new Map(stock.quarters.map((q) => [q.key, q.eps]));
  const qs = stock.quarters.map((q) => ({ key: q.key, known: deadline(q.key) < today ? deadline(q.key) : today }));
  const ttmAt = (d) => {
    let k = null;
    for (const q of qs) if (q.known <= d) k = q.key;
    if (!k) return null;
    const v = [0, 1, 2, 3].map((i) => eps.get(qAdd(k, -i)));
    return v.every(isNum) ? { k, v: v.reduce((a, b) => a + b, 0) } : null;
  };
  // 每月一點：月均價（當月每日收盤平均）；近四季 EPS 用當月最後一個交易日已知的季報
  const from = `${+today.slice(0, 4) - FIN.PE_YEARS}${today.slice(4, 7)}`;
  const mon = new Map();
  for (const [d, c] of stock.daily) { const m = d.slice(0, 7); if (m >= from) { const o = mon.get(m) || { s: 0, n: 0 }; o.s += c; o.n++; o.d = d; o.c = c; mon.set(m, o); } }
  const rows = [...mon].map(([m, o]) => { const t = ttmAt(o.d), avg = o.s / o.n; return { m, d: o.d, close: o.c, avg, k: t && t.k, ttm: t ? t.v : null, pe: t && t.v > 0 ? avg / t.v : null }; });
  const pes = rows.map((r) => r.pe).filter(isNum), enough = pes.length >= FIN.PE_MIN;
  const lo = Math.min(...pes), hi = Math.max(...pes), five = [0, 1, 2, 3, 4, 5];
  // time：依時間切，每區各占 20% 的月份；even：最低到最高平均切 5 等分
  const mult = enough ? { time: five.map((i) => quantile(pes, i / 5)), even: five.map((i) => lo + ((hi - lo) * i) / 5) } : null;
  const r = rows[rows.length - 1];
  const last = r ? { ...r, pe: r.ttm > 0 ? r.close / r.ttm : null } : null; // 目前：用最新收盤價
  const rank = enough && last && isNum(last.pe) ? pes.filter((x) => x < last.pe).length / pes.length : null;
  // 近四季虧損（或缺 EPS）的連續月份：[起, 迄]
  const gaps = [];
  rows.forEach((x, i) => { if (!isNum(x.pe)) { const g = gaps[gaps.length - 1]; if (g && g[1] === i - 1) g[1] = i; else gaps.push([i, i]); } });
  return { rows, mult, n: pes.length, last, rank, gaps };
}

// ===== (5) 營運天數 =====
// 售貨天數＝平均存貨 ÷ 單季營業成本 × 91；收帳天數＝平均應收 ÷ 單季營收 × 91；平均＝（上季底＋本季底）÷ 2
export function dayParts(Q, k) {
  const a = Q[k], b = Q[qAdd(k, -1)];
  const f = (x, den) => (a && b && a[x] > 0 && b[x] > 0 && a[den] > 0 ? ((a[x] + b[x]) / 2 / a[den]) * FIN.DAYS_Q : null);
  return { inv: f('inv', 'cogs'), ar: f('ar', 'rev') };
}
export function turnover(Q, M, industry) {
  if (/創新/.test(industry || '')) industry = ''; // 「創新板股票」是掛牌板別，不是產業
  const keys = lastKeys(Q, FIN.QUARTERS), last = keys[keys.length - 1];
  if (!last) return { mode: 'na', rows: [] };
  const noInv = keys.slice(-8).every((k) => !Q[k] || !(Q[k].inv > 0)); // 近 8 季都沒有存貨
  const at = (k) => { const p = dayParts(Q, k); return { ...p, t: noInv ? p.ar : isNum(p.inv) && isNum(p.ar) ? p.inv + p.ar : null }; };
  const rows = keys.map((key) => {
    const now = at(key), ly = at(qAdd(key, -4)), p = at(qAdd(key, -1)), ply = at(qAdd(key, -5));
    const gap = (x, y) => (isNum(x.t) && isNum(y.t) && y.t > 0 ? x.t / y.t - 1 : null);
    const g = gap(now, ly), g0 = gap(p, ply);
    const cross = isNum(g) && isNum(g0) ? (g < 0 && g0 > 0 ? 'death' : g > 0 && g0 < 0 ? 'gold' : null) : null;
    // 當時（季報期限日）已知的月營收是否加速
    const ym = knownMonth(deadline(key)), y3 = revYoY(M, ym, 3), y12 = revYoY(M, ym, 12);
    return { key, now, ly, g, g0, cross, strong: !!cross && Math.abs(g) >= FIN.STRONG && Math.abs(g0) >= FIN.STRONG, acc: isNum(y3) && isNum(y12) ? y3 > y12 : null, accM: ym };
  });
  const why = noInv ? '沒有存貨、只看收帳天數的公司' : !industry ? '目前查不到產業別，無法確認是否' : FIN.UNTESTED.test(industry) ? `${industry}` : null;
  const has = rows.some((r) => isNum(r.now.t));
  if (why) for (const r of rows) { r.cross = null; r.strong = false; }
  return { mode: !has ? 'na' : noInv ? 'ar' : 'both', rows, untested: why, noIndustry: !noInv && !industry };
}

// ===== (6) 獲利與現金流：近四季合計 =====
export function cashRows(Q) {
  const ttm = (k, f) => { let s = 0; for (let i = 0; i < 4; i++) { const v = Q[qAdd(k, -i)] ? f(Q[qAdd(k, -i)]) : null; if (!isNum(v)) return null; s += v; } return s; };
  return lastKeys(Q, FIN.QUARTERS).map((key) => ({
    key, ni: ttm(key, (q) => q.ni), cfo: ttm(key, (q) => q.cfo),
    fcf: ttm(key, (q) => (isNum(q.cfo) && isNum(q.capex) ? q.cfo - q.capex : null)),
  }));
}

// 已過公布期限（多等幾天讓資料更新）卻還沒有的季、月
export function staleNote(Q, M, today) {
  const out = [], ago = (n) => new Date(Date.parse(today) - n * 86400000).toISOString().slice(0, 10);
  const lq = Object.keys(Q).sort().pop(), lm = Object.keys(M).sort().pop();
  if (lq && deadline(qAdd(lq, 1)) < ago(10)) out.push(`已過公布期限，資料中還沒有 ${qAdd(lq, 1)} 財報`);
  if (lm && knownMonth(ago(5)) > lm) out.push(`已過公布期限，資料中還沒有 ${mAdd(lm, 1).slice(0, 4)}/${mAdd(lm, 1).slice(4)} 月營收`);
  return out;
}
