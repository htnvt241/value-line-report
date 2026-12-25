// 三表勾稽檢查：用會計上一定要成立的關係，檢查抓到的財報數字有沒有對上
// 對不上不一定是公司財報錯，比較常見的是資料來源漏抓、科目對錯、單位或期間錯。
// 每項檢查回傳 ok（對上）／fail（對不上）／na（缺資料或不適用）。
import { isNum, daysBetween } from './util.js?v=202612251330';

const abs = Math.abs;
const nums = (...v) => v.every(isNum);

// major＝會計恆等式，對不上就代表資料很可能有問題（報告頁上方會提醒）；
// ref＝參考，對不上可能有正當原因（說明寫在 why）
export const CHECKS = [
  {
    key: 'bs', name: '資產＝負債＋權益', level: 'major',
    why: '資產負債表一定要平衡。對不上通常是資料來源漏抓或抓錯科目。',
    run(q, p, st) {
      const c = q.chk || {};
      if (st.market === 'US') {
        // 美股：「總資產」和「負債及權益總計」兩個科目要相等
        if (!nums(q.assets, c.liabEq)) return { s: 'na' };
        return judge(q.assets - c.liabEq, 0.002 * abs(q.assets), q.assets);
      }
      if (!nums(q.assets, q.liab, c.equityAll)) return { s: 'na' };
      return judge(q.assets - q.liab - c.equityAll, 0.002 * abs(q.assets), q.assets);
    },
  },
  {
    key: 'pretax', name: '稅前淨利：損益表＝現金流量表', level: 'major', tw: true,
    why: '台股現金流量表從「稅前淨利」開始算，應該和損益表的稅前淨利一樣。',
    run(q) {
      const c = q.chk || {};
      if (!nums(q.pretax, c.cfPretax)) return { s: 'na' };
      return judge(q.pretax - c.cfPretax, Math.max(0.01 * abs(q.pretax), 0.0005 * abs(q.assets || 0)), q.pretax);
    },
  },
  {
    key: 'ni', name: '稅前淨利 − 所得稅＝稅後淨利', level: 'ref', tw: true,
    why: '有「停業單位損益」的公司這兩邊本來就會差一點，其他情況對不上就要留意。',
    run(q) {
      const c = q.chk || {};
      if (!nums(q.pretax, q.tax, c.niAll)) return { s: 'na' };
      return judge(q.pretax - q.tax - c.niAll, Math.max(0.01 * abs(q.pretax), 0.0005 * abs(q.assets || 0)), q.pretax);
    },
  },
  {
    key: 'gp', name: '營收 − 營業成本＝毛利', level: 'ref',
    why: '台股毛利有時會調整「聯屬公司間未實現銷貨損益」，差 1% 以內不算對不上。',
    run(q, p, st) {
      const c = q.chk || {};
      if (st.market === 'US' && !c.gpReported) return { s: 'na' };
      if (!nums(q.revenue, c.cogs, q.grossProfit) || c.cogs === 0) return { s: 'na' };
      return judge(q.revenue - c.cogs - q.grossProfit, 0.01 * abs(q.revenue), q.revenue);
    },
  },
  {
    key: 'cash', name: '現金增減：資產負債表＝現金流量表', level: 'ref',
    why: '本季期末現金 − 上季期末現金，應該等於現金流量表的「本期現金增減」。金融業兩張表的現金範圍不同，不檢查。',
    run(q, p, st, fin) {
      if (fin) return { s: 'na' };
      if (!p || !consecutive(p, q)) return { s: 'na' };
      const c = q.chk || {}, pc = p.chk || {};
      let now, before, chg;
      if (st.market === 'US') {
        // 先用「含受限制現金」的一組，沒有再用舊定義的一組（兩邊定義要一樣才能比）
        if (nums(c.cashR, pc.cashR, c.cashChgR)) { now = c.cashR; before = pc.cashR; chg = c.cashChgR; }
        else if (nums(c.cashC, pc.cashC, c.cashChgC)) { now = c.cashC; before = pc.cashC; chg = c.cashChgC; }
        else return { s: 'na' };
      } else {
        if (!nums(q.cash, p.cash, c.cfCashChg)) return { s: 'na' };
        now = q.cash; before = p.cash; chg = c.cfCashChg;
      }
      return judge(now - before - chg, Math.max(0.01 * Math.max(abs(now), abs(before)), 0.0005 * abs(q.assets || 0)), Math.max(abs(now), abs(before)));
    },
  },
  {
    key: 'eps', name: '稅後淨利 ÷ EPS ≈ 股數', level: 'ref',
    why: '用淨利 ÷ EPS 反推的股數，和資料裡的股數差 10% 以上就標出來；可能是股數單位、分割換算或淨利科目有問題。以下情況會正常地對不上：有特別股的公司（EPS 已扣特別股股利，台股多在股東會那一季、也就是第 2 季扣，例如國泰金、富邦金）、配股票股利那年（EPS 會追溯調整）、季中大量增資或減資。',
    run(q) {
      if (!nums(q.netIncome, q.eps, q.shares) || q.shares <= 0 || abs(q.eps) < 0.01) return { s: 'na' };
      // 淨利太接近 0 時比例沒有意義（用權益比，不用總資產：銀行、保險的總資產很大，用資產會把正常獲利的季度也略過）
      if (isNum(q.equity) && q.equity > 0 && abs(q.netIncome) < 0.002 * q.equity) return { s: 'na' };
      const implied = q.netIncome / q.eps;
      const r = implied / q.shares - 1;
      return { s: abs(r) <= 0.1 ? 'ok' : 'fail', ratio: r };
    },
  },
];

