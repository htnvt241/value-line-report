// 盈再表頁面：畫面（股價圖＋盈再表＋還原股價／Profile）
import { fmt, isNum, addDays } from './util.js?v=202612280154';
import { YRZ, totalReturn, yearlyTable } from './yrz.js?v=202612280154';

const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const n0 = (v) => (isNum(v) ? fmt.num(v, 0) : '—');
const px = (v) => (isNum(v) ? fmt.num(v, v >= 1000 ? 0 : v >= 100 ? 1 : 2) : '—');
// 百分比：負數用括號（跟原站一樣）
const pc = (v) => (isNum(v) ? (v < 0 ? `(${fmt.num(-v * 100, 0)})` : fmt.num(v * 100, 0)) : '');
const C = { base: 'var(--m-3b5b7a)', cheap: 'var(--m-16a34a)', pricey: 'var(--m-dc2626)', roe: 'var(--m-f59e0b)' }; // 日夜兩套顏色在 style.css

// ===== 一檔股票的卡片（盈再表清單裡的一張） =====
// meta.text：資料取得狀態；key：清單裡的代號（例如 TW:2330）
export function yrzCardHTML(stock, y, meta, key) {
  const unit = stock.currency === 'TWD' ? 'NTD' : 'USD';
  const v = y ? y.val : null;
  const box = (label, val, cls = '') => `<div class="ybox ${cls}"><b>${label}</b><span>${val}</span></div>`;
  let boxes;
  if (!y) boxes = `<div class="yrz-na">財報季數不足，無法計算盈再表。</div>`;
  else if (v.na) boxes = box('預期報酬%', 'NA') + box('淑價', 'NA') + box('貴價', 'NA') + box('NAV', px(y.nav), y.nav < 0 ? 'neg' : '');
  else boxes = box('預期報酬%', isNum(v.ret) ? pc(v.ret) : '—', v.ret < 0 ? 'neg' : '') + box('淑價', px(v.cheap)) + box('貴價', px(v.pricey)) + box('NAV', isNum(y.nav) && y.nav < 0 ? `(${px(-y.nav)})` : px(y.nav), y.nav < 0 ? 'neg' : '');

  const method = !y ? '' : v.na ? `無法估值：${esc(v.reason)}（不顯示淑價／貴價）`
    : v.method === 'PER' ? `本益比法：貴價＝預期 EPS ${px(y.expected.eps)} × ${YRZ.pricePE}；淑價＝貴價 ÷ 1.15⁸${v.why ? `（${esc(v.why)}）` : ''}`
    : `IRR 法：未來 ${YRZ.years} 年股利${stock.market === 'US' ? '（扣 30% 股利稅）' : ''}＋第 ${YRZ.years} 年 EPS × ${YRZ.termPE} 賣出；貴價＝不折現、淑價＝以 15% 折現${v.why ? `（${esc(v.why)}）` : ''}`;

  return `
    <div class="ycard-head">
      <h2><span class="tk">${esc(stock.ticker)}</span> ${esc(stock.name)}</h2>
      <span class="sub">${esc([stock.market === 'TW' ? '台股' : '美股', stock.exchange, stock.industry].filter(Boolean).join('｜'))}</span>
      <span class="sub">股價 <b>${px(stock.price)}</b> ${esc(stock.priceDate || '')}</span>
      ${v && !v.na && isNum(stock.price) ? (stock.price < v.cheap ? '<span class="zone zone-cheap">低於淑價</span>' : stock.price > v.pricey ? '<span class="zone zone-pricey">高於貴價</span>' : '') : ''}
      ${qualifyHTML(stock, y)}
      <span class="ycard-acts no-print">
        <button type="button" class="ghost small" data-act="vl" data-key="${esc(key)}">Value Line 報告</button>
        <button type="button" class="ghost small" data-act="reload" data-key="${esc(key)}">重新抓取</button>
        <button type="button" class="ghost small del" data-act="del" data-key="${esc(key)}">刪除</button>
      </span>
    </div>
    <div class="yrz-grid">
      <div class="yrz-chart-box">
        <div class="chart-legend">
          <span><i class="lg" style="border-top:2px solid ${C.base}"></i>股價</span>
          <span><i class="lg" style="border-top:3px solid ${C.cheap}"></i>低於淑價</span>
          <span><i class="lg" style="border-top:3px solid ${C.pricey}"></i>高於貴價</span>
          <span><i class="lg" style="border-top:1px dashed ${C.cheap}"></i>淑價 <i class="lg" style="border-top:1px dashed ${C.pricey}"></i>貴價</span>
          <span><i class="lg" style="border-top:2px dotted ${C.roe}"></i>預期 ROE%（右軸）</span>
        </div>
        <div class="yrz-chart-slot"></div>
      </div>
      <div class="yrz-mid">
        <div class="yboxes">${boxes}</div>
        ${y ? tableHTML(stock, y) : ''}
        <div class="yrz-foot"><span>財報截至 ${esc(y ? keyToYM(y.lastQ) : '—')}</span><span>${unit}</span><span>${esc(stock.priceDate || '')}</span></div>
        ${y ? `<div class="yrz-method">${method}</div>` : ''}
      </div>
      <div class="yrz-side">
        <div class="ytabs"><button data-ytab="restore" class="on">還原股價</button><button data-ytab="basic">基本資料</button><button data-ytab="profile">Profile</button></div>
        <div class="ytab-body" data-ybody="restore">${restoreHTML(stock)}</div>
        <div class="ytab-body" data-ybody="basic" hidden>${basicHTML(stock, y)}</div>
        <div class="ytab-body" data-ybody="profile" hidden><div class="muted pad">讀取公司簡介中…</div></div>
      </div>
    </div>
    ${meta ? `<div class="fresh">${esc(meta.text)}</div>` : ''}`;
}

