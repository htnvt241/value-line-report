import { initTheme } from './theme.js?v=202612280356';
import { loadTW, probeTW, refreshTWPrice } from './data-tw.js?v=202612280356';
import { issuedShares, splitMismatch } from './twsplit.js?v=202612280356';
import { loadUS, probeUS, refreshUSPrice } from './data-us.js?v=202612280356';
import { buildYrz, historySteps } from './yrz.js?v=202612280356';
import { yrzCardHTML, yrzNotesHTML, yrzChart, attachYrzHover, restoreHTML } from './yrz-view.js?v=202612280356';
import { loadProfile, profileHTML } from './profile.js?v=202612280356';
import { idb, LIST, getList, addToList, removeFromList, CACHE_VER, cacheKey } from './store.js?v=202612280356';
import { buildAnnual, buildQuarterly, summarize } from './metrics.js?v=202612280356';
import { estimateQuarters, estimateAnnual } from './estimate.js?v=202612280356';
import { score } from './scoring.js?v=202612280356';
import { annualHTML, quarterlyHTML, scoreHTML, checkHTML, checkFlagHTML } from './render.js?v=202612280356';
import { runChecks, CHECKS } from './checks.js?v=202612280356';
import { hindcastQuarters, hindcastAnnual, errSummary, estHint } from './backtest-est.js?v=202612280356';
import { annualSeries, quarterlySeries, chartFrame, chartPlot, sideHTML, scoreBoxHTML } from './chart.js?v=202612280356';
import { renderThermo } from './thermo-view.js?v=202612280356';
import { renderAlerts } from './alerts-view.js?v=202612280356';
import { attachTwUnusual } from './twxbrl.js?v=202612280356';
import { attachSuggest } from './suggest.js?v=202612280356';
import { loadGovernance, governanceHTML } from './governance.js?v=202612280356';

const $ = (s) => document.querySelector(s);
const INTRO = document.querySelector('#out').innerHTML;

// ===== 網站更新後自動換新版 =====
// 瀏覽器會把網頁本身暫存約 10 分鐘，期間可能還在跑舊版。開啟時向 GitHub 要一份最新的網頁（同時更新暫存），
// 版本號跟自己不同就重新整理一次（用 sessionStorage 防止重複重整）。
(async () => {
  try {
    const mine = new URL(import.meta.url).searchParams.get('v');
    if (!mine) return;
    const txt = await (await fetch(location.href, { cache: 'reload' })).text();
    const m = txt.match(/js\/main\.js\?v=(\d+)/);
    if (m && m[1] !== mine && sessionStorage.getItem('reloadedFor') !== m[1]) {
      sessionStorage.setItem('reloadedFor', m[1]);
      location.reload();
    }
  } catch {}
})();
const store = (k, v) => { try { if (v === undefined) return localStorage.getItem(k); localStorage.setItem(k, v); } catch { return null; } };

let current = null;

// ===== 查詢快取（存在瀏覽器的 IndexedDB） =====
// 4 小時內再查同一支：直接用瀏覽器裡存的資料。
// 超過 4 小時（最多 30 天）：先用小查詢問資料來源「最後一季之後有沒有新財報／新股利」；
//   沒有 → 沿用快取的財報、只補抓股價；有 → 整包重抓。超過 30 天一律重抓。
const CACHE_HOURS = 4, CACHE_MAX_DAYS = 30;
// 快取版本號 CACHE_VER 在 store.js
const readCache = (mk, id) => idb.get('stocks', cacheKey(mk, id));
const saveCache = (mk, id, o) => idb.put('stocks', cacheKey(mk, id), o);
const dropCache = (mk, id) => idb.del('stocks', cacheKey(mk, id));
// 舊版本號的快取：清掉，騰出空間
idb.keys('stocks').then((ks) => (ks || []).filter((k) => !Object.entries(CACHE_VER).some(([mk, v]) => String(k).startsWith(`${v}:${mk}:`))).forEach((k) => idb.del('stocks', k)));
// 舊版存在 localStorage 的快取：清掉，騰出空間
try { Object.keys(localStorage).filter((k) => k.startsWith('rpt')).forEach((k) => localStorage.removeItem(k)); } catch {}

