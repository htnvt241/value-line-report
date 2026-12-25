import json,csv,datetime as D,numpy as np,glob,os,warnings; warnings.filterwarnings('ignore')
B='/home/claude/value-line-report/research-data/'
o=lambda d:D.date.fromisoformat(d).toordinal(); wk=lambda d:(o(d)-719163+3)//7   # 同 js：以 1970-01-01 為 0
def weekly(pairs):
  r={}
  for d,v in pairs: r[wk(d)]=(d,v)
  return r
TX=weekly([(x['date'],x['close']) for x in json.load(open(B+'taiex.json')) if x['close']>0]); K=sorted(TX); N=len(K); ref=[TX[k][0] for k in K]; pos={k:i for i,k in enumerate(K)}
def ser(r): 
  a=np.full(N,np.nan)
  for k,(d,v) in r.items():
    if k in pos:a[pos[k]]=v
  return a
ix=ser(TX); tri=ser(weekly([(x['date'],x['price']) for x in json.load(open(B+'tri.json')) if x['price']>0]))
mg=ser(weekly([(x['date'],x['TodayBalance']) for x in json.load(open(B+'margin.json')) if x['name']=='MarginPurchaseMoney' and x['TodayBalance']>0]))
def vd(s): m,d,y=s.split('/'); return f'{y}-{m}-{d}'
vix=ser(weekly([(vd(x['DATE']),float(x['CLOSE'])) for x in csv.DictReader(open(B+'vix.csv')) if vd(x['DATE'])>='1999']))
def fill(a):
  a=a.copy()
  for i in range(1,len(a)):
    if np.isnan(a[i]): a[i]=a[i-1]
  return a
mg=fill(mg); vix=fill(vix)
def fw(x,k,h): return 100*(x[k+h]/x[k]-1) if k+h<N else np.nan
def mdd(x,k,h): z=x[k:k+h+1]; return 100*(np.nanmin(z)/x[k]-1)
def eps(s,gap=8):
  e=[]
  for k in np.where(s)[0]:
    if e and k-e[-1][1]<=gap:e[-1][1]=k
    else:e.append([k,k])
  return e
def rng(a,b): r=np.array(ref); return (r>=a)&(r<=b)
def rep(n,s,x=ix,per=('2000-01-01','2012-12-31'),det=False):
  m=rng(*per); s=np.nan_to_num(s.astype(float))>0; s=s&m; ks=np.where(s)[0]; al=np.where(m)[0]
  if not len(ks): print(n,per[0][:4],per[1][:4],'沒出現'); return
  F=lambda q,h:np.array([fw(x,k,h) for k in q]); ok=lambda a:a[~np.isnan(a)]
  a52,b52=ok(F(ks,52)),ok(F(al,52)); a26,b26=ok(F(ks,26)),ok(F(al,26)); e=eps(s); f=ok(F([a for a,_ in e],52))
  print(f"{n} {per[0][:4]}-{per[1][:4]} 週{len(ks)} 段{len(e)} | 26w {a26.mean():.1f}(全{b26.mean():.1f}) 52w {a52.mean():.1f}(全{b52.mean():.1f}) 漲率 {100*(a52>0).mean():.0f}%(全{100*(b52>0).mean():.0f}%) | 段首52w正 {(f>0).sum()}/{len(f)} | 之後52w最大再跌 均{np.mean([mdd(x,k,52) for k in ks]):.0f} 最差{min(mdd(x,k,52) for k in ks):.0f}")
  if det:
    for a,b in e: print('   ',ref[a],'~',ref[b],b-a+1,'週',f'指{ix[a]:.0f} 26w {fw(x,a,26):.0f} 52w {fw(x,a,52):.0f} 104w {fw(x,a,104):.0f} 52週內再跌{mdd(x,a,52):.0f}')
if __name__=='__main__':
  mc=np.array([mg[i]/mg[i-52]-1 if i>=52 else np.nan for i in range(N)])
  print(ref[0],ref[-1],N,'融資起',ref[int(np.where(~np.isnan(mg))[0][0])])
  for p in(('2000-01-01','2012-12-31'),('2013-01-01','2026-12-31')):
    rep('融資52週<=-30% 恐懼',mc<=-.3,per=p,det=True); rep('融資52週>=+30% 貪婪',mc>=.3,per=p,det=True); rep('VIX>=35 恐懼',vix>=35,per=p,det=True)
