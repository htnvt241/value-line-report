import { fmt, isNum } from './util.js';
import { SCORING } from './config.js';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ===== 價格 + 價值線圖（對數刻度） =====
export function chartSVG(stock, vl, A) {
  const ms = stock.monthly;
  if (!ms.length) return '<div class="muted">沒有股價資料</div>';
  const W = 900, H = 260, L = 50, R = 12, T = 12, B = 26;
  const t0 = new Date(ms[0].date).getTime();
  const vlEnd = vl.length ? new Date(vl[vl.length - 1].date).getTime() : 0;
  const t1 = Math.max(new Date(ms[ms.length - 1].date).getTime(), vlEnd);
  const vals = [...ms.map((m) => m.high), ...ms.map((m) => m.low), ...vl.map((v) => v.value)].filter((v) => isNum(v) && v > 0);
  let lo = Math.min(...vals) * 0.9, hi = Math.max(...vals) * 1.1;
  const x = (d) => L + ((new Date(d).getTime() - t0) / (t1 - t0 || 1)) * (W - L - R);
  const y = (v) => T + (1 - (Math.log(v) - Math.log(lo)) / (Math.log(hi) - Math.log(lo))) * (H - T - B);

  // 刻度
  const ticks = [];
  const mag = Math.pow(10, Math.floor(Math.log10(lo)));
  for (let p = mag; p <= hi; p *= 10) for (const k of [1, 2, 5]) { const v = p * k; if (v >= lo && v <= hi) ticks.push(v); }
  let g = ticks.map((v) => `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${L - 6}" y="${y(v) + 4}" class="axis" text-anchor="end">${fmt.num(v, v < 10 ? 1 : 0)}</text>`).join('');
  const y0 = +ms[0].date.slice(0, 4), y1 = new Date(t1).getUTCFullYear();
  for (let yr = y0 + 1; yr <= y1; yr++) { const xx = x(`${yr}-01-01`); g += `<line x1="${xx}" x2="${xx}" y1="${T}" y2="${H - B}" class="grid"/><text x="${xx + 3}" y="${H - 8}" class="axis">${yr}</text>`; }

  // 月 K 高低線
  const bars = ms.map((m) => isNum(m.high) && isNum(m.low) ? `<line x1="${x(m.date)}" x2="${x(m.date)}" y1="${y(m.high)}" y2="${y(m.low)}" class="bar"/>` : '').join('');
  const priceLine = ms.map((m, i) => `${i ? 'L' : 'M'}${x(m.date).toFixed(1)},${y(m.close).toFixed(1)}`).join('');
  // 價值線（階梯）
  const act = vl.filter((v) => !v.est), est = vl.filter((v) => v.est);
  const step = (arr, from) => {
    if (!arr.length) return '';
    let d = from ? `M${x(from.date)},${y(from.value)}` : `M${x(arr[0].date)},${y(arr[0].value)}`;
    let prev = from || arr[0];
    for (const v of (from ? arr : arr.slice(1))) { d += `L${x(v.date)},${y(prev.value)}L${x(v.date)},${y(v.value)}`; prev = v; }
    return d;
  };
  const vlPos = (arr) => arr.filter((v) => v.value > 0);
  const actP = vlPos(act), estP = vlPos(est);
  const vlLine = `<path d="${step(actP)}" class="vl"/>` + (estP.length ? `<path d="${step(estP, actP[actP.length - 1])}" class="vl est"/>` : '');

  return `<svg viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="股價與價值線">
    ${g}${bars}<path d="${priceLine}" class="price"/>${vlLine}
  </svg>
  <div class="legend"><span class="lg price"></span>月收盤價（細線為當月高低）<span class="lg vl"></span>價值線＝近四季 EPS × 5 年中位數本益比<span class="lg vl est"></span>規則推估</div>`;
}

