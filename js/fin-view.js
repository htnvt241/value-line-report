// 「財報圖表」分頁的畫面：6 張圖（點到分頁才載入）。計算在 fin-data.js
import { isNum } from './util.js?v=202612280356';
import { issuedShares } from './twsplit.js?v=202612280356';
import { isDark, onTheme } from './theme.js?v=202612280356';
import { twInfo } from './suggest.js?v=202612280356';
import { FIN, loadFin, revSeries, epsSplit, marginRows, peBand, turnover, loadLive, cashRows, staleNote } from './fin-data.js?v=202612280356';

const ECHARTS = 'https://cdn.jsdelivr.net/npm/echarts@5.5.1/dist/echarts.min.js';
// 全頁統一：暖色（紅 up、橘 orange）＝偏好，冷色（綠 dn、藍 blue）＝偏壞；其他線條的顏色只用來區分
const THEMES = {
  light: { blue: '#257de0', orange: '#f47230', aqua: '#00b894', yellow: '#f2a600', gray: '#a3acb8', ink: '#1d232a', dn: '#15803d', up: '#dc2626', grid: '#eceff3', muted: '#6b7280', card: '#fff', text: '#374151', axis: '#c3cad3', zero: '#6b7280', tip: '#fff', band: 'rgba(244,114,48,0.12)', gap: 'rgba(148,163,184,0.18)', river: ['#a9d2f5', '#c9ecec', '#fbf0b8', '#fbd3b0', '#f3aeb0'] },
  dark: { blue: '#4a96f0', orange: '#f5854c', aqua: '#27bd9b', yellow: '#e0a92c', gray: '#6d7a89', ink: '#eef2f6', dn: '#45b974', up: '#f0625f', grid: '#29333d', muted: '#9aa6b5', card: '#1a212a', text: '#c4cdd8', axis: '#46525f', zero: '#8593a3', tip: '#1f2832', band: 'rgba(245,133,76,0.16)', gap: 'rgba(148,163,184,0.14)', river: ['#2a5580', '#246563', '#776a2c', '#81532f', '#833e45'] },
};
const C = { ...THEMES[isDark() ? 'dark' : 'light'] }; // 目前的顏色，切換日夜時整組換掉（river：河流圖由低到高）
onTheme((d) => { Object.assign(C, THEMES[d ? 'dark' : 'light']); if (st && st.ready && st.el.isConnected && st.el.querySelector('.fin')) { drawAll(); charts.forEach((c) => c.getZr().flush()); } });
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const NA = '資料不足';
const n = (v, d = 2) => (isNum(v) ? v.toLocaleString('zh-TW', { minimumFractionDigits: d, maximumFractionDigits: d }).replace(/^-(0(\.0+)?)$/, '$1') : NA);
const sg = (v, d = 2) => (isNum(v) ? (+v.toFixed(d) > 0 ? '+' : '') + n(v, d) : NA);
const pct = (v, d = 1) => (isNum(v) ? n(v * 100, d) + '%' : NA);
const spct = (v, d = 1) => (isNum(v) ? sg(v * 100, d) + '%' : NA);
const pt = (v) => (isNum(v) ? sg(v * 100, 1) + ' 個百分點' : NA);
const yi = (v) => (isNum(v) ? n(v / 1e5, Math.abs(v) >= 1e8 ? 0 : 2) + ' 億' : NA); // 千元 → 億
const ymT = (m) => `${m.slice(0, 4)}/${m.slice(4)}`;
const qT = (k) => `${k.slice(2, 4)}Q${k[5]}`;
const todayTW = () => new Date(Date.now() + 8 * 3600000).toISOString().slice(0, 10);

let ecP = null;
function loadECharts() {
  if (window.echarts) return Promise.resolve();
  if (!ecP) ecP = new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = ECHARTS; s.onload = () => res(); s.onerror = () => { ecP = null; rej(new Error('圖表程式（ECharts）載入失敗，請重新整理')); };
    document.head.appendChild(s);
  });
  return ecP;
}

let charts = [], st = null, gen = 0; // st：目前畫面上的股票 { id, el, Q, M, info, issued, stock, err }
const dispose = () => { charts.forEach((c) => c.dispose()); charts = []; };
// 電腦版（寬度 ≥ 800）：3 欄 × 2 列擠進一個視窗；手機版：由上往下一欄。樣式在 style.css「財報圖表」
const WIDE = window.matchMedia('(min-width: 800px)');
WIDE.addEventListener('change', () => { if (st && st.ready && st.el.querySelector('.fin')) drawAll(); });
const ro = new ResizeObserver((es) => { for (const e of es) { const c = charts.find((x) => x.getDom() === e.target); if (c && e.contentRect.width > 0 && e.contentRect.height > 0) { c.resize(); fit(c); } } });
// 電腦版：依圖的大小計算圖例要幾行，把剩下的空間都給圖
const pen = document.createElement('canvas').getContext('2d');
function fit(c) {
  if (!WIDE.matches || !c.fin) return;
  // 標題旁的重點放不下時改放第二行，不截斷
  const bar = c.getDom().closest('.fin-card').querySelector('.fin-bar'), br = bar.querySelector('.fin-brief');
  bar.classList.remove('wrap');
  if (br.scrollWidth > br.clientWidth + 1) { bar.classList.add('wrap'); c.resize(); }
  const w = c.getWidth(), h = c.getHeight(), { names, grids } = c.fin, big = !!c.getDom().closest('.zoom'), fs = big ? 14 : 11;
  if (big !== !!c.fin.big) { // 放大時字也放大
    c.fin.big = big;
    const ax = (k) => [].concat(c.getOption()[k]).map(() => ({ axisLabel: { fontSize: fs } }));
    c.setOption({ legend: { textStyle: { fontSize: fs } }, xAxis: ax('xAxis'), yAxis: ax('yAxis') });
  }
  const wide = big ? 16 : 0; // 座標軸文字變大，左邊多留一點
  pen.font = `${fs}px ${getComputedStyle(document.body).fontFamily}`;
  let rows = 1, x = 0;
  for (const t of names) { const len = 12 + 5 + pen.measureText(t).width + 9; if (x && x + len > w) { rows++; x = 0; } x += len; }
  const top = rows * (big ? 21 : 17) + 9, bottom = big ? 26 : 20, G = (g) => ({ ...g, left: g.left + wide, right: g.right + wide });
  c.fin.top = top - 6;
  if (grids.length === 1) c.setOption({ grid: { ...G(grids[0]), top, bottom } });
  else { // 上下兩張：上面 65%、下面 35%
    const room = Math.max(40, h - top - bottom - 14), a = Math.round(room * 0.65);
    c.setOption({ grid: [{ ...G(grids[0]), top, height: a }, { ...G(grids[1]), top: top + a + 14, height: room - a }] });
  }
}

