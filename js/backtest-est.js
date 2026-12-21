// 規則推估回頭驗證：假裝回到過去某一天，只用「那天拿得到的資料」重跑同一套規則推估（estimate.js），
// 再和後來公布的實際數字比，看規則推估平常差多少、偏高還是偏低。
// 規則推估是固定公式、沒有人為判斷，所以重跑的結果就是網站當時會顯示的數字。
// 限制：資料來源給的是最新版本的財報（之後若有重編，用的是重編後的數字）。
import { summarize } from './metrics.js?v=202612210444';
import { estimateQuarters, estimateAnnual } from './estimate.js?v=202612210444';
import { EST_HINT } from './config.js?v=202612210444';
import { isNum, addDays, mean } from './util.js?v=202612210444';

// 財報公布期限（台股）：Q1 5/15、Q2 8/14、Q3 11/14、年報隔年 3/31
const twReportDate = (fy, fq) => (fq === 4 ? `${fy + 1}-03-31` : `${fy}-${['05-15', '08-14', '11-14'][fq - 1]}`);
// 美股：季報約 40～45 天、年報約 60～75 天
const usReportDate = (q) => addDays(q.end, q.fq === 4 ? 75 : 45);
const reportDate = (stock, q) => (stock.market === 'TW' ? twReportDate(q.fy, q.fq) : usReportDate(q));
// 台股月營收：次月 10 日前公布
const revPublished = (y, m) => (m === 12 ? `${y + 1}-01-10` : `${y}-${String(m + 1).padStart(2, '0')}-10`);

// 某一天的「當時」股票資料：股價用那天以前最後一個月收盤；月營收只留那天以前已公布的
function asOf(stock, date) {
  const m = stock.monthly.filter((x) => x.date <= date).pop();
  return {
    ...stock,
    price: m ? m.close : stock.price, priceDate: m ? m.date : stock.priceDate,
    monthRevenue: stock.monthRevenue ? stock.monthRevenue.filter((r) => revPublished(r.y, r.m) <= date) : stock.monthRevenue,
  };
}

const err = (est, act) => (isNum(est) && isNum(act) && act > 0 ? est / act - 1 : null);

// 月營收資料涵蓋的最早年份：被驗證那一季和去年同期都要有，否則那一季的推估方式會和網站當時不同
function revCovers(stock, fy) {
  if (stock.market !== 'TW' || !stock.monthRevenue || !stock.monthRevenue.length) return true;
  const y0 = Math.min(...stock.monthRevenue.map((r) => r.y));
  return fy - 1 >= y0;
}

// 季度：最近 n 季，每一季都用「上一季財報公布那天」的資料推估
export function hindcastQuarters(stock, A, Q, n = 8) {
  const rows = [];
  for (let i = Math.max(8, Q.length - n); i < Q.length; i++) {
    const target = Q[i], prev = Q[i - 1];
    if (!revCovers(stock, target.fy)) continue;
    const day = reportDate(stock, prev);
    const st = asOf(stock, day);
    const QQ = Q.slice(0, i), AA = A.filter((a) => a.end <= prev.end);
    try {
      const S = summarize(st, AA, QQ);
      const e = estimateQuarters(st, QQ, S).find((x) => x.key === target.key);
      if (!e) continue;
      rows.push({
        key: target.key, asOf: day, basis: e.basis,
        estRev: e.revenue, actRev: target.revenue, errRev: err(e.revenue, target.revenue),
        estEps: e.eps, actEps: target.eps, errEps: err(e.eps, target.eps),
      });
    } catch (ex) { console.warn('回頭驗證（季）', target.key, ex); }
  }
  return rows;
}

// 年度：最近 n 個完整年度，各用兩個時間點推估——
// 年初（去年年報公布時，一季都還沒公布）、第 3 季財報公布後（已有 3 季實際數字）
export function hindcastAnnual(stock, A, Q, n = 5) {
  const rows = [];
  for (const a of A.slice(-n)) {
    const y = a.fy;
    const row = { fy: y, actRev: a.revenue, actEps: a.eps };
    for (const [tag, upto] of [['start', 0], ['q3', 3]]) {
      const QQ = Q.filter((q) => q.fy < y || (q.fy === y && q.fq <= upto));
      const AA = A.filter((x) => x.fy < y);
      const last = QQ[QQ.length - 1];
      if (QQ.length < 8 || AA.length < 3 || !last || last.key !== (upto ? `${y}Q${upto}` : `${y - 1}Q4`)) continue;
      // 年初推估不會用到月營收（第一年直接用年度公式）；第 3 季後推估的第 4 季要用 10 月營收
      if (upto && !revCovers(stock, y)) continue;
      const day = reportDate(stock, last);
      try {
        const st = asOf(stock, day);
        const S = summarize(st, AA, QQ);
        const QE = estimateQuarters(st, QQ, S);
        const est = estimateAnnual(st, AA, QQ, QE, S);
        const e = est.years.find((x) => x.fy === y);
        if (!e) continue;
        row[tag] = { asOf: day, basis: e.basis, estRev: e.revenue, estEps: e.eps,
          errRev: err(e.revenue, a.revenue), errEps: err(e.eps, a.eps) };
      } catch (ex) { console.warn('回頭驗證（年）', y, tag, ex); }
    }
    if (row.start || row.q3) rows.push(row);
  }
  return rows;
}

// 摘要：平均差多少（取絕對值）、偏高幾次、偏低幾次
export function errSummary(list) {
  const v = list.filter(isNum);
  if (!v.length) return null;
  return { n: v.length, mae: mean(v.map(Math.abs)), high: v.filter((x) => x > 0).length, low: v.filter((x) => x < 0).length };
}

// 報告頁的準確度提醒：超過允差才回傳文字，否則回傳空字串
const pct = (v) => `${Math.round(v * 100)}%`;
export function estHint(kind, rows) {
  if (!EST_HINT.enabled) return '';
  const cfg = EST_HINT[kind];
  const pickRev = kind === 'quarter' ? (r) => r.errRev : (r) => r.start && r.start.errRev;
  const pickEps = kind === 'quarter' ? (r) => r.errEps : (r) => r.start && r.start.errEps;
  const items = [];
  for (const [name, get, tol] of [['營收', pickRev, cfg.rev], ['EPS', pickEps, cfg.eps]]) {
    const s = errSummary(rows.map(get));
    if (!s || s.n < cfg.minN) continue;
    const lean = Math.max(s.high, s.low) / s.n >= EST_HINT.biasShare;
    if (s.mae > tol || (lean && s.mae > tol / 2)) {
      const dir = lean ? `，${s.n} 次裡${s.high > s.low ? `偏高 ${s.high} 次` : `偏低 ${s.low} 次`}` : '';
      items.push(`${name === 'EPS' ? 'EPS ' : name}平均差 ${pct(s.mae)}${dir}`);
    }
  }
  if (!items.length) return '';
  const what = kind === 'quarter' ? `過去 ${rows.length} 季的下一季推估` : `過去 ${rows.length} 年的年初推估`;
  return `這檔股票的規則推估過去誤差較大：${what}，${items.join('；')}。看 E 欄位時請保留誤差空間`;
}
