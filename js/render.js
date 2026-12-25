import { fmt, isNum } from './util.js?v=202612250715';
import { SCORING } from './config.js?v=202612250715';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ===== 共用：標頭 =====
export function headerHTML(stock, S, sc, est) {
  const unit = stock.currency === 'TWD' ? '元' : 'USD';
  const fair = S.valueLinePrice;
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
      <div class="box"><b>股價淨值比</b><span>${fmt.x(S.pb, 2)}</span><small>${S.negEquity ? '股東權益為負，不適用' : '每股淨值 ' + fmt.num(S.bvps)}</small></div>
      <div class="box"><b>殖利率</b><span>${fmt.pct(S.yieldTTM)}</span><small>近一年股利 ${fmt.num(S.dpsTTM)}</small></div>
      <div class="box hl"><b>價值線價位</b><span>${fmt.num(fair)}</span><small>近四季每股現金流 × ${fmt.x(S.cfMult, 0)}</small></div>
      <div class="box score g-${sc.grade}"><b>綜合評分</b><span>${isNum(sc.total) ? sc.total.toFixed(0) : '—'}</span><small>${isNum(sc.total) ? `等級 ${sc.grade}（${sc.gradeLabel}）` : sc.gradeLabel}${sc.financial ? '｜金融業標準' : ''}</small></div>
    </div>
  </div>`;
}

function starStr(n) { return isNum(n) ? '★'.repeat(n) + '☆'.repeat(5 - n) : '—'; }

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
export function annualHTML(stock, A, S, sc, est, chart, side, hint) {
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
    <div class="gov-slot"></div>
    <div class="chk-slot"></div>
    <div class="grid2"><div>${chart}</div>${side}</div>
    <h2>年度統計表</h2>
    ${table(cols, rows)}
    ${estNote(est, 'annual', hint)}
    ${notesHTML(stock)}
  </div>`;
}

