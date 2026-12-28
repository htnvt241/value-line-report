#!/usr/bin/env python3
"""(A) 毛利率、營益率「8 季新高／新低」有沒有用；(B) 月營收把 1、2 月合併平均後，訊號有沒有變好。只讀既有檔案，不用 FinMind。
用法（在 repo 根目錄）：python3 tools/research/high-low-test.py <tw-earnings 資料夾> <tw-stock-data 資料夾>
規則（跑之前寫定）
- 股價、進場、報酬算法同 chart-factor-test.py：季報用法定期限日、月營收用次月 11 日，之後第一個週收盤買進；不含股利
- (A) 新高／新低規則同 tw-earnings：嚴格高於（低於）前 7 季、8 季齊全、新高 ≥ 0；和同一季其他有 8 季資料的公司比
  有效標準：26 週平均差方向正確（新高為正、新低為負）、Newey-West |t| ≥ 2，且 2020Q2 以前、2020Q3 以後兩段方向都正確
  再檢查：同時控制「營益率比去年同期增減、營收加速、先前 13 週漲幅」後還剩多少（圖上已有 ▲▼，看圈圈有沒有多給資訊）
- (B) 合併：同一年 1、2 月都公布後，兩個月都改用平均值；只有 1 月時先用原值。比較合併前後的
  營收加速（3 月年增率 > 12 月年增率）、創 12 個月新高、創 12 個月新低，13 週平均差；並單獨看訊號月份 1、2、3、4 月
"""
import sys
import numpy as np, pandas as pd
TS = sys.argv[2].rstrip('/')
s = open('tools/research/chart-factor-test.py', encoding='utf-8').read()
exec(s[:s.index("pd.set_option")])
pd.set_option('display.width', 220, 'display.unicode.east_asian_width', True)

def nw(v, L):
    v = np.array(v); e = v - v.mean(); n = len(v)
    return v.mean() * 100, v.mean() / ((e @ e / n + sum(2 * (1 - l / (L + 1)) * (e[l:] @ e[:-l]) / n for l in range(1, L + 1))) / n) ** .5

def diffs(t, m, h, least=5):
    o = []; y = t.dropna(subset=[h])
    for k, g in y.groupby('k'):
        q = m[g.index]; a, b = g[h][q], g[h][~q]
        if len(a) >= least and len(b) >= 20: o.append((k, a.mean() - b.mean(), a.median() - b.median(), len(a)))
    return pd.DataFrame(o, columns=['k', 'd', 'md', 'n'])

# ===== (A) =====
def ext(at, k):
    v = [at.get(back(k, n)) for n in range(8)]
    if None in v: return None
    return 'H' if v[0] >= 0 and all(v[0] > x for x in v[1:]) else 'L' if all(v[0] < x for x in v[1:]) else '-'
out = []
for i in F:
    try: j = json.load(open(f'{TS}/data/financials/co/{i}.json'))
    except FileNotFoundError: continue
    ix = {f: n for n, f in enumerate(j['fields'])}
    mg = lambda f: {k: v[ix[f]] / v[ix['rev']] for k, v in j['q'].items() if v[ix[f]] is not None and (v[ix['rev']] or 0) > 0}
    g, o = mg('gp'), mg('op'); m = dict(F[i].get('mr') or [])
    for k in o:
        xo, xg = ext(o, k), ext(g, k)
        if xo is None or xg is None: continue
        d = deadline(k); ym = max((x for x in m if pm(x, -1) + '-11' <= d), default=None); acc = np.nan
        if ym:
            f = lambda n: [[m.get(pm(ym, x + z)) for x in range(n)] for z in (0, 12)]
            y = [sum(p) / sum(q) - 1 if None not in p + q and sum(q) > 0 else np.nan for p, q in (f(3), f(12))]; acc = y[0] - y[1]
        out.append(dict(id=i, k=k, ind=F[i].get('ind') or '', g=xg, o=xo, dom=o[k] - o[back(k, 4)], acc=acc, pre=ret(i, d, -13, 0), pre52=ret(i, d, -52, 0),
                        r13=ret(i, d, 0, 13), r26=ret(i, d, 0, 26), r52=ret(i, d, 0, 52), cap=cap(i, d)))
t = pd.DataFrame(out); t['cr'] = t.groupby('k').cap.rank(ascending=False)
print(f'(A) {len(t)} 筆 {t.id.nunique()} 檔 {t.k.min()}～{t.k.max()}')
G = {'毛利率新高': t.g == 'H', '營益率新高': t.o == 'H', '兩率新高': (t.g == 'H') & (t.o == 'H'), '毛利率新低': t.g == 'L', '營益率新低': t.o == 'L', '兩率新低': (t.g == 'L') & (t.o == 'L')}
R = []
for n, m in G.items():
    d = diffs(t, m, 'r26'); a, b = d[d.k <= '2020Q2'].d, d[d.k > '2020Q2'].d
    mean, tv = nw(d.d, 2); z = t[m].dropna(subset=['r26']); u = t[~m].dropna(subset=['r26'])
    R.append({'訊號': n, '件數': d.n.sum(), '期數': len(d), '26週平均差': mean, 't': tv, '中位差': d.md.mean() * 100, '勝出期': (d.d > 0).sum(), '前段': a.mean() * 100, '後段': b.mean() * 100,
              '13週': diffs(t, m, 'r13').d.mean() * 100, '52週': diffs(t, m, 'r52').d.mean() * 100, '前200名': diffs(t[t.cr <= 200], m[t.cr <= 200], 'r26').d.mean() * 100,
              '上漲%': (z.r26 > 0).mean() * 100, '其他上漲%': (u.r26 > 0).mean() * 100, '公布前52週差': diffs(t, m, 'pre52').d.mean() * 100})