// ===== 共用：標頭 =====
export function headerHTML(stock, S, sc, est) {
  const unit = stock.currency === 'TWD' ? '元' : 'USD';
  const fair = isNum(S.epsTTM) && isNum(S.peHist) ? S.epsTTM * S.peHist : null;
  const lt = est.longTerm;
  return `
  <div class="vl-head">
    <div class="title">
      <h1>${esc(stock.name)} <span class="tk">${esc(stock.ticker)}</span></h1>
      <div class="sub">${esc([stock.market === 'TW' ? '台股' : '美股', stock.exchange, stock.industry].filter(Boolean).join('｜'))}</div>
    </div>
    <div class="boxes">
      <div class="box"><b>股價</b><span>${fmt.num(S.price)}</span><small>${esc(S.priceDate || '')} ${unit}</small></div>
      <div class="box"><b>本益比</b><span>${fmt.x(S.peNow, 1)}</span><small>近四季 EPS ${fmt.num(S.epsTTM)}</small></div>
      <div class="box"><b>5 年中位數本益比</b><span>${fmt.x(S.peHist, 1)}</span><small>目前是其 ${fmt.x(S.peVsHist, 2)} 倍</small></div>
      <div class="box"><b>股價淨值比</b><span>${fmt.x(S.pb, 2)}</span><small>每股淨值 ${fmt.num(S.bvps)}</small></div>
      <div class="box"><b>殖利率</b><span>${fmt.pct(S.yieldTTM)}</span><small>近一年股利 ${fmt.num(S.dpsTTM)}</small></div>
      <div class="box hl"><b>價值線價位</b><span>${fmt.num(fair)}</span><small>近四季 EPS × 5 年中位數本益比</small></div>
      <div class="box score g-${sc.grade}"><b>綜合評分</b><span>${isNum(sc.total) ? sc.total.toFixed(0) : '—'}</span><small>等級 ${sc.grade}（${sc.gradeLabel}）</small></div>
    </div>
    ${lt ? `<div class="proj">規則推估 ${lt.label} 年：股價區間 <b>${fmt.num(lt.priceLo)} – ${fmt.num(lt.priceHi)}</b>（EPS ${fmt.num(lt.eps)} × 近 5 年年均本益比最低～最高），中值 ${fmt.num(lt.priceMid)}，換算含息年報酬約 <b>${fmt.pct(lt.annualReturn)}</b></div>` : ''}
  </div>`;
}

function starStr(n) { return isNum(n) ? '★'.repeat(n) + '☆'.repeat(5 - n) : '—'; }

export function scoreSideHTML(sc) {
  return `<div class="ratings"><h3>評分</h3>${sc.dims.map((d) => `<div class="rt"><span>${d.name}</span><span class="stars">${starStr(d.stars)}</span><span class="pts">${isNum(d.score) ? d.score.toFixed(1) : '—'}/${d.max}</span></div>`).join('')}
  <div class="rt total"><span>總分</span><span></span><span class="pts">${isNum(sc.total) ? sc.total.toFixed(0) : '—'}/100</span></div></div>`;
}

// ===== 表格工具 =====
function table(cols, rows, opts = {}) {
  const head = `<tr><th></th>${cols.map((c) => `<th class="${c.est ? 'est' : ''}">${esc(c.label)}${c.est ? '<sup>E</sup>' : ''}</th>`).join('')}</tr>`;
  const body = rows.map((r) => {
    if (r.section) return `<tr class="section"><td colspan="${cols.length + 1}">${esc(r.section)}</td></tr>`;
    return `<tr><th>${esc(r.label)}</th>${cols.map((c) => `<td class="${c.est ? 'est' : ''}">${r.f(c.d)}</td>`).join('')}</tr>`;
  }).join('');
  return `<div class="tbl-wrap"><table class="stat ${opts.cls || ''}">${head}${body}</table></div>`;
}

const money = (stock) => (stock.moneyUnit === 'yi'
  ? { f: (v) => fmt.yi(v), u: '億元' }
  : { f: (v) => fmt.mil(v), u: '百萬美元' });