// ===== 合格／不合格（洪瑞泰 Excel 台股工作表 K1 的「合格」條件，與台股到價清單 tools/batch/tw-alerts.mjs 相同） =====
//   股價 ≤ 淑價（預期報酬 ≥ 15%）、盈再率 < 80%（最近一列有數字的，通常是 t 列）、
//   近 3 個完整年度配息率都 > 40%（不含 t 列）、近四季常利 > 5 億、上市滿 2 年（日股價第一天距今 ≥ 730 天）
//   有任一項算不出來 → 該項標「資料不足」；沒有不合格項目但有資料不足 → 整體顯示「資料不足」。目前只做台股。
export const QUALIFY = { maxReinvest: 0.8, minPayout: 0.4, minProfit: 5e8, minListedDays: 730 };
export function qualify(stock, y) {
  if (!y || !y.val || y.val.na || stock.market !== 'TW') return null;
  const v = y.val, Q = QUALIFY;
  const t = y.rows.find((r) => r.isT);
  const prRow = [...y.rows].reverse().find((r) => isNum(r.reinvest));
  const pays = y.rows.filter((r) => !r.isT).slice(-3).map((r) => r.payout);
  const daily = stock.daily || [];
  const days = daily.length ? (Date.parse(daily[daily.length - 1][0]) - Date.parse(daily[0][0])) / 864e5 : null;
  const chk = (ok, label, note) => ({ ok, label, note });
  const items = [
    chk(isNum(stock.price) && isNum(v.cheap) ? stock.price <= v.cheap : null, '預期報酬≥15%', isNum(v.ret) ? `預期報酬 ${pc(v.ret)}%` : ''),
    chk(prRow ? prRow.reinvest < Q.maxReinvest : null, '盈再率<80%', prRow ? `${prRow.label} 盈再率 ${pc(prRow.reinvest)}%` : ''),
    chk(pays.length === 3 && pays.every(isNum) ? Math.min(...pays) > Q.minPayout : null, '近3年配息率都>40%', pays.length === 3 ? `近 3 個完整年度配息率 ${pays.map((p) => (isNum(p) ? pc(p) : '—')).join('／')}%（不含 t 列）` : ''),
    chk(t && isNum(t.profit) ? t.profit > Q.minProfit : null, '常利>5億', t && isNum(t.profit) ? `近四季常利 ${fmt.num(t.profit / 1e8, 1)} 億` : ''),
    chk(isNum(days) ? days >= Q.minListedDays : null, '上市滿2年', isNum(days) ? `股價資料從 ${daily[0][0]} 起` : ''),
  ];
  const pass = items.every((i) => i.ok === true), fail = items.some((i) => i.ok === false);
  return { pass, fail, items };
}
function qualifyHTML(stock, y) {
  const q = qualify(stock, y);
  if (!q) return '';
  const badge = q.pass ? '<span class="qbadge q-ok">合格</span>' : q.fail ? '<span class="qbadge q-bad">不合格</span>' : '<span class="qbadge q-na">資料不足</span>';
  const it = q.items.map((i) => `<span class="qi ${i.ok === false ? 'q-x' : i.ok == null ? 'q-q' : ''}" title="${esc(i.note || '資料不足')}">${esc(i.label)}${i.ok == null ? '（資料不足）' : ''}</span>`).join('');
  return `<span class="qual" title="洪瑞泰盈再表「合格」條件（滑鼠移到各項看實際數字）">${badge}${it}</span>`;
}

