import { loadTW, probeTW, refreshTWPrice } from './data-tw.js?v=202612021500';
import { loadUS, probeUS, refreshUSPrice } from './data-us.js?v=202612021500';
import { buildYrz, historySteps } from './yrz.js?v=202612021500';
import { yrzPageHTML, yrzChart, attachYrzHover, restoreHTML } from './yrz-view.js?v=202612021500';
import { buildAnnual, buildQuarterly, summarize } from './metrics.js?v=202612021500';
import { estimateQuarters, estimateAnnual } from './estimate.js?v=202612021500';
import { score } from './scoring.js?v=202612021500';
import { annualHTML, quarterlyHTML, scoreHTML } from './render.js?v=202612021500';
import { annualSeries, quarterlySeries, chartFrame, chartPlot, sideHTML, scoreBoxHTML } from './chart.js?v=202612021500';
import { attachSuggest } from './suggest.js?v=202612021500';
import { loadGovernance, governanceHTML } from './governance.js?v=202612021500';

const $ = (s) => document.querySelector(s);
const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { return null; } };

let current = null;

// ===== 查詢快取 =====
// 4 小時內再查同一支：直接用瀏覽器裡存的資料。
// 超過 4 小時（最多 30 天）：先用小查詢問資料來源「最後一季之後有沒有新財報／新股利」；
//   沒有 → 沿用快取的財報、只補抓股價；有 → 整包重抓。超過 30 天一律重抓。
const CACHE_HOURS = 4, CACHE_MAX_DAYS = 30;
const cacheKey = (mk, id) => `rpt12:${mk}:${id}`; // 程式修正資料處理時改版本號，讓舊快取失效
function saveCache(key, o) {
  try { localStorage.setItem(key, JSON.stringify(o)); }
  catch {
    // 瀏覽器空間滿了：清掉其他股票的快取再存一次
    Object.keys(localStorage).filter((k) => k.startsWith('rpt') && k !== key).forEach((k) => localStorage.removeItem(k));
    try { localStorage.setItem(key, JSON.stringify(o)); } catch {}
  }
}
async function cachedLoad(mk, id, loader, force) {
  const key = cacheKey(mk, id);
  let o = null;
  try { o = JSON.parse(localStorage.getItem(key)); } catch {}
  const now = Date.now();
  if (!force && o && o.d) {
    const age = now - o.t;
    if (now - (o.c || o.t) < CACHE_HOURS * 3600000) return { d: o.d, meta: { fetched: o.t, checked: o.c || o.t, how: 'cache' } };
    if (age < CACHE_MAX_DAYS * 86400000) {
      try {
        const token = store('finmindToken');
        const fresh = mk === 'TW' ? await probeTW(o.d, token) : await probeUS(o.d);
        if (fresh) {
          if (mk === 'TW') await refreshTWPrice(o.d, token); else await refreshUSPrice(o.d);
          saveCache(key, { t: o.t, c: now, d: o.d });
          return { d: o.d, meta: { fetched: o.t, checked: now, how: 'probe' } };
        }
      } catch (e) { console.warn('快取檢查失敗，改成整包重抓', e); }
    }
  }
  const d = await loader();
  saveCache(key, { t: now, c: now, d });
  return { d, meta: { fetched: now, checked: now, how: 'full' } };
}
const tstr = (t) => new Date(t).toLocaleString('zh-TW', { hour12: false, year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

async function run(input, force) {
  input = input.trim();
  if (!input) return;
  const isTW = /^\d{4,6}[A-Z]?$/i.test(input);
  $('#status').textContent = `讀取 ${input} 的資料中…（約 5–15 秒）`;
  $('#status').className = 'status';
  $('#out').innerHTML = '';
  try {
    const { d: stock, meta } = await cachedLoad(isTW ? 'TW' : 'US', input.toUpperCase(),
      () => (isTW ? loadTW(input.toUpperCase(), store('finmindToken')) : loadUS(input)), force);
    const A = buildAnnual(stock);
    const Q = buildQuarterly(stock);
    if (Q.length < 4) throw new Error('財報季數太少，無法產生報告。');
    const S = summarize(stock, A, Q);
    const QE = estimateQuarters(stock, Q, S);
    const est = estimateAnnual(stock, A, Q, QE, S);
    const sc = score(S);
    const seriesA = annualSeries(stock, A, est, S), seriesQ = quarterlySeries(stock, Q, QE, S);
    const chartA = chartFrame(stock, seriesA), chartQ = chartFrame(stock, seriesQ);
    const side = sideHTML(stock, S, sc, est);
    current = { stock, A, Q, QE, S, est, sc, chartA, chartQ, side, seriesA, seriesQ, gov: null, meta, yrz: undefined };
    // 治理警訊另外抓，不拖慢報告；抓到後填進圖上方
    const me = current;
    loadGovernance(stock).catch(() => ({ events: [], errors: ['官方公告', '新聞'], notes: [] }))
      .then((g) => { me.gov = g; if (current === me) fillGov(); });
    $('#status').textContent = '';
    const u = new URL(location); u.searchParams.set('t', input); history.replaceState(null, '', u);
    show(store('tab') || 'annual');
  } catch (e) {
    console.error(e);
    $('#status').textContent = '錯誤：' + e.message;
    $('#status').className = 'status err';
  }
}

// ===== 頁面：Value Line 報告（vl）／盈再表（yrz） =====
let view = new URL(location).searchParams.get('view') === 'yrz' ? 'yrz' : (store('view') === 'yrz' ? 'yrz' : 'vl');
function setView(v) {
  view = v;
  store('view', v);
  document.querySelectorAll('.views button').forEach((b) => b.classList.toggle('on', b.dataset.view === v));
  document.querySelector('.subnav').hidden = v !== 'vl';
  document.body.classList.toggle('view-yrz', v === 'yrz');
  const u = new URL(location);
  if (v === 'yrz') u.searchParams.set('view', 'yrz'); else u.searchParams.delete('view');
  history.replaceState(null, '', u);
}

function show(tab) {
  if (tab) store('tab', tab);
  tab = store('tab') || 'annual';
  document.querySelectorAll('.subnav button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  if (!current) return;
  const { stock, A, Q, QE, S, est, sc, chartA, chartQ, side } = current;
  if (view === 'yrz') {
    document.title = `${stock.name} ${stock.ticker}｜盈再表`;
    showYrz();
    return;
  }
  document.title = `${stock.name} ${stock.ticker}｜價值線報告`;
  $('#out').innerHTML = tab === 'quarterly' ? quarterlyHTML(stock, Q, QE, A, S, sc, est, chartQ, side)
    : tab === 'score' ? scoreHTML(stock, S, sc)
    : annualHTML(stock, A, S, sc, est, chartA, side);
  fillGov();
  drawChart();
}

function showYrz() {
  const c = current;
  if (c.yrz === undefined) {
    c.yrz = buildYrz(c.stock);
    const daily = c.stock.daily || [];
    c.yrzSteps = daily.length ? historySteps(c.stock, addDaysISO(daily[daily.length - 1][0], -Math.round(365.25 * 5))) : [];
  }
  const lastQ = c.stock.quarters[c.stock.quarters.length - 1];
  const how = { cache: '使用瀏覽器暫存（4 小時內查過）', probe: '已向資料來源確認沒有新財報，只更新股價', full: '剛從資料來源完整抓取' }[c.meta.how];
  const meta = { text: `財報截至 ${lastQ ? lastQ.key : '—'}｜上次檢查 ${tstr(c.meta.checked)}｜${how}` };
  $('#out').innerHTML = yrzPageHTML(c.stock, c.yrz, meta);
  fillGov();
  drawYrz();
  const out = $('#out');
  out.querySelectorAll('[data-ytab]').forEach((b) => b.addEventListener('click', () => {
    out.querySelectorAll('[data-ytab]').forEach((x) => x.classList.toggle('on', x === b));
    out.querySelectorAll('[data-ybody]').forEach((x) => { x.hidden = x.dataset.ybody !== b.dataset.ytab; });
  }));
  const bindDate = () => {
    const inp = out.querySelector('.buy-date');
    if (inp) inp.addEventListener('change', () => { out.querySelector('[data-ybody="restore"]').innerHTML = restoreHTML(c.stock, inp.value); bindDate(); });
  };
  bindDate();
  const fr = out.querySelector('#force-reload');
  if (fr) fr.addEventListener('click', () => run(c.stock.ticker, true));
}
const addDaysISO = (s, n) => new Date(new Date(s + 'T00:00:00Z').getTime() + n * 86400000).toISOString().slice(0, 10);

function drawYrz() {
  const slot = document.querySelector('.yrz-chart-slot');
  if (!slot || !current) return;
  slot.innerHTML = '';
  const W = Math.max(300, Math.floor(slot.clientWidth));
  // 高度維持原本大小（加寬前 寬 492 × 0.55 ≈ 270），不隨寬度變高
  const H = Math.max(260, Math.min(420, Math.round(W * 0.44)));
  const ch = yrzChart(current.stock, current.yrzSteps || [], W, H);
  slot.innerHTML = ch.svg;
  attachYrzHover(slot, ch);
}

function fillGov() {
  const slot = document.querySelector('.gov-slot');
  if (slot && current) slot.innerHTML = governanceHTML(current.gov);
}

const sg = attachSuggest($('#ticker'), (id) => run(id));
// 依外框實際大小畫圖：寬度撐滿左欄、高度對齊右側三個框的總高度
function drawChart() {
  const slot = document.querySelector('.chart-slot');
  if (!slot || !current) return;
  const series = slot.dataset.mode === 'quarterly' ? current.seriesQ : current.seriesA;
  slot.innerHTML = '';
  const W = Math.max(300, Math.floor(slot.clientWidth));
  const box = slot.closest('.chart-box'), side = document.querySelector('.side');
  const legendH = box.querySelector('.chart-legend').offsetHeight;
  const twoCol = side && side.getBoundingClientRect().top < box.getBoundingClientRect().bottom; // 左右並排（不是手機版上下排）
  let H = twoCol ? side.offsetHeight - legendH - 2 : Math.round(W * 0.45);
  H = Math.max(300, Math.min(H, 1000));
  slot.innerHTML = chartPlot(current.stock, series, current.S, W, H);
  attachScoreTips(slot, series);
}

// ===== 滑鼠移到高低價柱：顯示「當時」的評分 =====
// 只用該期間結束時已有的財報（不含之後的資料）和當時的收盤價，套用同一套評分門檻
const tipCache = new Map();
function scoreAt(cutoff) {
  const key = current.stock.ticker + cutoff;
  if (tipCache.has(key)) return tipCache.get(key);
  const { stock, A, Q } = current;
  const A2 = A.filter((a) => a.end <= cutoff), Q2 = Q.filter((q) => q.end <= cutoff);
  if (Q2.length < 4) { tipCache.set(key, null); return null; }
  const m = stock.monthly.filter((x) => x.ym <= cutoff.slice(0, 7)).pop();
  if (!m) { tipCache.set(key, null); return null; }
  const S2 = summarize({ ...stock, price: m.close, priceDate: m.date }, A2, Q2);
  const r = { S: S2, sc: score(S2), price: m.close, lastQ: Q2[Q2.length - 1].key, lastA: A2.length ? A2[A2.length - 1].fy : null };
  tipCache.set(key, r);
  return r;
}

function attachScoreTips(slot, series) {
  const tip = document.createElement('div');
  tip.className = 'score-tip';
  tip.hidden = true;
  slot.appendChild(tip);
  const svg = slot.querySelector('svg');
  svg.addEventListener('mousemove', (e) => {
    const hitEl = e.target.closest('.hl-hit');
    if (!hitEl) { tip.hidden = true; return; }
    const s = series.slots[+hitEl.dataset.i];
    if (!s) return;
    let html;
    if (s.est) {
      html = scoreBoxHTML(current.S, current.sc, `評分（目前）`, s.label) +
        `<div class="tip-foot">推估期間沒有完整財報，顯示的是目前評分</div>`;
    } else {
      const r = scoreAt(s.end);
      if (!r) { tip.hidden = true; return; }
      const period = series.mode === 'quarterly' ? `${s.label} 季底` : `${s.label} 年底`;
      html = scoreBoxHTML(r.S, r.sc, `評分（${period}）`, '當時資料') +
        `<div class="tip-foot">股價用 ${r.price.toLocaleString('zh-TW', { maximumFractionDigits: 2 })}（該期最後一個月收盤）；財報截至 ${r.lastQ}</div>`;
    }
    if (tip.dataset.key !== s.label) { tip.innerHTML = html; tip.dataset.key = s.label; }
    tip.hidden = false;
    const rect = slot.getBoundingClientRect();
    let x = e.clientX - rect.left + 16, y = e.clientY - rect.top + 12;
    if (x + 330 > rect.width) x = e.clientX - rect.left - 346; // 靠右時改放左邊
    const th = tip.offsetHeight;
    if (y + th > rect.height) y = Math.max(0, rect.height - th);
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
  });
  svg.addEventListener('mouseleave', () => { tip.hidden = true; });
}
let rT;
window.addEventListener('resize', () => { clearTimeout(rT); rT = setTimeout(() => (view === 'yrz' ? drawYrz() : drawChart()), 150); });

$('#form').addEventListener('submit', (e) => {
  e.preventDefault();
  let v = $('#ticker').value.trim();
  // 輸入的是中文名稱或公司名（不是代號）時，直接用清單第一筆
  const f = sg.first();
  if (f && (/[\u3400-\u9fff]/.test(v) || (!/^\d{4,6}[A-Z]?$/i.test(v) && !/^[A-Z.\-]{1,6}$/i.test(v)))) { v = f.id; $('#ticker').value = v; }
  sg.close();
  run(v);
});
document.querySelectorAll('.subnav button').forEach((b) => b.addEventListener('click', () => show(b.dataset.tab)));
document.querySelectorAll('.views button').forEach((b) => b.addEventListener('click', () => { setView(b.dataset.view); show(); }));
setView(view);
$('#print').addEventListener('click', () => window.print());
$('#settings').addEventListener('click', () => {
  const t = prompt('FinMind token（選填，查台股次數不夠時才需要；留空＝不用）', store('finmindToken') || '');
  if (t !== null) store('finmindToken', t.trim());
});
document.querySelectorAll('[data-eg]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); $('#ticker').value = a.dataset.eg; run(a.dataset.eg); }));

const t0 = new URL(location).searchParams.get('t');
if (t0) { $('#ticker').value = t0; run(t0); }
