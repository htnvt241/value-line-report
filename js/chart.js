// 價值線圖（年報版 / 季報版）與右側資訊欄
import { fmt, isNum, addDays } from './util.js?v=202612021534';

const CONS_PE = 15; // 保守線倍數：EPS × 15
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// 某期間的股價高低：用月資料，月份中點落在期間內就算
function hiLo(monthly, start, end) {
  const ms = monthly.filter((m) => { const mid = m.ym + '-15'; return mid >= start && mid <= end; });
  if (!ms.length) return {};
  return { hi: Math.max(...ms.map((m) => m.high).filter(isNum)), lo: Math.min(...ms.map((m) => m.low).filter(isNum)) };
}

// ===== 年報版資料：每個會計年度一格 =====
export function annualSeries(stock, A, est, S) {
  const acts = A.slice(-10);
  const slots = acts.map((a) => ({ label: String(a.fy), start: a.start, end: a.end, cf: a.cfPS, eps: a.eps, est: false }));
  let prevEnd = acts.length ? acts[acts.length - 1].end : null;
  for (const y of est.years) {
    const start = addDays(prevEnd, 1), end = addDays(prevEnd, stock.market === 'TW' ? 365 : 364);
    slots.push({ label: String(y.fy), start, end, cf: y.cfPS, eps: y.eps, est: true });
    prevEnd = end;
  }
  for (const s of slots) Object.assign(s, hiLo(stock.monthly, s.start, s.end));
  return { slots, mult: S.cfMult, multRaw: S.cfMultRaw, mode: 'annual' };
}

// ===== 季報版資料：近 10 季 + 2 季推估，用「近四季」數字 =====
export function quarterlySeries(stock, Q, QE, S) {
  const all = [...Q.slice(-11), ...QE.slice(0, 2)];
  const slots = [];
  for (let i = 1; i < all.length; i++) {
    const q = all[i], p = all[i - 1];
    const lab = `${q.end.slice(2, 4)}/${+q.end.slice(5, 7)}${q.est ? 'E' : ''}`;
    slots.push({ label: lab, start: addDays(p.end, 1), end: q.end, cf: q.cfTTMps, eps: q.epsTTM, est: !!q.est });
  }
  for (const s of slots) Object.assign(s, hiLo(stock.monthly, s.start, s.end));
  return { slots, mult: S.cfMult, multRaw: S.cfMultRaw, mode: 'quarterly' };
}