print(pd.DataFrame(R).round(1).to_string(index=False))
def reg(cols, L=2):
    B = []
    for k, g in t.dropna(subset=['r26', 'acc', 'pre', 'dom']).groupby('k'):
        if len(g) < 100: continue
        A = np.c_[(np.ones(len(g)), *[c(g) for c in cols])].astype(float) if False else np.column_stack([np.ones(len(g))] + [np.asarray(c(g), float) for c in cols])
        B.append(np.linalg.lstsq(A, g.r26.clip(upper=g.r26.quantile(.98)).values, rcond=None)[0][1:])
    B = np.array(B); return [tuple(round(x, 1) for x in nw(B[:, j], L)) for j in range(B.shape[1])], len(B)
rk = lambda c: (lambda g: g[c].rank(pct=True) - .5)
for a, b, nm in (('H', 'L', ''),):
    for f, w in (('g', '毛利率'), ('o', '營益率')):
        print(w, '迴歸［新高, 新低］單獨（去極端值）', reg([lambda g: g[f] == 'H', lambda g: g[f] == 'L']))
        print(w, '迴歸［新高, 新低, 營益率年增減, 營收加速, 前13週漲幅］', reg([lambda g: g[f] == 'H', lambda g: g[f] == 'L', rk('dom'), rk('acc'), rk('pre')]))
print('排除營建後 兩率新高／新低 26週', [round(diffs(t[~t.ind.str.contains('建材|營造')], m[~t.ind.str.contains('建材|營造')], 'r26').d.mean() * 100, 1) for m in (G['兩率新高'], G['兩率新低'])])
print('營益率新高但比去年同期低的比例', ((t.o == 'H') & (t.dom <= 0)).sum(), '／', (t.o == 'H').sum())

# ===== (B) =====
out = []
for i in F:
    if '金融' in (F[i].get('ind') or ''): continue
    m = dict(F[i].get('mr') or [])
    for k in sorted(m):
        if k < '2014-01': continue
        def adj(x):  # 站在 k 月公布後，x 月的合併值
            if x[5:] in ('01', '02'):
                a, b = m.get(x[:5] + '01'), m.get(x[:5] + '02')
                if x[:5] + '02' <= k and a is not None and b is not None: return (a + b) / 2
            return m.get(x)
        r = {'id': i, 'k': k, 'mo': k[5:]}
        for nm, get in (('原', m.get), ('併', adj)):
            y = lambda n: (lambda a, b: sum(a) / sum(b) - 1 if None not in a + b and sum(b) > 0 else np.nan)([get(pm(k, x)) for x in range(n)], [get(pm(k, x + 12)) for x in range(n)])
            l = [get(pm(k, x)) for x in range(12)]; r[nm + '加速'] = y(3) - y(12)
            r[nm + '新高'] = np.nan if None in l else float(l[0] > 0 and l[0] >= max(l)); r[nm + '新低'] = np.nan if None in l else float(l[0] <= min(l) and l[0] < max(l))
        d = pm(k, -1) + '-11'; r['r13'] = ret(i, d, 0, 13); r['r26'] = ret(i, d, 0, 26); out.append(r)
t = pd.DataFrame(out); print(f'\n(B) {len(t)} 筆 {t.id.nunique()} 檔 {t.k.min()}～{t.k.max()}')
R = []
for f in ('加速', '新高', '新低'):
    for nm in ('原', '併'):
        x = t.dropna(subset=[nm + f]); m = x[nm + f] > 0; d = diffs(x, m, 'r13')
        row = {'訊號': nm + f, '件數': d.n.sum(), '期數': len(d), '13週平均差': nw(d.d, 3)[0], 't': nw(d.d, 3)[1], '中位差': d.md.mean() * 100, '勝出': (d.d > 0).sum(), '26週': diffs(x, m, 'r26').d.mean() * 100}
        for mo in ('01', '02', '03', '04'):
            q = d[d.k.str[5:] == mo]; row[mo + '月'] = q.d.mean() * 100; row[mo + '件'] = q.n.sum()
        q = d[~d.k.str[5:].isin(['01', '02', '03', '04'])]; row['其他月'] = q.d.mean() * 100; R.append(row)
print(pd.DataFrame(R).round(1).to_string(index=False))
for f in ('加速', '新高', '新低'):
    a, b = t['原' + f] > 0, t['併' + f] > 0
    print(f, '訊號不同的筆數', int((a != b).sum()), {mo: int((a != b)[t.mo == mo].sum()) for mo in sorted(t.mo.unique())}, '新低出現在 1～2 月的比例' if f == '新低' else '', round(a[t.mo.isin(['01', '02'])].sum() / a.sum() * 100) if f == '新低' else '', round(b[t.mo.isin(['01', '02'])].sum() / b.sum() * 100) if f == '新低' else '')
# 四月：兩種算法判斷不同的公司，誰對
x = t[(t.mo == '04')].dropna(subset=['r13', '原加速', '併加速']); a, b = x['原加速'] > 0, x['併加速'] > 0
ex = x.r13 - x.groupby('k').r13.transform('mean')
print('4 月 只有合併後才加速：超額', round(ex[~a & b].mean() * 100, 1), (~a & b).sum(), '；合併後不再加速：', round(ex[a & ~b].mean() * 100, 1), (a & ~b).sum())
