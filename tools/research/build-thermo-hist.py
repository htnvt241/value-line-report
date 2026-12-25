#!/usr/bin/env python3
"""產生 data/thermo-hist.json：大盤溫度計圖 2000～2017/3 的週資料（一次性，之後固定不變）。
用法：先把分支 research-thermo-data 的 research-data/ 取出，再執行 python3 tools/research/build-thermo-hist.py <research-data 路徑>
只有加權指數、寬度、VIX、融資；溫度、淑價、貴價沒有資料，不推估。
寬度：2013-10 以前（m='v'）＝近 13 週成交值前 300 檔（含下市公司；2000～2003 年只有約 150～260 檔）；之後（m='c'）＝與網站相同，當時市值前 300 檔。
都用未還原股價（和網站一致）。VIX＝台股該日以前的最後一個美股交易日。融資＝與 364 天前相比。
"""
import json, glob, csv, sys, bisect, datetime as D
B = sys.argv[1].rstrip('/') + '/'
o = lambda d: D.date.fromisoformat(d).toordinal()
wk = lambda d: (o(d) - 719163 + 3) // 7
back = lambda d, n: (D.date.fromisoformat(d) - D.timedelta(n)).isoformat()
def le(a, d, lim):
    i = bisect.bisect_right(a[0], d) - 1
    return a[1][i] if i >= 0 and o(d) - o(a[0][i]) <= lim else None
col = lambda p: ([x[0] for x in p], [x[1] for x in p])
tx = [(x['date'], x['close']) for x in json.load(open(B + 'taiex.json')) if x['close'] > 0]
mg = col(sorted((x['date'], x['TodayBalance']) for x in json.load(open(B + 'margin.json')) if x['name'] == 'MarginPurchaseMoney' and x['TodayBalance'] > 0))
vx = []
for r in csv.DictReader(open(B + 'vix.csv')):
    m, d, y = r['DATE'].split('/'); vx.append((f'{y}-{m}-{d}', float(r['CLOSE'])))
vx = col(sorted(vx))
W = {}
for d, c in tx: W[wk(d)] = (d, c)
site = json.load(open('data/thermo-index.json'))['weeks'][0]['d']
KS = [k for k in sorted(W) if '2000-01-01' <= W[k][0] < site]
# 成交值版
V = {}
for p in glob.glob(B + 'px/*.json'):
    s = json.load(open(p)); h = [(wk(d), c, m) for d, c, _, m in s['w']]
    for i, (k, c, m) in enumerate(h):
        pr = [x[1] for x in h[max(0, i - 39):i + 1] if x[0] > k - 40]
        if len(pr) >= 36: V.setdefault(k, []).append((sum(x[2] for x in h[max(0, i - 12):i + 1] if x[0] > k - 13), c > sum(pr) / len(pr)))
# 市值版（同網站）
C = {}
for p in glob.glob('data/thermo/*.json'):
    s = json.load(open(p))
    if not s.get('w') or not s.get('shares'): continue
    so = [o(x[0]) + 45 for x in s['shares']]; c = [x[1] for x in s['w']]
    for i, (d, v) in enumerate(s['w']):
        q = bisect.bisect_right(so, o(d)) - 1
        if i >= 39 and q >= 0: C.setdefault(wk(d), []).append((v * s['shares'][q][1], v > sum(c[i - 39:i + 1]) / 40))
out = []
for k in KS:
    d, ix = W[k]; L = C.get(k) if d >= '2013-10-01' and len(C.get(k, [])) >= 300 else None
    m = 'c' if L else 'v'; T = sorted(L or V.get(k, []), key=lambda x: -x[0])[:300]
    a, b = le(mg, d, 10), le(mg, back(d, 364), 14)
    out.append(dict(d=d, ix=ix, br=round(100 * sum(x[1] for x in T) / len(T), 1) if len(T) >= 100 else None, vx=le(vx, back(d, 1), 10),
                    mg=round((a / b - 1) * 100, 1) if a and b else None, n=len(T), m=m))
# 寬度背離（規則同 js/thermo-signal.js divergence；換算法後 26 週內不算，避免把算法差異當成背離）
for i, w in enumerate(out):
    p51, p26 = out[max(0, i - 51):i], out[max(0, i - 26):i]
    if len(p51) < 51 or w['br'] is None or any(x['br'] is None or x['m'] != w['m'] for x in p26): w['dv'] = None; continue
    if w['ix'] < max(x['ix'] for x in p51): w['dv'] = 0; continue
    j = max(range(26), key=lambda t: p26[t]['br']); w['dv'] = max(0, round(p26[j]['br'] - w['br'], 1)) if 26 - j >= 4 else 0
json.dump({'note': '2000～2017/3 研究資料，固定不變；產生方式見 tools/research/build-thermo-hist.py', 'switch': next(x['d'] for x in out if x['m'] == 'c'), 'weeks': out}, open('data/thermo-hist.json', 'w'), separators=(',', ':'), ensure_ascii=False)
print(len(out), out[0], out[-1], '換算法', next(x['d'] for x in out if x['m'] == 'c'), '缺寬度', sum(x['br'] is None for x in out), '缺VIX', sum(x['vx'] is None for x in out), '缺融資', sum(x['mg'] is None for x in out))
