// 大盤溫度計回測（每年一次，也可手動執行）：讀 data/thermo-index.json，
// 依溫度分組看「之後 26 週、52 週」加權指數的報酬，產生應用建議，寫到 data/thermo-advice.json。
// 不抓任何外部資料（不用 FinMind 額度）。
import fs from 'node:fs';
import path from 'node:path';
// 文字中的 **…** 網站顯示為紅色粗體、==…== 顯示為黃底（只標重點）

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '../..');
const IN = path.join(ROOT, 'data/thermo-index.json');
const OUT = path.join(ROOT, 'data/thermo-advice.json');
const { RULE } = await import(path.join(ROOT, 'js/thermo-signal.js'));
const COLD = RULE.cold, HOT = RULE.hot; // 冷區、熱區門檻

const idx = JSON.parse(fs.readFileSync(IN, 'utf8'));
const W = idx.weeks.filter((w) => w.t != null && w.ix != null);
if (W.length < 104) { console.log('有溫度的週數不到 2 年，先不回測'); process.exit(0); }

const pct = (x) => Math.round(x * 1000) / 10;
const years = (Date.parse(W[W.length - 1].d) - Date.parse(W[0].d)) / (365.25 * 86400000);
const groups = [
  { key: 'cold', label: `低於 ${COLD}`, f: (t) => t < COLD },
  { key: 'mid1', label: `${COLD}～50`, f: (t) => t >= COLD && t < 50 },
  { key: 'mid2', label: `50～${HOT}`, f: (t) => t >= 50 && t < HOT },
  { key: 'mid', label: `${COLD}～${HOT}`, f: (t) => t >= COLD && t < HOT },
  { key: 'hot', label: `${HOT} 以上`, f: (t) => t >= HOT },
  { key: 'all', label: '全部', f: () => true },
];
// 連續的冷／熱週算成「一段」（中間斷開超過 8 週才算新的一段）
function episodes(f) {
  const out = []; let last = -99;
  W.forEach((w, i) => { if (!f(w.t)) return; if (i - last > 8) out.push({ from: w.d, to: w.d, min: w.t, max: w.t }); const e = out[out.length - 1]; e.to = w.d; e.min = Math.min(e.min, w.t); e.max = Math.max(e.max, w.t); last = i; });
  return out;
}
const stats = {};
for (const H of [26, 52]) {
  stats[H] = {};
  for (const g of groups) {
    const r = [];
    for (let i = 0; i + H < W.length; i++) if (g.f(W[i].t)) r.push(W[i + H].ix / W[i].ix - 1);
    stats[H][g.key] = r.length ? { label: g.label, weeks: r.length, avg: pct(r.reduce((a, x) => a + x, 0) / r.length), up: Math.round(r.filter((x) => x > 0).length / r.length * 100), worst: pct(Math.min(...r)) } : { label: g.label, weeks: 0 };
  }
}
const coldEp = episodes((t) => t < COLD), hotEp = episodes((t) => t >= HOT);
const y = stats[52], all = y.all;

