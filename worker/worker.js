// Cloudflare Worker：替網站轉送資料（這些來源不允許瀏覽器直接讀取）
// 只開放固定幾條路徑，並快取結果，避免被濫用、也減少對來源的請求。
//
// 路徑：
//   /sec/tickers                     → SEC 股票代號對照表（快取 1 天）
//   /sec/facts/CIK0000320193         → SEC XBRL 財報（快取 6 小時）
//   /sec/submissions/CIK0000320193   → 公司基本資料與申報清單（快取 6 小時）
//   /sec/doc/320193/000032019324000123/a8-k.htm → 單一申報文件（快取 30 天）
//   /yahoo/chart/AAPL?range=12y&interval=1mo&events=div → 股價（快取 1 小時）
//   /mops/list?id=2330&year=115      → 公開資訊觀測站 某公司某年度重大訊息清單（快取 6 小時）
//   /mops/detail?id=2330&date=1150106&sn=1&kind=sii → 單則重大訊息內容（快取 30 天）
//   /news?q=...&lang=en|zh           → 新聞搜尋 RSS（Google News；失敗時改用 Bing News）（快取 6 小時）
//   /mops/basic?id=2330              → 公開資訊觀測站 公司基本資料（成立日期、地址、主要經營業務…）（快取 30 天）
//   /yahoo/profile/2330.TW           → Yahoo Finance 公司簡介（英文 Description）（找到才快取 30 天）
//   /mops/xbrl?id=1216&y=2025&q=4    → 公開資訊觀測站 XBRL 財報的損益表與附註項目（盈再表台股常利用）（有資料才快取 30 天）

// SEC 規定要附上聯絡資訊的 User-Agent。可在 Cloudflare 後台設定變數 SEC_UA 覆蓋。
const DEFAULT_UA = 'value-line-report (personal research site) contact@example.com';
const BROWSER_UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Max-Age': '86400',
};

const MOPS = 'https://mops.twse.com.tw/mops/api/';
const mopsReq = (api, body) => ({
  target: MOPS + api, method: 'POST', body: JSON.stringify(body),
  headers: { 'Content-Type': 'application/json', 'Origin': 'https://mops.twse.com.tw', 'Referer': 'https://mops.twse.com.tw/mops/', 'User-Agent': BROWSER_UA },
});

function route(url) {
  const p = url.pathname, q = url.searchParams;
  let m;
  if (p === '/sec/tickers') return { target: 'https://www.sec.gov/files/company_tickers.json', ttl: 86400, sec: true };
  if ((m = p.match(/^\/sec\/facts\/(CIK\d{10})$/))) return { target: `https://data.sec.gov/api/xbrl/companyfacts/${m[1]}.json`, ttl: 21600, sec: true };
  if ((m = p.match(/^\/sec\/submissions\/(CIK\d{10})$/))) return { target: `https://data.sec.gov/submissions/${m[1]}.json`, ttl: 21600, sec: true };
  if ((m = p.match(/^\/sec\/doc\/(\d{1,10})\/(\d{18})\/([A-Za-z0-9._\-]{1,120})$/))) {
    return { target: `https://www.sec.gov/Archives/edgar/data/${m[1]}/${m[2]}/${m[3]}`, ttl: 2592000, sec: true, type: 'text/html; charset=utf-8' };
  }
  if ((m = p.match(/^\/yahoo\/chart\/([A-Za-z0-9.\-^=]{1,15})$/))) {
    const qs = new URLSearchParams();
    for (const k of ['range', 'interval', 'events']) { const v = q.get(k); if (v && /^[a-z0-9|]{1,10}$/i.test(v)) qs.set(k, v); }
    return { target: `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(m[1])}?${qs}`, ttl: 3600 };
  }
  if (p === '/mops/list') {
    const id = q.get('id') || '', year = q.get('year') || '';
    if (!/^[0-9A-Z]{4,6}$/.test(id) || !/^\d{3}$/.test(year)) return null;
    return { ...mopsReq('t05st01', { companyId: id, year, month: 'all', firstDay: '', lastDay: '' }), ttl: 21600, key: `mops-list-${id}-${year}` };
  }
  if (p === '/mops/detail') {
    const id = q.get('id') || '', date = q.get('date') || '', sn = q.get('sn') || '', kind = q.get('kind') || '';
    if (!/^[0-9A-Z]{4,6}$/.test(id) || !/^\d{7}$/.test(date) || !/^\d{1,3}$/.test(sn) || !/^[a-z]{2,6}$/.test(kind)) return null;
    return { ...mopsReq('t05st01_detail', { serialNumber: sn, enterDate: date, marketKind: kind, companyId: id }), ttl: 2592000, key: `mops-detail-${id}-${date}-${sn}-${kind}` };
  }
  if (p === '/mops/basic') {
    const id = q.get('id') || '';
    if (!/^[0-9A-Z]{4,6}$/.test(id)) return null;
    return { ...mopsReq('t05st03', { companyId: id }), ttl: 2592000, key: `mops-basic-${id}` };
  }
  if (p === '/mops/xbrl') {
    const id = q.get('id') || '', y = q.get('y') || '', s = q.get('q') || '';
    if (!/^[0-9A-Z]{4,6}$/.test(id) || !/^20\d\d$/.test(y) || !/^[1-4]$/.test(s)) return null;
    return { xbrl: true, id, y, s, ttl: 2592000, key: `xbrl-${id}-${y}-${s}` };
  }
  if ((m = p.match(/^\/yahoo\/profile\/([A-Za-z0-9.\-]{1,15})$/))) {
    return { yprofile: true, sym: m[1], ttl: 2592000, key: `yprofile-${m[1].toUpperCase()}` };
  }
  if (p === '/news') {
    const s = (q.get('q') || '').slice(0, 500), lang = q.get('lang') === 'zh' ? 'zh' : 'en';
    if (!s) return null;
    return { news: true, query: s, lang, ttl: 21600, key: `news-${lang}-${s}`, type: 'application/xml; charset=utf-8' };
  }
  return null;
}

