// 大盤長期資料（研究用）
import fs from 'node:fs';
import { fm } from '../../js/data-tw.js';
const T = process.env.FINMIND_TOKEN;
const J = [['TaiwanStockPrice','TAIEX','1999-01-01','taiex'],['TaiwanStockTotalMarginPurchaseShortSale',null,'2001-01-01','margin'],['TaiwanStockTotalInstitutionalInvestors',null,'2004-01-01','inst'],['TaiwanStockTotalReturnIndex','TAIEX','2003-01-01','tri'],['TaiwanStockDelisting',null,null,'delisting'],['TaiwanStockInfo',null,null,'info'],['TaiwanStockPrice','2330','1999-01-01','p2330'],['TaiwanStockPrice','2311','1999-01-01','p2311']];
for (const [d,i,s,n] of J) { try { const r = await fm(d,i,s,T); console.log(n, r.length, JSON.stringify(r[0]), JSON.stringify(r.at(-1))); fs.writeFileSync(`research-data/${n}.json`, JSON.stringify(r)); } catch (e) { console.log(n, 'ERR', e.message.slice(0,150)); } }
try { const r = await fetch('https://cdn.cboe.com/api/global/us_indices/daily_prices/VIX_History.csv'); console.log('vix', r.status); if (r.ok) fs.writeFileSync('research-data/vix.csv', await r.text()); } catch (e) { console.log('vix', e.message); }
