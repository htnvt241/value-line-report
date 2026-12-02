import { loadTW } from './data-tw.js';
import { loadUS } from './data-us.js';
import { buildAnnual, buildQuarterly, summarize } from './metrics.js';
import { estimateQuarters, estimateAnnual } from './estimate.js';
import { score } from './scoring.js';
import { annualHTML, quarterlyHTML, scoreHTML } from './render.js';
import { annualSeries, quarterlySeries, chartFrame, chartPlot, sideHTML, scoreBoxHTML } from './chart.js';
import { attachSuggest } from './suggest.js';
import { loadGovernance, governanceHTML } from './governance.js';

const $ = (s) => document.querySelector(s);
const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { return null; } };

let current = null;

// 同一支股票 4 小時內再查（例如按 F5 重新整理）就用瀏覽器裡存的資料，不再向資料來源要
const CACHE_HOURS = 4;
async function cachedLoad(mk, id, loader) {
  const key = `rpt11:${mk}:${id}`; // 程式修正資料處理時改版本號，讓舊快取失效
  try {
    const o = JSON.parse(localStorage.getItem(key));
    if (o && Date.now() - o.t < CACHE_HOURS * 3600000) return o.d;
  } catch {}
  const d = await loader();
  try { localStorage.setItem(key, JSON.stringify({ t: Date.now(), d })); }
  catch {
    // 瀏覽器空間滿了：清掉舊的報告快取再存一次
    Object.keys(localStorage).filter((k) => k.startsWith('rpt')).forEach((k) => localStorage.removeItem(k));
    try { localStorage.setItem(key, JSON.stringify({ t: Date.now(), d })); } catch {}
  }
  return d;
}

async function run(input) {
  input = input.trim();
  if (!input) return;
  const isTW = /^\d{4,6}[A-Z]?$/i.test(input);
  $('#status').textContent = `讀取 ${input} 的資料中…（約 5–15 秒）`;
  $('#status').className = 'status';
  $('#out').innerHTML = '';
  try {
    const stock = await cachedLoad(isTW ? 'TW' : 'US', input.toUpperCase(),
      () => (isTW ? loadTW(input.toUpperCase(), store('finmindToken')) : loadUS(input)));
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
    current = { stock, A, Q, QE, S, est, sc, chartA, chartQ, side, seriesA, seriesQ, gov: null };
    // 治理警訊另外抓，不拖慢報告；抓到後填進圖上方
    const me = current;
    loadGovernance(stock).catch(() => ({ events: [], errors: ['官方公告', '新聞'], notes: [] }))
      .then((g) => { me.gov = g; if (current === me) fillGov(); });
    $('#status').textContent = '';
    const u = new URL(location); u.searchParams.set('t', input); history.replaceState(null, '', u);
    document.title = `${stock.name} ${stock.ticker}｜價值線報告`;
    show(store('tab') || 'annual');
  } catch (e) {
    console.error(e);
    $('#status').textContent = '錯誤：' + e.message;
    $('#status').className = 'status err';
  }
}

function show(tab) {
  store('tab', tab);
  document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  if (!current) return;
  const { stock, A, Q, QE, S, est, sc, chartA, chartQ, side } = current;
  $('#out').innerHTML = tab === 'quarterly' ? quarterlyHTML(stock, Q, QE, A, S, sc, est, chartQ, side)
    : tab === 'score' ? scoreHTML(stock, S, sc)
    : annualHTML(stock, A, S, sc, est, chartA, side);
  fillGov();
  drawChart();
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
window.addEventListener('resize', () => { clearTimeout(rT); rT = setTimeout(drawChart, 150); });

$('#form').addEventListener('submit', (e) => {
  e.preventDefault();
  let v = $('#ticker').value.trim();
  // 輸入的是中文名稱或公司名（不是代號）時，直接用清單第一筆
  const f = sg.first();
  if (f && (/[\u3400-\u9fff]/.test(v) || (!/^\d{4,6}[A-Z]?$/i.test(v) && !/^[A-Z.\-]{1,6}$/i.test(v)))) { v = f.id; $('#ticker').value = v; }
  sg.close();
  run(v);
});
document.querySelectorAll('.tabs button').forEach((b) => b.addEventListener('click', () => show(b.dataset.tab)));
$('#print').addEventListener('click', () => window.print());
$('#settings').addEventListener('click', () => {
  const t = prompt('FinMind token（選填，查台股次數不夠時才需要；留空＝不用）', store('finmindToken') || '');
  if (t !== null) store('finmindToken', t.trim());
});
document.querySelectorAll('[data-eg]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); $('#ticker').value = a.dataset.eg; run(a.dataset.eg); }));

const t0 = new URL(location).searchParams.get('t');
if (t0) { $('#ticker').value = t0; run(t0); }
