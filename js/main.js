import { loadTW } from './data-tw.js';
import { loadUS } from './data-us.js';
import { buildAnnual, buildQuarterly, summarize } from './metrics.js';
import { estimateQuarters, estimateAnnual } from './estimate.js';
import { score } from './scoring.js';
import { annualHTML, quarterlyHTML, scoreHTML } from './render.js';
import { annualSeries, quarterlySeries, chartFrame, chartPlot, sideHTML } from './chart.js';
import { attachSuggest } from './suggest.js';

const $ = (s) => document.querySelector(s);
const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { return null; } };

let current = null;

// 同一支股票 4 小時內再查（例如按 F5 重新整理）就用瀏覽器裡存的資料，不再向資料來源要
const CACHE_HOURS = 4;
async function cachedLoad(mk, id, loader) {
  const key = `rpt3:${mk}:${id}`; // 程式修正資料處理時改版本號，讓舊快取失效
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
    current = { stock, A, Q, QE, S, est, sc, chartA, chartQ, side, seriesA, seriesQ };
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
  drawChart();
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
