// 用網站實際的資料（thermo-hist＋thermo-index）與規則（js/thermo-signal.js）重驗各判斷之後的加權指數表現。用法：node tools/research/verify-rules.mjs
import fs from 'node:fs';
import { judge } from '../../js/thermo-signal.js';
const J = (f) => JSON.parse(fs.readFileSync(new URL('../../data/' + f, import.meta.url)));
const W = [...J('thermo-hist.json').weeks, ...J('thermo-index.json').weeks].filter((w) => w.ix != null);
for (let i = 1; i < W.length; i++) { const g = (Date.parse(W[i].d) - Date.parse(W[i - 1].d)) / 864e5; if (g <= 0 || g > 20) console.log('日期不連續', W[i - 1].d, W[i].d); }
const f1 = (v) => (v >= 0 ? '+' : '') + v.toFixed(1), avg = (a) => a.reduce((x, y) => x + y, 0) / a.length;
const fw = (i, h) => (i + h < W.length ? (W[i + h].ix / W[i].ix - 1) * 100 : null);
const dd = (i, h) => (Math.min(...W.slice(i, i + h + 1).map((w) => w.ix)) / W[i].ix - 1) * 100;
function rep(name, f, from, to, det) {
  const all = W.map((w, i) => i).filter((i) => W[i].d >= from && W[i].d <= to), k = all.filter((i) => f(W[i])), ok = (a) => a.map((i) => fw(i, 52)).filter((v) => v != null);
  const a = ok(k), b = ok(all), ep = []; for (const i of k) if (ep.length && i - ep.at(-1)[1] <= 8) ep.at(-1)[1] = i; else ep.push([i, i]);
  console.log(`${name} ${from.slice(0, 4)}-${to.slice(0, 4)}：${k.length} 週 ${ep.length} 段｜一年後 ${a.length ? f1(avg(a)) : '—'}%（全部 ${f1(avg(b))}%）上漲 ${a.length ? Math.round(a.filter((v) => v > 0).length / a.length * 100) : '—'}%（${Math.round(b.filter((v) => v > 0).length / b.length * 100)}%）｜一年內最多再跌 ${k.length ? Math.min(...k.map((i) => dd(i, 52))).toFixed(0) : '—'}%`);
  if (det) for (const [s, e] of ep) console.log(`    ${W[s].d}～${W[e].d} 首日後一年 ${fw(s, 52) == null ? '未滿' : f1(fw(s, 52)) + '%'}，最多再跌 ${dd(s, 52).toFixed(0)}%`);
}
const P = [['2000-01-01', '2012-12-31'], ['2013-01-01', '2026-12-31']];
for (const p of P) {
  rep('極度恐慌', (w) => judge(w)?.key === 'panic', ...p, true); rep('寬度<20（兩種合計）', (w) => w.br != null && w.br < 20, ...p, true); rep('寬度<20 但非極度恐慌', (w) => judge(w)?.key === 'low', ...p);
  rep('便宜但還沒恐慌', (w) => judge(w)?.key === 'cheap', ...p); rep('偏高', (w) => judge(w)?.key === 'hot', ...p);
  rep('融資≥30%', (w) => w.mg != null && w.mg >= 30, ...p); rep('寬度背離≥10', (w) => w.dv != null && w.dv >= 10, ...p, true);
}