const CARDS = [
  ['rev', '(1) 月營收動能'], ['eps', '(2) 本業、業外 EPS'], ['margin', '(3) 營收、毛利率、營益率', '(3) 毛利率、營益率'],
  ['pe', '(4) 股價與本益比河流圖', '(4) 本益比河流圖'], ['days', '(5) 營運天數'], ['cash', '(6) 獲利與現金流'],
];

// 畫面入口。stock＝網站原本查到的台股資料（給第 4 張圖用），還沒查到時是 null；err＝查詢失敗的原因
export async function renderFin(el, id, stock, err) {
  if (st && st.id === id && st.el === el && el.querySelector(st.ready ? '.fin' : '.fin-loading')) { setStock(stock, err); return; }
  const my = ++gen;
  dispose();
  st = { id, el, stock, err };
  const s = st;
  el.innerHTML = `<section class="report fin-loading"><p class="muted">讀取 ${esc(id)} 的財報圖表中…</p></section>`;
  try {
    const wait = new Promise((r) => setTimeout(() => r(null), 4000)); // 名稱、產業查不到時不要一直等
    const [d, info, issued] = await Promise.all([loadFin(id), Promise.race([twInfo(id).catch(() => null), wait]), issuedShares(id), loadECharts()]);
    if (my !== gen) return;
    if (!el.querySelector('.fin-loading')) { st = null; return; } // 載入途中已切到別的頁面
    Object.assign(s, d, { info, issued, ready: true });
  } catch (e) {
    if (my !== gen) return;
    console.error(e);
    st = null;
    if (!el.querySelector('.fin-loading')) return;
    el.innerHTML = `<section class="report"><p class="bad">${esc(e.message)}</p></section>`;
    return;
  }
  el.innerHTML = `<div class="fin"><section class="report fin-top"></section><div class="fin-grid">${CARDS.map(([k, t, t2]) => `<section class="report fin-card" data-fin="${k}"><div class="fin-bar"><h3><span class="fin-m">${t}</span><span class="fin-w">${t2 || t}</span></h3><div class="fin-brief"></div><div class="fin-btns"></div></div><div class="fin-body"></div></section>`).join('')}</div>
    <p class="muted fin-src">${SRC}</p></div>`;
  el.querySelector('.fin-grid').addEventListener('click', onCard);
  drawAll();
  // 即時公告另外讀，不擋其他圖；有新的一季才重畫上方與第 3 張
  const live = await loadLive(s.Q, id, todayTW());
  if (live && my === gen && st === s && el.querySelector('.fin')) { s.live = live; drawTop(); drawMargin(); }
}
const SRC = '資料來源：公開資訊觀測站（共用資料 tw-stock-data）；第 (4) 張的股價與 EPS 來自 FinMind。季報為單季數字。圖表只整理已公布的數字，僅供研究參考，不構成投資建議。';
function drawAll() { drawTop(); drawRev(); drawEps(); drawMargin(); drawPe(); drawDays(); drawCash(); }
// 電腦版的「說明」「數字」按鈕：蓋在圖上顯示，再按一次、按 ✕ 或 Esc 關閉
const closePop = () => document.querySelectorAll('.fin-pop').forEach((x) => { x.closest('.fin-card').querySelectorAll('[data-pop]').forEach((b) => b.classList.remove('on')); x.remove(); });
// 點圖放大（電腦版）：放大的卡片占滿 6 張圖的位置；再點一次或按 Esc 縮回。點圖例（開關線條）不算
const isZoom = () => !!document.querySelector('.fin-card.zoom');
function zoom(card) {
  const on = card && !card.classList.contains('zoom');
  document.querySelectorAll('.fin-card.zoom').forEach((c) => c.classList.remove('zoom'));
  if (on) card.classList.add('zoom');
  document.querySelectorAll('.fin-grid').forEach((g) => g.classList.toggle('zoomed', !!on));
  document.querySelectorAll('[data-zoom]').forEach((b) => { const z = !!b.closest('.fin-card.zoom'); b.textContent = z ? '縮回' : '⤢'; });
}
document.addEventListener('keydown', (e) => { if (e.key !== 'Escape') return; if (document.querySelector('.fin-pop')) closePop(); else if (isZoom()) zoom(null); });
function onCard(e) {
  const m = e.target.closest('[data-pemode]');
  if (m) { peMode = m.dataset.pemode; try { localStorage.setItem('peMode', peMode); } catch {} drawPe(); return; }
  if (e.target.closest('[data-close]')) { closePop(); return; }
  const dom = e.target.closest('.fin-chart'), hit = dom && charts.find((c) => c.getDom() === dom);
  if (e.target.closest('[data-zoom]') || (WIDE.matches && hit && e.clientY - dom.getBoundingClientRect().top > (hit.fin.top || 0))) { closePop(); zoom(e.target.closest('.fin-card')); return; }
  const b = e.target.closest('[data-pop]');
  if (!b) return;
  const was = b.classList.contains('on'), card = b.closest('.fin-card'), body = card.querySelector('.fin-body');
  closePop();
  if (was) return;
  b.classList.add('on');
  const t = body.querySelector('.fin-scroll table'), f = body.querySelector('.fin-foot');
  const pop = document.createElement('div');
  pop.className = 'fin-pop';
  pop.innerHTML = `<button type="button" class="fin-x" data-close aria-label="關閉">✕</button>${b.dataset.pop === 'table' ? `<div class="fin-table">${t ? t.outerHTML : ''}</div>` : `<p class="fin-pop-head">${body.querySelector('.fin-head').innerHTML}</p><div class="fin-foot">${f ? f.innerHTML : ''}<p>${SRC}</p></div>`}`;
  body.appendChild(pop);
}
function setStock(stock, err) {
  if (!st.ready) { if (stock) st.stock = stock; if (err) st.err = err; return; }
  if ((!stock || stock === st.stock) && (err || null) === (st.err || null)) return;
  st.stock = stock || st.stock; st.err = err;
  drawPe();
  if (!st.info && st.stock) { drawTop(); drawDays(); }
}