// 新聞：先試 Google News RSS，被擋或失敗就改用 Bing News RSS
async function fetchNews(r) {
  const g = r.lang === 'zh' ? 'hl=zh-TW&gl=TW&ceid=TW:zh-Hant' : 'hl=en-US&gl=US&ceid=US:en';
  const tries = [
    `https://news.google.com/rss/search?q=${encodeURIComponent(r.query)}&${g}`,
    `https://www.bing.com/news/search?q=${encodeURIComponent(r.query.replace(/\s*when:\d+[dmy]\b/g, ''))}&format=rss&${r.lang === 'zh' ? 'setlang=zh-TW&cc=TW' : 'setlang=en-US&cc=US'}`,
  ];
  for (const u of tries) {
    try {
      const res = await fetch(u, { headers: { 'User-Agent': BROWSER_UA, 'Accept': 'application/rss+xml, application/xml, text/xml' } });
      if (!res.ok) continue;
      const t = await res.text();
      if (t.includes('<rss') && t.includes('<channel')) return { ok: true, body: t, source: u.includes('google') ? 'google' : 'bing' };
    } catch {}
  }
  return { ok: false };
}

// Yahoo Finance 公司簡介頁：取出 Description 段落（偶爾頁面少這段，重試一次）
const decodeHtml = (t) => t.replace(/<[^>]+>/g, '').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#x27;|&#39;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).trim();
async function fetchYahooProfile(sym) {
  for (let i = 0; i < 2; i++) {
    try {
      const res = await fetch(`https://finance.yahoo.com/quote/${encodeURIComponent(sym)}/profile/`, { headers: { 'User-Agent': BROWSER_UA, 'Accept': 'text/html' } });
      if (res.status === 404) return { found: false };
      if (!res.ok) continue;
      const t = await res.text();
      const m = t.match(/data-testid="description"[\s\S]*?<p>([\s\S]*?)<\/p>/);
      if (m && decodeHtml(m[1]).length > 20) return { found: true, desc: decodeHtml(m[1]) };
      if (/Symbol Lookup/.test(t.slice(0, 3000))) return { found: false };
    } catch {}
  }
  return { found: false, retry: true };
}