// 整頁最下方的說明（只放一次）
export function yrzNotesHTML() {
  return `<div class="note small">
      <b>本站估算</b>：依洪瑞泰公開的盈再表方法自行計算，與原站（stocks.ddns.net）可能有差異。
      常利＝歸屬母公司淨利，台股再扣除「業外收支明顯高於平常」的部分（視為處分利益等一次性收益）；美股用普通股股東淨利，扣掉出售業務／資產的利益、加回重整與減損費用（依 SEC 財報科目，稅前金額直接加減）。
      盈再率＝近 4 年（固定資產＋長期投資，美股另含營業租賃使用權資產）增加 ÷ 近 16 季常利；金融股的固定資產科目不完整，盈再率僅供參考。
      ROE＝常利 ÷ 期初淨值。配息率＝(股利＋庫藏股買回) ÷ 去年常利；預期配息率則用「股利 ÷ 去年常利」與「(股利＋庫藏股買回) ÷ 去年常利」的平均來推估。
      t＝近四季。預期常利＝0.7×近 2 年平均＋0.3×近 5 年中位數。
      股價圖：近 5 年日收盤；淑價／貴價每季財報公布後更新（只用當時已公布的財報）；滑鼠移到圖上看當天數字。僅供研究參考，不構成投資建議。
    </div>`;
}
const keyToYM = (q) => (q ? `${q.end.slice(0, 4)}/${+q.end.slice(5, 7)}` : '—');

function tableHTML(stock, y) {
  const body = y.rows.map((r) => {
    const roe = r.negEq ? '<td class="neg">負淨值</td>' : `<td class="${cls(r.roe, 0.15, null)}">${pc(r.roe)}</td>`;
    const pr = r.reinvestLoss ? '<td class="neg">虧損</td>' : `<td class="${isNum(r.reinvest) && r.reinvest > 0.8 ? 'neg' : isNum(r.reinvest) && r.reinvest < 0 ? 'pos' : ''}">${pc(r.reinvest)}</td>`;
    const pay = `<td class="${isNum(r.payout) && r.payout < 0.4 ? 'neg' : ''}">${pc(r.payout)}</td>`;
    return `<tr><th>${esc(r.label)}</th>${roe}${pr}<td class="${r.profit < 0 ? 'neg' : ''}">${isNum(r.profit) ? (r.profit < 0 ? `(${n0(-r.profit / 1e6)})` : n0(r.profit / 1e6)) : '—'}</td>${pay}</tr>`;
  }).join('');
  const e = y.expected;
  const exp = `<tr class="exp"><th>預期</th><td class="${cls(e.roe, 0.15, null)}">${pc(e.roe)}</td><td></td>
    <td class="u ${e.profit < 0 ? 'neg' : ''}">${isNum(e.profit) ? (e.profit < 0 ? `(${n0(-e.profit / 1e6)})` : n0(e.profit / 1e6)) : '—'}</td>
    <td title="${e.payoutDefaulted ? '沒有配息資料，用預設 65%' : `過去配息率（近 3 個完整年度「股利 與 股利＋庫藏股」平均的中位數）${pc(e.pastPayout)}%`}">${pc(e.payout)}</td></tr>`;
  const moneyH = stock.currency === 'TWD' ? '常利 百萬' : '常利 $m';
  return `<table class="ytbl"><tr><th>${esc(stock.ticker)}</th><th>ROE%</th><th>盈再%</th><th>${moneyH}</th><th>配息%</th></tr>${body}${exp}</table>`;
}
const cls = (v, good, bad) => (!isNum(v) ? '' : v < 0 ? 'neg' : v >= good ? 'pos' : '');

