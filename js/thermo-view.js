// 大盤盈再表溫度計（盈再表頁「大盤溫度計」分頁）：讀 data/thermo-index.json，用 ECharts 畫加權指數＋溫度
import { judge, latestRev, STATES } from './thermo-signal.js?v=202612280226';
import { isDark, onTheme } from './theme.js?v=202612280226';
const ECHARTS = 'https://cdn.jsdelivr.net/npm/echarts@5.5.1/dist/echarts.min.js';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
let chart = null;
// 線的顏色：圖例、線、訊息框名稱共用（「高於貴價」用桃紅，避免和橘色的溫度線混淆）
const COLS = { light: { ix: '#334155', t: '#ea580c', b: '#16a34a', a: '#be185d', br: '#7c3aed', rd: '#0891b2', grid: '#eee', text: '#333', tip: '#fff' },
  dark: { ix: '#d5dce5', t: '#f58549', b: '#45b974', a: '#ec6aa5', br: '#a98bf5', rd: '#39b3cf', grid: '#2b3540', text: '#c4cdd8', tip: '#1f2832' } };
const COL = { ...COLS.light };
const VCOL = { panic: '#16a34a', low: '#16a34a', cheap: '#eab308', hot: '#dc2626', mid: '#94a3b8' };
// 重點標記：**…** 紅色粗體、==…== 黃底（文字來自 thermo-advice.json）
const mark = (s) => esc(s).replace(/\*\*(.+?)\*\*/g, '<b class="hl-red">$1</b>').replace(/==(.+?)==/g, '<mark class="hl-y">$1</mark>');
const v1 = (v, u = '') => (v == null ? '資料不足' : `${v}${u}`);

// 「今日判斷」：最新交易日的收盤資料（now）；沒有時用最近一週
function nowHTML(x, isWeek) {
  const j = judge(x);
  if (!j) return '<div class="thermo-verdict"><b>今日判斷：資料不足，不判斷</b></div>';
  return `<div class="thermo-verdict k-${j.key}"><div><small>${esc(x.d)} ${isWeek ? '當週' : '收盤'}</small>　<b class="tv-name">${j.icon} ${j.name}</b>　${j.text}</div>
    <div class="tv-num">溫度 <b>${v1(x.t)}</b>　寬度（站上 40 週線）<b>${v1(x.br, '%')}</b>　VIX <b>${v1(x.vx)}</b>　融資餘額（含 ETF）一年增減 <b>${x.mg > 0 ? '+' : ''}${v1(x.mg, '%')}</b></div>
    ${j.alerts.map((t) => `<div class="tv-alert">⚠️ 留意：${esc(t)}</div>`).join('')}</div>`;
}
function ruleHTML(x) {
  const j = judge(x);
  return `<p><b>判斷規則</b>（由上往下看，符合就採用；Telegram 通知用同一套）：</p>
    <table class="thermo-bt thermo-rule"><thead><tr><th>狀況</th><th>判斷</th><th>怎麼做</th></tr></thead><tbody>
    ${STATES.map((s) => `<tr class="${j && j.key === s.key ? 'on' : ''}"><td>${esc(s.cond)}</td><td><b>${s.icon} ${s.name}</b>${j && j.key === s.key ? ' ← 目前' : ''}</td><td>${s.text}</td></tr>`).join('')}</tbody></table>
    <p>寬度＝站上 40 週線的股票比例。VIX＝美國股市的恐慌指數。融資餘額（含 ETF）一年增加 30% 以上，寬度背離 10 點以上，或營收擴散 60% 以上時，會另外加「⚠️ 留意」。</p>`;
}

function loadECharts() {
  if (window.echarts) return Promise.resolve(window.echarts);
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = ECHARTS; s.onload = () => res(window.echarts); s.onerror = () => rej(new Error('ECharts 載入失敗'));
    document.head.appendChild(s);
  });
}

