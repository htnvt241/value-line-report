// 日間／夜間：<html data-theme>，記在這台瀏覽器（index.html 開頭先讀一次，避免閃白）
// 鍵名用 vlTheme，不和同網址的其他網站（均線發散突破用 theme）互相影響
const root = document.documentElement;
export const isDark = () => root.dataset.theme === 'dark';
const subs = [];
export const onTheme = (f) => subs.push(f);
function apply(dark) {
  root.dataset.theme = dark ? 'dark' : 'light';
  document.querySelectorAll('.theme').forEach((b) => { b.querySelector('.lbl').textContent = dark ? '夜間' : '日間'; b.setAttribute('aria-checked', dark); });
  subs.forEach((f) => f(dark));
}
export function initTheme(btn) {
  apply(isDark());
  btn.addEventListener('click', () => { const d = !isDark(); try { localStorage.setItem('vlTheme', d ? 'dark' : 'light'); } catch {} apply(d); });
  // 列印一律用日間顏色，印完再換回來
  let was = false;
  window.addEventListener('beforeprint', () => { was = isDark(); if (was) apply(false); });
  window.addEventListener('afterprint', () => { if (was) apply(true); was = false; });
}