// ===== 畫圖 =====
// 畫出實際像素大小的圖（W、H 由外框量測而來），文字不會被拉伸變形
export function chartPlot(stock, series, S, W = 900, H = 400) {
  const { slots, mult } = series;
  if (!slots.length) return '<div class="muted">資料不足，無法畫圖</div>';
  const L = 14, R = 48, T = 14, B = 30;
  const n = slots.length, slotW = (W - L - R) / n;
  const xc = (i) => L + slotW * (i + 0.5);
  for (const s of slots) {
    s.vl = isNum(s.cf) && isNum(mult) && s.cf > 0 ? s.cf * mult : null;
    s.cons = isNum(s.eps) && s.eps > 0 ? s.eps * CONS_PE : null;
  }
  const price = S.price, pDate = S.priceDate;
  const vals = slots.flatMap((s) => [s.hi, s.lo, s.vl, s.cons]).concat([price]).filter((v) => isNum(v) && v > 0);
  if (!vals.length) return '<div class="muted">資料不足，無法畫圖</div>';
  const lo = Math.min(...vals) * 0.8, hi = Math.max(...vals) * 1.45;
  const y = (v) => T + (1 - (Math.log(v) - Math.log(lo)) / (Math.log(hi) - Math.log(lo))) * (H - T - B);

  // 背景：推估區
  const firstEst = slots.findIndex((s) => s.est);
  let g = '';
  if (firstEst >= 0) {
    const x0 = L + slotW * firstEst;
    g += `<rect x="${x0}" y="${T}" width="${W - R - x0}" height="${H - T - B}" class="est-bg"/><text x="${W - R - 6}" y="${H - B - 8}" class="est-tx" text-anchor="end">預估</text>`;
  }
  // 對數刻度
  const mag = Math.pow(10, Math.floor(Math.log10(lo)));
  for (let p = mag; p <= hi * 10; p *= 10) for (const k of [1, 2, 3, 5, 7]) {
    const v = p * k; if (v < lo || v > hi) continue;
    if ((k === 3 || k === 7) && hi / lo > 30) continue;
    g += `<line x1="${L}" x2="${W - R}" y1="${y(v)}" y2="${y(v)}" class="grid"/><text x="${W - R + 6}" y="${y(v) + 4}" class="axis">${fmt.num(v, v < 10 ? 1 : 0)}</text>`;
  }
  // 橫軸標籤
  const every = n > 14 ? 2 : 1;
  slots.forEach((s, i) => { if (i % every === 0 || i === n - 1) g += `<text x="${xc(i)}" y="${H - 10}" class="axis" text-anchor="middle">${esc(s.label)}</text>`; });
  // 高低價區間
  const bw = Math.min(26, slotW * 0.32);
  slots.forEach((s, i) => {
    if (isNum(s.hi) && isNum(s.lo)) {
      const h = Math.max(2, y(s.lo) - y(s.hi));
      g += `<rect x="${xc(i) - bw / 2}" y="${y(s.hi)}" width="${bw}" height="${h}" class="hl-bar"/>`;
      g += `<rect x="${xc(i) - bw / 2 - 6}" y="${y(s.hi) - 6}" width="${bw + 12}" height="${h + 12}" class="hl-hit" data-i="${i}"/>`;
    }
  });
  // 最新收盤點的位置（先算好，讓文字標籤避開它和高低價柱）
  let dot = null;
  if (isNum(price) && pDate) {
    let i = slots.findIndex((s) => pDate >= s.start && pDate <= s.end);
    if (i < 0) i = pDate > slots[n - 1].end ? n - 1 : 0;
    const s = slots[i];
    const frac = Math.min(0.95, Math.max(0.05, (new Date(pDate) - new Date(s.start)) / (new Date(s.end) - new Date(s.start) || 1)));
    dot = { x: L + slotW * (i + frac), y: y(price) };
  }
  // 文字標籤避免互相重疊：依序嘗試候選位置，挑第一個不撞到已放好標籤的
  const placed = [];
  const hit = (r) => placed.some((q) => r.x < q.x + q.w && r.x + r.w > q.x && r.y < q.y + q.h && r.y + r.h > q.y);
  const place = (cands, w, h) => {
    for (const c of cands) {
      const r = { x: c.anchor === 'end' ? c.x - w : c.anchor === 'middle' ? c.x - w / 2 : c.x, y: c.y - h + 3, w, h };
      if (!hit(r) && r.y > T && r.y + r.h < H - B) { placed.push(r); return c; }
    }
    const c = cands[0];
    placed.push({ x: c.x - w, y: c.y - h, w, h });
    return c;
  };
  const tw = (txt, size) => String(txt).length * size * 0.62;
  slots.forEach((s, i) => { if (isNum(s.hi) && isNum(s.lo)) placed.push({ x: xc(i) - bw / 2, y: y(s.hi), w: bw, h: Math.max(2, y(s.lo) - y(s.hi)) }); });
  const dotRect = dot ? { x: dot.x - 7, y: dot.y - 7, w: 14, h: 14 } : null;
  if (dotRect) placed.push(dotRect);

  // 線：實際＝實線，推估＝虛線＋空心點＋數字
  const line = (key, cls, labelAbove) => {
    const pts = slots.map((s, i) => ({ i, v: s[key], est: s.est })).filter((p) => isNum(p.v));
    if (!pts.length) return '';
    const act = pts.filter((p) => !p.est), est = pts.filter((p) => p.est);
    const path = (arr) => arr.map((p, k) => `${k ? 'L' : 'M'}${xc(p.i).toFixed(1)},${y(p.v).toFixed(1)}`).join('');
    let out = act.length > 1 ? `<path d="${path(act)}" class="${cls}"/>` : '';
    if (est.length) {
      out += `<path d="${path(act.length ? [act[act.length - 1], ...est] : est)}" class="${cls} dash"/>`;
      for (const p of est) {
        const cx = xc(p.i), cy = y(p.v), txt = fmt.num(p.v, p.v < 10 ? 2 : 0), w = tw(txt, 12);
        placed.push({ x: cx - 5, y: cy - 5, w: 10, h: 10 });
        const up = { x: cx - 8, y: cy - 8, anchor: 'end' }, dn = { x: cx - 8, y: cy + 17, anchor: 'end' };
        const upR = { x: cx + 8, y: cy - 8, anchor: 'start' }, dnR = { x: cx + 8, y: cy + 17, anchor: 'start' };
        const rt = { x: cx + 9, y: cy + 4, anchor: 'start' }, lf = { x: cx - 9, y: cy + 4, anchor: 'end' };
        const c = place(labelAbove ? [up, upR, rt, lf, dn, dnR] : [dn, dnR, rt, lf, up, upR], w, 14);
        out += `<circle cx="${cx}" cy="${cy}" r="4.5" class="${cls}-pt"/>`;
        out += `<text x="${c.x}" y="${c.y}" class="${cls}-lb" text-anchor="${c.anchor}">${txt}</text>`;
      }
    }
    return out;
  };
  g += line('cons', 'cons', false) + line('vl', 'vl', true);

  // 最新收盤：橘點（放在所屬期間格內的相對位置）
  if (dot) {
    const px = dot.x;
    const md = `${+pDate.slice(5, 7)}/${+pDate.slice(8, 10)}`;
    const py = y(price), txt = fmt.num(price), w = Math.max(tw(txt, 13), tw(md + ' 收盤', 11)) + 4;
    // 候選位置：下方、上方、左方、右方（兩行字一起放）
    const cands = [
      { x: px, y: py + 22, anchor: 'middle' }, { x: px, y: py + 42, anchor: 'middle' }, { x: px, y: py - 24, anchor: 'middle' },
      { x: px - 10, y: py, anchor: 'end' }, { x: px + 10, y: py, anchor: 'start' }, { x: px, y: py + 62, anchor: 'middle' },
    ];
    placed.splice(placed.indexOf(dotRect), 1); // 收盤點本身不擋自己的標籤
    let c = cands[0];
    for (const k of cands) {
      const r = { x: k.anchor === 'end' ? k.x - w : k.anchor === 'middle' ? k.x - w / 2 : k.x, y: k.y - 13, w, h: 30 };
      if (!hit(r) && r.y > T && r.y + r.h < H - B) { c = k; break; }
    }
    g += `<circle cx="${px}" cy="${py}" r="6" class="last-pt"/>
      <text x="${c.x}" y="${c.y}" class="last-lb" text-anchor="${c.anchor}">${txt}</text>
      <text x="${c.x}" y="${c.y + 14}" class="last-sub" text-anchor="${c.anchor}">${md} 收盤</text>`;
  }

  return `<svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" class="chart" role="img" aria-label="股價與價值線">${g}</svg>`;
}

