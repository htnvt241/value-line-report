// 盈再表比對清單：依 golden.js 的原站數字，逐檔跑本站計算並列出差距
import { GOLDEN } from './golden.js?v=202612091312';
import { loadTW } from './data-tw.js?v=202612091312';
import { loadUS } from './data-us.js?v=202612091312';
import { buildYrz } from './yrz.js?v=202612091312';
import { attachTwUnusual } from './twxbrl.js?v=202612091312';
import { idb, cacheKey } from './store.js?v=202612091312';
import { issuedShares, splitMismatch } from './twsplit.js?v=202612091312';

const $ = (s) => document.querySelector(s);
const LAST = 'yrzCompareLast';
const CACHE_OK_DAYS = 3; // 暫存資料 3 天內直接用，避免每次比對都耗 FinMind 額度
const methodOf = (c, p) => (c > 0 && Math.abs(p / c / Math.pow(1.15, 8) - 1) < 0.02 ? 'PER' : 'IRR');
const pct = (a, b) => (a / b - 1) * 100;
const cls = (d) => (Math.abs(d) <= 3 ? 'ok' : Math.abs(d) <= 10 ? 'mid' : 'bad');
const f1 = (v) => (v == null || !isFinite(v) ? '—' : Math.abs(v) >= 1000 ? Math.round(v).toLocaleString() : v.toFixed(1));
const sg = (d) => `<span class="${cls(d)}">${d > 0 ? '+' : ''}${d.toFixed(1)}%</span>`;
const name = { PER: '本益比', IRR: 'IRR' };

async function load(t, fresh) {
  const mk = /^\d/.test(t) ? 'TW' : 'US';
  if (!fresh) {
    const o = await idb.get('stocks', cacheKey(mk, t));
    const bad = mk === 'TW' && o && o.d && splitMismatch((o.d.quarters.slice(-1)[0] || {}).shares, await issuedShares(t));
    if (o && o.d && !bad && Date.now() - o.t < CACHE_OK_DAYS * 86400000) { if (mk === 'TW') await attachTwUnusual(o.d); return { d: o.d, how: '暫存' }; }
  }
  const d = mk === 'TW' ? await loadTW(t, localStorage.getItem('finmindToken')) : await loadUS(t);
  if (mk === 'TW') await attachTwUnusual(d);
  return { d, how: '重抓' };
}

let current = null;
async function run(fresh) {
  $('#run').disabled = $('#fresh').disabled = true;
  let last = null;
  try { last = JSON.parse(localStorage.getItem(LAST) || 'null'); } catch {}
  const rows = [];
  for (let i = 0; i < GOLDEN.length; i++) {
    const g = GOLDEN[i];
    $('#st').textContent = `計算中 ${i + 1}／${GOLDEN.length}：${g.t}`;
    const r = { t: g.t, g };
    try {
      const { d, how } = await load(g.t, fresh);
      r.how = how;
      const y = buildYrz(d);
      const v = y && y.val;
      if (g.na) { r.naOK = !v || v.na; r.exp = y && y.expected.profit != null ? y.expected.profit / 1e6 : null; }
      else if (!v || v.na) r.err = v ? v.reason : '無法計算';
      else {
        r.cheap = v.cheap; r.pricey = v.pricey; r.method = v.method; r.exp = y.expected.profit / 1e6;
        r.dc = pct(v.cheap, g.cheap); r.dp = pct(v.pricey, g.pricey);
        r.e = Math.abs(r.dc) + Math.abs(r.dp);
      }
    } catch (e) { r.err = e.message; }
    rows.push(r);
  }
  current = rows;
  render(rows, last);
  $('#st').textContent = `完成（${new Date().toLocaleString('zh-TW', { hour12: false })}）`;
  $('#run').disabled = $('#fresh').disabled = false;
  $('#save').disabled = false;
  if (!last) save(); // 第一次比對：自動存成「上一次」
}

