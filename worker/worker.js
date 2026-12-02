// Cloudflare Worker：替網站轉送 SEC 與 Yahoo 的資料（這兩個來源不允許瀏覽器直接讀取）
// 只開放固定幾條路徑，並快取結果，避免被濫用、也減少對來源的請求。
//
// 路徑：
//   /sec/tickers                     → SEC 股票代號對照表（快取 1 天）
//   /sec/facts/CIK0000320193         → SEC XBRL 財報（快取 6 小時）
//   /sec/submissions/CIK0000320193   → 公司基本資料（快取 1 天）
//   /yahoo/chart/AAPL?range=12y&interval=1mo&events=div → 股價（快取 1 小時）

// SEC 規定要附上聯絡資訊的 User-Agent。可在 Cloudflare 後台設定變數 SEC_UA 覆蓋。
const DEFAULT_UA = 'value-line-report (personal research site) contact@example.com';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Methods': 'GET, OPTIONS',
  'Access-Control-Max-Age': '86400',
};

function route(url) {
  const p = url.pathname;
  let m;
  if (p === '/sec/tickers') return { target: 'https://www.sec.gov/files/company_tickers.json', ttl: 86400, sec: true };
  if ((m = p.match(/^\/sec\/facts\/(CIK\d{10})$/))) return { target: `https://data.sec.gov/api/xbrl/companyfacts/${m[1]}.json`, ttl: 21600, sec: true };
  if ((m = p.match(/^\/sec\/submissions\/(CIK\d{10})$/))) return { target: `https://data.sec.gov/submissions/${m[1]}.json`, ttl: 86400, sec: true };
  if ((m = p.match(/^\/yahoo\/chart\/([A-Za-z0-9.\-^=]{1,15})$/))) {
    const q = new URLSearchParams();
    for (const k of ['range', 'interval', 'events']) { const v = url.searchParams.get(k); if (v && /^[a-z0-9|]{1,10}$/i.test(v)) q.set(k, v); }
    return { target: `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(m[1])}?${q}`, ttl: 3600 };
  }
  return null;
}

export default {
  async fetch(request, env, ctx) {
    if (request.method === 'OPTIONS') return new Response(null, { headers: CORS });
    if (request.method !== 'GET') return new Response('Method not allowed', { status: 405, headers: CORS });

    const url = new URL(request.url);
    if (url.pathname === '/' || url.pathname === '/health') {
      return new Response(JSON.stringify({ ok: true, service: 'value-line-report worker' }), { headers: { ...CORS, 'Content-Type': 'application/json' } });
    }
    const r = route(url);
    if (!r) return new Response('Not found', { status: 404, headers: CORS });

    const cache = caches.default;
    const cacheKey = new Request(r.target, { method: 'GET' });
    let res = await cache.match(cacheKey);
    if (res) {
      res = new Response(res.body, res);
      res.headers.set('X-Cache', 'HIT');
      return res;
    }

    const headers = { 'Accept': 'application/json' };
    headers['User-Agent'] = r.sec ? (env.SEC_UA || DEFAULT_UA) : 'Mozilla/5.0 (compatible; value-line-report)';
    const upstream = await fetch(r.target, { headers, cf: { cacheTtl: r.ttl, cacheEverything: true } });
    if (!upstream.ok) {
      return new Response(JSON.stringify({ error: `upstream ${upstream.status}` }), { status: upstream.status === 404 ? 404 : 502, headers: { ...CORS, 'Content-Type': 'application/json' } });
    }
    res = new Response(upstream.body, {
      status: 200,
      headers: { ...CORS, 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': `public, max-age=${r.ttl}`, 'X-Cache': 'MISS' },
    });
    ctx.waitUntil(cache.put(cacheKey, res.clone()));
    return res;
  },
};
