// 暫時用：確認 GitHub Actions 連得到證交所／櫃買中心 OpenAPI，並印出欄位名稱
const urls = {
  twseDay: 'https://openapi.twse.com.tw/v1/exchangeReport/STOCK_DAY_ALL',
  twseBasic: 'https://openapi.twse.com.tw/v1/opendata/t187ap03_L',
  tpexDay: 'https://www.tpex.org.tw/openapi/v1/tpex_mainboard_daily_close_quotes',
  tpexBasic: 'https://www.tpex.org.tw/openapi/v1/mopsfin_t187ap03_O',
  worker: 'https://value-line-report.lobogaw.workers.dev/health',
  finmind: 'https://api.finmindtrade.com/api/v4/data?dataset=TaiwanStockInfo&data_id=2330',
};
for (const [k, u] of Object.entries(urls)) {
  try {
    const r = await fetch(u, { headers: { 'User-Agent': 'Mozilla/5.0' } });
    const t = await r.text();
    let j; try { j = JSON.parse(t); } catch { console.log(k, r.status, 'NOT JSON', t.slice(0, 200)); continue; }
    const arr = Array.isArray(j) ? j : (j.data || [j]);
    console.log(k, r.status, 'n=', arr.length, JSON.stringify(arr[0]));
    if (k === 'twseBasic') console.log('2330:', JSON.stringify(arr.find((x) => Object.values(x).includes('2330'))));
    if (k === 'tpexBasic') console.log('5347:', JSON.stringify(arr.find((x) => Object.values(x).includes('5347'))));
  } catch (e) { console.log(k, 'ERR', e.message); }
}
