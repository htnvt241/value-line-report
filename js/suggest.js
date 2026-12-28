// 輸入框自動完成：台股（代號 / 中文名稱）、美股（代號 / 英文公司名）
import { CONFIG } from './config.js?v=202612280226';

const EXCLUDE = /ETF|ETN|Index|指數|受益證券|存託憑證|大盤|所有證券/;
const MAX = 15;
let twList = null, usList = null, twLoading = null, usLoading = null;

function cacheGet(k, maxAgeMs) {
  try { const o = JSON.parse(localStorage.getItem(k)); if (o && Date.now() - o.t < maxAgeMs) return o.d; } catch {}
  return null;
}
function cacheSet(k, d) { try { localStorage.setItem(k, JSON.stringify({ t: Date.now(), d })); } catch {} }

function loadTW() {
  if (twList) return Promise.resolve(twList);
  if (twLoading) return twLoading;
  const c = cacheGet('twList3', 86400000);
  if (c) return Promise.resolve((twList = c));
  twLoading = fetch(`${CONFIG.FINMIND_URL}?dataset=TaiwanStockInfo`).then((r) => r.json()).then((j) => {
    const m = new Map();
    // 已下市的股票資料日期會停在過去：只保留最近 30 天內還有更新的
    const rows = (j.data || []).filter((r) => /^\d{4}-\d{2}-\d{2}$/.test(r.date)); // 有些資料日期是 "None"
    const maxDate = rows.reduce((a, r) => (r.date > a ? r.date : a), '');
    const cutoff = new Date(new Date(maxDate).getTime() - 30 * 86400000).toISOString().slice(0, 10);
    const latest = new Map();
    for (const r of rows) if (!latest.has(r.stock_id) || r.date > latest.get(r.stock_id)) latest.set(r.stock_id, r.date);
    for (const r of rows) {
      if (latest.get(r.stock_id) < cutoff) continue;
      if (!/^\d{4}$/.test(r.stock_id) || EXCLUDE.test(r.industry_category)) continue;
      const prev = m.get(r.stock_id);
      if (!prev || prev.ind === '電子工業') m.set(r.stock_id, { id: r.stock_id, name: r.stock_name, ind: r.industry_category, ex: r.type === 'emerging' ? '興櫃' : r.type === 'tpex' ? '上櫃' : '上市' });
    }
    twList = [...m.values()].sort((a, b) => a.id.localeCompare(b.id));
    cacheSet('twList3', twList);
    return twList;
  }).catch(() => (twList = []));
  return twLoading;
}

function loadUS() {
  if (usList) return Promise.resolve(usList);
  if (usLoading) return usLoading;
  if (!CONFIG.WORKER_URL) return Promise.resolve((usList = []));
  const c = cacheGet('usList', 86400000 * 3);
  if (c) return Promise.resolve((usList = c));
  usLoading = fetch(CONFIG.WORKER_URL.replace(/\/$/, '') + '/sec/tickers').then((r) => r.json()).then((j) => {
    const seen = new Set();
    usList = [];
    for (const t of Object.values(j)) {
      if (seen.has(t.ticker)) continue;
      seen.add(t.ticker);
      usList.push({ id: t.ticker, name: t.title });
    }
    cacheSet('usList', usList);
    return usList;
  }).catch(() => (usList = []));
  return usLoading;
}

// 台股名稱與產業（財報圖表用）；查不到回傳 null
export const twInfo = (id) => loadTW().then((l) => l.find((s) => s.id === id) || null);

// 依輸入內容找候選：先「開頭符合」，再「包含」
async function search(q) {
  q = q.trim();
  if (!q) return [];
  const hasCJK = /[㐀-鿿]/.test(q);
  const res = [];
  const add = (arr) => { for (const x of arr) { if (res.length >= MAX) break; if (!res.includes(x)) res.push(x); } };
  if (/^\d/.test(q)) {
    const tw = await loadTW();
    add(tw.filter((s) => s.id.startsWith(q)).map((s) => ({ ...s, mk: 'TW' })));
  } else if (hasCJK) {
    const tw = await loadTW();
    const starts = tw.filter((s) => s.name.startsWith(q));
    const contains = tw.filter((s) => !s.name.startsWith(q) && s.name.includes(q));
    add([...starts, ...contains].map((s) => ({ ...s, mk: 'TW' })));
  } else {
    const us = await loadUS();
    const Q = q.toUpperCase();
    const tick = us.filter((s) => s.id === Q).concat(us.filter((s) => s.id !== Q && s.id.startsWith(Q)).slice(0, 5));
    const wordStart = new RegExp('(^|[\\s.,&-])' + Q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
    const byName = us.filter((s) => s.name.toUpperCase().startsWith(Q))
      .concat(us.filter((s) => !s.name.toUpperCase().startsWith(Q) && wordStart.test(s.name.toUpperCase())));
    add([...tick, ...byName].map((s) => ({ ...s, mk: 'US' })));
  }
  // 去除重複（同一代號）
  const seen = new Set();
  return res.filter((x) => (seen.has(x.mk + x.id) ? false : (seen.add(x.mk + x.id), true)));
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

export function attachSuggest(input, onPick) {
  const box = document.createElement('div');
  box.className = 'suggest';
  box.hidden = true;
  input.parentElement.style.position = 'relative';
  input.parentElement.appendChild(box);
  input.setAttribute('autocomplete', 'off');
  let items = [], active = -1, seq = 0, composing = false;

  const close = () => { seq++; box.hidden = true; active = -1; }; // seq++：還在路上的搜尋結果作廢，避免查詢後又彈出來
  const render = () => {
    if (!items.length) { close(); return; }
    box.innerHTML = items.map((s, i) => `<div class="sg-item${i === active ? ' on' : ''}" data-i="${i}">
      <span class="sg-id">${esc(s.id)}<small>.${s.mk}</small></span><span class="sg-name">${esc(s.name)}</span>
      <span class="sg-ind">${esc(s.mk === 'TW' ? [s.ex, s.ind].filter(Boolean).join('｜') : '')}</span></div>`).join('');
    box.hidden = false;
  };
  const update = async () => {
    const my = ++seq;
    const r = await search(input.value);
    if (my !== seq) return; // 只顯示最後一次輸入的結果
    items = r; active = -1; render();
  };
  const pick = (i) => { const s = items[i]; if (!s) return; input.value = s.id; close(); onPick(s.id); };

  input.addEventListener('compositionstart', () => { composing = true; });
  input.addEventListener('compositionend', () => { composing = false; update(); });
  input.addEventListener('input', () => { if (!composing) update(); });
  input.addEventListener('focus', () => { loadTW(); loadUS(); if (input.value && items.length) render(); });
  input.addEventListener('keydown', (e) => {
    if (box.hidden || composing) return;
    if (e.key === 'ArrowDown') { active = (active + 1) % items.length; render(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { active = (active - 1 + items.length) % items.length; render(); e.preventDefault(); }
    else if (e.key === 'Enter' && active >= 0) { pick(active); e.preventDefault(); e.stopPropagation(); }
    else if (e.key === 'Escape') close();
  });
  box.addEventListener('mousedown', (e) => { const el = e.target.closest('.sg-item'); if (el) { e.preventDefault(); pick(+el.dataset.i); } });
  input.addEventListener('blur', () => setTimeout(close, 150));
  return { close, first: () => items[0] || null };
}
