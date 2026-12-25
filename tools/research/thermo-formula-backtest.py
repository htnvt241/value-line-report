#!/usr/bin/env python3
"""大盤溫度計公式研究（只讀 data/，不用 FinMind）。在 repo 根目錄執行：python3 tools/research/thermo-formula-backtest.py
寬度用個股週收盤價延伸到 2013-10；2017-03 以前沒有加權指數，用前 300 大市值加權的代理指數（重疊期間週報酬相關 0.999）。
轉折＝指數反向 12% 以上。「抓到」：低點前後 4 週內、高點前後 13 週內有訊號。限制：倖存者偏差、不含股利、訊號段數很少。
"""
import warnings; warnings.filterwarnings('ignore')
import json,glob,bisect,datetime as D,numpy as np,statistics as S
add = lambda d, n: (D.date.fromisoformat(d) + D.timedelta(n)).isoformat()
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
W=json.load(open('data/thermo-index.json'))['weeks']
F={}
for p in glob.glob('data/thermo/*.json'):
  s=json.load(open(p))
  if s.get('w') and s.get('shares'): F[s['id']]=s
ref=[x[0] for x in F['2330']['w']]; N=len(ref)
P=np.full((len(F),N),np.nan); M=P.copy(); A=P.copy()
dd=lambda a:D.date.fromisoformat(a).toordinal()
R=[dd(x) for x in ref]
for r,(i,s) in enumerate(F.items()):
  ds=[dd(x[0]) for x in s['w']]; sh=[dd(x[0])+45 for x in s['shares']]
  _,adjc,_=adjusted(s)
  for k,t in enumerate(R):
    j=bisect.bisect_right(ds,t)-1; q=bisect.bisect_right(sh,t)-1
    if j<0 or t-ds[j]>6: continue
    P[r,k]=s['w'][j][1]; A[r,k]=adjc[j]
    if q>=0: M[r,k]=s['w'][j][1]*s['shares'][q][1]
def ma(a,n):
  o=np.full_like(a,np.nan)
  for k in range(n-1,a.shape[1]): o[:,k]=a[:,k-n+1:k+1].mean(1)
  return o
MA40=ma(A,40)
br=[];lo52=[];dd52=[];px=[100.]
for k in range(N):
  ok=np.where(~np.isnan(M[:,k])&~np.isnan(MA40[:,k]))[0] if k>=39 else []
  if len(ok)>=100:
    top=ok[np.argsort(-M[ok,k])[:300]]
    br.append(100*np.mean(A[top,k]>MA40[top,k]))
    if k>=52:
      hi=np.nanmax(A[top,k-51:k+1],1); dd52.append(100*np.median(A[top,k]/hi-1)); lo=np.nanmin(A[top,k-51:k+1],1); lo52.append(100*np.mean(A[top,k]<=lo*1.0001))
    else: dd52.append(np.nan);lo52.append(np.nan)
  else: br.append(np.nan);dd52.append(np.nan);lo52.append(np.nan)
  if k:  # 市值加權指數代理(前300大)
    ok=np.where(~np.isnan(M[:,k-1])&~np.isnan(A[:,k])&~np.isnan(A[:,k-1]))[0]; top=ok[np.argsort(-M[ok,k-1])[:300]]
    px.append(px[-1]*(1+np.average(A[top,k]/A[top,k-1]-1,weights=M[top,k-1])) if len(top)>50 else px[-1])
wd={w['d']:w for w in W}
T=[wd.get(d) for d in ref]
g=lambda k:np.array([ (w[k] if w and w[k] is not None else np.nan) for w in T],float)
ix=g('ix'); t=g('t'); b=g('b'); a=g('a'); rd=g('rd'); brx=g('br'); er=g('er'); px=np.array(px);br=np.array(br);dd52=np.array(dd52);lo52=np.array(lo52)
f0=int(np.where(~np.isnan(ix))[0][0]); full=ix.copy(); full[:f0]=px[:f0]/px[f0]*ix[f0]
if __name__=='__main__':
  m=~np.isnan(brx)&~np.isnan(br); print('寬度重算 vs 網站 平均差',np.mean(np.abs(br[m]-brx[m])),'起',ref[int(np.where(~np.isnan(br))[0][0])])
  m=~np.isnan(ix); r1=np.diff(np.log(px[m]));r2=np.diff(np.log(ix[m])); print('代理指數週報酬相關',np.corrcoef(r1,r2)[0,1],'累積',px[m][-1]/px[m][0],ix[m][-1]/ix[m][0])

def piv(x,th=.12):
  o=[];lo=hi=0;d=0
  for i in range(len(x)):
    if x[i]>x[hi]:hi=i
    if x[i]<x[lo]:lo=i
    if d>=0 and x[i]<x[hi]*(1-th): o.append(('H',hi));d=-1;lo=i
    elif d<=0 and x[i]>x[lo]*(1+th): o.append(('L',lo));d=1;hi=i
  return o
