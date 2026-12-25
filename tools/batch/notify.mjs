// 台股到價清單 → Telegram 通知
// 規則：清單（買點或賣點）有股票 → 每個交易日收盤資料更新後通知一次；
//       訊息最前面附「今日大盤溫度計」（規則見 js/thermo-signal.js）；
//       清單是空的 → 只在每週五（台灣時間）通知一次「本週無到價股票」。
// 需要 GitHub Secrets：TELEGRAM_BOT_TOKEN、TELEGRAM_CHAT_ID；沒設定就略過。
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const { judge } = await import(path.join(ROOT, 'js/thermo-signal.js'));
const TOKEN = process.env.TELEGRAM_BOT_TOKEN, CHAT = process.env.TELEGRAM_CHAT_ID;
const SITE = 'https://htnvt241.github.io/value-line-report/?view=yrz&p=alerts';
const STATE = path.join(ROOT, 'data/notify-state.json');
const MAX = 20; // 每一區最多列幾檔（太長 Telegram 不好讀）
if (!TOKEN || !CHAT) { console.log('沒有設定 Telegram，略過通知'); process.exit(0); }

const d = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/tw-alerts.json'), 'utf8'));
const st = fs.existsSync(STATE) ? JSON.parse(fs.readFileSync(STATE, 'utf8')) : {};
const tw = new Date(Date.now() + 8 * 3600000); // 台灣時間
const todayTW = tw.toISOString().slice(0, 10);
const priceDate = d.priceDate['上市'];
const otcOK = !d.priceDate['上櫃'] || d.priceDate['上櫃'] >= priceDate;
const hasList = d.buy.length + d.sell.length > 0;

const pct = (v) => (v == null ? '—' : `${(v * 100).toFixed(0)}%`);
const px = (v) => (v >= 1000 ? Math.round(v).toLocaleString() : (+v).toFixed(v >= 100 ? 1 : 2));
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const lines = (rows, f) => rows.slice(0, MAX).map(f).join('\n') + (rows.length > MAX ? `\n…等共 ${rows.length} 檔` : '');

// 今日大盤溫度計：放在訊息最前面。判斷規則在 js/thermo-signal.js（和網站共用）
function thermoText() {
  const head = '<b>今日大盤溫度計(盈再表)</b>';
  const read = (f) => { try { return JSON.parse(fs.readFileSync(path.join(ROOT, 'data', f), 'utf8')); } catch { return null; } };
  const idx = read('thermo-index.json'), adv = read('thermo-advice.json') || {};
  const now = idx && idx.now;
  if (!now || now.t == null || now.d !== priceDate) return `${head}\n資料不足，今天不判斷`;
  const j = judge(now);
  if (!j) return `${head}\n資料不足，今天不判斷`;
  const n0 = (v, u = '') => (v == null ? '資料不足' : `${Math.round(v * 10) / 10}${u}`);
  let s = `${head}\n${j.icon} <b>${j.name}</b>：${j.text}`;
  s += `\n溫度 ${n0(now.t)}｜寬度 ${n0(now.br, '%')}｜VIX ${n0(now.vx)}`;
  for (const a of j.alerts) s += `\n⚠️ 留意：${a}`;
  // 營收擴散在警戒區才多提醒一行（回測：60% 以上之後一年報酬明顯變差）
  const w = [...idx.weeks].reverse().find((x) => x.rd != null), hi = adv.revenue && adv.revenue.high;
  if (w && hi && w.rd >= hi && (Date.parse(now.d) - Date.parse(w.d)) / 86400000 <= 21) s += `\n⚠️ 留意：營收擴散 ${Math.round(w.rd)}%（≥ ${hi}%）：中長線高點區警訊，但常提早出現`;
  return s;
}

// 買點依景氣風險標示分組（規則見 cycle-risk.mjs；只提醒，合格條件不變）
function buyText(buy) {
  const row = (r) => `${r.id} ${esc(r.name)}　${px(r.close)}（淑 ${px(r.cheap)}）預期報酬 ${pct(r.ret)}`;
  const of = (k) => buy.filter((r) => ((r.risk && r.risk.kind) || 'na') === k);
  const none = of('none'), hot = of('hot'), swing = of('swing'), na = of('na');
  let s = `\n🟢 <b>買點：合格 ${buy.length} 檔</b>\n`;
  if (!buy.length) return s + '無';
  const parts = [];
  if (none.length) parts.push(lines(none, row));
  if (hot.length) parts.push(`🔥 <b>獲利暴衝中 ${hot.length} 檔</b>（淑價可能被高估，小心買在高峰）\n` + lines(hot, row));
  if (swing.length) parts.push(`🎢 <b>獲利大起大落 ${swing.length} 檔</b>（淑價較不可靠）\n` + lines(swing, row));
  if (na.length) parts.push(`❔ <b>景氣風險資料不足 ${na.length} 檔</b>\n` + lines(na, row));
  return s + parts.join('\n\n');
}

const TEST = process.env.NOTIFY_TEST === '1'; // 手動測試：不管規則，直接傳目前的清單（不更新紀錄）
let text = null;
if (TEST || (hasList && otcOK && st.lastPriceDate !== priceDate)) {
  text = `<b>盈再表到價清單</b>（${priceDate} 收盤，市值前 ${d.top} 名，已算 ${d.covered} 檔）\n`;
  text += buyText(d.buy);
  if (d.near.length) text += `\n\n⚪ 股價≤淑價但未合格：${d.near.length} 檔`;
  text += `\n\n🔴 <b>賣點：股價≥貴價 ${d.sell.length} 檔</b>\n` + (d.sell.length ? lines(d.sell, (r) => `${r.id} ${esc(r.name)}　${px(r.close)}（貴 ${px(r.pricey)}）預期報酬 ${pct(r.ret)}`) : '無');
  text += `\n\n<a href="${SITE}">看完整清單</a>`;
  if (TEST) text = '🧪 測試訊息\n' + text; else st.lastPriceDate = priceDate;
} else if (!hasList && tw.getUTCDay() === 5 && st.lastWeeklyEmpty !== todayTW && tw.getUTCHours() >= 18) {
  text = `<b>盈再表到價清單</b>（${priceDate || todayTW}）\n本週市值前 ${d.top} 名沒有到價股票。\n<a href="${SITE}">看網站</a>`;
  st.lastWeeklyEmpty = todayTW;
}
if (!text) { console.log('這次不用通知'); process.exit(0); }
text = text.startsWith('🧪') ? text.replace('\n', `\n${thermoText()}\n\n`) : `${thermoText()}\n\n${text}`;
if (process.env.DRY_RUN === '1') { console.log(text); process.exit(0); } // 只印出內容，不傳送、不更新紀錄

const r = await fetch(`https://api.telegram.org/bot${TOKEN}/sendMessage`, {
  method: 'POST', headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({ chat_id: CHAT, text, parse_mode: 'HTML', disable_web_page_preview: true }),
});
const j = await r.json();
if (!j.ok) { console.log('Telegram 傳送失敗：', JSON.stringify(j)); process.exit(1); }
if (!TEST) fs.writeFileSync(STATE, JSON.stringify(st));
console.log('已傳送 Telegram 通知');
