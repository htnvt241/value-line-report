export const DAY = 86400000;
export const toDate = (s) => new Date(s + 'T00:00:00Z');
export const isoDate = (d) => d.toISOString().slice(0, 10);
export const daysBetween = (a, b) => Math.round((toDate(b) - toDate(a)) / DAY);
export const addDays = (s, n) => isoDate(new Date(toDate(s).getTime() + n * DAY));
export const near = (a, b, tol = 7) => a && b && Math.abs(daysBetween(a, b)) <= tol;

export const isNum = (v) => typeof v === 'number' && isFinite(v);
export const sum = (arr) => {
  if (!arr.length || arr.some((v) => !isNum(v))) return null;
  return arr.reduce((a, b) => a + b, 0);
};
export const div = (a, b) => (isNum(a) && isNum(b) && b !== 0 ? a / b : null);
export const sub = (a, b) => (isNum(a) && isNum(b) ? a - b : null);
export const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
export const median = (arr) => {
  const a = arr.filter(isNum).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = Math.floor(a.length / 2);
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
};
export const mean = (arr) => {
  const a = arr.filter(isNum);
  return a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
};
export const quantile = (arr, q) => {
  const a = arr.filter(isNum).sort((x, y) => x - y);
  if (!a.length) return null;
  const pos = (a.length - 1) * q;
  const lo = Math.floor(pos), hi = Math.ceil(pos);
  return a[lo] + (a[hi] - a[lo]) * (pos - lo);
};
export const cagr = (first, last, years) => {
  if (!isNum(first) || !isNum(last) || first <= 0 || last <= 0 || years <= 0) return null;
  return Math.pow(last / first, 1 / years) - 1;
};
export const growth = (prev, cur) => (isNum(prev) && isNum(cur) && prev > 0 ? cur / prev - 1 : null);

// ===== 顯示格式 =====
const nf = (d) => new Intl.NumberFormat('zh-TW', { minimumFractionDigits: d, maximumFractionDigits: d });
export const fmt = {
  num: (v, d = 2) => (isNum(v) ? nf(d).format(v) : '—'),
  pct: (v, d = 1) => (isNum(v) ? nf(d).format(v * 100) + '%' : '—'),
  x: (v, d = 2) => (isNum(v) ? nf(d).format(v) : '—'),
  int: (v) => (isNum(v) ? nf(0).format(v) : '—'),
  mil: (v, d = 0) => (isNum(v) ? nf(d).format(v / 1e6) : '—'),   // 百萬
  yi: (v, d = 1) => (isNum(v) ? nf(d).format(v / 1e8) : '—'),     // 億
};