const loaderFor = (mk, id) => () => (mk === 'TW' ? loadTW(id, store('finmindToken')) : loadUS(id));
async function cachedLoad(mk, id, loader, force) {
  const o = await readCache(mk, id);
  const now = Date.now();
  // 台股分割（面額變更）後，舊暫存的股數不對 → 只有這幾檔要整包重抓
  if (mk === 'TW' && o && o.d && splitMismatch((o.d.quarters.slice(-1)[0] || {}).shares, await issuedShares(id))) force = true;
  if (!force && o && o.d) {
    const age = now - o.t;
    if (now - (o.c || o.t) < CACHE_HOURS * 3600000) {
      if (mk === 'TW' && o.d.twUnusualKey === undefined) { await attachTwUnusual(o.d); await saveCache(mk, id, o); }
      return { d: o.d, meta: { fetched: o.t, checked: o.c || o.t, how: 'cache' } };
    }
    if (age < CACHE_MAX_DAYS * 86400000) {
      try {
        const token = store('finmindToken');
        const fresh = mk === 'TW' ? await probeTW(o.d, token) : await probeUS(o.d);
        if (fresh) {
          if (mk === 'TW') await refreshTWPrice(o.d, token); else await refreshUSPrice(o.d);
          if (mk === 'TW') await attachTwUnusual(o.d);
          await saveCache(mk, id, { t: o.t, c: now, d: o.d });
          return { d: o.d, meta: { fetched: o.t, checked: now, how: 'probe' } };
        }
      } catch (e) { console.warn('快取檢查失敗，改成整包重抓', e); }
    }
  }
  const d = await loader();
  if (mk === 'TW') await attachTwUnusual(d);
  await saveCache(mk, id, { t: now, c: now, d });
  return { d, meta: { fetched: now, checked: now, how: 'full' } };
}
const tstr = (t) => new Date(t).toLocaleString('zh-TW', { hour12: false, year: 'numeric', month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });

async function run(input, force) {
  input = input.trim();
  if (!input) return;
  const isTW = /^\d{4,6}[A-Z]?$/i.test(input);
  $('#status').textContent = `讀取 ${input} 的資料中…（約 5–15 秒）`;
  $('#status').className = 'status';
  if (view === 'vl') $('#out').innerHTML = '';
  // 財報圖表：共用資料先畫，不等 FinMind；股價（第 4 張圖）查到後再補
  const ask = { id: input.toUpperCase(), tw: isTW, err: null };
  asked = ask;
  if (view === 'fin') showFin();
  try {
    const mk = isTW ? 'TW' : 'US';
    const { d: stock, meta } = await cachedLoad(mk, input.toUpperCase(),
      () => (isTW ? loadTW(input.toUpperCase(), store('finmindToken')) : loadUS(input)), force);
    // 加到盈再表清單最上面（超過 50 檔時刪掉最早的，連同快取）
    const key = `${mk}:${stock.ticker}`;
    mem.set(key, { stock, meta });
    const dropped = await addToList({ key, mk, id: stock.ticker, name: stock.name });
    for (const x of dropped) { mem.delete(x.key); dropCache(x.mk, x.id); }
    yPage = 1;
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
    // 三表勾稽檢查：出錯不影響報告本身
    let chk = null;
    try { chk = runChecks(stock, S.financial); } catch (e) { console.warn('勾稽檢查失敗', e); }
    // 規則推估回頭驗證：報告頁的準確度提醒要用，所以查詢時就算（只是重跑幾次公式，很快）
    let hind = { q: [], a: [] };
    try { hind = { q: hindcastQuarters(stock, A, Q), a: hindcastAnnual(stock, A, Q) }; } catch (e) { console.warn('回頭驗證失敗', e); }
    const hint = { q: estHint('quarter', hind.q, stock.market), a: estHint('annual', hind.a, stock.market) };
    current = { stock, A, Q, QE, S, est, sc, chartA, chartQ, side, seriesA, seriesQ, gov: null, meta, yrz: undefined, chk, hind, hint };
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
    ask.err = e.message;
    if (view === 'fin' && asked === ask) showFin();
  }
}

// ===== 頁面：Value Line 報告（vl）／盈再表（yrz）／財報圖表（fin） =====
let asked = null; // 最近一次查詢 { id, tw, err }，財報圖表用
const VIEWS = ['vl', 'yrz', 'fin'];
let view = [new URL(location).searchParams.get('view'), store('view')].find((v) => VIEWS.includes(v)) || 'vl';
function setView(v) {
  view = v;
  store('view', v);
  document.querySelectorAll('.views button').forEach((b) => b.classList.toggle('on', b.dataset.view === v));
  document.querySelector('.subnav').hidden = v !== 'vl';
  document.body.classList.toggle('view-yrz', v !== 'vl');
  document.body.classList.toggle('view-fin', v === 'fin');
  const u = new URL(location);
  if (v !== 'vl') u.searchParams.set('view', v); else u.searchParams.delete('view');
  history.replaceState(null, '', u);
}