function render(rows, last) {
  const prev = last ? Object.fromEntries(last.rows.map((r) => [r.t, r])) : {};
  let same = 0, n = 0, eSum = 0, better = 0, worse = 0;
  const body = rows.map((r) => {
    const g = r.g, om = g.na ? null : methodOf(g.cheap, g.pricey);
    if (r.err) return `<tr><td class="l">${r.t}</td><td colspan="10" class="l bad">錯誤：${r.err}</td></tr>`;
    if (g.na) { n++; if (r.naOK) same++; return `<tr><td class="l"><b>${r.t}</b></td><td colspan="6" class="l">原站 NA，本站 ${r.naOK ? '<span class="ok">也是 NA</span>' : '<span class="bad">有算出淑貴價</span>'}</td><td></td><td>${r.exp == null ? '—' : `${f1(r.exp)} / ${f1(g.exp)}`}</td><td></td><td class="l muted">${g.note || ''}</td></tr>`; }
    n++; eSum += r.e; if (r.method === om) same++;
    const p = prev[r.t];
    let cmp = '';
    if (p && p.e != null) {
      const dlt = r.e - p.e;
      if (dlt < -0.5) { cmp = `<span class="better">變好 ${(-dlt).toFixed(1)}</span>`; better++; }
      else if (dlt > 0.5) { cmp = `<span class="worse">變差 ${dlt.toFixed(1)}</span>`; worse++; }
      else cmp = '<span class="muted">—</span>';
    }
    const ed = g.exp ? pct(r.exp, g.exp) : null;
    return `<tr>
      <td class="l"><b>${r.t}</b></td>
      <td>${f1(r.cheap)}</td><td>${f1(g.cheap)}</td><td>${sg(r.dc)}</td>
      <td>${f1(r.pricey)}</td><td>${f1(g.pricey)}</td><td>${sg(r.dp)}</td>
      <td class="${r.method === om ? 'ok' : 'bad'}">${name[r.method]}${r.method === om ? '' : `（原站 ${name[om]}）`}</td>
      <td>${ed == null ? '—' : `${f1(r.exp)} / ${f1(g.exp)} ${sg(ed)}`}</td>
      <td>${cmp}</td>
      <td class="l muted">${[r.how, g.asOf ? `原站財報 ${g.asOf}` : '', g.note || ''].filter(Boolean).join('；')}</td></tr>`;
  }).join('');
  $('#out').innerHTML = `<table><thead><tr><th class="l">代號</th><th>本站淑價</th><th>原站淑價</th><th>淑價差</th><th>本站貴價</th><th>原站貴價</th><th>貴價差</th><th>方法</th><th>預期常利 本站／原站</th><th>與上次比</th><th class="l">備註</th></tr></thead><tbody>${body}</tbody></table>`;
  $('#sum').innerHTML = `方法和原站相同 <b>${same}／${n}</b> 檔；平均誤差 <b>${n ? (eSum / n).toFixed(1) : '—'}</b>（淑價差＋貴價差，百分點）`
    + (last ? `；和上一次（${new Date(last.at).toLocaleString('zh-TW', { hour12: false })}）比：<span class="better">變好 ${better}</span>、<span class="worse">變差 ${worse}</span>，上次平均誤差 ${last.avg.toFixed(1)}` : '');
}

function save() {
  if (!current) return;
  const ok = current.filter((r) => r.e != null);
  const avg = ok.reduce((a, r) => a + r.e, 0) / (ok.length || 1);
  localStorage.setItem(LAST, JSON.stringify({ at: Date.now(), avg, rows: current.map((r) => ({ t: r.t, e: r.e, cheap: r.cheap, pricey: r.pricey, method: r.method })) }));
  $('#save').disabled = true;
  $('#st').textContent += '｜已存成「上一次」';
}

$('#run').addEventListener('click', () => run(false));
$('#fresh').addEventListener('click', () => run(true));
$('#save').addEventListener('click', save);
