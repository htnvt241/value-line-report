#!/usr/bin/env python3
"""「財報圖表」要放哪些圖：各圖指標和股價漲跌的關係。只讀既有檔案，不用 FinMind。需要 numpy、pandas。
用法（在 repo 根目錄）：python3 tools/research/chart-factor-test.py <tw-earnings 資料夾路徑>
規則（跑之前寫定）：
- 股票池：data/thermo（目前市值前 500 名左右，有倖存者偏差）且在 tw-earnings 的 history.json 裡（不含金融）；股價不含股利，分割減資已還原
- 進場：季報為法定期限 3/31、5/15、8/14、11/14，月營收為次月 11 日；取該日以後第一個週收盤
- 每期橫向排名，比最高 20% 和最低 20% 的報酬差（創新高：有 對 沒有）；IC＝等級相關
- 後 13、26 週＝有沒有預測力；前 52 週＝股價是不是早已反映
最後另算「隨便買一檔」的上漲機會，當作日後驗證（例如營運天數死亡交叉）的比較基準。
"""
import bisect, datetime as D, glob, json, sys
import numpy as np, pandas as pd

TW = sys.argv[1].rstrip('/')
add = lambda d, n: (D.date.fromisoformat(d) + D.timedelta(n)).isoformat()
src = open('tools/research/cyclical-backtest.py', encoding='utf-8').read()
exec(src[src.index('def adjusted'):src.index('W = {i')])          # 沿用同一套分割、減資還原
F = {}
for p in glob.glob('data/thermo/*.json'):
    s = json.load(open(p))
    if s.get('w'): F[s['id']] = s
W = {i: adjusted(s) for i, s in F.items()}
fm = json.load(open(TW + '/data/fm_hist.json'))['companies']
hi = json.load(open(TW + '/data/history.json'))['companies']
H = {'前52週': (-52, 0), '後13週': (0, 13), '後26週': (0, 26)}


def ret(i, d, a, b):
    ds, cs, bad = W[i]
    def at(x):
        j = bisect.bisect_left(ds, x)
        return None if j >= len(ds) or ds[j] > add(x, 14) else j
    ja, jb = at(add(d, 7 * a)), at(add(d, 7 * b))
    if ja is None or jb is None or any(ds[ja] < x <= ds[jb] for x in bad): return np.nan
    return cs[jb] / cs[ja] - 1


def cap(i, d):
    w = F[i]['w']; j = bisect.bisect_right([x[0] for x in w], d) - 1
    sh = [x[1] for x in F[i]['shares'] if x[0] <= add(d, -60)]
    return w[j][1] * sh[-1] if j >= 0 and sh else np.nan


def back(k, n):
    t = int(k[:4]) * 4 + int(k[5]) - 1 - n
    return f'{t // 4}Q{t % 4 + 1}'


def pm(k, n):
    t = int(k[:4]) * 12 + int(k[5:]) - 1 - n
    return f'{t // 12}-{t % 12 + 1:02d}'


def deadline(k):
    y = int(k[:4])
    return {1: f'{y}-05-15', 2: f'{y}-08-14', 3: f'{y}-11-14', 4: f'{y + 1}-03-31'}[int(k[5])]


def finish(r, i, d):
    r.update({n: ret(i, d, *x) for n, x in H.items()}, cap=cap(i, d)); return r


def quarterly():
    out = []
    for i in F:
        if i not in hi: continue
        h = hi[i]; q = fm.get(i, {}).get('q', {})
        g = {back(h['l'], n): v for n, v in enumerate(h['g'])}; o = {back(h['l'], n): v for n, v in enumerate(h['o'])}
        v = lambda m, x: np.nan if m.get(x) is None else m[x]
        for k in g:
            d = deadline(k)
            r = {'id': i, 'k': k, '毛利率 高低': v(g, k), '毛利率 年增減': v(g, k) - v(g, back(k, 4)),
                 '營益率 高低': v(o, k), '營益率 年增減': v(o, k) - v(o, back(k, 4))}
            a, b = q.get(k), q.get(back(k, 4))
            if a and b and None not in a and None not in b and b[0] > 0:
                r['營業利益年增額÷去年營收'] = (a[2] - b[2]) / b[0]
                ds = W[i][0]; j = bisect.bisect_right(ds, add(d, -365)) - 1
                if j >= 0: r['EPS年增額÷一年前股價'] = (a[3] - b[3]) / F[i]['w'][j][1]
            out.append(finish(r, i, d))
    return pd.DataFrame(out)


