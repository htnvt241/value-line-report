import { loadTW } from './data-tw.js';
import { loadUS } from './data-us.js';
import { buildAnnual, buildQuarterly, summarize } from './metrics.js';
import { estimateQuarters, estimateAnnual, valueLine } from './estimate.js';
import { score } from './scoring.js';
import { chartSVG, annualHTML, quarterlyHTML, scoreHTML } from './render.js';
import { attachSuggest } from './suggest.js';

const $ = (s) => document.querySelector(s);
const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { return null; } };

let current = null;

async function run(input) {
  input = input.trim();
  if (!input) return;
  const isTW = /^\d{4,6}[A-Z]?$/i.test(input);
  $('#status').textContent = `讀取 ${input} 的資料中…（約 5–15 秒）`;
  $('#status').className = 'status';
  $('#out').innerHTML = '';
  try {
    const stock = isTW ? await loadTW(input.toUpperCase(), store('finmindToken')) : await loadUS(input);
    const A = buildAnnual(stock);
    const Q = buildQuarterly(stock);
    if (Q.length < 4) throw new Error('財報季數太少，無法產生報告。');
    const S = summarize(stock, A, Q);
    const QE = estimateQuarters(stock, Q, S);
    const est = estimateAnnual(stock, A, Q, QE, S);
    const sc = score(S);
    const chart = chartSVG(stock, valueLine(Q, QE, est.peMid || S.peHist), A);
    current = { stock, A, Q, QE, S, est, sc, chart };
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
  const { stock, A, Q, QE, S, est, sc, chart } = current;
  $('#out').innerHTML = tab === 'quarterly' ? quarterlyHTML(stock, Q, QE, A, S, sc, est, chart)
    : tab === 'score' ? scoreHTML(stock, S, sc)
    : annualHTML(stock, A, S, sc, est, chart);
}

const sg = attachSuggest($('#ticker'), (id) => run(id));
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