function judge(diff, tol, base) {
  return { s: abs(diff) <= Math.max(tol, 1) ? 'ok' : 'fail', diff, rel: isNum(base) && base !== 0 ? diff / abs(base) : null };
}
const consecutive = (p, q) => { const d = daysBetween(p.end, q.end); return d >= 80 && d <= 100; };

const nextKey = (fy, fq) => (fq === 4 ? `${fy + 1}Q1` : `${fy}Q${fq + 1}`);

// stock.quarters（原始季資料）→ 每季每項的結果、缺季清單、摘要
export function runChecks(stock, financial) {
  const qs = stock.quarters;
  const rows = qs.map((q, i) => {
    const p = i > 0 ? qs[i - 1] : null;
    const r = {};
    for (const c of CHECKS) {
      if (c.tw && stock.market !== 'TW') { r[c.key] = { s: 'na', tw: true }; continue; }
      try { r[c.key] = c.run(q, p, stock, financial); } catch { r[c.key] = { s: 'na' }; }
    }
    return { key: q.key, res: r };
  });
  // 缺季：第一季到最後一季之間，少了哪幾季
  const have = new Set(qs.map((q) => q.key));
  const gaps = [];
  if (qs.length) {
    let { fy, fq } = qs[0];
    const last = qs[qs.length - 1].key;
    for (let k = nextKey(fy, fq); k !== last && gaps.length < 80; ) {
      if (!have.has(k)) gaps.push(k);
      fy = +k.slice(0, 4); fq = +k.slice(5);
      k = nextKey(fy, fq);
    }
  }
  // 某項檢查「完全沒有資料」：通常是資料來源沒有那個科目，整列標「沒有資料」，不當成問題
  const anyData = Object.fromEntries(CHECKS.map((c) => [c.key, rows.some((r) => r.res[c.key].s !== 'na')]));
  const recent = rows.slice(-12);
  const failsOf = (rs, level) => CHECKS.filter((c) => !level || c.level === level)
    .flatMap((c) => rs.filter((r) => r.res[c.key].s === 'fail').map((r) => ({ check: c, key: r.key })));
  const recentGaps = gaps.filter((k) => recent.length && k >= recent[0].key);
  return {
    rows, gaps, anyData,
    recentMajor: failsOf(recent, 'major'),
    recentRef: failsOf(recent, 'ref'),
    olderFails: failsOf(rows.slice(0, -12)),
    recentGaps,
  };
}