// 圖例 + 放圖的空位（圖在版面排好後才依實際大小畫上去）
export function chartFrame(stock, series) {
  const { mult, mode } = series;
  const unit = stock.currency === 'TWD' ? '元' : '美元';
  const ttm = mode === 'quarterly' ? '（近四季）' : '';
  const legend = `<div class="chart-legend">
    <b>圖例（對數刻度，${unit}${stock.market === 'US' ? '，已還原分割' : ''}）</b>
    <div><span class="lg vl"></span>價值線＝每股現金流${ttm} × ${isNum(mult) ? mult : '—'}（十年中位倍數）</div>
    <div><span class="lg cons"></span>保守線＝每股盈餘${ttm} × ${CONS_PE}</div>
    <div><span class="lg bar"></span>${mode === 'quarterly' ? '季度' : '年度'}高低價區間　<span class="lg dot"></span>最新收盤　空心點＝預估</div>
    <small>每股現金流＝(稅後淨利＋折舊攤銷) ÷ 股數${stock.market === 'US' ? '；財務數字依會計年度' : ''}</small>
  </div>`;
  return `<div class="chart-box">${legend}<div class="chart-slot" data-mode="${mode}"></div></div>`;
}

// ===== 右側資訊欄 =====
function starStr(n) { return isNum(n) ? '★'.repeat(n) + '☆'.repeat(5 - n) : '—'; }