// 「應用建議」：每年由 thermo-backtest 批次回測後更新 data/thermo-advice.json
function adviceHTML(a, x) {
  if (!a) return '<details class="muted"><summary>應用建議</summary><p>回測結果還沒產生。</p></details>';
  const sg = (v) => (v > 0 ? '+' : '') + v + '%';
  const row = (k) => { const x = a.stats[52][k], z = a.stats[26][k]; return x && x.weeks ? `<tr><td>${esc(x.label)}</td><td>${x.weeks}</td><td>${sg(z.avg)}</td><td>${z.up}%</td><td>${sg(x.avg)}</td><td>${x.up}%</td><td>${sg(x.worst)}</td></tr>` : ''; };
  return `<details class="muted thermo-advice"><summary>應用建議</summary>
    <p class="hl-key">看重點：<b class="hl-red">紅字</b>＝要小心的事，<mark class="hl-y">黃底</mark>＝可以怎麼用。</p>
    ${ruleHTML(x)}
    <p>分析日期：<b>${esc(a.date)}</b>（資料 ${esc(a.from)}～${esc(a.to)}，約 ${a.years} 年，${a.stocks} 檔；每年 1 月自動重新回測一次）</p>
    <p><b>溫度</b>：</p><ul>${a.advice.map((t) => `<li>${mark(t)}</li>`).join('')}</ul>
    ${a.revenue ? `<p><b>營收擴散</b>（資料 ${esc(a.revenue.from)} 起）：</p><ul>${a.revenue.advice.map((t) => `<li>${mark(t)}</li>`).join('')}</ul>` : ''}
    ${a.breadth ? `<p><b>市場寬度</b>（站上 40 週線比例，資料 ${esc(a.breadth.from)} 起）：</p><ul>${a.breadth.advice.map((t) => `<li>${mark(t)}</li>`).join('')}</ul>` : ''}
    ${a.study ? `<p><b>2000～2012 年檢驗</b>（${esc(a.study.date)} 一次性研究，數字固定）：</p><ul>${a.study.advice.map((t) => `<li>${mark(t)}</li>`).join('')}</ul>` : ''}
    <p><b>注意事項</b>：</p>
    <ul>${a.notes.map((t) => `<li>${mark(t)}</li>`).join('')}</ul>
    <table class="thermo-bt"><thead><tr><th>當週溫度</th><th>週數</th><th>半年後平均</th><th>半年後上漲機率</th><th>一年後平均</th><th>一年後上漲機率</th><th>一年後最差</th></tr></thead>
      <tbody>${['cold', 'mid1', 'mid2', 'hot', 'all'].map(row).join('')}</tbody></table>
    ${a.breadth ? `<table class="thermo-bt"><thead><tr><th>站上 40 週線</th><th>週數</th><th>半年後平均</th><th>半年後上漲機率</th><th>一年後平均</th><th>一年後上漲機率</th><th>一年後最差</th></tr></thead><tbody>${['low', 'b2', 'b3', 'b4', 'high', 'all'].map((k) => { const x = a.breadth.stats[52][k], z = a.breadth.stats[26][k]; return x && x.weeks ? `<tr><td>${esc(x.label)}</td><td>${z.weeks}</td><td>${sg(z.avg)}</td><td>${z.up}%</td><td>${sg(x.avg)}</td><td>${x.up}%</td><td>${sg(x.worst)}</td></tr>` : ''; }).join('')}</tbody></table>` : ''}
    ${a.revenue ? `<table class="thermo-bt"><thead><tr><th>營收擴散</th><th>週數</th><th>半年後平均</th><th>半年後上漲機率</th><th>一年後平均</th><th>一年後上漲機率</th><th>一年後最差</th></tr></thead><tbody>${['low', 'r2', 'r3', 'high', 'all'].map((k) => { const x = a.revenue.stats[52][k], z = a.revenue.stats[26][k]; return x && x.weeks ? `<tr><td>${esc(x.label)}</td><td>${x.weeks}</td><td>${sg(z.avg)}</td><td>${z.up}%</td><td>${sg(x.avg)}</td><td>${x.up}%</td><td>${sg(x.worst)}</td></tr>` : ''; }).join('')}</tbody></table>` : ''}
    <p>「週數」是可以算出一年後報酬的週數（寬度表為半年後）；報酬是加權指數（不含股利）的漲跌。僅供研究參考，不構成投資建議。</p>
  </details>`;
}

