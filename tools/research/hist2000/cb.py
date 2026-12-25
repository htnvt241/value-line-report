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