// ===== 依數字產生建議（規則固定，數字每年更新） =====
const advice = [];
const c = y.cold, h = y.hot, m = y.mid;
if (!c.weeks) advice.push(`溫度低於 ${COLD}：這段期間還沒出現過，無法判斷。`);
else if (c.up >= all.up + 10 || c.avg >= all.avg + 5) advice.push(`溫度低於 ${COLD}：==股價偏便宜，之後一年多半上漲==（平均 ${c.avg >= 0 ? '+' : ''}${c.avg}%、上漲機率 ${c.up}%；全部期間平均 ${all.avg >= 0 ? '+' : ''}${all.avg}%、${all.up}%）。但**寬度還沒低於 ${RULE.panicBr}% 時不急著買**：2022/5 溫度跌破 ${COLD} 後，大盤又跌了 19%。`);
else advice.push(`溫度低於 ${COLD}：之後一年平均 ${c.avg}%、上漲機率 ${c.up}%，沒有明顯優於全部期間（${all.avg}%、${all.up}%），不宜單獨當成進場訊號。`);
if (!h.weeks) advice.push(`溫度 ${HOT} 以上：這段期間還沒出現過，無法判斷。`);
else if (h.avg <= all.avg - 10 || h.up <= all.up - 10) advice.push(`溫度 ${HOT} 以上：**之後一年的報酬明顯變差，適合提高警覺**（例如==不追高、檢查持股是否已高於貴價==），但常提早出現，不代表馬上會跌。之後一年平均 ${h.avg >= 0 ? '+' : ''}${h.avg}%、上漲機率 ${h.up}%。`);
else advice.push(`溫度 ${HOT} 以上：之後一年平均 ${h.avg}%、上漲機率 ${h.up}%，和全部期間差別不大，偏熱不代表一定會跌。`);
if (m.weeks) {
  const d1 = y.mid1, d2 = y.mid2;
  const flat = d1.weeks && d2.weeks && Math.abs(d1.avg - d2.avg) < 8 && Math.abs(d1.up - d2.up) < 10;
  advice.push(flat
    ? `溫度 ${COLD}～${HOT}：==看不出差別，不必太在意數字高低==（${d1.label} 一年後平均 ${d1.avg}%、${d2.label} 平均 ${d2.avg}%）。`
    : `溫度 ${COLD}～${HOT}：${d1.label} 一年後平均 ${d1.avg}%、上漲 ${d1.up}%；${d2.label} 平均 ${d2.avg}%、上漲 ${d2.up}%，可作為次要參考。`);
}
const notes = [];
if (years < 15) notes.push(`有溫度的資料只有約 ${years.toFixed(1)} 年（${W[0].d} 起），**樣本還少**。`);
if (coldEp.length < 3) notes.push(`溫度低於 ${COLD} 只出現過 ${coldEp.length} 段（${coldEp.map((e) => e.from.slice(0, 7)).join('、') || '無'}），結論可能隨新資料改變。`);
if (hotEp.length < 3) notes.push(`溫度 ${HOT} 以上只出現過 ${hotEp.length} 段（${hotEp.map((e) => e.from.slice(0, 7)).join('、') || '無'}）。`);
const ixChg = W[W.length - 1].ix / W[0].ix - 1;
if (ixChg > 1) notes.push(`這段期間加權指數上漲 ${Math.round(ixChg * 100)}%，大多是多頭，各組報酬都偏高。`);
notes.push('溫度是「整體貴不貴」的參考，**不是精準的買賣訊號**；個股仍以各自的淑價、貴價為準。');

