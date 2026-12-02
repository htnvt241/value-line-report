import { SCORING } from './config.js';
import { isNum, clamp } from './util.js';

const lin = (v, bad, good) => clamp((v - bad) / (good - bad), 0, 1);

export function score(S) {
  const dims = SCORING.dimensions.map((d) => {
    const metrics = d.metrics.map((m) => {
      const v = S[m.key];
      return { ...m, value: v, pts: isNum(v) ? lin(v, m.bad, m.good) : null };
    });
    const used = metrics.filter((m) => m.pts !== null);
    const w = used.reduce((s, m) => s + m.weight, 0);
    const ratio = w ? used.reduce((s, m) => s + m.pts * m.weight, 0) / w : null;
    const max = 100 / SCORING.dimensions.length;
    return { key: d.key, name: d.name, metrics, score: ratio === null ? null : ratio * max, max, stars: ratio === null ? null : Math.max(1, Math.round(ratio * 5)) };
  });
  const valid = dims.filter((d) => d.score !== null);
  // 四捨五入到整數再分級，避免畫面顯示 80 卻被判成 B
  const total = valid.length ? Math.round((valid.reduce((s, d) => s + d.score, 0) / valid.reduce((s, d) => s + d.max, 0)) * 100) : null;
  const g = isNum(total) ? SCORING.grades.find((x) => total >= x.min) : null;
  return { dims, total, grade: g ? g.grade : '—', gradeLabel: g ? g.label : '資料不足', missingDims: dims.length - valid.length };
}