export function scoreBoxHTML(S, sc, title = '評分', sub = null) {
  if (sub === null) sub = S.financial ? '金融業標準' : '★ 越多越好';
  const notes = S.financial ? {
    profit: `ROE ${fmt.pct(S.roeTTM)}；ROA ${fmt.pct(S.roaTTM, 2)}`,
    growth: `5年淨值 CAGR ${fmt.pct(S.bvpsCagr5)}`,
    safety: `權益÷資產 ${fmt.pct(S.equityRatio)}`,
    value: `PB÷5年中位 ${fmt.x(S.pbVsHist)}`,
    dividend: `殖利率 ${fmt.pct(S.yieldTTM)}`,
  } : {
    profit: S.negEquity ? `權益為負；營益率 ${fmt.pct(S.opMarginTTM)}` : `ROE ${fmt.pct(S.roeTTM)}`,
    growth: `3年營收 CAGR ${fmt.pct(S.revCagr3)}`,
    safety: S.financial ? `近5年 FCF 正 ${fmt.int(S.fcfPosYears)} 年` : `負債比 ${fmt.pct(S.debtRatio)}`,
    value: `PE÷5年中位 ${fmt.x(S.peVsHist)}`,
    dividend: `近5年配息 ${fmt.int(S.divYears)} 年`,
  };
  return `<div class="side-box"><div class="side-h">${title} <small>${sub}</small></div>
    ${sc.dims.map((d) => `<div class="sr"><span class="sr-n">${d.name}</span><span class="stars">${d.status === 'missing' ? '<em class="nodata">資料不足</em>' : d.status === 'na' ? '<em class="nodata">不適用</em>' : starStr(d.stars)}</span><span class="sr-note">${esc(notes[d.key] || '')}</span></div>`).join('')}
    <div class="sr total"><span class="sr-n">總分</span><span>${isNum(sc.total) ? sc.total : '—'} / 100</span><span class="sr-note">${isNum(sc.total) ? `等級 ${sc.grade}（${sc.gradeLabel}）` : sc.gradeLabel}</span></div></div>`;
}

export function sideHTML(stock, S, sc, est) {
  const score = scoreBoxHTML(S, sc);
  const lt = est.longTerm;
  const scen = lt && lt.scenarios ? `<div class="side-box"><div class="side-h">3–5 年後情境估值 <small>${esc(lt.label)}，4 年</small></div>
    <table class="side-t"><tr><th></th><th>EPS</th><th>本益比</th><th>目標價</th><th>年化*</th></tr>
    ${lt.scenarios.map((x) => `<tr><th>${x.name}</th><td>${fmt.num(x.eps, x.eps < 10 ? 2 : 1)}</td><td>${fmt.x(x.pe, 0)}x</td><td>${fmt.num(x.target, x.target < 100 ? 1 : 0)}</td><td class="${x.annual >= 0 ? 'pos' : 'neg'}">${x.annual >= 0 ? '+' : ''}${fmt.pct(x.annual, 0)}</td></tr>`).join('')}
    </table><small class="side-foot">*含股利年化報酬，以 ${fmt.num(S.price)} 起算。EPS 成長率：樂觀 ${fmt.pct(lt.scenarios[0].g, 0)}／基本 ${fmt.pct(lt.scenarios[1].g, 0)}／悲觀 ${fmt.pct(lt.scenarios[2].g, 0)}；本益比：近5年最高／中位／最低</small></div>` : '';

  const p = perf(stock);
  const perfBox = p ? `<div class="side-box"><div class="side-h">股價表現 <small>至 ${esc(p.asOf)}，未含股利</small></div>
    ${p.rows.map(([k, v, raw]) => `<div class="pr"><span>${k}</span><b class="${isNum(raw) ? (raw >= 0 ? 'pos' : 'neg') : ''}">${v}</b></div>`).join('')}</div>` : '';
  return `<aside class="side">${score}${scen}${perfBox}</aside>`;
}

function perf(stock) {
  const ms = stock.monthly, price = stock.price, d = stock.priceDate;
  if (!ms.length || !isNum(price) || !d) return null;
  const year = +d.slice(0, 4);
  const yearEnd = (y) => { const m = ms.filter((x) => x.ym <= `${y}-12`).pop(); return m && m.ym.startsWith(String(y)) ? m.close : null; };
  const chg = (base) => (isNum(base) && base > 0 ? price / base - 1 : null);
  const last12 = ms.filter((m) => m.ym > `${year - 1}-${d.slice(5, 7)}`);
  const hi52 = last12.length ? Math.max(...last12.map((m) => m.high)) : null;
  const lo52 = last12.length ? Math.min(...last12.map((m) => m.low)) : null;
  const sgn = (v) => (isNum(v) ? (v >= 0 ? '+' : '') + fmt.pct(v) : '—');
  const ytd = chg(yearEnd(year - 1)), fromHi = chg(hi52), y3 = chg(yearEnd(year - 3)), y5 = chg(yearEnd(year - 5));
  return {
    asOf: `${+d.slice(5, 7)}/${+d.slice(8, 10)}`,
    rows: [
      ['年初至今', sgn(ytd), ytd],
      [`距 52 週高點 ${fmt.num(hi52)}`, sgn(fromHi), fromHi],
      ['52 週區間', `${fmt.num(lo52)}–${fmt.num(hi52)}`, null],
      [`自 ${year - 3} 年底`, sgn(y3), y3],
      [`自 ${year - 5} 年底`, sgn(y5), y5],
    ],
  };
}