// ===== 市場寬度（站上 40 週線比例）：中線低點，主要看半年後 =====
const BW = idx.weeks.filter((w) => w.br != null && w.ix != null);
const LOWB = 20;
const bGroups = [
  { key: 'low', label: `低於 ${LOWB}%`, f: (b) => b < LOWB },
  { key: 'b2', label: `${LOWB}～40%`, f: (b) => b >= LOWB && b < 40 },
  { key: 'b3', label: '40～60%', f: (b) => b >= 40 && b < 60 },
  { key: 'b4', label: '60～80%', f: (b) => b >= 60 && b < 80 },
  { key: 'high', label: '80% 以上', f: (b) => b >= 80 },
  { key: 'all', label: '全部', f: () => true },
];
const bStats = {};
for (const H of [26, 52]) {
  bStats[H] = {};
  for (const g of bGroups) {
    const r = [];
    for (let i = 0; i + H < BW.length; i++) if (g.f(BW[i].br)) r.push(BW[i + H].ix / BW[i].ix - 1);
    bStats[H][g.key] = r.length ? { label: g.label, weeks: r.length, avg: pct(r.reduce((a, x) => a + x, 0) / r.length), up: Math.round(r.filter((x) => x > 0).length / r.length * 100), worst: pct(Math.min(...r)) } : { label: g.label, weeks: 0 };
  }
}
const lowEp = (() => { const out = []; let last = -99; BW.forEach((w, i) => { if (w.br >= LOWB) return; if (i - last > 8) out.push({ from: w.d, to: w.d, min: w.br }); const e = out[out.length - 1]; e.to = w.d; e.min = Math.min(e.min, w.br); last = i; }); return out; })();
const bAdvice = [];
{
  const l = bStats[26].low, a = bStats[26].all, hi = bStats[26].high;
  if (!l.weeks) bAdvice.push(`站上 40 週線的股票低於 ${LOWB}%：這段期間還沒出現過，無法判斷。`);
  else if (l.up >= a.up + 10 || l.avg >= a.avg + 5) bAdvice.push(`站上 40 週線的股票低於 ${LOWB}%：==歷史上多是中線低點==，代表幾乎所有股票都被賣過一輪。之後半年加權指數平均 ${l.avg >= 0 ? '+' : ''}${l.avg}%、上漲機率 ${l.up}%（全部期間 ${a.avg >= 0 ? '+' : ''}${a.avg}%、${a.up}%）。出現過 ${lowEp.length} 段：${lowEp.map((e) => e.from.slice(0, 7)).join('、')}。`);
  else bAdvice.push(`站上 40 週線的股票低於 ${LOWB}%：之後半年平均 ${l.avg}%、上漲機率 ${l.up}%，沒有明顯優於全部期間（${a.avg}%、${a.up}%）。`);
  if (hi.weeks) bAdvice.push(hi.avg <= a.avg - 5 || hi.up <= a.up - 10
    ? `站上 40 週線的股票 80% 以上：之後半年平均 ${hi.avg}%、上漲機率 ${hi.up}%，明顯變差，可作為過熱警訊。`
    : `站上 40 週線的股票 80% 以上：之後半年並沒有明顯變差（平均 ${hi.avg}%、上漲機率 ${hi.up}%），==寬度不適合用來抓高點==。`);
bAdvice.push('**大空頭時，寬度低於 20% 之後仍可能再跌很多**，見下方「2000～2012 年檢驗」，所以宜分批。');
}

// ===== 營收擴散（近 3 月營收年增率 > 近 12 月的公司比例）：中長線高點，主要看一年後 =====
const RW = idx.weeks.filter((w) => w.rd != null && w.ix != null);
const RLO = 30, RHI = 60;
const rGroups = [
  { key: 'low', label: `低於 ${RLO}%`, f: (v) => v < RLO },
  { key: 'r2', label: `${RLO}～45%`, f: (v) => v >= RLO && v < 45 },
  { key: 'r3', label: `45～${RHI}%`, f: (v) => v >= 45 && v < RHI },
  { key: 'high', label: `${RHI}% 以上`, f: (v) => v >= RHI },
  { key: 'all', label: '全部', f: () => true },
];
const rStats = {};
for (const H of [26, 52]) {
  rStats[H] = {};
  for (const g of rGroups) {
    const r = [];
    for (let i = 0; i + H < RW.length; i++) if (g.f(RW[i].rd)) r.push(RW[i + H].ix / RW[i].ix - 1);
    rStats[H][g.key] = r.length ? { label: g.label, weeks: r.length, avg: pct(r.reduce((a, x) => a + x, 0) / r.length), up: Math.round(r.filter((x) => x > 0).length / r.length * 100), worst: pct(Math.min(...r)) } : { label: g.label, weeks: 0 };
  }
}
const epOf = (arr, f) => { const out = []; let last = -99; arr.forEach((w, i) => { if (!f(w)) return; if (i - last > 8) out.push({ from: w.d, to: w.d }); out[out.length - 1].to = w.d; last = i; }); return out; };
const rHiEp = epOf(RW, (w) => w.rd >= RHI), rLoEp = epOf(RW, (w) => w.rd < RLO);
const rAdvice = [];
if (RW.length >= 104) {
  const h = rStats[52].high, l = rStats[52].low, a = rStats[52].all;
  const sg = (v) => `${v >= 0 ? '+' : ''}${v}%`;
  const eps = (e) => e.map((x) => `${x.from.slice(0, 7)}～${x.to.slice(0, 7)}`).join('、');
  if (!h.weeks) rAdvice.push(`營收擴散 ${RHI}% 以上：這段期間還沒出現過，無法判斷。`);
  else if (h.avg <= a.avg - 10 || h.up <= a.up - 10) rAdvice.push(`營收擴散 ${RHI}% 以上：多數公司營收成長都在加速，代表景氣動能接近高峰，好消息大多已反映在股價，**是中長線高點區的警訊**。之後一年加權指數平均 ${sg(h.avg)}、上漲機率 ${h.up}%（全部期間 ${sg(a.avg)}、${a.up}%）；但==通常會提早出現，之後半年不一定會跌==。出現過 ${rHiEp.length} 段：${eps(rHiEp)}。`);
  else rAdvice.push(`營收擴散 ${RHI}% 以上：之後一年平均 ${sg(h.avg)}、上漲機率 ${h.up}%，和全部期間（${sg(a.avg)}、${a.up}%）差別不大，不宜單獨當成高點訊號。`);
  if (l.weeks) rAdvice.push((l.up >= a.up + 10 || l.avg >= a.avg + 5)
    ? `營收擴散低於 ${RLO}%：多數公司營收成長在減速，景氣接近谷底。之後一年平均 ${sg(l.avg)}、上漲機率 ${l.up}%${rLoEp.length < 3 ? `，但只出現過 ${rLoEp.length} 段（${eps(rLoEp)}），**樣本太少**` : ''}。`
    : `營收擴散低於 ${RLO}%：之後一年平均 ${sg(l.avg)}、上漲機率 ${l.up}%，沒有明顯優於全部期間。`);
  rAdvice.push('營收擴散「往上或往下穿越 50%」的轉折，回測結果好壞參半，==不建議當成買賣訊號==；它比較適合看「是否已在高峰區」。');
}