// ===== 年度報告 =====
export function annualHTML(stock, A, S, sc, est, chart) {
  const M = money(stock);
  const cols = [...A.slice(-10).map((a) => ({ label: String(a.fy), d: a })), ...est.years.map((y) => ({ label: String(y.fy), d: y, est: true }))];
  const lt = est.longTerm;
  if (lt) cols.push({ label: lt.label, d: { ...lt, avgPE: lt.pe, high: lt.priceHi, low: lt.priceLo, isLT: true }, est: true });
  const v = (k, f) => (d) => f(d[k]);
  const rows = [
    { section: '每股數據' },
    { label: '每股營收', f: v('revPS', (x) => fmt.num(x)) },
    { label: '每股現金流（淨利＋折舊）', f: v('cfPS', (x) => fmt.num(x)) },
    { label: '每股盈餘 EPS', f: v('eps', (x) => `<b>${fmt.num(x)}</b>`) },
    { label: '每股現金股利', f: v('dps', (x) => fmt.num(x)) },
    { label: '每股資本支出', f: v('capexPS', (x) => fmt.num(x)) },
    { label: '每股淨值', f: v('bvps', (x) => fmt.num(x)) },
    { label: `流通股數（${stock.market === 'TW' ? '億股' : '百萬股'}）`, f: v('shares', (x) => (stock.market === 'TW' ? fmt.yi(x, 2) : fmt.mil(x, 0))) },
    { section: '股價與評價' },
    { label: '年度最高價', f: v('high', (x) => fmt.num(x)) },
    { label: '年度最低價', f: v('low', (x) => fmt.num(x)) },
    { label: '年均本益比', f: v('avgPE', (x) => fmt.x(x, 1)) },
    { label: '年均殖利率', f: v('avgYield', (x) => fmt.pct(x)) },
    { section: `損益（${M.u}）` },
    { label: '營收', f: v('revenue', M.f) },
    { label: '營收年增率', f: v('revYoY', (x) => fmt.pct(x)) },
    { label: '毛利率', f: v('grossMargin', (x) => fmt.pct(x)) },
    { label: '營業利益率', f: v('opMargin', (x) => fmt.pct(x)) },
    { label: '折舊攤銷', f: v('dep', M.f) },
    { label: '稅後淨利', f: v('netIncome', M.f) },
    { label: '所得稅率', f: v('taxRate', (x) => fmt.pct(x)) },
    { label: '淨利率', f: v('netMargin', (x) => fmt.pct(x)) },
    { section: `資產負債與現金流（${M.u}）` },
    { label: '營運資金', f: v('workingCap', M.f) },
    { label: '長期負債', f: v('ltDebt', M.f) },
    { label: '股東權益', f: v('equity', M.f) },
    { label: '負債比', f: v('debtRatio', (x) => fmt.pct(x)) },
    { label: '自由現金流', f: v('fcf', M.f) },
    { section: '報酬率' },
    { label: '總資本報酬率', f: v('rotc', (x) => fmt.pct(x)) },
    { label: '股東權益報酬率 ROE', f: v('roe', (x) => `<b>${fmt.pct(x)}</b>`) },
    { label: '保留盈餘÷淨值', f: v('retainedToEq', (x) => fmt.pct(x)) },
    { label: '配息率', f: v('payout', (x) => fmt.pct(x)) },
  ];
  return `
  <div class="report">
    ${headerHTML(stock, S, sc, est)}
    <div class="grid2"><div>${chart}</div>${scoreSideHTML(sc)}</div>
    <h2>年度統計表</h2>
    ${table(cols, rows)}
    ${estNote(est, 'annual')}
    ${notesHTML(stock)}
  </div>`;
}

// ===== 季度報告 =====
export function quarterlyHTML(stock, Q, QE, A, S, sc, est, chart) {
  const M = money(stock);
  const cols = [...Q.slice(-12).map((q) => ({ label: q.key, d: q })), ...QE.slice(0, Math.max(2, QE.length)).map((q) => ({ label: q.key, d: q, est: true }))];
  const v = (k, f) => (d) => f(d[k]);
  const rows = [
    { section: `損益（${M.u}）` },
    { label: '營收', f: v('revenue', M.f) },
    { label: '營收年增率', f: v('revYoY', (x) => fmt.pct(x)) },
    { label: '營收季增率', f: v('revQoQ', (x) => fmt.pct(x)) },
    { label: '毛利率', f: v('grossMargin', (x) => fmt.pct(x)) },
    { label: '營業利益率', f: v('opMargin', (x) => fmt.pct(x)) },
    { label: '淨利率', f: v('netMargin', (x) => fmt.pct(x)) },
    { label: '稅後淨利', f: v('netIncome', M.f) },
    { section: '每股' },
    { label: '單季 EPS', f: v('eps', (x) => `<b>${fmt.num(x)}</b>`) },
    { label: 'EPS 年增率', f: v('epsYoY', (x) => fmt.pct(x)) },
    { label: '近四季 EPS', f: v('epsTTM', (x) => fmt.num(x)) },
    { label: '每股淨值', f: v('bvps', (x) => fmt.num(x)) },
    { label: '該期現金股利', f: v('dps', (x) => fmt.num(x, 2)) },
    { section: `財務體質（${M.u}）` },
    { label: 'ROE（單季）', f: v('roe', (x) => fmt.pct(x, 2)) },
    { label: '營業現金流', f: v('ocf', M.f) },
    { label: '資本支出', f: v('capex', M.f) },
    { label: '自由現金流', f: v('fcf', M.f) },
    { label: '負債比', f: v('debtRatio', (x) => fmt.pct(x)) },
    { label: '流動比率', f: v('currentRatio', (x) => fmt.x(x)) },
  ];
  const bases = QE.map((q) => `<li>${q.key}：${esc(q.basis)}</li>`).join('');
  return `
  <div class="report">
    ${headerHTML(stock, S, sc, est)}
    <div class="grid2"><div>${chart}</div>${scoreSideHTML(sc)}</div>
    <h2>近 ${Math.min(12, Q.length)} 季統計表</h2>
    ${table(cols, rows)}
    <div class="note est-note"><b>E＝規則推估</b>（不是分析師預估）：營收依下列方式外推，淨利率用近四季平均，EPS＝推估淨利 ÷ 最新股數。<ul>${bases}</ul></div>
    <h2>季度矩陣</h2>
    <div class="matrices">
      ${matrix(stock, Q, QE, 'revenue', `營收（${M.u}）`, M.f)}
      ${matrix(stock, Q, QE, 'eps', '每股盈餘 EPS', (x) => fmt.num(x))}
      ${matrix(stock, Q, QE, 'dps', '現金股利（依所屬期間）', (x) => fmt.num(x, 2), A)}
    </div>
    ${notesHTML(stock)}
  </div>`;
}