// ===== 還原股價 =====
export function restoreHTML(stock, buyDate) {
  const daily = stock.daily || [];
  if (!daily.length) return '<div class="muted pad">沒有日股價資料。</div>';
  const last = daily[daily.length - 1][0];
  const def = buyDate || addDays(last, -Math.round(365.25 * 8));
  const tr = totalReturn(stock, def);
  const rows = yearlyTable(stock);
  const ad = stock.priceSplitAdjusted ? 'Split' : '股子';
  const calc = tr ? `<table class="ytbl calc"><tr><th>買進日</th><th>年複利%</th><th>初值</th><th>終值</th><th>年</th><th>共漲(倍)</th></tr>
    <tr><td><input type="date" class="buy-date" value="${def}" min="${daily[0][0]}" max="${last}"></td><td class="${tr.cagr < 0 ? 'neg' : ''}">${isNum(tr.cagr) ? pc(tr.cagr) : '—'}</td>
    <td>${px(tr.start)}</td><td>${px(tr.end)}</td><td>${fmt.num(tr.years, 1)}</td><td class="${tr.gain < 0 ? 'neg' : ''}">${fmt.num(tr.gain, 2)}</td></tr></table>
    <div class="side-foot">${tr.approx ? '（買進日早於日股價資料，買進價用前一個月底收盤近似）' : ''}買進當天收盤 → 今天的股價${stock.priceSplitAdjusted ? '' : '（含股票股利增加的股數）'}＋期間領到的現金股利（不再投入）。</div>`
    : `<div class="muted pad">買進日超出股價資料範圍（最早 ${daily[0][0]}）。<input type="date" class="buy-date" value="${def}"></div>`;
  const tb = `<table class="ytbl yhist"><tr><th>${esc(stock.ticker)}</th><th>最低$</th><th>最高$</th><th>還原$</th><th>ROE%</th><th>股息$</th><th>${ad}</th></tr>
    ${rows.map((r) => `<tr><th>${r.y}</th><td>${px(r.low)}</td><td>${px(r.high)}</td><td>${px(r.restored)}</td><td class="${cls(r.roe, 0.15)}">${pc(r.roe)}</td>
      <td>${r.cash ? fmt.num(r.cash, r.cash < 10 ? 2 : 1) : ''}</td><td>${stock.priceSplitAdjusted ? esc(r.split) : r.stk ? fmt.num(r.stk, 2) : ''}</td></tr>`).join('')}</table>
    <div class="side-foot">最低／最高＝當年盤中最低、最高價。還原$＝該年第一個交易日買進，持有到今天的價值。股息依除息日歸年。${stock.market === 'US' ? '美股 10 年以前的買進價用前一個月底收盤近似。' : ''}</div>`;
  return calc + tb;
}

function basicHTML(stock, y) {
  const sh = y && y.lastQ ? (isNum(y.lastQ.sharesOut) ? y.lastQ.sharesOut : y.lastQ.shares) : null;
  const cap = isNum(sh) && isNum(stock.price) ? sh * stock.price : null;
  const capTxt = !isNum(cap) ? '—' : stock.currency === 'TWD' ? `${fmt.num(cap / 1e8, 0)} 億元` : `$${fmt.num(cap / 1e9, 1)}B`;
  const shTxt = !isNum(sh) ? '—' : stock.currency === 'TWD' ? `${fmt.num(sh / 1e3 / 1e3, 0)} 百萬股` : `${fmt.num(sh / 1e6, 0)} 百萬股`;
  const r = (k, v) => `<div class="pr"><span>${k}</span><span>${v}</span></div>`;
  return r('公司', esc(stock.name)) + r('代號', esc(stock.ticker)) + r('市場', stock.market === 'TW' ? '台股' : '美股') +
    r('交易所', esc(stock.exchange || '—')) + r('產業', esc(stock.industry || '—')) + r('市值', capTxt) + r('流通股數', shTxt) +
    r('會計年度結束', stock.market === 'US' && stock.fiscalYearEnd ? `${stock.fiscalYearEnd.slice(0, 2)}/${stock.fiscalYearEnd.slice(2)}` : '12/31') +
    `<div class="side-foot">${(stock.notes || []).map(esc).join('<br>')}</div>`;
}