const industry = () => (st.info && st.info.ind) || (st.stock && st.stock.industry) || '';
const isFinance = () => /金融|保險|證券|銀行/.test(industry());

// ===== 共用：把一張圖放進卡片 =====
// head：完整說明（手機版顯示在圖上方，電腦版在「說明」裡）；brief：電腦版標題旁的精簡重點；ctl：切換按鈕
function put(key, { head, brief = '', option, foot = '', table, height = 270, ctl = null }) {
  const card = st.el.querySelector(`[data-fin="${key}"]`);
  if (!card) return;
  const body = card.querySelector('.fin-body');
  charts = charts.filter((c) => { if (body.contains(c.getDom())) { ro.unobserve(c.getDom()); c.dispose(); return false; } return true; });
  const text = brief.replace(/<[^>]+>/g, '');
  card.querySelector('.fin-brief').innerHTML = brief; card.querySelector('.fin-brief').title = text;
  card.querySelector('.fin-btns').innerHTML = option ? `${ctl ? ctl.wide : ''}<button type="button" data-pop="note">說明</button>${table ? '<button type="button" data-pop="table">數字</button>' : ''}<button type="button" data-zoom aria-label="放大或縮回" title="放大／縮回（直接點圖也可以）">${card.classList.contains('zoom') ? '縮回' : '⤢'}</button>` : '';
  body.innerHTML = `<p class="fin-head${option ? '' : ' only'}">${head}</p>${option ? `<div class="fin-chart" style="height:${height}px" role="img" aria-label="${esc(head.replace(/<[^>]+>/g, ''))}"></div>` : ''}${ctl ? ctl.phone : ''}${foot ? `<div class="fin-foot">${foot}</div>` : ''}
    ${table ? `<details class="fin-table"><summary>看數字</summary><div class="fin-scroll"><table><thead><tr>${table.cols.map((c) => `<th>${c}</th>`).join('')}</tr></thead><tbody>${table.rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div></details>` : ''}`;
  if (!option) return;
  const c = window.echarts.init(body.querySelector('.fin-chart'));
  if (WIDE.matches) option.legend = { ...option.legend, itemWidth: 12, itemHeight: 8, itemGap: 9, textStyle: { color: C.text, fontSize: 11 } };
  c.fin = { names: option.legend.data, grids: [].concat(option.grid) };
  c.setOption({ animation: false, textStyle: { fontFamily: getComputedStyle(document.body).fontFamily }, ...option });
  fit(c);
  charts.push(c);
  ro.observe(c.getDom());
}
const axisX = (data, x = {}) => ({ type: 'category', data, axisTick: { show: false }, axisLine: { lineStyle: { color: C.axis } }, axisLabel: { color: C.muted, hideOverlap: true, fontSize: 11 }, ...x });
const axisY = (f, x = {}) => ({ type: 'value', axisLabel: { color: C.muted, fontSize: 11, formatter: f }, splitLine: { lineStyle: { color: C.grid } }, splitNumber: 4, ...x });
const line = (name, color, data, x = {}) => ({ name, type: 'line', data, showSymbol: false, symbolSize: 8, itemStyle: { color }, lineStyle: { width: 2, color, ...(x.dash ? { type: 'dashed' } : {}) }, connectNulls: false, ...x });
const legend = (data) => ({ top: 0, left: 0, itemWidth: 16, itemHeight: 9, itemGap: 12, textStyle: { color: C.text, fontSize: 12 }, data });
const tipBox = (f) => ({ trigger: 'axis', confine: true, backgroundColor: C.tip, borderColor: C.axis, axisPointer: { type: 'line', lineStyle: { color: '#94a3b8' } }, textStyle: { fontSize: 12, color: C.ink }, formatter: (ps) => f(ps[0].dataIndex) });
const li = (color, name, val) => `<br><span style="display:inline-block;width:10px;height:10px;border-radius:2px;margin-right:6px;background:${color}"></span>${name}：<b>${val}</b>`;
const plain = (name, val) => `<br><span style="display:inline-block;width:16px"></span>${name}：${val}`;
const zero = () => ({ silent: true, symbol: 'none', label: { show: false }, lineStyle: { color: C.zero, type: 'solid', width: 1 }, data: [{ yAxis: 0 }] });
const N = (v) => (isNum(v) ? v : null);

// ===== 最上方：公司、資料時間、負債比、三個燈號 =====
const tone = (cls, t) => (cls ? `<span class="t-${cls}">${t}</span>` : t); // up 紅＝偏好、dn 綠＝偏壞
const accTone = (r) => (r && r.acc && r.y3 >= 0 ? 'up' : '');
const accText = (r) => (!r || r.acc === null ? NA : r.acc ? (r.y3 < 0 ? '加速，但仍衰退' : '營收加速') : '沒有加速');
const hlText = (r) => (r.wait ? '等 2 月一起看' : r.high === null ? NA : r.high ? '創新高' : r.low ? '創新低' : '沒有創新高或新低');
const CROSS = { death: '死亡交叉（好轉）', gold: '黃金交叉（轉差，警訊）' };
function drawTop() {
  const { Q, M, id } = st;
  const lq = Object.keys(Q).sort().pop(), rv = revSeries(M), r = rv[rv.length - 1], t = turnover(Q, M, industry());
  const debt = lq && isNum(Q[lq].liab) && Q[lq].assets > 0 ? Q[lq].liab / Q[lq].assets : null;
  const x = [...t.rows].reverse().find((v) => v.cross);
  const lamp = (title, val, cls, sub) => `<div class="fin-lamp ${cls}" title="${title}：${val}${sub ? `（${sub}）` : ''}"><small>${title}</small><b class="${cls ? `t-${cls}` : ''}">${val}</b><span>${sub}</span></div>`;
  const stale = staleNote(Q, M, todayTW());
  const name = (st.info && st.info.name) || (st.stock && st.stock.name) || '';
  const crossLamp = t.mode === 'na' ? lamp('營運天數交叉', '不適用', '', '財報沒有存貨、應收或營收科目')
    : t.untested ? lamp('營運天數交叉', '不標示', '', esc(untestedText(t)))
    : !isNum(t.rows[t.rows.length - 1].now.t) ? lamp('營運天數交叉', NA, '', `${lq} 缺存貨或應收帳款資料`)
    : x ? lamp('最近一次營運天數交叉', CROSS[x.cross], x.cross === 'gold' ? 'dn' : x.acc ? 'up' : '', `${x.key}｜${x.cross === 'death' ? `當時營收${x.acc === null ? '是否加速：資料不足' : x.acc ? '也加速，較強' : '沒有加速，偏弱'}` : `差距 ${spct(x.g)}`}${x.strong || Math.abs(x.g) < FIN.STRONG ? '' : `｜前一季僅 ${spct(x.g0)}`}`)
    : lamp('營運天數交叉', `近 ${t.rows.length} 季沒有`, '', '');
  st.el.querySelector('.fin-top').innerHTML = `<div class="fin-title"><h2><span class="tk">${esc(id)}</span> ${esc(name)} <small class="muted">${esc(industry())}</small></h2>
      <div class="muted fin-asof">財報到 <b>${lq || NA}</b>${st.live ? `（即時毛利率到 <b>${st.live.key}</b>）` : ''}｜月營收到 <b>${r ? ymT(r.m) : NA}</b>｜負債比 <b>${pct(debt)}</b></div></div>
    <div class="fin-lamps">
      ${lamp('營收動能', accText(r), accTone(r), r ? `近 3 月 ${spct(r.y3)}，近 12 月 ${spct(r.y12)}` : '')}
      ${lamp('單月營收（和近 12 個月比）', !r ? NA : hlText(r), r && r.high ? 'up' : r && r.low ? 'dn' : '', r ? `${r.merged ? `${r.m.slice(0, 4)}/01～02 平均 ${yi(r.show)}` : `${ymT(r.m)} ${yi(r.rev)}`}` : '')}
      ${crossLamp}
    </div>${stale.length ? `<p class="fin-stale">⚠ ${esc(stale.join('；'))}</p>` : ''}`;
}

// ===== (1) 月營收動能 =====
const HATCH = { symbol: 'rect', dashArrayX: [1, 0], dashArrayY: [2, 3], rotation: -Math.PI / 4, color: 'rgba(255,255,255,0.45)' }; // 1、2 月的斜線
function drawRev() {
  const R = revSeries(st.M);
  if (!R.some((r) => isNum(r.y3))) { put('rev', { head: `${NA}：月營收不到可以比較的月數。` }); return; }
  const last = R[R.length - 1], P = (v) => (isNum(v) ? +(v * 100).toFixed(2) : null);
  const area = [];
  R.forEach((r, i) => { if (r.acc) { const a = area[area.length - 1]; if (a && a[1] === i - 1) a[1] = i; else area.push([i, i]); } });
  const labels = R.map((r) => ymT(r.m).slice(2));
  const hl = (r) => (r.high ? C.up : r.low ? C.dn : C.gray), hlT = hlText;
  put('rev', {
    head: `${ymT(last.m)}：近 3 月年增 <b>${spct(last.y3)}</b>，近 12 月 <b>${spct(last.y12)}</b> → <b>${tone(accTone(last), accText(last))}</b>${last.high ? '，單月營收創 12 個月新高' : last.low ? '，單月營收創 12 個月新低' : ''}`,
    brief: `<b>${tone(accTone(last), accText(last))}</b>（近 3 月 ${spct(last.y3)}、近 12 月 ${spct(last.y12)}）${last.high ? `・<b>${tone('up', '單月創新高')}</b>` : last.low ? `・<b>${tone('dn', '單月創新低')}</b>` : ''}`,
    height: 350,
    option: {
      legend: legend(['近 3 月年增率', '近 12 月年增率', '月營收', '創 12 月新高', '創 12 月新低']), axisPointer: { link: [{ xAxisIndex: 'all' }] },
      grid: [{ left: 52, right: 14, top: 52, height: 170 }, { left: 52, right: 14, top: 240, height: 80 }],
      tooltip: tipBox((i) => { const r = R[i]; return `<b>${ymT(r.m)}</b>　${accText(r)}${li(C.orange, '近 3 月年增率', spct(r.y3))}${li(C.blue, '近 12 月年增率', spct(r.y12))}${li(hl(r), '當月營收', yi(r.rev))}${r.merged ? plain('1、2 月平均', yi(r.show)) : ''}${plain('和近 12 個月比', hlT(r))}`; }),
      xAxis: [axisX(labels, { boundaryGap: true, axisLabel: { show: false } }), axisX(labels, { gridIndex: 1 })],
      yAxis: [axisY((v) => v + '%'), axisY((v) => +(v / 1e5).toFixed(2) + ' 億', { gridIndex: 1, splitNumber: 2 })],
      series: [
        line('近 3 月年增率', C.orange, R.map((r) => P(r.y3)), { z: 4, markLine: zero(), markArea: { silent: true, itemStyle: { color: C.band }, data: area.map(([a, b]) => [{ xAxis: a }, { xAxis: b }]) } }),
        line('近 12 月年增率', C.blue, R.map((r) => P(r.y12))),
        // 三組柱子疊在同一格，每個月只有其中一組有值，圖例才能各有顏色
        ...[['月營收', C.gray, (r) => !r.high && !r.low], ['創 12 月新高', C.up, (r) => r.high], ['創 12 月新低', C.dn, (r) => r.low]].map(([name, color, ok]) => ({ name, type: 'bar', stack: 'm', xAxisIndex: 1, yAxisIndex: 1, barMaxWidth: 18, barCategoryGap: '28%', itemStyle: { color, borderRadius: [2, 2, 0, 0] }, data: R.map((r) => (ok(r) ? (r.merged || r.wait ? { value: r.show, itemStyle: { decal: HATCH } } : N(r.rev)) : null)) })),
      ],
    },
    foot: '淡橘底＝營收加速（近 3 月年增率高於近 12 月）。這是目前驗證過最有參考價值的指標，但差距是平均值，不是每檔都有效；股價也常已先反映。<br>下方柱子是每月營收：<span class="t-up">紅柱</span>＝創 12 個月新高，<span class="t-dn">綠柱</span>＝創 12 個月新低，兩者都驗證過有參考價值。<b>斜線柱＝1、2 月用兩個月的平均</b>：農曆年有時在 1 月、有時在 2 月，單看一個月會失真，所以兩個月合併看，年增率也用合併後的數字；2 月還沒公布時，1 月先不判斷新高或新低。',
    table: { cols: ['月份', '當月營收', '1、2 月平均', '近 3 月年增', '近 12 月年增', '加速', '和近 12 個月比'], rows: [...R].reverse().map((r) => [ymT(r.m), yi(r.rev), r.merged ? yi(r.show) : '', spct(r.y3), spct(r.y12), r.acc === null ? NA : r.acc ? '是' : '否', hlT(r)]) },
  });
}

// ===== (2) EPS 拆分 =====
function drawEps() {
  const { rows, k, adj, mode } = epsSplit(st.Q, st.issued);
  const lastR = [...rows].reverse().find((r) => isNum(r.eps));
  if (!lastR) { put('eps', { head: `${NA}：沒有 EPS 或股本資料。` }); return; }
  const P = mode === 'op' ? [['op', '本業', C.blue], ['nonop', '業外', C.orange], ['tax', '所得稅', C.aqua], ['nci', '非控制權益', C.yellow], ['other', '其他', C.gray]]
    : [['pretax', '稅前淨利', C.blue], ['tax', '所得稅', C.aqua], ['nci', '非控制權益', C.yellow], ['other', '其他', C.gray]];
  const ok = (r) => r.other !== undefined;
  const head = ok(lastR) ? `${lastR.key} EPS <b>${n(lastR.eps)}</b> 元 ＝ ${P.filter(([f]) => isNum(lastR[f]) && Math.abs(lastR[f]) >= 0.005).map(([f, t]) => `${t} ${sg(lastR[f])}`).join('、') || '各項接近 0'}` : `${lastR.key} EPS <b>${n(lastR.eps)}</b> 元（部分科目${NA}，不拆分）`;
  // 精簡重點：獲利來自本業還是業外（只比大小，不另設門檻）
  const why = (r) => (!isNum(r.op) || !isNum(r.nonop) ? '' : r.op <= 0 ? (r.eps > 0 ? '本業虧、靠業外賺' : '本業虧損') : r.eps < 0 ? (r.nonop < 0 ? '本業賺、被業外虧掉' : '本業賺、最後仍虧損') : r.nonop > r.op ? '業外賺得比本業多' : '本業為主');
  const w = why(lastR);
  put('eps', {
    head, height: 290, brief: `EPS ${n(lastR.eps)}${w ? `，<b>${tone(/虧/.test(w) ? 'dn' : '', w)}</b>` : ''}`,
    option: {
      legend: legend([...P.map((p) => p[1]), 'EPS']), grid: { left: 46, right: 14, top: 54, bottom: 26 },
      tooltip: { ...tipBox((i) => { const r = rows[i]; return `<b>${r.key}</b>　EPS ${n(r.eps)} 元${ok(r) ? P.map(([f, t, c]) => (isNum(r[f]) ? li(c, t, sg(r[f])) : '')).join('') : `<br>${NA}，不拆分`}`; }), axisPointer: { type: 'shadow' } },
      xAxis: axisX(rows.map((r) => qT(r.key))), yAxis: axisY((v) => +v.toFixed(2)),
      series: [
        ...P.map(([f, t, c], i) => ({ name: t, type: 'bar', stack: 'e', barMaxWidth: 24, itemStyle: { color: c, borderColor: C.card, borderWidth: 1 }, data: rows.map((r) => N(r[f])), ...(i ? {} : { markLine: zero() }) })),
        { name: 'EPS', type: 'line', data: rows.map((r) => N(r.eps)), symbol: 'circle', symbolSize: 8, z: 6, itemStyle: { color: C.ink, borderColor: C.card, borderWidth: 1.5 }, lineStyle: { width: 1.5, color: C.ink } },
      ],
    },
    foot: `0 以上是賺、以下是扣掉的，黑點是財報公布的 EPS，各項加總等於 EPS。${mode === 'op' ? '' : '這家公司的財報沒有營業利益科目（多為金融業），不分本業、業外。'}「其他」是特別股股利、股數變動和四捨五入的差額。第 4 季由全年減前三季得出，是近似值。${k !== 1 ? `已換算成目前面額（${+(10 / k).toFixed(2)} 元）。` : ''}${adj !== 1 ? '這家公司計算 EPS 的股數和股本差距較大，每股金額依財報 EPS 反推股數。' : ''}`,
    table: { cols: ['季', 'EPS', ...P.map((p) => p[1])], rows: [...rows].reverse().map((r) => [r.key, n(r.eps), ...P.map(([f]) => (ok(r) ? sg(r[f]) : NA))]) },
  });
}

// ===== (3) 營收、毛利率、營益率 =====
function drawMargin() {
  const lv = st.live, R = marginRows(lv ? { ...st.Q, [lv.key]: lv.q } : st.Q), last = R[R.length - 1], isLive = (r) => !!lv && r.key === lv.key;
  if (!R.some((r) => isNum(r.gm) || isNum(r.om))) { put('margin', { head: '不適用：財報沒有營收、毛利科目（多為金融業）。' }); return; }
  const cut = -1, low = R.some((r) => r.gm < cut || r.om < cut), P = (v) => (isNum(v) ? +(v * 100).toFixed(2) : null);
  const ud = (v) => (isNum(v) ? tone(+(v * 100).toFixed(1) > 0 ? 'up' : +(v * 100).toFixed(1) < 0 ? 'dn' : '', `${+(v * 100).toFixed(1) > 0 ? '▲' : +(v * 100).toFixed(1) < 0 ? '▼' : ''}${n(Math.abs(v) * 100, 1)}`) : NA);
  // 記號的方向表示和去年同期比：▲ 上升、▼ 下降
  const pts = (f, d) => R.map((r) => ({ value: P(r[f]), symbol: isNum(r[d]) ? 'triangle' : 'circle', symbolRotate: r[d] < 0 ? 180 : 0 }));
  const XS = { H: ' <span class="t-up">新高</span>', L: ' <span class="t-dn">新低</span>', '': '' }, XT = { H: '・創 8 季新高', L: '・創 8 季新低', '': '' };
  // 新高紅圈、新低綠圈：套在折點外面
  const ring = (name, color, k) => ({ name, type: 'scatter', symbol: 'circle', symbolSize: 18, z: 6, silent: true, itemStyle: { color: 'transparent', borderColor: color, borderWidth: 2 }, data: R.flatMap((r, i) => [r.xgm === k ? [i, P(r.gm)] : null, r.xom === k ? [i, P(r.om)] : null].filter(Boolean)) });
  put('margin', {
    head: `${last.key}${lv ? '（即時公告）' : ''}：毛利率 <b>${pct(last.gm)}</b>（比去年同期 ${pt(last.dgm)}）、營益率 <b>${pct(last.om)}</b>（${pt(last.dom)}）、營收年增 <b>${spct(last.revYoY)}</b>`,
    brief: `${lv ? `<b>${qT(lv.key)} 即時</b> ` : ''}毛利率 ${pct(last.gm)}（${ud(last.dgm)}）、營益率 ${pct(last.om)}（${ud(last.dom)}）`,
    height: 330,
    option: {
      legend: legend(['毛利率', '營益率', '創 8 季新高', '創 8 季新低', '單季營收']), axisPointer: { link: [{ xAxisIndex: 'all' }] },
      tooltip: tipBox((i) => { const r = R[i]; return `<b>${r.key}</b>${isLive(r) ? '　即時公告' : ''}${li(C.blue, '毛利率', `${pct(r.gm)}（比去年同期 ${pt(r.dgm)}）${XT[r.xgm]}`)}${li(C.orange, '營益率', `${pct(r.om)}（比去年同期 ${pt(r.dom)}）${XT[r.xom]}`)}${li(C.gray, '營收', `${yi(r.rev)}（年增 ${spct(r.revYoY)}）`)}`; }),
      grid: [{ left: 52, right: 14, top: 52, height: 150 }, { left: 52, right: 14, top: 228, height: 74 }],
      xAxis: [axisX(R.map((r) => qT(r.key)), { boundaryGap: true, axisLabel: { show: false } }), axisX(R.map((r) => qT(r.key) + (isLive(r) ? '*' : '')), { gridIndex: 1 })],
      yAxis: [axisY((v) => +v.toFixed(1) + '%', { scale: true, ...(low ? { min: cut * 100 } : {}) }), axisY((v) => +(v / 1e5).toFixed(2) + ' 億', { gridIndex: 1, splitNumber: 2 })],
      series: [
        line('毛利率', C.blue, pts('gm', 'dgm'), { showSymbol: true, symbolSize: 10 }), line('營益率', C.orange, pts('om', 'dom'), { showSymbol: true, symbolSize: 10 }),
        ring('創 8 季新高', C.up, 'H'), ring('創 8 季新低', C.dn, 'L'),
        { name: '單季營收', type: 'bar', xAxisIndex: 1, yAxisIndex: 1, barMaxWidth: 24, itemStyle: { color: C.gray, borderRadius: [4, 4, 0, 0] }, data: R.map((r) => (isLive(r) ? { value: N(r.rev), itemStyle: { color: C.card, borderColor: C.gray, borderWidth: 1.5, borderType: 'dashed' } } : N(r.rev))) },
      ],
    },
    foot: `${lv ? `<b>${lv.key}*（虛線柱）是即時公告</b>${lv.at ? `（${esc(lv.at.slice(0, 16))} 公布）` : ''}：用公告的年初累計減前幾季得出，正式財報進來後會自動換掉。驗證時 99% 和正式財報相同，少數公司因更正前幾季財報會不同。其他圖還沒有這一季。<br>` : ''}▲＝比去年同期高、▼＝比去年同期低。驗證結果：看「比去年同期好多少」有參考價值，看「數字多高」沒有。<br>紅圈＝創 8 季新高、綠圈＝創 8 季新低，規則和「財報公告追蹤」相同（當季要嚴格高於或低於前 7 季）。兩個記號都驗證過有參考價值，但差距是平均值，不是每檔都有效，而且創新高的公司股價常已先漲一段。下方放單季營收，是為了看利潤率變化時營收是增是減：毛利＝營收 × 毛利率。${low ? '低於 −100% 的季超出圖外，請看數字表。' : ''}`,
    table: { cols: ['季', '營收', '年增', '毛利率', '比去年同期', '營益率', '比去年同期'], rows: [...R].reverse().map((r) => [r.key + (isLive(r) ? '*' : ''), yi(r.rev), spct(r.revYoY), pct(r.gm) + XS[r.xgm], pt(r.dgm), pct(r.om) + XS[r.xom], pt(r.dom)]) },
  });
}

// ===== (4) 股價與本益比河流圖 =====
const PE_MODE = { time: '依時間', even: '等間距' };
let peMode = 'time';
try { if (localStorage.getItem('peMode') === 'even') peMode = 'even'; } catch {}
function drawPe() {
  if (!st.stock) { put('pe', { head: st.err ? `股價暫時取不到：${esc(st.err)}（其他 5 張圖不受影響）` : '<span class="muted">股價讀取中…（約 5–15 秒）</span>' }); return; }
  const { rows, mult, last, rank, n: cnt, gaps } = peBand(st.stock, todayTW());
  if (!last) { put('pe', { head: `${NA}：沒有股價。` }); return; }
  const head = !mult ? `目前股價 ${n(last.close)}。本益比河流圖${NA}：過去 ${FIN.PE_YEARS} 年只有 ${cnt} 個月有獲利（至少要 ${FIN.PE_MIN} 個月）。`
    : !isNum(last.pe) ? `目前股價 ${n(last.close)}，近四季 EPS ${n(last.ttm)}，${isNum(last.ttm) ? '虧損，沒有本益比' : NA}。`
    : `目前本益比 <b>${n(last.pe, 1)}</b> 倍（股價 ${n(last.close)} ÷ 近四季 EPS ${n(last.ttm)}），過去 ${FIN.PE_YEARS} 年有 <b>${Math.round(rank * 100)}%</b> 的月份比現在低`;
  const M = mult && mult[peMode], names = M ? C.river.map((_, i) => `${n(M[i], 1)}～${n(M[i + 1], 1)} 倍`) : [];
  const band = (f) => rows.map((r) => (r.ttm > 0 ? f * r.ttm : null));
  const area = (name, color, f) => ({ name, type: 'line', stack: 'river', data: band(f), showSymbol: false, connectNulls: false, lineStyle: { width: 0 }, itemStyle: { color: color || 'transparent' }, areaStyle: { color: color || 'transparent', opacity: 1 } });
  // 縱軸：完整顯示河流；早年獲利高、倍數又大時，最多到最高股價的 6 倍，避免股價線被壓平
  const pMax = Math.max(...rows.map((r) => r.avg)), top = M ? Math.max(...rows.map((r) => (r.ttm > 0 ? r.ttm * M[5] : 0))) : 0;
  const lim = Math.max(pMax * 1.1, Math.min(top, pMax * FIN.PE_AXIS)), yMax = +(lim * 1.02).toPrecision(3);
  const where = (r) => (M && isNum(r.pe) ? names[Math.max(0, Math.min(4, M.slice(1, 5).filter((x) => r.pe > x).length))] : null);
  const other = peMode === 'time' ? 'even' : 'time';
  put('pe', {
    head, height: 330,
    brief: !mult ? NA : !isNum(last.pe) ? `<b>${isNum(last.ttm) ? tone('dn', '近四季虧損') : NA}</b>` : `${n(last.pe, 1)} 倍，<b>近 ${FIN.PE_YEARS} 年 ${Math.round(rank * 100)}% 的月份比現在低</b>`,
    ctl: M ? {
      wide: `<button type="button" data-pemode="${other}" title="目前：${PE_MODE[peMode]}。按一下改成${PE_MODE[other]}">${PE_MODE[peMode]} ⇄</button>`,
      phone: `<div class="fin-switch no-print">切法：${Object.entries(PE_MODE).map(([k, t]) => `<button type="button" data-pemode="${k}" class="${k === peMode ? 'on' : ''}">${t}</button>`).join('')}</div>`,
    } : null,
    option: {
      legend: { ...legend([...names, '月均價']), icon: 'rect' }, grid: { left: 52, right: 14, top: 58, bottom: 26 },
      tooltip: tipBox((i) => { const r = rows[i]; return `<b>${r.m.replace('-', '/')}</b>${li(C.ink, '月均價', n(r.avg))}${plain('近四季 EPS', `${n(r.ttm)}${r.k ? `（到 ${r.k}）` : ''}`)}${plain('本益比', isNum(r.pe) ? `<b>${n(r.pe, 1)} 倍</b>${M ? `，在 ${where(r)} 區` : ''}` : isNum(r.ttm) ? '虧損，沒有本益比' : NA)}${M && r.ttm > 0 ? C.river.map((c, j) => li(c, names[j], `${n(M[j] * r.ttm)}～${n(M[j + 1] * r.ttm)}`)).reverse().join('') : ''}`; }),
      xAxis: axisX(rows.map((r) => r.m), { boundaryGap: false, axisLabel: { color: C.muted, fontSize: 11, hideOverlap: true, formatter: (v) => v.slice(2).replace('-', '/') } }),
      yAxis: axisY((v) => v.toLocaleString(), { min: 0, max: yMax, axisLabel: { color: C.muted, fontSize: 11, showMaxLabel: false, formatter: (v) => v.toLocaleString() } }),
      series: [
        ...(M ? [area('_', null, M[0]), ...C.river.map((c, i) => area(names[i], c, M[i + 1] - M[i]))] : []),
        line('月均價', C.ink, rows.map((r) => +r.avg.toFixed(2)), {
          z: 6, lineStyle: { width: 2.5, color: C.ink },
          // 虧損期間用灰底接起來，不用顏色硬連，避免畫出不存在的本益比
          ...(M && gaps.length ? { markArea: { silent: true, itemStyle: { color: C.gap }, label: { color: C.muted, fontSize: 11, position: 'insideTop' }, data: gaps.map(([a, b]) => [{ name: b - a >= 5 ? '近四季虧損\n沒有本益比' : '', xAxis: rows[Math.max(0, a - 1)].m }, { xAxis: rows[Math.min(rows.length - 1, b + 1)].m }]) } } : {}),
        }),
      ],
    },
    foot: M ? `
      ${peMode === 'time' ? `<b>依時間</b>：每種顏色各占過去 ${FIN.PE_YEARS} 年 20% 的月份，適合看「和平常比貴不貴」。` : `<b>等間距</b>：過去 ${FIN.PE_YEARS} 年最低到最高本益比平均切 5 等分，適合看「離歷史最高還有多遠」；曾有極端高點時，大部分時間會擠在最下面的顏色。`}
      河流的高低跟著近四季 EPS 走，每月一點。${gaps.length ? '灰底＝近四季虧損或缺資料，沒有本益比。' : ''}${top > yMax ? '河流最上方有一部分超出圖外。' : ''}<b>沒有驗證過能預測漲跌，不能當買賣訊號。</b>景氣循環股在獲利高峰時本益比常偏低，要特別小心。` : '',
    table: M ? { cols: ['月份', '月均價', '近四季 EPS', '本益比', '落在哪一區'], rows: [...rows].reverse().map((r) => [r.m.replace('-', '/'), n(r.avg), n(r.ttm), isNum(r.pe) ? n(r.pe, 1) : '—', where(r) || '—']) } : null,
  });
}

// ===== (5) 營運天數 =====
const untestedText = (t) => (t.mode === 'ar' ? '沒有存貨、只看收帳天數，此類公司未驗證' : t.noIndustry ? '查不到產業別，無法確認是否驗證過' : `${t.untested}：此類公司未驗證`);
function drawDays() {
  const t = turnover(st.Q, st.M, industry()), R = t.rows, last = R[R.length - 1];
  if (t.mode === 'na') { put('days', { head: '不適用或資料不足：財報沒有可計算的存貨、應收帳款或營收科目。' }); return; }
  const state = !isNum(last.g) ? `和去年同期比較：${NA}` : `比去年同期 <b>${last.g > 0 ? '多' : last.g < 0 ? '少' : '差'} ${n(Math.abs(last.g) * 100, 1)}%</b>（${last.g < 0 ? '周轉變快' : last.g > 0 ? '周轉變慢' : '相同'}）`;
  const mk = R.map((r, i) => (r.cross ? {
    coord: [i, r.now.t], symbol: 'triangle', symbolRotate: r.cross === 'gold' ? 0 : 180, symbolSize: r.strong ? 17 : 10, symbolOffset: [0, r.cross === 'gold' ? -12 : 12],
    itemStyle: r.strong ? { color: r.cross === 'gold' ? C.blue : C.orange, borderColor: C.card, borderWidth: 1 } : { color: C.card, borderColor: r.cross === 'gold' ? C.blue : C.orange, borderWidth: 1.5 },
    label: { show: r.strong, position: r.cross === 'gold' ? 'top' : 'bottom', color: C.ink, fontSize: 11, fontWeight: 'bold', formatter: r.cross === 'gold' ? '轉差' : `好轉${r.acc ? '\n＋營收加速' : ''}` },
  } : null)).filter(Boolean);
  const d = (v) => (isNum(v) ? n(v, 1) + ' 天' : NA);
  const part = (r, f) => `${d(r.now[f])}（去年 ${d(r.ly[f])}）`;
  put('days', {
    head: `${last.key}：<b>${d(last.now.t)}</b>，${state}${last.cross ? ` → <b>${CROSS[last.cross]}</b>${last.strong ? '' : '，未達 3% 門檻'}` : ''}`,
    brief: last.cross ? `<b>${tone(last.cross === 'gold' ? 'dn' : last.acc ? 'up' : '', `${last.cross === 'gold' ? '轉差' : '好轉'}（${last.cross === 'gold' ? '黃金' : '死亡'}交叉）`)}</b>，比去年同期 ${spct(last.g)}` : !isNum(last.g) ? NA : `比去年同期${last.g > 0 ? '多' : '少'} ${n(Math.abs(last.g) * 100, 1)}%（變${last.g > 0 ? '慢' : '快'}）`,
    height: 290,
    option: {
      legend: legend(['今年', '去年同期']), grid: { left: 46, right: 24, top: 40, bottom: 26 },
      tooltip: tipBox((i) => { const r = R[i]; return `<b>${r.key}</b>${r.cross ? `　${CROSS[r.cross]}${r.strong ? '' : '（未達 3% 門檻）'}` : ''}${li(C.ink, '今年', d(r.now.t))}${li(C.gray, '去年同期', d(r.ly.t))}${plain('差距', `${spct(r.g)}（上一季 ${spct(r.g0)}）`)}${t.mode === 'both' ? plain('存貨天數', part(r, 'inv')) : ''}${plain('收款天數', part(r, 'ar'))}${plain(`當時營收加速（到 ${ymT(r.accM)}）`, r.acc === null ? NA : r.acc ? '是' : '否')}`; }),
      xAxis: axisX(R.map((r) => qT(r.key))), yAxis: axisY((v) => +v.toFixed(1), { scale: true, boundaryGap: ['12%', '12%'] }),
      series: [line('今年', C.ink, R.map((r) => N(r.now.t)), { showSymbol: true, z: 4, markPoint: { silent: true, data: mk } }), line('去年同期', C.gray, R.map((r) => N(r.ly.t)), { dash: true, showSymbol: true, symbolSize: 6 })],
    },
    foot: `${last.key} ${t.mode === 'both' ? `存貨 ${part(last, 'inv')}、` : '這家公司沒有存貨，只看'}收款 ${part(last, 'ar')}。<br>${t.untested ? `<b>不標示交叉</b>：${esc(untestedText(t))}。` : `<span class="t-cool">▲ 轉差</span>＝黃金交叉（由少於變成多於去年同期），可當警訊；<span class="t-warm">▼ 好轉</span>＝死亡交叉，單獨看偏弱，和營收加速同時出現才算較強。實心＝前後兩季差距都在 3% 以上，空心＝未達 3% 門檻。`}`,
    table: { cols: ['季', '今年', '去年同期', '差距', ...(t.mode === 'both' ? ['存貨天數', '收款天數'] : []), '交叉'], rows: [...R].reverse().map((r) => [r.key, d(r.now.t), d(r.ly.t), spct(r.g), ...(t.mode === 'both' ? [d(r.now.inv), d(r.now.ar)] : []), r.cross ? CROSS[r.cross] + (r.strong ? '' : '，未達 3% 門檻') : t.untested ? '未驗證' : '—']) },
  });
}

// ===== (6) 獲利與現金流 =====
function drawCash() {
  const R = cashRows(st.Q), last = R[R.length - 1];
  if (!R.some((r) => isNum(r.ni) || isNum(r.cfo))) { put('cash', { head: `${NA}：不到連續四季的資料。` }); return; }
  const cmp = isNum(last.ni) && isNum(last.cfo) && !isFinance() ? (last.ni > 0 ? (last.cfo >= last.ni ? '，有賺、現金也有進來' : last.cfo > 0 ? '，進來的現金比帳面獲利少' : '，帳面有賺、現金卻是流出') : '') : '';
  const short = !isNum(last.ni) || !isNum(last.cfo) ? NA : isFinance() ? `近四季${last.ni > 0 ? '賺' : '虧'} ${yi(Math.abs(last.ni))}` : last.ni > 0 ? (last.cfo >= last.ni ? `<b>${tone('up', '有賺，現金也有進來')}</b>` : last.cfo > 0 ? '有賺，但現金進得比獲利少' : `<b>${tone('dn', '有賺，現金卻流出')}</b>`) : `<b>${tone('dn', '近四季虧損')}</b>，現金${last.cfo > 0 ? '仍流入' : '也流出'}`;
  put('cash', {
    brief: short,
    head: `近四季（到 ${last ? last.key : NA}）：稅後淨利 <b>${yi(last.ni)}</b>、營業現金流 <b>${yi(last.cfo)}</b>、自由現金流 <b>${yi(last.fcf)}</b>${cmp}`,
    option: {
      legend: legend(['稅後淨利', '營業現金流', '自由現金流']), grid: { left: 62, right: 14, top: 34, bottom: 26 },
      tooltip: tipBox((i) => { const r = R[i]; return `<b>近四季（到 ${r.key}）</b>${li(C.blue, '稅後淨利', yi(r.ni))}${li(C.orange, '營業現金流', yi(r.cfo))}${li(C.aqua, '自由現金流', yi(r.fcf))}`; }),
      xAxis: axisX(R.map((r) => qT(r.key))), yAxis: axisY((v) => (+(v / 1e5).toFixed(2)).toLocaleString() + ' 億'),
      series: [line('稅後淨利', C.blue, R.map((r) => N(r.ni)), { showSymbol: true, markLine: zero() }), line('營業現金流', C.orange, R.map((r) => N(r.cfo)), { showSymbol: true }), line('自由現金流', C.aqua, R.map((r) => N(r.fcf)), { showSymbol: true })],
    },
    foot: `自由現金流＝營業現金流 − 購買廠房設備的支出。稅後淨利含非控制權益。${isFinance() ? '金融業的營業現金流包含存放款、投資的進出，和一般公司意義不同。' : ''}${R.some((r) => isNum(r.cfo) && !isNum(r.fcf)) ? '部分季的財報沒有列廠房設備支出，自由現金流標為資料不足，不當成 0。' : ''}`,
    table: { cols: ['近四季到', '稅後淨利', '營業現金流', '自由現金流'], rows: [...R].reverse().map((r) => [r.key, yi(r.ni), yi(r.cfo), yi(r.fcf)]) },
  });
}