s0=int(np.where(~np.isnan(br))[0][0]); PV=[(k,i) for k,i in piv(full) if i>=s0]
ixma=np.array([np.nan if k<39 else full[k]/full[k-39:k+1].mean()*100-100 for k in range(N)])
# 溫度變形: 重算百分位窗口
def temp(win,minw=104,q=.5):
  pr=[]
  out=np.full(N,np.nan); Q=np.full((len(F),N),np.nan)
  for r,(i,s) in enumerate(F.items()):
    st=s['steps']; sd=[x[0] for x in st]; p=np.full(N,np.nan)
    for k,d in enumerate(ref):
      j=bisect.bisect_right(sd,d)-1
      if j<0 or np.isnan(P[r,k]) or (R[k]-dd(sd[j]))>460 or st[j][1]<=0 or st[j][1]==st[j][2]: continue
      p[k]=np.log(P[r,k]/st[j][1])/np.log(st[j][2]/st[j][1])
    idx=np.where(~np.isnan(p))[0]; v=p[idx]
    for n in range(minw,len(v)):
      h=v[max(0,n-win):n]; Q[r,idx[n]]=100*np.mean(h<v[n])
  for k in range(N):
    ok=np.where(~np.isnan(Q[:,k]))[0]
    if len(ok)<30: continue
    top=ok[np.argsort(-M[ok,k])[:300]]; out[k]=np.nanquantile(Q[top,k],q)
  return out
def nz(f): return np.nan_to_num(f.astype(float))>0
def eps(sig,gap=8):
  e=[]
  for k in np.where(sig)[0]:
    if e and k-e[-1][1]<=gap: e[-1][1]=k
    else: e.append([k,k])
  return e
def fw(k,h): return 100*(full[k+h]/full[k]-1) if k+h<N else np.nan
def mdd(k,h): 
  z=full[k:min(N,k+h+1)]; return 100*(z.min()/full[k]-1)
def mup(k,h):
  z=full[k:min(N,k+h+1)]; return 100*(z.max()/full[k]-1)
def rep(name,sig,kind,detail=False,start=None):
  sig=nz(sig); e=eps(sig); ks=np.where(sig)[0]
  P_=[i for k,i in PV if k==kind and (start is None or i>=start)]
  hit=[i for i in P_ if any(a-(13 if kind=='H' else 4)*0-4<=i<=b+4 or (kind=='H' and a-13<=i<=b+13) for a,b in e)]
  f26=[fw(k,26) for k in ks];f52=[fw(k,52) for k in ks]
  E26=[fw(a,26) for a,_ in e];E52=[fw(a,52) for a,_ in e];D26=[mdd(a,26) for a,_ in e]
  n=np.nanmean
  print(f"{name:22s} 週{len(ks):4d} 段{len(e):3d} 抓到{len(hit)}/{len(P_)} | 週均26w {n(f26):5.1f} 52w {n(f52):5.1f} 漲率52 {100*np.mean(np.array(f52)[~np.isnan(f52)]>0):3.0f}% | 段首日:26w {n(E26):5.1f} 52w {n(E52):5.1f} 之後半年最大再跌 均{n(D26):5.1f} 最差{min(D26):5.1f}")
  if detail:
    for a,b in e: print('    ',ref[a],'~',ref[b],f'指{full[a]:.0f} t{t[a]:.0f} br{br[a]:.0f} | 26w {fw(a,26):.0f} 52w {fw(a,52):.0f} 再跌{mdd(a,26):.0f} 上漲{mup(a,26):.0f}')

print('轉折',[(k,ref[i],round(full[i]),'t',t[i],'br',round(br[i]),'dd52',round(dd52[i]) if dd52[i]==dd52[i] else None,'偏離40週',round(ixma[i],1)) for k,i in PV])
al_=np.arange(N)>=s0
ts=int(np.where(~np.isnan(t))[0][0])
print('全期均 26w',np.nanmean([fw(k,26) for k in range(s0,N)]),'52w',np.nanmean([fw(k,52) for k in range(s0,N)]),' 溫度期 52w',np.nanmean([fw(k,52) for k in range(ts,N)]))
print('== 低點訊號(溫度類僅2019起)')
rep('t<25(現行)',t<25,'L',True,ts)
for x in(12,15,20,25): rep(f'br<{x}',br<x,'L',x==20)
for x in(-25,-30,-35): rep(f'個股距高點中位<{x}',dd52<x,'L')
for x in(-10,-12,-15): rep(f'指數偏離40週<{x}',ixma<x,'L',x==-12)
rep('t<25且br<20',(t<25)&(br<20),'L',True,ts)
def roll(sig,n): s=nz(sig); return np.array([s[max(0,k-n):k].any() for k in range(N)])
for lo,hi in((20,25),(20,30),(15,25)): rep(f'br曾<{lo}(8週內)後回升>{hi}',roll(br<lo,8)&(br>hi),'L',(lo,hi)==(20,25))