function show(tab) {
  if (tab) store('tab', tab);
  tab = store('tab') || 'annual';
  document.querySelectorAll('.subnav button').forEach((b) => b.classList.toggle('on', b.dataset.tab === tab));
  if (view === 'yrz') { renderList(); return; }
  if (view === 'fin') { showFin(); return; }
  if (!current) { $('#out').innerHTML = INTRO; document.title = '價值線報告・盈再表'; return; }
  const { stock, A, Q, QE, S, est, sc, chartA, chartQ, side } = current;
  document.title = `${stock.name} ${stock.ticker}｜價值線報告`;
  if (tab === 'check') { $('#out').innerHTML = checkPage(); bindGoto(); return; }
  $('#out').innerHTML = tab === 'quarterly' ? quarterlyHTML(stock, Q, QE, A, S, sc, est, chartQ, side, current.hint.q)
    : tab === 'score' ? scoreHTML(stock, S, sc)
    : annualHTML(stock, A, S, sc, est, chartA, side, current.hint.a);
  fillGov();
  const cs = document.querySelector('.chk-slot');
  if (cs) cs.innerHTML = checkFlagHTML(current.chk);
  bindGoto();
  drawChart();
}
// 財報圖表：第一次點開才載入 fin-view.js。先後查兩檔時，只把同一檔的股價資料交給圖表
async function showFin() {
  const a = asked;
  document.title = a ? `${a.id}｜財報圖表` : '財報圖表';
  if (!a) { $('#out').innerHTML = '<div class="intro"><p>輸入台股代號，看月營收動能、本業與業外 EPS、毛利率與營益率、本益比區間、營運天數、現金流 6 張圖。僅支援台股（上市、上櫃）。</p></div>'; return; }
  if (!a.tw) { $('#out').innerHTML = `<div class="intro"><p><b>${escH(a.id)}</b>：財報圖表僅支援台股。美股請看「Value Line 報告」或「盈再表」。</p></div>`; return; }
  try {
    const m = await import('./fin-view.js?v=202612280356');
    if (view !== 'fin' || asked !== a) return;
    const s = current && current.stock.market === 'TW' && current.stock.ticker === a.id ? current.stock : null;
    m.renderFin($('#out'), a.id, s, a.err);
  } catch (e) {
    console.error(e);
    if (view === 'fin') $('#out').innerHTML = '<div class="intro"><p>財報圖表載入失敗，請重新整理網頁。</p></div>';
  }
}
// 資料檢查分頁：回頭驗證要重跑很多次推估，第一次點開才算
function checkPage() {
  const { QE, S, sc, chk, stock } = current;
  if (!chk) return '<div class="report"><p>資料檢查暫時無法執行。</p></div>';
  return checkHTML(stock, S, sc, chk, current.hind.q, current.hind.a, QE, CHECKS, errSummary);
}
function bindGoto() {
  document.querySelectorAll('[data-goto]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); show(a.dataset.goto); window.scrollTo(0, 0); }));
}

// ===== 盈再表：查詢紀錄清單（新查的在最上面，每頁 10 檔、最多 5 頁） =====
const mem = new Map(); // key（例如 TW:2330）→ { stock, meta, yrz, steps }
let yPage = 1, queueGen = 0;
const escH = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const card = (key) => document.querySelector(`.ycard[data-key="${CSS.escape(key)}"]`);
function setCardStatus(key, text) {
  const c = card(key);
  if (!c) return;
  let f = c.querySelector('.fresh');
  if (!f) { f = document.createElement('div'); f.className = 'fresh'; c.appendChild(f); }
  f.textContent = text;
}
function metaText(e) {
  const lastQ = e.stock.quarters[e.stock.quarters.length - 1];
  const how = { cache: '使用瀏覽器暫存', probe: '已向資料來源確認沒有新財報，只更新股價', full: '剛從資料來源完整抓取' }[e.meta.how];
  const warn = (e.stock.warn || []).length ? `｜⚠ ${e.stock.warn.join('；')}` : '';
  return `財報截至 ${lastQ ? lastQ.key : '—'}｜上次檢查 ${tstr(e.meta.checked)}｜${how}${warn}`;
}
async function fromCache(it) {
  const o = await readCache(it.mk, it.id);
  if (!o || !o.d) return null;
  const e = { stock: o.d, meta: { fetched: o.t, checked: o.c || o.t, how: 'cache' } };
  mem.set(it.key, e);
  return e;
}
const pagerHTML = (pages) => (pages <= 1 ? '' : `<div class="ypager no-print">${Array.from({ length: pages }, (_, i) =>
  `<button type="button" data-page="${i + 1}" class="${i + 1 === yPage ? 'on' : ''}">${i + 1}</button>`).join('')}</div>`);

// 清單排序與篩選（存在瀏覽器）：recent＝查詢先後、ret＝預期報酬高到低、cheap＝離淑價最近（股價 ÷ 淑價 由小到大）
const SORTS = { recent: '查詢先後', ret: '預期報酬 高→低', cheap: '離淑價最近' };
const FILTERS = { all: '全部', cheap: '只看低於淑價', pricey: '只看高於貴價', mid: '只看淑價～貴價之間' };
const yrzOf = (e) => { if (e && e.yrz === undefined) e.yrz = buildYrz(e.stock); return e && e.yrz && !e.yrz.val.na ? e.yrz : null; };
const zoneOf = (e) => {
  const y = yrzOf(e);
  if (!y || !isFinite(e.stock.price)) return null;
  return e.stock.price < y.val.cheap ? 'cheap' : e.stock.price > y.val.pricey ? 'pricey' : 'mid';
};
async function arrangeList(list) {
  const sort = store('ySort') || 'recent', filter = store('yFilter') || 'all';
  if (sort === 'recent' && filter === 'all') return { items: list, zones: null };
  const info = [];
  for (const it of list) info.push({ it, e: mem.get(it.key) || await fromCache(it) });
  let arr = info;
  if (filter !== 'all') arr = arr.filter((x) => zoneOf(x.e) === filter);
  const key = (x) => {
    const y = yrzOf(x.e);
    if (!y) return Infinity;
    if (sort === 'ret') return isFinite(y.val.ret) ? -y.val.ret : Infinity;
    if (sort === 'cheap') return x.e.stock.price / y.val.cheap;
    return 0;
  };
  if (sort !== 'recent') arr = [...arr].sort((a, b) => key(a) - key(b));
  return { items: arr.map((x) => x.it), zones: info };
}
const selHTML = (id, opts, cur) => `<select id="${id}">${Object.entries(opts).map(([k, v]) => `<option value="${k}"${k === cur ? ' selected' : ''}>${v}</option>`).join('')}</select>`;

// 盈再表頁的兩個分頁：查詢紀錄（list）／台股到價清單（alerts），記在網址 ?p=alerts
let yPanel = ['alerts', 'thermo'].includes(new URL(location).searchParams.get('p')) ? new URL(location).searchParams.get('p') : 'list';
const panelBar = () => `<nav class="ypanel no-print"><button type="button" data-ypanel="list" class="${yPanel === 'list' ? 'on' : ''}">查詢紀錄</button><button type="button" data-ypanel="alerts" class="${yPanel === 'alerts' ? 'on' : ''}">台股到價清單</button><button type="button" data-ypanel="thermo" class="${yPanel === 'thermo' ? 'on' : ''}">大盤溫度計</button></nav>`;
function bindPanelBar() {
  $('#out').querySelectorAll('[data-ypanel]').forEach((b) => b.addEventListener('click', () => {
    yPanel = b.dataset.ypanel;
    const u = new URL(location); if (yPanel !== 'list') u.searchParams.set('p', yPanel); else u.searchParams.delete('p'); history.replaceState(null, '', u);
    renderList(1);
  }));
}

async function renderList(page) {
  if (page) yPage = page;
  const gen = ++queueGen;
  if (yPanel === 'thermo') {
    document.title = '大盤溫度計｜盈再表';
    $('#out').innerHTML = panelBar() + '<div class="thermo-note muted"></div><div class="thermo-slot"></div>';
    bindPanelBar();
    renderThermo($('#out .thermo-slot'), (id) => { yPanel = 'list'; const u = new URL(location); u.searchParams.delete('p'); history.replaceState(null, '', u); $('#ticker').value = id; run(id); });
    return;
  }
  if (yPanel === 'alerts') {
    document.title = '台股到價清單｜盈再表';
    $('#out').innerHTML = panelBar() + '<div class="alerts-slot"></div>';
    bindPanelBar();
    renderAlerts($('#out .alerts-slot'), (id) => { yPanel = 'list'; const u = new URL(location); u.searchParams.delete('p'); history.replaceState(null, '', u); $('#ticker').value = id; run(id); });
    return;
  }
  const all = await getList();
  if (gen !== queueGen || view !== 'yrz') return;
  const { items: list, zones } = await arrangeList(all);
  if (gen !== queueGen || view !== 'yrz') return;
  const pages = Math.max(1, Math.ceil(list.length / LIST.perPage));
  yPage = Math.min(Math.max(1, yPage), pages);
  const items = list.slice((yPage - 1) * LIST.perPage, yPage * LIST.perPage);
  document.title = items.length ? `${items[0].name} ${items[0].id}｜盈再表` : '盈再表';
  if (!all.length) {
    $('#out').innerHTML = panelBar() + `<div class="intro"><p>還沒有查詢紀錄。在上方輸入股票代號後，會依查詢先後往下排列（新查的在最上面），每頁 ${LIST.perPage} 檔、最多 ${LIST.pages} 頁；超過時自動刪除最早查的那一檔。</p></div>`;
    bindPanelBar();
    return;
  }
  const cnt = zones ? { cheap: 0, pricey: 0 } : null;
  if (zones) zones.forEach((x) => { const z = zoneOf(x.e); if (z in cnt) cnt[z]++; });
  const shownNote = list.length !== all.length ? `｜符合條件 ${list.length} 檔` : '';
  $('#out').innerHTML = panelBar() + `<div class="ylist-head no-print">查詢紀錄 ${all.length} 檔${shownNote}｜每頁 ${LIST.perPage} 檔、最多 ${LIST.pages} 頁（共 ${LIST.perPage * LIST.pages} 檔），超過時自動刪除最早查的
    <span class="ysort">排序 ${selHTML('ySort', SORTS, store('ySort') || 'recent')} 篩選 ${selHTML('yFilter', FILTERS, store('yFilter') || 'all')}${cnt ? `<span class="muted">（低於淑價 ${cnt.cheap} 檔、高於貴價 ${cnt.pricey} 檔；排序依暫存資料）</span>` : ''}</span>${pagerHTML(pages)}</div>
    ${list.length ? '' : '<div class="intro"><p>沒有符合篩選條件的股票。</p></div>'}
    <div class="ylist">${items.map((it) => `<section class="report ycard" data-key="${escH(it.key)}"><div class="ycard-head"><h2><span class="tk">${escH(it.id)}</span> ${escH(it.name)}</h2><span class="sub">讀取中…</span></div></section>`).join('')}</div>
    ${pagerHTML(pages)}${yrzNotesHTML()}`;
  bindPanelBar();
  $('#out').querySelectorAll('[data-page]').forEach((b) => b.addEventListener('click', () => { renderList(+b.dataset.page); window.scrollTo(0, 0); }));
  ['ySort', 'yFilter'].forEach((id) => { const el = $('#' + id); if (el) el.addEventListener('change', () => { store(id, el.value); renderList(1); }); });
  // 1) 先用暫存資料全部畫出來
  const missing = [];
  for (const it of items) {
    const e = mem.get(it.key) || await fromCache(it);
    if (gen !== queueGen) return;
    if (e) fillCard(it.key, e); else { missing.push(it.key); setCardStatus(it.key, '排隊等待抓取…'); }
  }
  // 2) 背景一檔一檔檢查有沒有新財報（4 小時內檢查過的跳過），避免同時大量查詢
  for (const it of items) {
    if (gen !== queueGen) return;
    const e = mem.get(it.key);
    if (e && Date.now() - e.meta.checked < CACHE_HOURS * 3600000) continue;
    setCardStatus(it.key, e ? `${metaText(e)}｜檢查有沒有新財報中…` : '抓取資料中…');
    try {
      const r = await cachedLoad(it.mk, it.id, loaderFor(it.mk, it.id));
      const ne = { stock: r.d, meta: r.meta };
      mem.set(it.key, ne);
      if (gen === queueGen) fillCard(it.key, ne);
    } catch (err) {
      console.error(err);
      if (gen === queueGen) setCardStatus(it.key, `檢查失敗：${err.message}${e ? '（顯示的是先前暫存的資料）' : ''}`);
    }
  }
}

function fillCard(key, e) {
  const c = card(key);
  if (!c) return;
  if (e.yrz === undefined) e.yrz = buildYrz(e.stock);
  if (e.steps === undefined) {
    const daily = e.stock.daily || [];
    e.steps = daily.length ? historySteps(e.stock, addDaysISO(daily[daily.length - 1][0], -Math.round(365.25 * 5))) : [];
  }
  c.innerHTML = yrzCardHTML(e.stock, e.yrz, { text: metaText(e) }, key);
  drawCardChart(c, e);
  c.querySelectorAll('[data-ytab]').forEach((b) => b.addEventListener('click', () => {
    c.querySelectorAll('[data-ytab]').forEach((x) => x.classList.toggle('on', x === b));
    c.querySelectorAll('[data-ybody]').forEach((x) => { x.hidden = x.dataset.ybody !== b.dataset.ytab; });
    // Profile：第一次點開才去抓（存在瀏覽器 30 天）
    if (b.dataset.ytab === 'profile' && !e.profileLoading) {
      const body = c.querySelector('[data-ybody="profile"]');
      if (e.profile) { body.innerHTML = profileHTML(e.stock, e.profile); return; }
      e.profileLoading = true;
      loadProfile(e.stock).then((pf) => {
        e.profileLoading = false;
        // 暫時失敗的不留在記憶體，下次點開再試
        if (!pf.yErr && !pf.basicErr && !pf.trErr) e.profile = pf;
        const cur = card(key);
        if (cur) { const bd = cur.querySelector('[data-ybody="profile"]'); if (bd) bd.innerHTML = profileHTML(e.stock, pf); }
      }).catch(() => { e.profileLoading = false; body.innerHTML = '<div class="muted pad">公司簡介暫時取不到，稍後再點一次。</div>'; });
    }
  }));
  const bindDate = () => {
    const inp = c.querySelector('.buy-date');
    if (inp) inp.addEventListener('change', () => { c.querySelector('[data-ybody="restore"]').innerHTML = restoreHTML(e.stock, inp.value); bindDate(); });
  };
  bindDate();
  c.querySelectorAll('[data-act]').forEach((b) => b.addEventListener('click', () => cardAction(b.dataset.act, key)));
}

async function cardAction(act, key) {
  const [mk, id] = key.split(':');
  if (act === 'del') {
    await removeFromList(key);
    mem.delete(key);
    await dropCache(mk, id);
    renderList();
  } else if (act === 'reload') {
    setCardStatus(key, '重新抓取中…');
    try {
      const r = await cachedLoad(mk, id, loaderFor(mk, id), true);
      const ne = { stock: r.d, meta: r.meta };
      mem.set(key, ne);
      fillCard(key, ne);
    } catch (err) { setCardStatus(key, '重新抓取失敗：' + err.message); }
  } else if (act === 'vl') {
    setView('vl');
    $('#ticker').value = id;
    run(id);
    window.scrollTo(0, 0);
  }
}
const addDaysISO = (s, n) => new Date(new Date(s + 'T00:00:00Z').getTime() + n * 86400000).toISOString().slice(0, 10);

function drawCardChart(c, e) {
  const slot = c.querySelector('.yrz-chart-slot');
  if (!slot) return;
  slot.innerHTML = '';
  const W = Math.max(300, Math.floor(slot.clientWidth));
  // 高度：和右側「還原股價／Profile」框底部對齊（左右並排時）；上下排（窄螢幕）時用寬度的 0.44 倍
  const box = c.querySelector('.yrz-chart-box'), side = c.querySelector('.yrz-side');
  const legendH = box.querySelector('.chart-legend').offsetHeight;
  const beside = side && side.getBoundingClientRect().top < box.getBoundingClientRect().top + 20;
  const H = beside ? Math.max(260, side.offsetHeight - legendH - 2) : Math.max(260, Math.min(420, Math.round(W * 0.44)));
  const ch = yrzChart(e.stock, e.steps || [], W, H);
  slot.innerHTML = ch.svg;
  attachYrzHover(slot, ch);
}
function drawYrz() {
  document.querySelectorAll('.ycard').forEach((c) => { const e = mem.get(c.dataset.key); if (e && e.yrz !== undefined) drawCardChart(c, e); });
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
initTheme($('#theme'));
$('#print').addEventListener('click', () => window.print());
$('#settings').addEventListener('click', () => {
  const t = prompt('FinMind token（選填，查台股次數不夠時才需要；留空＝不用）', store('finmindToken') || '');
  if (t !== null) store('finmindToken', t.trim());
});
document.querySelectorAll('[data-eg]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); $('#ticker').value = a.dataset.eg; run(a.dataset.eg); }));

const t0 = new URL(location).searchParams.get('t');
if (t0) { $('#ticker').value = t0; run(t0); }
else if (view === 'yrz') renderList(1);