// ===== 季度報告 =====
export function quarterlyHTML(stock, Q, QE, A, S, sc, est, chart, side, hint) {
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
    <div class="gov-slot"></div>
    <div class="chk-slot"></div>
    <div class="grid2"><div>${chart}</div>${side}</div>
    <h2>近 ${Math.min(12, Q.length)} 季統計表</h2>
    ${table(cols, rows)}
    <div class="note est-note"><b>E＝規則推估</b>（不是分析師預估）：營收依下列方式外推，淨利率用近四季平均，EPS＝推估淨利 ÷ 最新股數。<ul>${bases}</ul>${hintHTML(hint)}</div>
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

function estNote(est, kind, hint) {
  if (!est.years.length) return '';
  return `<div class="note est-note"><b>E＝規則推估</b>（不是分析師預估）：
  <ul>${est.years.map((y) => `<li>${y.fy}：${esc(y.basis)}</li>`).join('')}
  <li>年營收成長率取「3 年年複合成長率、去年年增率、近四季年增率」三者中位數＝${fmt.pct(est.g)}（限制在 −15%～30%）</li>
  <li>股利＝推估 EPS × 近 3 年中位數配息率 ${fmt.pct(est.payout)}；本益比＝近 5 年中位數 ${fmt.x(est.peMid, 1)}</li>
  ${est.longTerm ? `<li>${est.longTerm.label}：EPS 以每年 ${fmt.pct(est.longTerm.gEps)} 成長外推</li>` : ''}</ul>${hintHTML(hint)}</div>`;
}

// 規則推估誤差超過允差時的提醒（允差在 config.js 的 EST_HINT）
const hintHTML = (hint) => (hint ? `<div class="est-hint">⚠ ${esc(hint)}，詳見<a href="#" data-goto="check">「資料檢查」</a>。</div>` : '');

function notesHTML(stock) {
  return `<div class="note small">${stock.notes.map(esc).join('<br>')}<br>本報告由程式依公開資料自動產生，僅供研究參考，不構成投資建議。</div>`;
}

// ===== 評分說明頁 =====
export function scoreHTML(stock, S, sc) {
  const f = (m, v) => (m.fmt === 'pct' ? fmt.pct(v) : m.fmt === 'pct2' ? fmt.pct(v, 2) : m.fmt === 'int' ? fmt.int(v) : fmt.x(v));
  return `<div class="report">
    <h2>${esc(stock.name)}（${esc(stock.ticker)}）評分明細</h2>
    ${S.financial ? '<p class="note est-note"><b>本報告採用金融業評分標準。</b>金融業的營收含投資損益、波動大，本益比也隨 EPS 大幅起伏，因此改看 ROE／ROA、每股淨值成長、股東權益÷總資產、股價淨值比與殖利率。銀行資本適足率、逾放比、保險 RBC 等專業指標免費資料取不到，「財務安全」以「權益÷資產」替代。</p>' : ''}
    <p class="muted">五大面向各 20 分。每個指標在「差」到「好」之間線性給分。任一指標資料不足，該面向就不計分，總分也標「資料不足」；「不適用」的指標（例如金融業的負債比）則略過，由同面向其他指標補權重。門檻可在 <code>js/config.js</code> 調整。</p>
    ${sc.dims.map((d) => `
      <h3>${d.name}　<span class="stars">${d.status === 'missing' ? `資料不足（缺 ${d.missing} 項，不計分）` : d.status === 'na' ? '不適用' : starStr(d.stars)}</span>　${isNum(d.score) ? d.score.toFixed(1) + ' / ' + d.max : ''}</h3>
      <table class="stat score-t"><tr><th>指標</th><th>數值</th><th>差</th><th>好</th><th>權重</th><th>得分率</th></tr>
      ${d.metrics.map((m) => `<tr><th>${esc(m.name)}</th><td>${m.text ? esc(m.text) : f(m, m.value)}</td><td>${f(m, m.bad)}</td><td>${f(m, m.good)}</td><td>${m.weight}</td><td>${m.status === 'na' ? '不適用（不列入）' : m.status === 'missing' ? '<b class="neg">資料不足</b>' : fmt.pct(m.pts, 0)}</td></tr>`).join('')}
      </table>`).join('')}
    <h3>總分 ${isNum(sc.total) ? `${sc.total}　等級 ${sc.grade}（${sc.gradeLabel}）` : `—　${sc.gradeLabel}`}</h3>
    <p class="muted">等級：${SCORING.grades.map((g) => `${g.grade}（${g.label}）≥ ${g.min}`).join('、')}。門檻依約 1,200 個台美股年度樣本校準：A 約前 5%、B 約前 20%、C 中間 50%、D 約 20%、E 約後 10%。</p>
  </div>`;
}

// ===== 資料檢查分頁：三表勾稽檢查＋規則推估回頭驗證 =====
// 報告頁上方的提醒（只在重大檢查對不上、或缺季時出現）
export function checkFlagHTML(chk) {
  if (!chk) return '';
  const parts = [];
  const byCheck = new Map();
  for (const f of chk.recentMajor) { if (!byCheck.has(f.check.name)) byCheck.set(f.check.name, []); byCheck.get(f.check.name).push(f.key); }
  for (const [name, keys] of byCheck) parts.push(`「${esc(name)}」${keys.length} 季對不上（${esc(keys.join('、'))}）`);
  if (chk.recentGaps.length) parts.push(`缺少 ${esc(chk.recentGaps.join('、'))} 的財報`);
  if (!parts.length) return '';
  return `<div class="check-flag no-print">⚠ 財報資料檢查：${parts.join('；')}，這幾季的數字可能不正確。詳見<a href="#" data-goto="check">「資料檢查」分頁</a>。</div>`;
}

export function checkHTML(stock, S, sc, chk, hq, ha, QE, CHECKS, errSummary) {
  const M = money(stock);
  const recent = chk.rows.slice(-12);
  const cell = (c, r) => {
    const x = r.res[c.key];
    if (x.s === 'ok') return '<td class="ck-ok">✓</td>';
    if (x.s === 'na') return '<td class="muted">—</td>';
    const t = c.key === 'eps' ? `差 ${fmt.pct(x.ratio)}` : `差 ${M.f(x.diff)}${isNum(x.rel) ? `<br><small>${fmt.pct(x.rel, 1)}</small>` : ''}`;
    return `<td class="ck-fail">✗<br><small>${t}</small></td>`;
  };
  const rowsHTML = CHECKS.map((c) => {
    if (c.tw && stock.market !== 'TW') return `<tr><th>${esc(c.name)}</th><td colspan="${recent.length}" class="muted left">美股現金流量表從稅後淨利開始，不檢查</td></tr>`;
    if (!chk.anyData[c.key]) return `<tr><th>${esc(c.name)}</th><td colspan="${recent.length}" class="muted left">${S.financial && c.key === 'cash' ? '金融業不檢查' : '資料來源沒有這幾個科目，無法檢查'}</td></tr>`;
    return `<tr><th>${esc(c.name)}${c.level === 'major' ? ' <span class="ck-major">重要</span>' : ''}</th>${recent.map((r) => cell(c, r)).join('')}</tr>`;
  }).join('');
  const nMajor = chk.recentMajor.length, nRef = chk.recentRef.length;
  const verdict = nMajor || chk.recentGaps.length
    ? `<p class="check-flag">近 12 季有 <b>${nMajor}</b> 個重要項目對不上${chk.recentGaps.length ? `、缺 ${chk.recentGaps.length} 季財報` : ''}：這幾季的數字可能不正確，報告和評分可能受影響。</p>`
    : `<p class="ck-good">近 12 季的重要項目都對得上${nRef ? `；參考項目有 ${nRef} 格對不上（可能有正當原因，見下方說明）` : '，參考項目也都沒問題'}。</p>`;
  const older = chk.olderFails.length ? `<p class="muted">更早的季度有 ${chk.olderFails.length} 格對不上（${esc([...new Set(chk.olderFails.map((f) => f.key))].slice(0, 12).join('、'))}${new Set(chk.olderFails.map((f) => f.key)).size > 12 ? ' 等' : ''}）。</p>` : '';
  const gapsAll = chk.gaps.length ? `<p class="muted">資料來源缺少的季度：${esc(chk.gaps.join('、'))}。</p>` : '';

  // 規則推估回頭驗證
  const pctCell = (v) => `<td class="${isNum(v) ? (v > 0 ? 'ck-hi' : 'ck-lo') : ''}">${isNum(v) ? (v > 0 ? '+' : '') + fmt.pct(v) : '—'}</td>`;
  const sumLine = (label, list) => {
    const s = errSummary(list);
    return s ? `${label}平均差 <b>${fmt.pct(s.mae)}</b>（${s.n} 次裡偏高 ${s.high} 次、偏低 ${s.low} 次）` : `${label}—`;
  };
  const next = QE && QE[0];
  const qTable = hq.length ? `<div class="tbl-wrap"><table class="stat ck-t"><tr><th>季度</th><th>推估時點</th><th>推估營收</th><th>實際營收</th><th>差</th><th>推估 EPS</th><th>實際 EPS</th><th>差</th><th class="left">推估方式</th></tr>
    ${hq.map((r) => `<tr><th>${r.key}</th><td>${r.asOf}</td><td>${M.f(r.estRev)}</td><td>${M.f(r.actRev)}</td>${pctCell(r.errRev)}<td>${fmt.num(r.estEps)}</td><td>${fmt.num(r.actEps)}</td>${pctCell(r.errEps)}<td class="left small">${esc(r.basis)}</td></tr>`).join('')}
    ${next ? `<tr class="ck-next"><th>${next.key}</th><td>現在</td><td>${M.f(next.revenue)}</td><td>尚未公布</td><td></td><td>${fmt.num(next.eps)}</td><td>尚未公布</td><td></td><td class="left small">${esc(next.basis)}</td></tr>` : ''}
    </table></div>
    <p>${sumLine('營收：', hq.map((r) => r.errRev))}；${sumLine('EPS：', hq.map((r) => r.errEps))}。</p>` : '<p class="muted">季數不夠，無法回頭驗證。</p>';
  const aCell = (x) => (x ? `<td>${M.f(x.estRev)}</td>${pctCell(x.errRev)}<td>${fmt.num(x.estEps)}</td>${pctCell(x.errEps)}` : '<td colspan="4" class="muted">資料不足</td>');
  const aTable = ha.length ? `<div class="tbl-wrap"><table class="stat ck-t"><tr><th rowspan="2">年度</th><th rowspan="2">實際營收</th><th rowspan="2">實際 EPS</th><th colspan="4">年初推估（還沒有任何一季）</th><th colspan="4">第 3 季財報後推估</th></tr>
    <tr><th>營收</th><th>差</th><th>EPS</th><th>差</th><th>營收</th><th>差</th><th>EPS</th><th>差</th></tr>
    ${ha.map((r) => `<tr><th>${r.fy}</th><td>${M.f(r.actRev)}</td><td>${fmt.num(r.actEps)}</td>${aCell(r.start)}${aCell(r.q3)}</tr>`).join('')}
    </table></div>
    <p>年初推估　${sumLine('營收：', ha.map((r) => r.start && r.start.errRev))}；${sumLine('EPS：', ha.map((r) => r.start && r.start.errEps))}。<br>
    第 3 季後　${sumLine('營收：', ha.map((r) => r.q3 && r.q3.errRev))}；${sumLine('EPS：', ha.map((r) => r.q3 && r.q3.errEps))}。</p>` : '<p class="muted">年度不夠，無法回頭驗證。</p>';

  return `<div class="report">
    ${headerHTML(stock, S, sc)}
    <h2>三表勾稽檢查</h2>
    <p class="muted">用會計上一定要成立的關係，檢查網站抓到的財報數字。對不上通常不是公司財報錯，而是資料來源漏抓、科目或期間對錯。金額單位：${M.u}。</p>
    ${verdict}
    <div class="tbl-wrap"><table class="stat ck-t"><tr><th>檢查項目</th>${recent.map((r) => `<th>${r.key}</th>`).join('')}</tr>${rowsHTML}</table></div>
    ${older}${gapsAll}
    <div class="note"><b>各項說明</b>（✓ 對得上、✗ 對不上、— 缺資料或不適用；「重要」項目對不上時，年度／季度報告上方會提醒）<ul>
      ${CHECKS.map((c) => `<li><b>${esc(c.name)}</b>：${esc(c.why)}</li>`).join('')}
      <li>容許誤差：資產負債表 0.2%（四捨五入）；其他項目約 1%。</li></ul></div>

    <h2>規則推估回頭驗證</h2>
    <p class="muted">回到過去每個「上一季財報剛公布」的時間點，只用當時拿得到的資料（財報、${stock.market === 'TW' ? '已公布的月營收、' : ''}股價）重跑網站的規則推估，再和後來公布的實際數字比較。差＝推估 ÷ 實際 − 1，正數＝推估偏高（<span class="ck-hi">紅</span>）、負數＝偏低（<span class="ck-lo">綠</span>）；實際 EPS 是負數時不算百分比。</p>
    <h3>季度（下一季）</h3>
    ${qTable}
    <h3>年度</h3>
    ${aTable}
    <div class="note small">規則推估是固定公式，重跑的結果就是網站當時會顯示的數字。資料來源提供的是最新版本財報，若公司之後重編過，用的是重編後的數字。${stock.market === 'TW' ? '台股的推估時點用法定公布期限（第 1～3 季 5/15、8/14、11/14，年報 3/31）；月營收以次月 10 日為公布日。' : '美股的推估時點用季底後 45 天（年報 75 天）。'}這只說明規則推估「過去」的準確度，不代表未來。</div>
    ${notesHTML(stock)}
  </div>`;
}