// 2000～2012 年檢驗：2026-12-25 一次性研究（分支 research-thermo-data），數字固定，不隨每年回測更新
const study = {
  date: '2026-12-25',
  advice: [
    '寬度低於 20%：2000～2012 年一年後平均 +11.3%（全部期間 +3.7%），仍優於平均；但**遇到大空頭會太早**：2000/7、2007/12 首次出現後，一年後大盤還跌了 45%、42%，途中最多再跌 49%。',
    '寬度低於 20%，==而且 VIX（美國恐慌指數）達 35 以上==：2000 年以來滿一年的 6 段（2001、2002、2008、2011、2020、2025），==一年後全部上漲==（+2%～+88%）；但**途中最多仍再跌 27%**，而且 2016、2018、2022 年的低點 VIX 沒到 35，會漏掉。寬度低於 20% 但 VIX 沒到 35 時，2000～2012 年一年後平均 −1.3%，**比平時還差**。',
    '融資餘額（含 ETF）一年增加 30% 以上（貪婪）：**之後一年報酬較差**（2000～2012 平均 −0.4%，全部期間 +3.7%；2013～2026 平均 +4.1%，全部期間 +15.3%），但==常提早出現==。',
    '寬度背離 10 點以上（指數創一年新高，多數股票卻沒跟上）：之後一年較差，但早期只出現過 2 段，==只能參考==。',
    '分批買和一次買的平均報酬差不多；等寬度回升到 25% 以上再買，大空頭時較安全，多頭時會少賺。',
  ],
};

const out = {
  date: new Date().toISOString().slice(0, 10), from: W[0].d, to: W[W.length - 1].d, years: +years.toFixed(1),
  stocks: idx.built, cold: COLD, hot: HOT, stats, coldEpisodes: coldEp, hotEpisodes: hotEp, advice, notes, study,
  revenue: RW.length >= 104 ? { from: RW[0].d, to: RW[RW.length - 1].d, low: RLO, high: RHI, stats: rStats, highEpisodes: rHiEp, lowEpisodes: rLoEp, advice: rAdvice } : null,
  breadth: BW.length ? { from: BW[0].d, to: BW[BW.length - 1].d, low: LOWB, stats: bStats, lowEpisodes: lowEp, advice: bAdvice } : null,
};
fs.writeFileSync(OUT, JSON.stringify(out, null, 1));
console.log(bAdvice.join('\n'));
console.log(rAdvice.join('\n'));
console.log(`回測完成（${out.date}）：${out.from}～${out.to}，${out.years} 年\n` + advice.join('\n') + '\n注意：\n' + notes.join('\n'));