def roll(sig,n): s=nz(sig); return np.array([s[max(0,k-n):k+1].any() for k in range(N)])
ts=int(np.where(~np.isnan(t))[0][0])
lows=['2020-03-20','2022-10-28','2025-04-18','2026-11-20']; highs=['2020-01-20','2022-01-14','2024-07-12','2026-10-08']
V={'現行8年':temp(416),'5年':temp(260),'3年':temp(156),'2年':temp(104,104),'8年·低四分位':temp(416,104,.25)}
print('重算vs網站',np.nanmean(np.abs(V['現行8年']-t)))
V['合成(溫度+寬度)/2']=(t+br)/2
V['合成 min(溫度,寬度)']=np.minimum(t,br)
V['合成3年+寬度']=(V['3年']+br)/2
for n,x in V.items():
  print(f'{n:20s} 低點',[round(x[ref.index(d)]) for d in lows],'高點',[round(x[ref.index(d)]) for d in highs])
  c=np.nanquantile(x[ts:],.08); h=np.nanquantile(x[ts:],.87)
  y52=np.array([fw(k,52) for k in range(N)]); m=~np.isnan(x)&~np.isnan(y52); m[:ts]=False
  rk=lambda v:np.argsort(np.argsort(v)); print('   與52週後報酬等級相關',round(np.corrcoef(rk(x[m]),rk(y52[m]))[0,1],2))
  rep(f'  最冷8%(<{c:.0f})',np.where(np.arange(N)>=ts,x<c,0),'L',False,ts); rep(f'  最熱13%(>{h:.0f})',np.where(np.arange(N)>=ts,x>h,0),'H',False,ts)
rep('  冷:合成<25',(t+br)/2<25,'L',True,ts)
print('== 高點')
hot=t>=75
H={'t>=75':hot,'t>=80':t>=80,'br>=80':br>=80,'rd>=60':rd>=60,'t>=75且rd>=60':hot&(rd>=60),
 '指數偏離40週>15':ixma>15,'指數偏離40週>20':ixma>20,'貴價以上>=40%':a>=40,'er<2':er<2,
 '13週內t>=75且br<60':roll(hot,13)&(br<60),'13週內t>=75且br<50':roll(hot,13)&(br<50),'13週內t>=75且指數跌破40週線':roll(hot,13)&(ixma<0),
 '指數近高點(3%內)且br<60':(np.array([full[k]/full[max(0,k-51):k+1].max()>.97 for k in range(N)]))&(br<60),
 'rd>=60且指數跌破40週線':(roll(rd>=60,13))&(ixma<0),'13週內t>=75且rd>=60,br<60':roll(hot&(rd>=60),13)&(br<60)}
for n,s in H.items(): rep(n,s,'H',n in('t>=75','t>=75且rd>=60','13週內t>=75且br<60','13週內t>=75且br<50','指數偏離40週>20'),ts if 't>=' in n or '貴' in n or 'er' in n else None)
print('基準:各週之後半年最大跌幅 均',np.mean([mdd(k,26) for k in range(s0,N-26)]))
for n in('t>=75','t>=75且rd>=60','rd>=60','13週內t>=75且br<60','br>=80','指數偏離40週>20','指數偏離40週>15'):
  k_=[k for k in np.where(nz(H[n]))[0] if k+26<N]; print(n,'半年最大跌幅均',round(np.mean([mdd(k,26) for k in k_]),1),'跌>15%機率',round(100*np.mean([mdd(k,26)<-15 for k in k_])))
print('基準跌>15%', round(100*np.mean([mdd(k,26)<-15 for k in range(s0,N-26)])), '溫度期',round(100*np.mean([mdd(k,26)<-15 for k in range(ts,N-26)])))

ts=int(np.where(~np.isnan(t))[0][0])
k17=ref.index('2017-03-31'); e=np.arange(N)
print('== 摘要')
rep('寬度<20 全期',br<20,'L'); rep('寬度<20 僅2013-2017/3',(br<20)&(e<k17),'L')
rep('便宜未恐慌 t<25且br>=20',(t<25)&(br>=20),'L',True,ts); rep('t<25 或 br<20',(t<25)|(br<20),'L',False,ts)
for q in ('2015-08-21','2016-01-22'): print(q, br[ref.index(q)])
ks=[k for k in np.where(nz(br<20))[0] if k+52<N]; print('寬度<20 滿一年的週數',len(ks),'最差一年',min(fw(k,52) for k in ks),'半年漲率',np.mean([fw(k,26)>0 for k in ks if k+26<N]))
base=[k for k in range(s0,N-52)]; print('全期一年 平均',np.mean([fw(k,52) for k in base]),'漲率',np.mean([fw(k,52)>0 for k in base]))
print('寬度最新',ref[-1],br[-1],'t',t[-1])