let shown = null;
// 切換日夜：用新顏色重畫，保留目前的時間區段與等距／對數
onTheme(async () => {
  if (!shown || !chart || !shown.el.isConnected) return;
  const z = chart.getOption().dataZoom[0], sc = shown.el.querySelector('[data-scale].on');
  await renderThermo(shown.el, shown.onPick);
  chart.dispatchAction({ type: 'dataZoom', start: z.start, end: z.end });
  if (sc) { const b = shown.el.querySelector(`[data-scale="${sc.dataset.scale}"]`); if (b && !b.classList.contains('on')) b.click(); }
});
export async function renderThermo(el, onPick) {
  shown = { el, onPick };
  Object.assign(COL, isDark() ? COLS.dark : COLS.light);
  el.innerHTML = '<p class="muted pad">讀取大盤溫度計中…</p>';
  let d, adv = null, hist = [], sw = null;
  try {
    const [r, ra, rh] = await Promise.all([fetch(`data/thermo-index.json?t=${Date.now()}`), fetch(`data/thermo-advice.json?t=${Date.now()}`).catch(() => null), fetch('data/thermo-hist.json').catch(() => null), loadECharts()]);
    adv = ra && ra.ok ? await ra.json().catch(() => null) : null;
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    d = await r.json();
    const h = rh && rh.ok ? await rh.json().catch(() => null) : null; // 2000～2017/3：只有指數、寬度、VIX、融資（讀不到時只畫 2017 以後）
    if (h) { hist = h.weeks.filter((w) => w.d < d.weeks[0].d); sw = h.switch; }
  } catch (e) {
    el.innerHTML = `<p class="pad bad">溫度計資料還沒產生或讀取失敗（${esc(e.message)}）。歷史資料由 GitHub 分批建檔中。</p>`;
    return;
  }
  const W = [...hist, ...d.weeks].filter((w) => w.ix != null);
  const old = (w) => !w.bl; // 2017/3 以前的研究資料：沒有溫度、淑價、貴價、營收擴散
  const last = W[W.length - 1];
  const approx = d.approxBefore ? `${d.approxBefore} 年以前的常利用近似法（觀測站 XBRL 財報從 2013 年起才有，且每檔建檔範圍不同），僅供參考。` : '';
  const building = (d.tried ?? d.built) < d.pool ? `<p class="muted">歷史資料建檔中：已建 ${d.built}／${d.pool} 檔（候選池＝目前市值前 ${d.pool} 名），建完前溫度只代表已建的股票。</p>` : '';
  const skipped = d.tried != null && d.tried > d.built ? `另有 ${d.tried - d.built} 檔因上市時間太短（盈再表需要多年財報）、長期虧損等原因算不出淑價貴價，不計入溫度。` : '';
  const cur = d.now && judge(d.now) ? { ...d.now, rd: latestRev(d.weeks, d.now.d) } : last;
  const note = el.parentElement && el.parentElement.querySelector('.thermo-note');
  if (note) note.innerHTML = building;
  el.innerHTML = `
    <section class="report thermo">
      <h2>大盤盈再表溫度計 <small class="muted">台股 每週｜當時市值前 ${d.top} 名</small></h2>
      ${note ? '' : building}
      ${nowHTML(cur, cur === last)}
      <div class="thermo-now"><span class="thermo-scale">加權指數刻度：<button type="button" data-scale="value" class="on">等距</button><button type="button" data-scale="log">對數</button></span>${last ? `<small class="muted">圖上最新一筆</small> <b>${esc(last.d)}</b>　加權指數 <b>${Math.round(last.ix).toLocaleString()}</b>　溫度 <b class="${last.t >= 75 ? 'bad' : last.t < 25 ? 'ok' : ''}">${last.t ?? '—'}</b>　低於淑價 ${last.b}%　高於貴價 ${last.a}%　站上 40 週線 <b class="${last.br != null && last.br < 20 ? 'ok' : ''}">${last.br ?? '—'}%</b>　營收擴散 <b>${last.rd ?? '—'}%</b>　大盤預期年報酬 ${last.er}%` : ''}</div>
      <div class="thermo-chart"></div>
      <div class="thermo-pick muted">點圖上任一週，下面會列出那一週低於淑價、高於貴價的股票。</div>
      <details class="muted"><summary>溫度怎麼算</summary>
        <p>每檔股票先算股價在自己淑價～貴價之間的位置（淑價＝0、貴價＝1，用對數尺度），再看這個位置在它自己過去 8 年（至少 2 年）裡排第幾（百分位，只用當時以前的資料）。溫度＝當週市值前 ${d.top} 名股票百分位的中位數：0 最冷（大多數股票都在自己歷史上最便宜的位置）、100 最熱。這樣長年都在淑價之上（或貴價之下）的股票，也能依「比它自己平常貴或便宜」來判斷。</p>
        <p>低於淑價／高於貴價：當週股價 ≤ 淑價、≥ 貴價的家數比例。大盤預期年報酬：各檔預期報酬依市值加權平均（IRR 法的股票用淑價、貴價推估）。${approx}</p>
        <p>營收擴散（最下方小圖）：當週市值前 ${d.top} 名中，「近 3 個月營收年增率」高於「近 12 個月營收年增率」的公司比例，也就是營收成長正在加速的公司占多少。高於 50% 代表多數公司營收成長在加速、低於 50% 代表多數在減速。60% 以上（淡紅區）代表景氣動能接近高峰，30% 以下（淡藍區）接近谷底。月營收最晚次月 10 日公布，所以每月的結果從次月 11 日起才計入，不會偷看未來。</p>
        <p>站上 40 週線（市場寬度，紫色虛線）：當週市值前 ${d.top} 名股票中，股價高於自己 40 週均線（約 200 日線）的家數比例，含算不出淑貴價的股票。和估值無關，看的是「多少股票已經跌破長期趨勢」：比例極低代表幾乎所有股票都被賣過一輪，常是中線低點；加權指數接近高點、比例卻一路下滑，代表行情只靠少數權值股撐住。</p>
        <p>2017/3 以前：財報年數不夠，算不出淑價、貴價與溫度，圖上只有加權指數、寬度、VIX、融資餘額（2002 年起）。其中 2013/10 以前沒有股數資料，寬度改取近 13 週成交值前 300 檔（含後來下市的公司；2000～2003 年只有約 150～260 檔），和之後的算法約差 5 個百分點，屬近似值。寬度用未還原除權息的股價。VIX 用台股收盤時已知的前一個美股交易日收盤。</p>
        <p><b>融資餘額不是融資維持率</b>：這裡用的「融資餘額（含 ETF）」是市場上借錢買股票的總金額，看它一年增加多少，判斷是否太貪婪。它包含 ETF；2026/12 驗證過，扣除 ETF（或只保留台股正二）後，2013 年以來的警訊幾乎相同，所以維持使用官方的實際總額。融資維持率則是股票市值相對於借款的比例，看離斷頭有多近，<b>溫度計沒有使用</b>，因為扣除 ETF 的維持率沒有完整的官方歷史資料，無法回測。</p>
        <p>想人工對照時，可看 <a href="https://www.wantgoo.com/stock/margin-trading/exclude-etf/taiex" target="_blank" rel="noopener">玩股網：上市扣除 ETF 的大盤融資維持率</a>。注意：融資追繳門檻自 2026/11/24 起由 130% 降為 120%，市場常用的低點參考值 135%、133% 照比例換算約為 125%、123%。這只是數學換算，還沒有歷史可以驗證；主管機關也表示之後可能調回 130%，屆時參考值要跟著改回。</p>
        <p>${skipped}候選池是「目前」市值前 ${d.pool} 名，過去曾是大型股、但現在已不在前 ${d.pool} 名的公司沒有納入，早期年份可能略為偏熱。僅供研究參考，不構成投資建議。</p>
      </details>
      ${adviceHTML(adv, cur)}
    </section>`;
  const box = el.querySelector('.thermo-chart');
  if (chart) chart.dispose();
  const ax = { axisLabel: { color: '#9aa6b5' }, axisLine: { lineStyle: { color: '#46525f' } }, nameTextStyle: { color: '#9aa6b5' } };
  chart = window.echarts.init(box, isDark() ? { categoryAxis: ax, valueAxis: ax, logAxis: ax } : null);
  const dates = W.map((w) => w.d);
  const startIdx = Math.max(0, W.findIndex((w) => w.d >= `${+last.d.slice(0, 4) - 3}${last.d.slice(4)}`));
  const apY = d.approxBefore ? `${d.approxBefore}-01-01` : null;
  // 加權指數縱軸：跟著目前顯示的時間區段，取區段內最高、最低點再各留 5% 空間（等距／對數可切換）
  function yAxisIx(type) {
    return {
      type, scale: true, name: '加權指數', splitLine: { lineStyle: { color: COL.grid } }, logBase: 1.25, // 對數刻度每格約 ×1.25，避免只剩上下兩個刻度
      min: (v) => Math.floor(v.min * 0.95 / 100) * 100, max: (v) => Math.ceil(v.max * 1.05 / 100) * 100,
      axisLabel: { formatter: (v) => (type === 'log' ? Math.round(v / 100) * 100 : Math.round(v)).toLocaleString() },
    };
  }
  const noRev = !W.some((w) => w.rd != null);
  chart.setOption({
    animation: false, ...(isDark() ? { textStyle: { color: COL.text } } : {}),
    graphic: noRev ? [{ type: 'text', left: 'center', top: 650, style: { text: '營收擴散指數資料累積中（每檔股票每週更新一次，約一週後補齊）', fill: '#94a3b8', fontSize: 13 } }] : [],
    axisPointer: { link: [{ xAxisIndex: 'all' }] },
    tooltip: {
      trigger: 'axis', axisPointer: { type: 'cross' }, ...(isDark() ? { backgroundColor: COL.tip, borderColor: '#46525f', textStyle: { color: COL.text } } : {}),
      formatter: (ps) => {
        const w = W[ps[0].dataIndex];
        // 名稱與數字用和線相同的顏色，前面加一小段線（溫度粗線、寬度虛線）
        const li = (c, name, val, st = '1.5px solid') => `<span style="display:inline-block;width:18px;border-top:${st} ${c};vertical-align:middle;margin-right:6px"></span><span style="color:${c};font-weight:600">${name}：${val}</span><br>`;
        // 當週判斷：和「今日判斷」同一套規則，用那一週的數字
        const j = judge(w);
        const vd = `<div style="margin:4px 0;padding:4px 8px;border-left:4px solid ${j ? VCOL[j.key] : '#94a3b8'};background:var(--s-f8fafc);line-height:1.6">當週判斷：<b>${j ? `${j.icon} ${j.name}` : '資料不足，不判斷'}</b>${j && j.short.length ? `<br><span style="color:var(--t-b45309)">⚠️ 留意：${j.short.join('、')}</span>` : ''}</div>`;
        const pad = '<span style="display:inline-block;width:24px"></span>';
        const mv = `${pad}VIX：${w.vx ?? '—'}<br>${pad}融資餘額（含 ETF）一年：${w.mg == null ? '—' : `${w.mg > 0 ? '+' : ''}${w.mg}%`}<br>`;
        const ixL = li(COL.ix, '加權指數', Math.round(w.ix).toLocaleString()), brL = li(COL.br, '站上 40 週線', `${w.br ?? '—'}%`, '2px dashed');
        if (old(w)) return `<b>${w.d}</b>${w.m === 'v' ? '（寬度為近似值）' : ''}<br>${vd}${ixL}${brL}${mv}${pad}納入 ${w.n} 檔${w.m === 'v' ? '（依成交值挑選）' : ''}<br>${pad}<span style="color:#94a3b8">這段期間沒有溫度、淑價、貴價資料</span>`;
        return `<b>${w.d}</b>${apY && w.d < apY ? '（近似值）' : ''}<br>${vd}`
          + ixL + li(COL.t, '溫度', w.t ?? '—', '3px solid') + brL
          + li(COL.a, '高於貴價', `${w.a}%（${w.al.length} 檔）`) + li(COL.b, '低於淑價', `${w.b}%（${w.bl.length} 檔）`)
          + li(COL.rd, '營收擴散', `${w.rd ?? '—'}%`)
          + `${pad}大盤預期年報酬：${w.er}%<br>${mv}${pad}納入 ${w.n} 檔（可算溫度 ${w.np} 檔）`;
      },
    },
    legend: { top: 0, ...(isDark() ? { textStyle: { color: COL.text } } : {}), data: ['加權指數', '溫度', '低於淑價 %', '高於貴價 %', '站上40週線 %', '營收擴散 %'] },
    grid: [{ left: 60, right: 50, top: 30, height: 324 }, { left: 60, right: 50, top: 394, height: 179 }, { left: 60, right: 50, top: 608, height: 110 }],
    xAxis: [
      { type: 'category', data: dates, boundaryGap: false, axisLabel: { show: false } },
      { type: 'category', data: dates, boundaryGap: false, gridIndex: 1, axisLabel: { show: false } },
      { type: 'category', data: dates, boundaryGap: false, gridIndex: 2 },
    ],
    yAxis: [
      yAxisIx('value'),
      { type: 'value', min: 0, max: 100, gridIndex: 1, name: '溫度／%', interval: 20, splitLine: { lineStyle: { color: COL.grid } } },
      { type: 'value', min: 0, max: 100, gridIndex: 2, name: '營收擴散 %', interval: 25, splitLine: { lineStyle: { color: COL.grid } } },
    ],
    dataZoom: [
      { type: 'inside', xAxisIndex: [0, 1, 2], startValue: startIdx, filterMode: 'filter' },
      { type: 'slider', xAxisIndex: [0, 1, 2], startValue: startIdx, bottom: 8, height: 36, brushSelect: false, filterMode: 'filter' },
    ],
    series: [
      { name: '加權指數', type: 'line', data: W.map((w) => w.ix), showSymbol: false, itemStyle: { color: COL.ix }, lineStyle: { width: 1.5, color: COL.ix } },
      {
        name: '溫度', type: 'line', xAxisIndex: 1, yAxisIndex: 1, data: W.map((w) => w.t ?? null), showSymbol: false, itemStyle: { color: COL.t }, lineStyle: { width: 3, color: COL.t },
        markArea: { silent: true, data: [[{ yAxis: 0, itemStyle: { color: 'rgba(37,99,235,0.08)' } }, { yAxis: 20 }], [{ yAxis: 80, itemStyle: { color: 'rgba(220,38,38,0.08)' } }, { yAxis: 100 }]] },
      },
      { name: '低於淑價 %', type: 'line', xAxisIndex: 1, yAxisIndex: 1, data: W.map((w) => w.b ?? null), showSymbol: false, itemStyle: { color: COL.b }, lineStyle: { width: 1, color: COL.b } },
      { name: '高於貴價 %', type: 'line', xAxisIndex: 1, yAxisIndex: 1, data: W.map((w) => w.a ?? null), showSymbol: false, itemStyle: { color: COL.a }, lineStyle: { width: 1, color: COL.a } },
      { name: '站上40週線 %', type: 'line', xAxisIndex: 1, yAxisIndex: 1, data: W.map((w) => w.br ?? null), showSymbol: false, itemStyle: { color: COL.br }, lineStyle: { width: 1.5, color: COL.br, type: 'dashed' },
        markLine: { silent: true, symbol: 'none', lineStyle: { color: '#94a3b8', type: 'solid', width: 1 }, label: { color: isDark() ? '#9aa6b5' : '#64748b', fontSize: 11, position: 'insideEndTop', rotate: 0 }, data: [...(sw && W.some((w) => w.d === sw) ? [{ xAxis: sw, label: { formatter: '← 寬度為近似值', align: 'right', distance: [0, -14] } }] : []), ...(hist.length ? [{ xAxis: d.weeks[0].d, label: { formatter: '淑價、貴價從這裡開始 →', align: 'left', distance: [0, -14] } }] : [])] } },
      {
        name: '營收擴散 %', type: 'line', xAxisIndex: 2, yAxisIndex: 2, data: W.map((w) => w.rd ?? null), showSymbol: false, itemStyle: { color: COL.rd }, lineStyle: { width: 1.5, color: COL.rd },
        markLine: { silent: true, symbol: 'none', label: { show: false }, lineStyle: { color: '#94a3b8', type: 'dashed' }, data: [{ yAxis: 50 }] },
        markArea: { silent: true, data: [[{ yAxis: 0, itemStyle: { color: 'rgba(37,99,235,0.07)' } }, { yAxis: 30 }], [{ yAxis: 60, itemStyle: { color: 'rgba(220,38,38,0.07)' } }, { yAxis: 100 }]] },
      },
    ],
  });
  el.querySelectorAll('[data-scale]').forEach((b) => b.addEventListener('click', () => {
    el.querySelectorAll('[data-scale]').forEach((x) => x.classList.toggle('on', x === b));
    chart.setOption({ yAxis: [yAxisIx(b.dataset.scale), {}] });
  }));
  const pick = el.querySelector('.thermo-pick');
  const list = (ids) => (ids.length ? ids.map((id) => `<a href="#" data-pick="${esc(id)}">${esc(id)} ${esc(d.names[id] || '')}</a>`).join('、') : '無');
  chart.getZr().on('click', (p) => {
    const pt = [p.offsetX, p.offsetY];
    const g = chart.containPixel({ gridIndex: [0, 1, 2] }, pt);
    if (!g) return;
    const idx = chart.convertFromPixel({ xAxisIndex: 0 }, p.offsetX); // 只給 x 座標，回傳第幾週
    const w = W[Math.max(0, Math.min(W.length - 1, Math.round(idx)))];
    if (!w) return;
    if (old(w)) { pick.innerHTML = `<b>${w.d}</b>　站上 40 週線 ${w.br ?? '—'}%<br>2017/3 以前沒有淑價、貴價資料，無法列出股票。`; return; }
    pick.innerHTML = `<b>${w.d}</b>　溫度 ${w.t ?? '—'}　站上 40 週線 ${w.br ?? '—'}%<br><span class="ok">低於淑價（${w.bl.length}）：</span>${list(w.bl)}<br><span style="color:${COL.a}">高於貴價（${w.al.length}）：</span>${list(w.al)}`;
    pick.querySelectorAll('[data-pick]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); onPick(a.dataset.pick); }));
  });
  window.addEventListener('resize', () => chart && chart.resize());
}
