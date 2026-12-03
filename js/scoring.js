import { SCORING } from './config.js?v=202612031146';
import { isNum, clamp } from './util.js?v=202612031146';

const lin = (v, bad, good) => clamp((v - bad) / (good - bad), 0, 1);

// 嚴格模式：面向裡任一指標「資料不足」→ 該面向不給分；任一面向不給分 → 總分不給分。
// 「不適用」的指標（例如金融業的負債比）不算資料不足，直接略過、由同面向其他指標補權重。
export function score(S) {
  const na = new Set(S.na || []);
  let missingCount = 0;
  const set = S.financial ? SCORING.financialDimensions : SCORING.dimensions;
  const dims = set.map((d) => {
    const metrics = d.metrics.map((m) => {
      const v = S[m.key];
      const status = na.has(m.key) ? 'na' : isNum(v) ? 'ok' : 'missing';
      if (status === 'missing') missingCount++;
      return { ...m, value: v, status, text: (S.text || {})[m.key], pts: status === 'ok' ? lin(v, m.bad, m.good) : null };
    });
    const max = 100 / set.length;
    const missing = metrics.filter((m) => m.status === 'missing').length;
    const used = metrics.filter((m) => m.status === 'ok');
    let ratio = null, status = 'ok';
    if (missing) status = 'missing';
    else if (!used.length) status = 'na';
    else {
      const w = used.reduce((s, m) => s + m.weight, 0);
      ratio = used.reduce((s, m) => s + m.pts * m.weight, 0) / w;
    }
    return { key: d.key, name: d.name, metrics, status, missing, score: ratio === null ? null : ratio * max, max, stars: ratio === null ? null : Math.max(1, Math.round(ratio * 5)) };
  });
  const scored = dims.filter((d) => d.status === 'ok');
  const anyMissing = dims.some((d) => d.status === 'missing');
  const total = !anyMissing && scored.length
    ? Math.round((scored.reduce((s, d) => s + d.score, 0) / scored.reduce((s, d) => s + d.max, 0)) * 100) : null;
  const g = isNum(total) ? SCORING.grades.find((x) => total >= x.min) : null;
  return {
    dims, total, missingCount, financial: !!S.financial,
    grade: g ? g.grade : '—',
    gradeLabel: g ? g.label : `資料不足（缺 ${missingCount} 項）`,
  };
}
