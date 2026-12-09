// 台股面額不是 10 元（股票面額變更、分割，例如寶雅 2026/8 一拆十）的處理
// 財報只有「股本」，股數＝股本 ÷ 面額。過去一律用 10 元，遇到面額 1 元的公司股數會少算 10 倍、淑貴價多算 10 倍。
// k＝10 ÷ 目前面額（寶雅＝10）：用「交易所公布的已發行股數 ÷ (股本÷10)」判斷。
// 分割日：從股價找「停牌至少 5 天、股價跌成約 1/k」的位置。分割前的股價、EPS、每股股利全部換算成分割後。
import { isNum } from './util.js?v=202612091312';

const NOMINAL = [2, 2.5, 4, 5, 8, 10, 20, 25, 40, 50, 100];
const near = (r, n) => Math.abs(Math.log(r / n));
// 接近常見倍數（±12%）才算面額不同；其他（增資、減資、股票股利造成的小差異）一律當 1，不影響面額 10 元的股票
export function snapK(r) {
  if (!isNum(r) || r < 1.7) return 1;
  const n = NOMINAL.reduce((a, b) => (near(r, b) < near(r, a) ? b : a));
  return near(r, n) <= 0.12 ? n : 1;
}

// 全市場已發行股數（批次產生的 data/tw-shares.json）。抓不到回傳 null，改用 EPS 推估
let sharesP = null;
export function issuedShares(id) {
  if (!sharesP) {
    sharesP = fetch(new URL('../data/tw-shares.json', import.meta.url), { cache: 'no-cache' })
      .then((r) => (r.ok ? r.json() : {})).catch(() => ({}));
  }
  return sharesP.then((m) => (m && m[id]) || null);
}

// 已算好的股票資料，股數是否和交易所差了一個「面額倍數」（剛分割、或舊暫存）→ 要重算
export const splitMismatch = (shares, issued) => isNum(shares) && shares > 0 && isNum(issued) && snapK(issued / shares) !== 1;

// 從日股價找分割：回傳 [{ date（新股第一天）, n（1 股變幾股）}]
export function findSplits(rows, k) {
  if (k === 1) return [];
  const c = [];
  for (let i = 1; i < rows.length; i++) {
    const r = rows[i - 1].close / rows[i].close;
    const gap = (Date.parse(rows[i].date) - Date.parse(rows[i - 1].date)) / 86400000;
    if (r >= 1.5 && gap >= 5) c.push({ date: rows[i].date, r });
  }
  c.reverse(); // 新的優先
  const best = (list, tol) => list.filter((x) => x.err <= tol).sort((a, b) => a.err - b.err)[0];
  const one = best(c.map((a) => ({ err: near(a.r, k), s: [{ date: a.date, n: k }] })), 0.2);
  if (one) return one.s;
  // 分兩次變更（例如長科 10→1→0.4 元）
  const two = [];
  for (let i = 0; i < c.length; i++) for (let j = i + 1; j < c.length; j++) {
    for (const n of NOMINAL) {
      const m = k / n;
      if (!NOMINAL.includes(m)) continue;
      two.push({ err: Math.max(near(c[i].r, n), near(c[j].r, m)), s: [{ date: c[j].date, n: m }, { date: c[i].date, n }] });
    }
  }
  const t = best(two, 0.3);
  if (t) return t.s;
  const loose = best(c.map((a) => ({ err: near(a.r, k), s: [{ date: a.date, n: k }] })), 0.35);
  return loose ? loose.s : [];
}

// 某日的每股數字要除以多少，才是今天的每股
export const splitFactor = (splits, date) => (splits || []).reduce((f, s) => (date < s.date ? f * s.n : f), 1);

// quarters：含 shares（股本 ÷ 10）、netIncome、eps；prices：FinMind 日股價
// 回傳 { k, splits }
export function detectSplit(quarters, prices, issued) {
  const q = [...quarters].reverse().find((x) => isNum(x.shares) && x.shares > 0);
  if (!q) return { k: 1, splits: [] };
  // 依 EPS 推算的倍數：近 4 季取中位數，避免單季 EPS 太小造成誤差
  const es = quarters.slice(-4).filter((x) => isNum(x.eps) && Math.abs(x.eps) >= 0.05 && isNum(x.netIncome) && x.shares > 0)
    .map((x) => x.netIncome / x.eps / x.shares).sort((a, b) => a - b);
  const kEps = es.length ? snapK(es[Math.floor(es.length / 2)]) : 1;
  const k = isNum(issued) ? snapK(issued / q.shares) : (es.length === 4 ? kEps : 1);
  if (k === 1) return { k: 1, splits: [] };
  const splits = findSplits(prices, k);
  // 股數登記已變更、但新股還沒開始交易（股價沒跳、EPS 也還是舊的）→ 先維持舊面額
  if (!splits.length && kEps === 1 && es.length) return { k: 1, splits: [], pending: true };
  return { k, splits };
}

// 把各季股數、EPS 換成今天的面額
export function adjustQuarters(quarters, { k, splits }) {
  if (k === 1) return;
  for (const q of quarters) {
    if (!isNum(q.shares)) continue;
    const old = q.shares;
    q.shares = old * k;
    if (!isNum(q.eps) || !isNum(q.netIncome) || q.eps === 0) continue;
    // 這季 EPS 用哪一種面額計算：看 淨利 ÷ EPS 最接近哪一個股數；都不接近時（例如分割年度第 4 季是相減得來）用 淨利 ÷ 股數
    const imp = q.netIncome / q.eps;
    const fs = [1, ...splits.map((s) => splitFactor(splits, s.date) * s.n), k];
    const f = fs.reduce((a, b) => (near(imp * b, q.shares) < near(imp * a, q.shares) ? b : a));
    q.eps = imp > 0 && near(imp * f, q.shares) <= 0.3 ? q.eps / f : q.netIncome / q.shares;
  }
}
