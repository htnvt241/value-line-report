// 台股盈再表常利：依洪瑞泰 Excel，從「歸屬母公司淨利」直接扣掉異常利益（稅前金額、正負都算）
// 異常利益＝租金收入＋其他收入－其他＋處分不動產廠房設備／投資性不動產／投資／待出售資產損益＋租賃修改損益
//          ＋什項支出＋其他利益及損失（其他）＋停業單位損益
// 資料來源：公開資訊觀測站 XBRL 財報（透過 Worker 的 /mops/xbrl，每檔約抓 4 份，Worker 與瀏覽器都長期暫存）
// 用原站 10 檔驗算：1216、2317、2412、3147、1402、2330 近兩年的扣除金額和原站完全一致（2026-12-03）
import { CONFIG } from './config.js?v=202612080945';
import { idb } from './store.js?v=202612080945';

export const UNUSUAL_CODES = ['N7110', 'N7190', 'N7210', 'N7215', 'N7225', 'N7228', 'N7229', 'N7590', 'N7600', '8100'];
const VER = 'xbrl1';

async function getReport(id, y, q) {
  const k = `${VER}:${id}:${y}Q${q}`;
  const hit = await idb.get('meta', k);
  if (hit && hit.d) return hit.d;
  const ctl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), 60000) : null;
  let r;
  try { r = await fetch(`${CONFIG.WORKER_URL.replace(/\/$/, '')}/mops/xbrl?id=${id}&y=${y}&q=${q}`, ctl ? { signal: ctl.signal } : {}); }
  finally { if (timer) clearTimeout(timer); }
  if (!r.ok) throw new Error(`公開資訊觀測站 XBRL 財報回應錯誤（HTTP ${r.status}）`);
  const j = await r.json();
  if (!j || !j.d || !Object.keys(j.d).length) return null;
  await idb.put('meta', k, { d: j.d, t: Date.now() });
  return j.d;
}

const QEND = { 1: '0331', 2: '0630', 3: '0930', 4: '1231' };
// 某一期間（例如 2025 全年、2026 年 1～9 月）的異常利益合計（元）
const unusualOf = (d, y, q) => {
  if (!d) return null;
  const key = `${y}0101-${y}${QEND[q]}`;
  let found = false, s = 0;
  for (const c of UNUSUAL_CODES) {
    const v = d[c] && d[c][key];
    if (typeof v === 'number') { s += v; found = true; }
  }
  // 損益表本身也要在（確認這份報告有這個期間），否則視為沒有資料
  return found || (d['8200'] && typeof d['8200'][key] === 'number') ? s : null;
};

// 回傳 { 'YYYYQn': 要從該季淨利扣掉的金額 }。
// 只抓 4 份報告：最近 3 個第 4 季年報（各含今年與去年全年）＋最新一季的季報（含今年與去年同期累計）。
// 全年金額放在第 4 季；今年累計放在最新一季；去年同期累計放在去年同一季、其餘放去年第 4 季。
// 這樣各年度合計、近四季（t 列）合計都正確（歷史線的季別會稍微集中）。
export async function twUnusual(stock, nAnnual = 3) {
  if (/金融/.test(stock.industry || '')) return null; // 金融業：原站不扣（2881、2887 驗算一致）
  const qs = stock.quarters || [];
  if (!qs.length) return null;
  const last = qs[qs.length - 1];
  const lastFY = last.fq === 4 ? last.fy : last.fy - 1;
  const out = {};
  // 4 份報告同時抓（每份約 2.5MB，依序抓太慢）
  // nAnnual 份年報：每份含兩年（大盤溫度計建歷史資料時用 7 份＝14 年）
  const ys = Array.from({ length: nAnnual }, (_, i) => lastFY - 2 * i).filter((y) => y >= 2013);
  const rs = await Promise.all([...ys.map((y) => getReport(stock.ticker, y, 4)),
    last.fq < 4 ? getReport(stock.ticker, last.fy, last.fq) : Promise.resolve(null)]);
  const rq = rs.pop();
  rs.forEach((d, i) => {
    for (const yy of [ys[i], ys[i] - 1]) { const v = unusualOf(d, yy, 4); if (v !== null) out[`${yy}Q4`] = v; }
  });
  if (last.fq < 4) {
    const d = rq;
    const cur = unusualOf(d, last.fy, last.fq), prev = unusualOf(d, last.fy - 1, last.fq);
    if (cur === null) return null; // 最新一季拿不到就整個不用（避免 t 列算錯）
    out[`${last.fy}Q${last.fq}`] = cur;
    if (prev !== null && typeof out[`${last.fy - 1}Q4`] === 'number') {
      out[`${last.fy - 1}Q${last.fq}`] = prev;
      out[`${last.fy - 1}Q4`] -= prev;
    }
  }
  return Object.keys(out).length ? out : null;
}

// 掛到股票資料上（失敗或逾時就不掛，盈再表改用舊的近似法）
export async function attachTwUnusual(stock, timeoutMs = 30000, quiet = false, nAnnual = 3) {
  if (!stock || stock.market !== 'TW' || !CONFIG.WORKER_URL) return stock;
  const last = (stock.quarters || []).slice(-1)[0];
  if (stock.twUnusual && stock.twUnusualKey === (last && last.key)) return stock;
  try {
    const r = await Promise.race([twUnusual(stock, nAnnual), new Promise((_, rej) => setTimeout(() => rej(new Error('逾時')), timeoutMs))]);
    stock.twUnusual = r; stock.twUnusualKey = last && last.key;
  } catch (e) { if (!quiet) console.warn('台股異常利益取得失敗，改用近似法', e.message || e); }
  return stock;
}
