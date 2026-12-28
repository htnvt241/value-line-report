#!/usr/bin/env python3
"""即時公告（tw-earnings 的 earnings.json，年初累計）減去共用財報前幾季，推算最新單季，和正式單季財報比對。
用法（在 repo 根目錄）：python3 tools/research/live-quarter-check.py <tw-earnings 資料夾> <tw-stock-data 資料夾>
標準（跑之前寫定）：營收、毛利、營業利益差距 ≤ 0.5% 或 ≤ 1,000 千元算相同；毛利率、營益率差 ≤ 0.1 個百分點；EPS 差 ≤ 0.02 元。
每一項相同比例 ≥ 98% 才放進圖表。只看重大訊息來的公告（有公告時間），另一種來源就是正式報表，不必比。"""
import json, os, sys
TW, TS = sys.argv[1:3]
R = json.load(open(f'{TW}/data/earnings.json'))['records']; N = {}; bad = {}; big = []
def hit(k, ok, r, a, b):
    n = N.setdefault(k, [0, 0]); n[0] += 1; n[1] += ok
    if not ok: bad.setdefault(k, []).append((r['code'], r['name'], round(a, 3), round(b, 3)))
for r in R:
    p = f"{TS}/data/financials/co/{r['code']}.json"
    if not r['announced'] or not os.path.exists(p): continue
    j = json.load(open(p)); q = {k: dict(zip(j['fields'], v)) for k, v in j['q'].items()}; y, m = r['year'], r['quarter']; t = q.get(f'{y}Q{m}')
    if not t: continue
    prev = [q.get(f'{y}Q{i}') for i in range(1, m)]; s = {}
    for f in ('rev', 'gp', 'op', 'eps'):
        if r.get(f) is None or any(x is None or x[f] is None for x in prev): s[f] = None
        else: s[f] = r[f] - sum(x[f] for x in prev)
        if s[f] is None or t[f] is None: continue
        hit(f, abs(s[f] - t[f]) <= (0.021 if f == 'eps' else max(1000, abs(t[f]) * .005)), r, s[f], t[f])
    for f in ('gp', 'op'):
        if None not in (s[f], s['rev'], t[f], t['rev']) and s['rev'] > 0 and t['rev'] > 0: hit(f + '率', abs(s[f] / s['rev'] - t[f] / t['rev']) <= .001, r, s[f] / s['rev'] * 100, t[f] / t['rev'] * 100)
    if s['eps'] is not None and r.get('eps_q') is not None and t['eps'] is not None: hit('eps（tw-earnings 的 eps_q）', abs(r['eps_q'] - t['eps']) <= .021, r, r['eps_q'], t['eps'])
for k, (n, ok) in N.items(): print(f'{k}：{ok}/{n}（{ok / n * 100:.1f}%）', sorted(bad.get(k, []), key=lambda x: -abs(x[2] - x[3]))[:6])