function matrix(stock, Q, QE, key, title, f, A) {
  const all = [...Q, ...QE];
  const fys = [...new Set(all.map((q) => q.fy))].sort().slice(-7);
  const rows = fys.map((fy) => {
    const cells = [1, 2, 3, 4].map((fq) => {
      const q = all.find((x) => x.fy === fy && x.fq === fq);
      return `<td class="${q && q.est ? 'est' : ''}">${q ? f(q[key]) : ''}</td>`;
    });
    const qs = all.filter((x) => x.fy === fy);
    let total = qs.length === 4 && qs.every((q) => isNum(q[key])) ? qs.reduce((s, q) => s + q[key], 0) : null;
    if (key === 'dps' && A) { const a = A.find((x) => x.fy === fy); if (a && isNum(a.dps)) total = a.dps; }
    const anyEst = qs.some((q) => q.est);
    return `<tr><th>${fy}</th>${cells.join('')}<td class="tot ${anyEst ? 'est' : ''}">${f(total)}</td></tr>`;
  }).join('');
  return `<table class="matrix"><caption>${esc(title)}</caption><tr><th>年度</th><th>Q1</th><th>Q2</th><th>Q3</th><th>Q4</th><th>全年</th></tr>${rows}</table>`;
}

function estNote(est, kind) {
  if (!est.years.length) return '';
  return `<div class="note est-note"><b>E＝規則推估</b>（不是分析師預估）：
  <ul>${est.years.map((y) => `<li>${y.fy}：${esc(y.basis)}</li>`).join('')}
  <li>年營收成長率取「3 年年複合成長率、去年年增率、近四季年增率」三者中位數＝${fmt.pct(est.g)}（限制在 −15%～30%）</li>
  <li>股利＝推估 EPS × 近 3 年中位數配息率 ${fmt.pct(est.payout)}；本益比＝近 5 年中位數 ${fmt.x(est.peMid, 1)}</li>
  ${est.longTerm ? `<li>${est.longTerm.label}：EPS 以每年 ${fmt.pct(est.longTerm.gEps)} 成長外推</li>` : ''}</ul></div>`;
}

function notesHTML(stock) {
  return `<div class="note small">${stock.notes.map(esc).join('<br>')}<br>本報告由程式依公開資料自動產生，僅供研究參考，不構成投資建議。</div>`;
}

// ===== 評分說明頁 =====
export function scoreHTML(stock, S, sc) {
  const f = (m, v) => (m.fmt === 'pct' ? fmt.pct(v) : m.fmt === 'int' ? fmt.int(v) : fmt.x(v));
  return `<div class="report">
    <h2>${esc(stock.name)}（${esc(stock.ticker)}）評分明細</h2>
    ${S.financial ? '<p class="note est-note">金融業的負債比、流動比率不適用，「財務安全」只看自由現金流。</p>' : ''}
    <p class="muted">五大面向各 ${100 / SCORING.dimensions.length} 分。每個指標在「差」到「好」之間線性給分，資料不足的指標略過、權重分給同面向其他指標。門檻可在 <code>js/config.js</code> 調整。</p>
    ${sc.dims.map((d) => `
      <h3>${d.name}　<span class="stars">${starStr(d.stars)}</span>　${isNum(d.score) ? d.score.toFixed(1) : '—'} / ${d.max}</h3>
      <table class="stat score-t"><tr><th>指標</th><th>數值</th><th>差</th><th>好</th><th>權重</th><th>得分率</th></tr>
      ${d.metrics.map((m) => `<tr><th>${esc(m.name)}</th><td>${f(m, m.value)}</td><td>${f(m, m.bad)}</td><td>${f(m, m.good)}</td><td>${m.weight}</td><td>${m.pts === null ? '資料不足' : fmt.pct(m.pts, 0)}</td></tr>`).join('')}
      </table>`).join('')}
    <h3>總分 ${isNum(sc.total) ? sc.total.toFixed(1) : '—'}　等級 ${sc.grade}（${sc.gradeLabel}）</h3>
    <p class="muted">等級：${SCORING.grades.map((g) => `${g.grade} ≥ ${g.min}`).join('、')}</p>
  </div>`;
}
