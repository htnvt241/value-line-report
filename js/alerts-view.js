// 盈再表「台股到價清單」：讀 GitHub Actions 每天算好的 data/tw-alerts.json
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const n1 = (v, d = 1) => (v == null ? '—' : (+v).toLocaleString('zh-TW', { minimumFractionDigits: d, maximumFractionDigits: d }));
const pc = (v) => (v == null ? '—' : `${(v * 100).toFixed(0)}%`);
const name = { PER: '本益比', IRR: 'IRR' };

// 景氣風險標示（tools/batch/cycle-risk.mjs 算好，只提醒，不影響合格條件）
const RISK_TXT = { hot: '🔥 獲利暴衝中', swing: '🎢 獲利大起大落', none: '—', na: '資料不足' };
function riskCell(k) {
  if (!k) return '<td class="l muted">—</td>';
  const x = (v) => (v == null ? '資料不足' : `${n1(v)} 倍`);
  const tip = `目前貴價÷過去 5 年中位數：${x(k.infl)}\n近 3 個月營收年增：${k.yoy == null ? '資料不足' : pc(k.yoy)}\n近 8 年貴價最高÷最低：${x(k.swing)}`;
  return `<td class="l${k.kind === 'na' || k.kind === 'none' ? ' muted' : ''}" title="${esc(tip)}">${RISK_TXT[k.kind] || '—'}</td>`;
}
function table(rows, kind) {
  const risk = kind !== 'sell';
  if (!rows.length) return '<p class="muted pad">目前沒有。</p>';
  return `<table class="atable"><thead><tr>
    <th>市值排名</th><th class="l">股票</th><th>收盤</th><th>淑價</th><th>貴價</th><th>預期報酬</th><th>方法</th>
    <th>盈再率</th><th>近3年最低配息率</th><th>常利（近四季，億）</th><th>市值（億）</th>${risk ? '<th class="l">景氣風險</th>' : ''}<th class="l">${kind === 'near' ? '未達條件' : '財報截至'}</th></tr></thead><tbody>
    ${rows.map((r) => `<tr>
      <td>${r.rank}</td>
      <td class="l"><a href="#" data-pick="${esc(r.id)}"><b>${esc(r.id)}</b> ${esc(r.name)}</a> <small class="muted">${esc(r.market)}</small></td>
      <td><b>${n1(r.close, r.close >= 1000 ? 0 : 2)}</b></td><td>${n1(r.cheap, r.cheap >= 1000 ? 0 : 2)}</td><td>${n1(r.pricey, r.pricey >= 1000 ? 0 : 2)}</td>
      <td class="${r.ret >= 0.15 ? 'ok' : r.ret < 0 ? 'bad' : ''}">${pc(r.ret)}</td><td>${name[r.method] || '—'}</td>
      <td>${pc(r.reinvest)}</td><td>${pc(r.payMin)}</td><td>${r.profitT == null ? '—' : n1(r.profitT / 100, 1)}</td><td>${n1(r.mcap, 0)}</td>
      ${risk ? riskCell(r.risk) : ''}<td class="l">${kind === 'near' ? `<span class="bad">${esc((r.fails || []).join('、'))}</span>` : esc(r.lastQ || '')}</td></tr>`).join('')}
    </tbody></table>`;
}

export async function renderAlerts(el, onPick) {
  el.innerHTML = '<p class="muted pad">讀取台股到價清單中…</p>';
  let d;
  try {
    const r = await fetch(`data/tw-alerts.json?t=${Date.now()}`);
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    d = await r.json();
  } catch (e) {
    el.innerHTML = `<p class="pad bad">到價清單還沒產生或讀取失敗（${esc(e.message)}）。清單由 GitHub 每 3 小時自動更新一次。</p>`;
    return;
  }
  const t = new Date(d.generatedAt).toLocaleString('zh-TW', { hour12: false });
  const pend = d.pending.length ? `<p class="muted">前 ${d.top} 名還有 ${d.pending.length} 檔財報尚未算完（首次建檔需要幾天，系統會分批自動補齊）。</p>` : '';
  const na = d.na.length ? `<p class="muted">無法估值（不列入）：${d.na.map((x) => `${esc(x.id)} ${esc(x.name)}`).join('、')}</p>` : '';
  el.innerHTML = `
    <section class="report alerts">
      <h2>台股盈再表到價清單 <small class="muted">市值前 ${d.top} 名（上市＋上櫃普通股）</small></h2>
      <p class="muted">收盤價日期：上市 ${esc(d.priceDate['上市'] || '—')}、上櫃 ${esc(d.priceDate['上櫃'] || '—')}｜清單產生時間 ${esc(t)}｜已算出 ${d.covered}／${d.top} 檔</p>
      ${pend}
      <h3 class="zone-h cheap">買點：合格（${d.buy.length} 檔）</h3>
      <p class="muted">洪瑞泰盈再表「合格」條件：股價 ≤ 淑價（預期報酬 ≥ 15%）、盈再率 &lt; 80%、近 3 年配息率都 &gt; 40%、近四季常利 &gt; 5 億、上市滿 2 年。</p>
      <p class="muted">景氣風險（只提醒，不影響合格條件；滑鼠移到標示上看數字）：🔥 獲利暴衝中＝目前貴價是過去 5 年中位數的 2 倍以上，且近 3 個月營收年增 50% 以上，淑價可能被高估；🎢 獲利大起大落＝近 8 年貴價最高是最低的 15 倍以上，淑價較不可靠。無法分辨景氣循環和真正的成長，沒有標示也不代表安全。</p>
      ${table(d.buy, 'buy')}
      <h3 class="zone-h">股價 ≤ 淑價，但未達合格條件（${d.near.length} 檔，參考用）</h3>
      ${table(d.near, 'near')}
      <h3 class="zone-h pricey">賣點：股價 ≥ 貴價（${d.sell.length} 檔）</h3>
      <p class="muted">貴價＝預期報酬 0%。依預期報酬由低到高排列。</p>
      ${table(d.sell, 'sell')}
      ${na}
      <p class="muted">點股票名稱可加入查詢紀錄、看完整盈再表。僅供研究參考，不構成投資建議。</p>
    </section>`;
  el.querySelectorAll('[data-pick]').forEach((a) => a.addEventListener('click', (e) => { e.preventDefault(); onPick(a.dataset.pick); }));
}
