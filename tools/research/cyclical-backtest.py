#!/usr/bin/env python3
"""景氣循環股檢查回測（只讀 data/ 既有檔案，不用 FinMind）。用法：在 repo 根目錄執行 python3 tools/research/cyclical-backtest.py
樣本：data/thermo-index.json 每週「當時市值前 300 名、股價 ≤ 淑價」的股票；看 52／104 週後股價漲跌（不含股利），並與加權指數比。
標記「循環高峰風險」：近 8 年貴價 最高÷最低 ≥ 門檻，或（目前貴價 ≥ 過去 5 年中位數 2 倍，且近 3 個月營收年增 ≥ 50%）。
限制：只有股價 ≤ 淑價，沒有歷史盈再率／配息率可套「合格」條件；候選池為目前市值前 500 名（倖存者偏差）；門檻是看過資料後選的。
"""
import json, glob, bisect, statistics as S, datetime as D
add = lambda d, n: (D.date.fromisoformat(d) + D.timedelta(n)).isoformat()
al, ti = json.load(open('data/tw-alerts.json')), json.load(open('data/thermo-index.json'))
WK = ti['weeks']
F = {}
for p in glob.glob('data/thermo/*.json'):
    s = json.load(open(p))
    if s.get('w') and s['steps']: F[s['id']] = s

def adjusted(s):
    """單週跳動 >1.8 倍或 <0.55 倍：股數同步大變（分割、減資）就還原，否則記為無法判斷"""
    w, bad = [list(x) for x in s['w']], []
    for k in range(1, len(w)):
        r = s['w'][k][1] / s['w'][k-1][1]
        if .55 < r < 1.8: continue
        f = None
        for a, b in zip(s['shares'], s['shares'][1:]):
            R = b[1] / a[1]
            if (R > 1.25 or R < .8) and add(a[0], -60) <= w[k][0] <= add(b[0], 100) and .6 < r * R < 1.6: f = 1 / R
        if f:
            for j in range(k): w[j][1] *= f
        else: bad.append(w[k][0])
    return [x[0] for x in w], [x[1] for x in w], bad
W = {i: adjusted(s) for i, s in F.items()}

def signals(s, d):
    st = [x for x in s['steps'] if x[0] <= d]
    if not st: return None
    h = [x[2] for x in st[:-1] if add(st[-1][0], -1845) <= x[0] <= add(st[-1][0], -350)]
    infl = st[-1][2] / S.median(h) if len(h) >= 6 else None
    k8 = [x[2] for x in st if x[0] >= add(d, -2920)]
    swing = max(k8) / min(k8) if len(k8) >= 12 else None
    m = dict(s.get('mr') or [])
    ks = [k for k in sorted(m) if D.date(int(k[:4]) + (k[5:] == '12'), int(k[5:]) % 12 + 1, 11).isoformat() <= d]
    b = [f"{int(k[:4])-1}{k[4:]}" for k in ks[-3:]]
    yoy = sum(m[k] for k in ks[-3:]) / sum(m[k] for k in b) - 1 if len(ks) >= 12 and all(k in m for k in b) else None
    return dict(infl=infl, swing=swing, yoy=yoy)
flag = lambda g, T=15: g['swing'] >= T or (g['infl'] >= 2 and g['yoy'] >= .5)
hot = lambda g: g['infl'] >= 2 and g['yoy'] >= .5            # 🔥 獲利暴衝中
swg = lambda g: g['swing'] >= 15 and not hot(g)              # 🎢 獲利大起大落（沒有同時暴衝）
full = lambda g: g and None not in g.values()

rows = []
for n, w in enumerate(WK):
    for i in w['bl']:
        g = signals(F[i], w['d']) if i in F else None
        if not full(g): continue
        ds, cs, bad = W[i]; j = bisect.bisect_right(ds, w['d']) - 1
        r = dict(g, id=i, d=w['d'], ind=F[i]['ind'])
        for h in (52, 104):
            if n + h >= len(WK) or not (WK[n+h]['ix'] and w['ix']): continue
            d2 = WK[n+h]['d']; j2 = bisect.bisect_right(ds, d2) - 1
            if any(w['d'] < b <= d2 for b in bad) or add(ds[j2], 20) < d2: continue
            a = cs[j2] / cs[j] - 1; r[h] = (a, a - (WK[n+h]['ix'] / w['ix'] - 1))
        rows.append(r)

def show(name, f):
    for h in (52, 104):
        c = {}  # 同一檔同一年先平均，避免連續多週重複計算
        for r in rows:
            if h in r and f(r): c.setdefault((r['id'], r['d'][:4]), []).append(r[h])
        if not c: print(f'{name} {h}週：無樣本'); continue
        A = [S.mean(x[0] for x in v) for v in c.values()]; E = [S.mean(x[1] for x in v) for v in c.values()]; n = len(A)
        print(f"{name} {h}週：{n} 檔年（{len({k[0] for k in c})} 檔）平均 {S.mean(A)*100:.1f}%、中位 {S.median(A)*100:.1f}%、上漲 {sum(a>0 for a in A)/n*100:.0f}%、"
              f"贏大盤 {sum(e>0 for e in E)/n*100:.0f}%、跌逾三成 {sum(a<-.3 for a in A)/n*100:.0f}%")

for T in (10, 15, 20):
    show(f'門檻{T} 標記', lambda r: flag(r, T)); show(f'門檻{T} 未標記', lambda r: not flag(r, T))
show('🔥獲利暴衝中', hot); show('🎢獲利大起大落', swg)
show('🎢 排除航運', lambda r: r['ind'] != '航運業' and swg(r)); show('🔥 排除航運', lambda r: r['ind'] != '航運業' and hot(r))
show('排除航運 標記', lambda r: r['ind'] != '航運業' and flag(r)); show('排除航運 未標記', lambda r: r['ind'] != '航運業' and not flag(r))
for y in range(2019, 2026):
    show(f'{y} 標記', lambda r: r['d'][:4] == str(y) and flag(r)); show(f'{y} 未標記', lambda r: r['d'][:4] == str(y) and not flag(r))
print('\n目前買點（合格）：')
for r in al['buy']:
    g = signals(F[r['id']], al['priceDate']['上市']) if r['id'] in F else None
    print(r['id'], r['name'], '資料不足' if not full(g) else f"8年高低 {g['swing']:.1f} 倍、目前÷5年中位 {g['infl']:.1f} 倍、營收年增 {g['yoy']*100:.0f}% {'⚠️' if flag(g) else ''}")