// XBRL 財報頁（Big5、約 2.5MB）：只取代號 7xxx、8xxx（損益表）與 N7xxx（營業外收支附註）的數字，依期間（contextRef）分開。
// 數字用「畫面上的正負號」：括號＝負數（XBRL 的 sign 屬性是會計科目方向，和畫面不一定一致，例如「什項支出」）。
function parseXbrl(s) {
  const out = {};
  const rowRe = /<td[^>]*>\s*(N7\d{3}|[78]\d{3})\s*<\/td>([\s\S]*?)<\/tr>/g;
  let m;
  while ((m = rowRe.exec(s))) {
    if (out[m[1]]) continue;
    const cells = {};
    const ixRe = /(\()?<ix:nonFraction([^>]*)>([^<]*)<\/ix:nonFraction>/g;
    let x;
    while ((x = ixRe.exec(m[2]))) {
      const p = x[2].match(/contextRef="From(\d{8})To(\d{8})"/);
      if (!p) continue;
      let v = +x[3].replace(/[,\s]/g, '');
      if (!isFinite(v)) continue;
      const sc = x[2].match(/scale="(-?\d+)"/);
      if (sc) v *= Math.pow(10, +sc[1]);
      cells[p[1] + '-' + p[2]] = x[1] ? -v : v;
    }
    if (Object.keys(cells).length) out[m[1]] = cells;
  }
  return out;
}
async function fetchXbrl(r) {
  for (const rid of ['C', 'A']) { // C＝合併報表，沒有合併報表的公司用 A（個體）
    const u = `https://mopsov.twse.com.tw/server-java/t164sb01?step=1&CO_ID=${r.id}&SYEAR=${r.y}&SSEASON=${r.s}&REPORT_ID=${rid}`;
    const res = await fetch(u, { headers: { 'User-Agent': BROWSER_UA, 'Accept': 'text/html' } });
    if (!res.ok) continue;
    const d = parseXbrl(new TextDecoder('latin1').decode(await res.arrayBuffer()));
    if (Object.keys(d).length) return { rid, d };
  }
  return null;
}

// ===== 準時觸發 Telegram 通知 =====
// Cloudflare 的「Cron 觸發」在台灣時間平日 21:05、21:12 呼叫這裡 → 啟動 GitHub Actions 的 tw-evening.yml（約 21:20 送出）。
// 第二次是備援：同一天只會送一次，重複啟動不會重複通知。
// 需要在 Cloudflare 後台設定密鑰 GITHUB_TOKEN（只給 value-line-report 這個 repo 的 Actions 讀寫權限），不要寫在程式裡。
const DISPATCH = 'https://api.github.com/repos/htnvt241/value-line-report/actions/workflows/tw-evening.yml/dispatches';
async function startEvening(env) {
  if (!env.GITHUB_TOKEN) throw new Error('還沒設定 GITHUB_TOKEN');
  for (let i = 0; i < 3; i++) {
    let msg;
    try {
      const r = await fetch(DISPATCH, {
        method: 'POST', body: JSON.stringify({ ref: 'main' }),
        headers: { 'Authorization': `Bearer ${env.GITHUB_TOKEN}`, 'Accept': 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28', 'User-Agent': 'value-line-report-worker', 'Content-Type': 'application/json' },
      });
      if (r.ok) { console.log('已啟動 tw-evening'); return; }
      msg = `HTTP ${r.status} ${(await r.text()).slice(0, 200)}`;
    } catch (e) { msg = e.message; }
    console.log('啟動失敗：' + msg);
    if (i === 2) throw new Error(msg);
    await new Promise((res) => setTimeout(res, 5000));
  }
}

const json = (obj, status = 200) => new Response(JSON.stringify(obj), { status, headers: { ...CORS, 'Content-Type': 'application/json' } });

export default {
  async scheduled(event, env, ctx) { await startEvening(env); },

  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (request.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: CORS });

    const url = new URL(request.url);
    if (url.pathname === '/' || url.pathname === '/health') return json({ ok: true, service: 'value-line-report worker', version: 5, evening: !!env.GITHUB_TOKEN });
    const r = route(url);
    if (!r) return new Response('Not found', { status: 404, headers: CORS });

    const cache = caches.default;
    const cacheKey = new Request(r.key ? `https://cache.local/${encodeURIComponent(r.key)}` : r.target, { method: 'GET' });
    let res = await cache.match(cacheKey);
    if (res) {
      res = new Response(res.body, res);
      res.headers.set('X-Cache', 'HIT');
      return res;
    }

    let body, extra = {};
    if (r.xbrl) {
      const x = await fetchXbrl(r);
      if (!x) return json({ rid: null, d: {} }); // 沒有資料不快取（可能還沒公布或暫時查不到）
      body = JSON.stringify(x);
    } else if (r.yprofile) {
      const y = await fetchYahooProfile(r.sym);
      // 沒找到就不快取（之後還會再試）
      if (!y.found) return json({ desc: null, retry: !!y.retry });
      body = JSON.stringify({ desc: y.desc });
    } else if (r.news) {
      const n = await fetchNews(r);
      if (!n.ok) return json({ error: 'news upstream failed' }, 502);
      body = n.body; extra['X-News-Source'] = n.source;
    } else {
      const headers = { 'Accept': r.type ? '*/*' : 'application/json', ...(r.headers || {}) };
      if (!headers['User-Agent']) headers['User-Agent'] = r.sec ? (env.SEC_UA || DEFAULT_UA) : 'Mozilla/5.0 (compatible; value-line-report)';
      const upstream = await fetch(r.target, { method: r.method || 'GET', headers, body: r.body });
      if (!upstream.ok) return json({ error: `upstream ${upstream.status}` }, upstream.status === 404 ? 404 : 502);
      body = await upstream.text();
      // 觀測站查詢失敗時仍回 200，內容的 code 才是真正結果；失敗就不要快取
      if (r.key && r.key.startsWith('mops') && !/"code"\s*:\s*200/.test(body.slice(0, 200))) {
        return json({ error: 'mops query failed', detail: body.slice(0, 200) }, 502);
      }
    }
    res = new Response(body, {
      status: 200,
      headers: { ...CORS, 'Content-Type': r.type || 'application/json; charset=utf-8', 'Cache-Control': `public, max-age=${r.ttl}`, 'X-Cache': 'MISS', ...extra },
    });
    ctx.waitUntil(cache.put(cacheKey, res.clone()));
    return res;
  },
};
