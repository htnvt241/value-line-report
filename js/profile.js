// 公司簡介（Profile 分頁）：做什麼、何時成立、總部在哪
// 來源：Yahoo Finance 英文 Description → 在瀏覽器用 Google 翻譯成繁體中文；
//       台股另加公開資訊觀測站「公司基本資料」（產業別、主要經營業務、成立日期、地址、董事長、總經理）。
// 抓到後存在瀏覽器 30 天；只在使用者點開 Profile 分頁時才抓，避免一次大量查詢。
import { CONFIG } from './config.js?v=202612082130';
import { idb } from './store.js?v=202612082130';

const TTL = 30 * 86400000;
const W = () => CONFIG.WORKER_URL.replace(/\/$/, '');
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// Google 翻譯（兩個免費網址輪流備援：一個被暫時封鎖就改用另一個，10 分鐘後再試原本的）
// 長文切段（每段約 1,000 字元以內），一段一段送、中間稍停，避免短時間大量查詢被封鎖
const ENDPOINTS = [
  { url: (q) => 'https://translate.googleapis.com/translate_a/single?client=gtx&sl=en&tl=zh-TW&dt=t&q=' + encodeURIComponent(q),
    parse: (j) => j[0].map((x) => x[0]).join('') },
  { url: (q) => 'https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=en&tl=zh-TW&q=' + encodeURIComponent(q),
    parse: (j) => (Array.isArray(j) ? (Array.isArray(j[0]) ? j[0][0] : j[0]) : '') },
];
const blockedUntil = [0, 0];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
async function translateChunk(q) {
  let lastErr;
  for (let i = 0; i < ENDPOINTS.length; i++) {
    if (Date.now() < blockedUntil[i]) continue;
    try {
      const r = await fetch(ENDPOINTS[i].url(q));
      if (!r.ok) throw new Error('HTTP ' + r.status);
      const t = ENDPOINTS[i].parse(await r.json());
      if (t) return t;
      throw new Error('empty');
    } catch (e) { lastErr = e; blockedUntil[i] = Date.now() + 10 * 60000; }
  }
  throw lastErr || new Error('翻譯服務暫時無法使用');
}
let chain = Promise.resolve();
function translate(en) {
  // 全站同一時間只翻一份簡介
  const job = chain.then(async () => {
    const parts = [];
    let cur = '';
    for (const s of en.split(/(?<=[.;])\s+/)) {
      if ((cur + ' ' + s).length > 1000 && cur) { parts.push(cur); cur = s; } else cur = cur ? cur + ' ' + s : s;
    }
    if (cur) parts.push(cur);
    const out = [];
    for (const p of parts) { out.push(await translateChunk(p)); await sleep(300); }
    return out.join('');
  });
  chain = job.catch(() => {});
  return job;
}

const rocToAD = (s) => {
  const m = /^(\d{2,3})\/(\d{1,2})\/(\d{1,2})$/.exec(String(s || '').trim());
  return m ? `${+m[1] + 1911} 年 ${+m[2]} 月 ${+m[3]} 日` : '';
};

export async function loadProfile(stock, force) {
  const key = `prof:${stock.market}:${stock.ticker}`;
  if (!force) {
    const c = await idb.get('stocks', key);
    if (c && Date.now() - c.t < TTL) return c.p;
  }
  const p = { market: stock.market };
  if (stock.market === 'TW') {
    try {
      const j = await (await fetch(`${W()}/mops/basic?id=${encodeURIComponent(stock.ticker)}`)).json();
      const r = j && j.result;
      if (r) {
        const v = (k) => (r[k] && !r[k].isHidden ? String(r[k].value || '').trim() : '');
        p.basic = {
          industry: v('industryCategory'), business: v('mainBusiness'), established: rocToAD(v('establishDate')),
          address: v('address'), chairman: v('chairman'), president: v('president'), web: v('internetAddress'),
        };
      }
    } catch (e) { p.basicErr = true; }
  }
  const sym = stock.market === 'TW' ? `${stock.ticker}.${stock.exchange === '上櫃' ? 'TWO' : 'TW'}` : stock.ticker;
  let retry = false;
  try {
    const y = await (await fetch(`${W()}/yahoo/profile/${encodeURIComponent(sym)}`)).json();
    retry = !!y.retry;
    if (y.desc) {
      p.en = y.desc;
      try { p.zh = await translate(y.desc); } catch (e) { p.trErr = true; }
      if (stock.market === 'US' && stock.industry) { try { p.industryZh = await translate(stock.industry); } catch {} }
    }
  } catch (e) { p.yErr = true; retry = true; }
  // 有抓到東西、而且不是暫時失敗才存起來
  if ((p.zh || p.basic || (p.en && !p.trErr)) && !retry && !p.trErr) await idb.put('stocks', key, { t: Date.now(), p });
  return p;
}

export function profileHTML(stock, p) {
  if (!p) return '<div class="muted pad">讀取公司簡介中…</div>';
  const b = p.basic;
  let h = '<div class="yprof">';
  if (b) {
    if (b.industry) h += `<div><b>產業別：</b>${esc(b.industry)}</div>`;
    if (b.business) h += `<div><b>主要經營業務：</b>${esc(b.business)}</div>`;
  } else if (stock.industry) h += `<div><b>產業：</b>${esc(p.industryZh || stock.industry)}</div>`;
  if (p.zh) h += `<p>${esc(p.zh)}</p>`;
  else if (p.en) h += `<p class="muted">（翻譯暫時無法使用，先顯示英文）</p><p>${esc(p.en)}</p>`;
  if (b && (b.established || b.address)) {
    const s = [b.established && `公司成立於 ${b.established}`, b.address && `總部位於${b.address}`].filter(Boolean).join('，');
    h += `<p>${esc(s)}。${b.chairman ? `董事長：${esc(b.chairman)}` : ''}${b.president ? `；總經理：${esc(b.president)}` : ''}</p>`;
  }
  if (b && b.web) h += `<div><a href="${esc(/^https?:/.test(b.web) ? b.web : 'http://' + b.web)}" target="_blank" rel="noopener">${esc(b.web)}</a></div>`;
  if (!p.zh && !p.en && !b) h += '<p class="muted">目前查不到這家公司的簡介。</p>';
  const src = [p.en && 'Yahoo Finance（Google 自動翻譯）', b && '公開資訊觀測站'].filter(Boolean).join('、');
  h += `<div class="side-foot">${src ? '資料來源：' + src + '。' : ''}${p.yErr || p.basicErr ? '部分資料暫時取不到，稍後再點一次 Profile 會重試。' : ''}</div></div>`;
  return h;
}
