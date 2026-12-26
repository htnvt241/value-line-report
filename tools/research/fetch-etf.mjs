import fs from 'node:fs';
import { fm } from '../../js/data-tw.js';
const T = process.env.FINMIND_TOKEN, O = 'research-data/etf'; fs.mkdirSync(O, { recursive: true });
const L = `00631L 00663L 00675L 00685L 00632R 00664R 00676R 00686R 00673R 00674R 00672L 00642U 00635U 00738U 00763U 00677U 00682U 00715L 00708L 00693U
00633L 00634R 00637L 00638R 00655L 00656R 00650L 00651R 00665L 00666R 00753L 00647L 00648R 00670L 00671R 00680L 00681R 00688L 00640L 00706L
0050 0051 0052 0053 0055 0056 0057 0061 006203 006204 006205 006206 006207 006208 00636 00639 00643 00645 00646 00652 00657 00660 00661 00662 00668 00678 00690 00692 00700 00701 00712 00713 00728 00733 00735 00737 00752 00757 00762 00770 00830 00850 00851 00861 00875 00876 00878 00881 00882 00885 00891 00892 00893 00894 00895 00896 00900 00901 00904 00905 00907 00910 00911 00912 00913 00915 00918 00919 00922 00923 00927 00929 00934 00935 00936 00939 00940 00941 00946 00947 00952 00965 009816 00403A 00400A 00407A 00980A 00981A 00982A 00984A 00985A 00987A 00991A 00992A 00993A`.split(/\s+/).slice(0, 130);
const src = JSON.parse(fs.readFileSync('data/tw-universe-src.json')), px = {}; for (const x of src.twDay) px[x.Code] = +String(x.ClosingPrice).replace(/,/g, '');
let calls = 0; const get = async (d, i, s) => { if (calls >= 200) throw new Error('達 200 次'); calls++; await new Promise((r) => setTimeout(r, 5000)); return fm(d, i, s, T); };
const M = {};
for (const i of L) try { const r = await get('TaiwanStockMarginPurchaseShortSale', i, '2003-01-01'); if (calls === 1) console.log(JSON.stringify(r.at(-1))); M[i] = r.map((x) => [x.date, x.MarginPurchaseBuy, x.MarginPurchaseSell, x.MarginPurchaseCashRepayment, x.MarginPurchaseTodayBalance]); } catch (e) { console.log(i, e.message.slice(0, 80)); }
const size = (i) => Math.max(...M[i].map((x) => x[4]), 0) * (px[i] || 20);
const ord = Object.keys(M).filter((i) => M[i].length).sort((a, b) => size(b) - size(a));
console.log('有融資資料', ord.length, '第71名以後佔比(粗略)', (ord.slice(70).reduce((a, i) => a + size(i), 0) / ord.reduce((a, i) => a + size(i), 0)).toFixed(3));
for (const i of ord.slice(0, 200 - calls)) try { const p = new Map((await get('TaiwanStockPrice', i, '2003-01-01')).map((x) => [x.date, x.close])); fs.writeFileSync(`${O}/${i}.json`, JSON.stringify(M[i].map((x) => [...x, p.get(x[0]) ?? null]))); } catch (e) { console.log(i, e.message.slice(0, 80)); }
fs.writeFileSync(`${O}/_rest.json`, JSON.stringify(Object.fromEntries(ord.slice(70).map((i) => [i, [M[i].at(-1), px[i] || null]]))));
try { const r = null; } catch {}
console.log('總呼叫', calls);