// ===== 股價圖 =====
// steps：historySteps() 的結果（各季財報公布後的淑價、貴價、預期 ROE）
export function yrzChart(stock, steps, W, H) {
  const all = stock.daily || [];
  if (!all.length) return { svg: '<div class="muted pad">沒有日股價資料，無法畫圖。</div>', pts: [] };
  const lastD = all[all.length - 1][0];
  const from = addDays(lastD, -Math.round(365.25 * 5));
  const D = all.filter((d) => d[0] >= from);
  // 每個交易日對應的淑價／貴價／ROE（取當天以前最後一次公布的）
  const pts = [];
  let si = -1;
  const S = steps.slice().sort((a, b) => (a.from < b.from ? -1 : 1));
  for (const [date, close] of D) {
    while (si + 1 < S.length && S[si + 1].from <= date) si++;
    const s = si >= 0 ? S[si] : null;
    const st = s && isNum(s.cheap) && close < s.cheap ? 'cheap' : s && isNum(s.pricey) && close > s.pricey ? 'pricey' : 'base';
    pts.push({ date, close, cheap: s ? s.cheap : null, pricey: s ? s.pricey : null, roe: s ? s.roe : null, st });
  }
  const L = 46, R = 40, T = 12, B = 26;
  const xs = (i) => L + (i / Math.max(1, pts.length - 1)) * (W - L - R);
  const pv = pts.map((p) => p.close);
  // 淑價／貴價線只在不會把股價壓扁時才納入刻度範圍
  const pmin = Math.min(...pv), pmax = Math.max(...pv);
  const extra = pts.flatMap((p) => [p.cheap, p.pricey]).filter((v) => isNum(v) && v > pmin * 0.5 && v < pmax * 1.6);
  let lo = Math.min(pmin, ...extra), hi = Math.max(pmax, ...extra);
  const pad = (hi - lo) * 0.06; lo = Math.max(0, lo - pad); hi += pad;
  const ys = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
  const rv = pts.map((p) => p.roe).filter(isNum);
  let rlo = rv.length ? Math.min(0, ...rv) : 0, rhi = rv.length ? Math.max(...rv) : 0.3;
  if (rhi - rlo < 0.05) rhi = rlo + 0.05;
  rhi += (rhi - rlo) * 0.1;
  const yr = (v) => T + (1 - (v - rlo) / (rhi - rlo)) * (H - T - B);

  // 格線與刻度
  const ticks = niceTicks(lo, hi, 5);
  let g = ticks.map((t) => `<line class="grid" x1="${L}" x2="${W - R}" y1="${ys(t)}" y2="${ys(t)}"/><text class="axis" x="${L - 4}" y="${ys(t) + 4}" text-anchor="end">${fmtTick(t)}</text>`).join('');
  const rt = niceTicks(rlo, rhi, 4);
  g += rt.map((t) => `<text class="axis" x="${W - R + 4}" y="${yr(t) + 4}">${Math.round(t * 100)}%</text>`).join('');
  // 年份
  let prevY = '';
  pts.forEach((p, i) => { const yy = p.date.slice(0, 4); if (yy !== prevY) { if (prevY) g += `<line class="grid" x1="${xs(i)}" x2="${xs(i)}" y1="${T}" y2="${H - B}"/><text class="axis" x="${xs(i) + 3}" y="${H - 8}">${yy}</text>`; prevY = yy; } });

  // 淑價／貴價階梯線
  const stepPath = (k) => {
    let d = '', on = false;
    pts.forEach((p, i) => {
      const v = p[k];
      if (!isNum(v) || v < lo || v > hi) { on = false; return; }
      d += `${on ? 'L' : 'M'}${xs(i).toFixed(1)},${ys(v).toFixed(1)}`; on = true;
    });
    return d;
  };
  const roePath = (() => { let d = '', on = false; pts.forEach((p, i) => { if (!isNum(p.roe)) { on = false; return; } d += `${on ? 'L' : 'M'}${xs(i).toFixed(1)},${yr(p.roe).toFixed(1)}`; on = true; }); return d; })();
  // 股價：依狀態分段上色
  let segs = '', cur = null, d = '';
  pts.forEach((p, i) => {
    const pt = `${xs(i).toFixed(1)},${ys(p.close).toFixed(1)}`;
    if (p.st !== cur) {
      if (d) segs += `<path d="${d}L${pt}" class="yp ${cur}"/>`;
      d = `M${i ? `${xs(i - 1).toFixed(1)},${ys(pts[i - 1].close).toFixed(1)}L` : ''}${pt}`;
      cur = p.st;
    } else d += `L${pt}`;
  });
  if (d) segs += `<path d="${d}" class="yp ${cur}"/>`;
  // 面積
  const area = `M${xs(0)},${ys(pts[0].close)}` + pts.map((p, i) => `L${xs(i).toFixed(1)},${ys(p.close).toFixed(1)}`).join('') + `L${xs(pts.length - 1)},${H - B}L${xs(0)},${H - B}Z`;
  // 最高、最低標示
  const iMax = pv.indexOf(pmax), iMin = pv.indexOf(pmin);
  const lab = (i, v, up) => `<text class="ylab" x="${Math.min(W - R - 30, Math.max(L, xs(i) - 16))}" y="${ys(v) + (up ? -6 : 14)}">${px(v)}</text>`;

  const svg = `<svg class="chart ychart" viewBox="0 0 ${W} ${H}" width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">
    ${g}
    <path d="${area}" class="yarea"/>
    <path d="${stepPath('cheap')}" class="ystep cheap"/><path d="${stepPath('pricey')}" class="ystep pricey"/>
    <path d="${roePath}" class="yroe"/>
    ${segs}
    ${lab(iMax, pmax, true)}${lab(iMin, pmin, false)}
    <line class="ycross" x1="0" x2="0" y1="${T}" y2="${H - B}" visibility="hidden"/>
    <circle class="ydot" r="4" visibility="hidden"/>
    <rect class="yhit" x="${L}" y="${T}" width="${W - L - R}" height="${H - T - B}"/>
  </svg>`;
  return { svg, pts, xs, ys, L, R };
}
function niceTicks(lo, hi, n) {
  const span = hi - lo; if (!(span > 0)) return [lo];
  const raw = span / n, mag = Math.pow(10, Math.floor(Math.log10(raw)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= n + 1);
  const out = []; for (let t = Math.ceil(lo / step) * step; t <= hi + 1e-9; t += step) out.push(+t.toFixed(10));
  return out;
}
const fmtTick = (t) => (t >= 1000 ? fmt.num(t, 0) : t >= 10 ? fmt.num(t, 0) : fmt.num(t, 1));

// 滑鼠移動：顯示當天的日期、收盤、貴價、淑價、ROE
export function attachYrzHover(slot, ch) {
  const svg = slot.querySelector('svg');
  if (!svg || !ch.pts.length) return;
  const tip = document.createElement('div');
  tip.className = 'ytip'; tip.hidden = true; slot.appendChild(tip);
  const cross = svg.querySelector('.ycross'), dot = svg.querySelector('.ydot');
  const n = ch.pts.length;
  svg.addEventListener('mousemove', (e) => {
    const r = svg.getBoundingClientRect();
    const x = (e.clientX - r.left) * (svg.viewBox.baseVal.width / r.width);
    const i = Math.max(0, Math.min(n - 1, Math.round(((x - ch.L) / (svg.viewBox.baseVal.width - ch.L - ch.R)) * (n - 1))));
    const p = ch.pts[i];
    const X = ch.xs(i), Y = ch.ys(p.close);
    cross.setAttribute('x1', X); cross.setAttribute('x2', X); cross.setAttribute('visibility', 'visible');
    dot.setAttribute('cx', X); dot.setAttribute('cy', Y); dot.setAttribute('visibility', 'visible');
    tip.innerHTML = `<b class="${p.st}">${px(p.close)}</b><div>${p.date.replace(/-/g, '/')}</div>
      <div>貴：${isNum(p.pricey) ? px(p.pricey) : 'NA'}</div><div>淑：${isNum(p.cheap) ? px(p.cheap) : 'NA'}</div>
      <div class="r">ROE%：${isNum(p.roe) ? Math.round(p.roe * 100) : '-'}</div>`;
    tip.hidden = false;
    const sx = X * (r.width / svg.viewBox.baseVal.width);
    const left = sx + 14 + 130 > r.width ? sx - 144 : sx + 14;
    tip.style.left = `${left}px`; tip.style.top = `${Math.max(0, Y * (r.height / svg.viewBox.baseVal.height) - 60)}px`;
  });
  svg.addEventListener('mouseleave', () => { tip.hidden = true; cross.setAttribute('visibility', 'hidden'); dot.setAttribute('visibility', 'hidden'); });
}