def monthly():
    out = []
    for i in F:
        if i not in hi: continue
        m = dict(F[i].get('mr') or [])
        for k in sorted(m):
            if k < '2014-01': continue
            def yoy(n):
                a = [m.get(pm(k, x)) for x in range(n)]; b = [m.get(pm(k, x + 12)) for x in range(n)]
                return sum(a) / sum(b) - 1 if None not in a and None not in b and sum(b) > 0 else np.nan
            l = [m.get(pm(k, x)) for x in range(12)]
            r = {'id': i, 'k': k, '近3月營收年增率': yoy(3), '近12月營收年增率': yoy(12),
                 '營收創12月新高': np.nan if None in l else float(l[0] >= max(l))}
            r['營收加速（3月−12月）'] = r['近3月營收年增率'] - r['近12月營收年增率']
            out.append(finish(r, i, pm(k, -1) + '-11'))
    return pd.DataFrame(out)


def test(df, f, h, least=100):
    x = df[[f, h, 'k']].replace([np.inf, -np.inf], np.nan).dropna(); ic, sp, md = [], [], []
    for _, g in x.groupby('k'):
        if len(g) < least: continue
        ic.append(g[f].corr(g[h], method='spearman'))
        if g[f].nunique() == 2: t, b = g[g[f] == 1][h], g[g[f] == 0][h]
        else:
            rk = g[f].rank(pct=True); t, b = g[rk > .8][h], g[rk <= .2][h]
        sp.append(t.mean() - b.mean()); md.append(t.median() - b.median())
    sp = np.array(sp)
    return {'指標': f, '期間': h, '期數': len(ic), 'IC': np.mean(ic), '平均差%': sp.mean() * 100, '中位差%': np.mean(md) * 100, '勝出期數': int((sp > 0).sum())}


def base():
    for nm, y0 in (('2014 起', '2014'), ('2023 起', '2023')):
        for h in (26, 52):
            e, mx = [], []
            for i in F:
                ds, cs, bad = W[i]
                for y in range(int(y0), 2027):
                    for md in ('03-31', '05-15', '08-14', '11-14'):
                        d = f'{y}-{md}'; j = bisect.bisect_left(ds, d); k = bisect.bisect_left(ds, add(d, 7 * h))
                        if k >= len(ds) or ds[j] > add(d, 14) or any(ds[j] < x <= ds[k] for x in bad): continue
                        e.append(cs[k] > cs[j]); mx.append(max(cs[j + 1:k + 1]) / cs[j] - 1)
            mx = np.array(mx)
            print(f'{nm} {h} 週：{len(e)} 筆，期末上漲 {np.mean(e)*100:.0f}%、曾漲 10% 以上 {np.mean(mx >= .1)*100:.0f}%、曾漲 20% 以上 {np.mean(mx >= .2)*100:.0f}%')


pd.set_option('display.width', 200, 'display.unicode.east_asian_width', True)
Q = ['EPS年增額÷一年前股價', '營業利益年增額÷去年營收', '營益率 年增減', '毛利率 年增減', '營益率 高低', '毛利率 高低']
M = ['營收加速（3月−12月）', '營收創12月新高', '近3月營收年增率', '近12月營收年增率']
for df, fs in ((monthly(), M), (quarterly(), Q)):
    df['cr'] = df.groupby('k').cap.rank(ascending=False)
    print(f'\n全部 {df.id.nunique()} 檔，{df.k.min()}～{df.k.max()}'); print(pd.DataFrame([test(df, f, h) for f in fs for h in H]).round(3).to_string(index=False))
    print('當時市值前 200 名'); print(pd.DataFrame([test(df[df.cr <= 200], f, '後13週', 80) for f in fs]).round(3).to_string(index=False))
print('\n隨便買一檔（全部股票池，季報期限日買進）'); base()
