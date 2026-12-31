// 傍晚通知專用：等到台灣時間 21:15，再等當天融資公布；最晚 21:19 就往下走（計算約 15 秒，確保約 21:20 送出）。
// 結果寫到 GITHUB_OUTPUT：go＝1 繼續、0 不用做（週末、休市、今天已通知過）
import fs from 'node:fs';
import path from 'node:path';
import { twNow, twToday, twseClose, tpexClose, twseMargin } from './close-src.mjs';
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const START = process.env.START || '21:15', LAST = process.env.LAST || '21:19';
const hm = () => twNow().toISOString().slice(11, 16);
const sleep = (s) => new Promise((r) => setTimeout(r, s * 1000));
const finish = (go, why) => { console.log(`${hm()} ${why}`); if (process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, `go=${go}\n`); process.exit(0); };

const d = twToday(), wd = twNow().getUTCDay();
if (wd === 0 || wd === 6) finish(0, '週末，不用通知');
if (hm() < '17:30') finish(0, '還沒到傍晚，不用等'); // 手動誤觸或排程延遲到半夜以後
try { if (JSON.parse(fs.readFileSync(path.join(ROOT, 'data/notify-state.json'), 'utf8')).lastPriceDate === d) finish(0, '今天已經通知過'); } catch {}
while (hm() < START) await sleep(20);
let tw = { rows: [] }, otc = { rows: [] }, mg = { rows: [] };
for (;;) {
  [tw, otc, mg] = await Promise.all([tw.rows.length ? tw : twseClose(d), otc.rows.length ? otc : tpexClose(d), mg.rows.length ? mg : twseMargin(d)]);
  console.log(`${hm()} 上市 ${tw.rows.length}、上櫃 ${otc.rows.length}、融資 ${mg.rows.length ? '已公布' : '還沒公布'}`);
  // 兩個交易所都正常回應、都沒有今天的資料 → 休市
  if (tw.ok && otc.ok && !tw.rows.length && !otc.rows.length) finish(0, '今天休市，不用通知');
  if (tw.rows.length && otc.rows.length && mg.rows.length) finish(1, '當天資料都到齊');
  if (hm() >= LAST && tw.ok && !tw.rows.length && !otc.rows.length) finish(0, '證交所沒有今天的資料，視為休市');
  if (hm() >= LAST) finish(1, '時間到，先用現有資料通知（訊息會註明缺什麼）');
  await sleep(30);
}
