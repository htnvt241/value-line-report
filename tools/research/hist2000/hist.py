from longlib import *
import sys
S=[json.load(open(p)) for p in glob.glob(B+'px/*.json')]; S=[s for s in S if s['w']]
def build(S):
  n=len(S); raw=np.full((n,N),np.nan);adj=raw.copy();mon=np.zeros((n,N))
  for r,s in enumerate(S):
    for d,c,a,m in s['w']:
      i=pos.get(wk(d))
      if i is not None: raw[r,i]=c;adj[r,i]=a;mon[r,i]=m
  # 當週沒交易:沿用上一週(最多1週)
  cs=np.cumsum(mon,1); m13=cs.copy(); m13[:,13:]=cs[:,13:]-cs[:,:-13]
  def br(P):
    ff=P.copy(); out=np.full(N,np.nan); cnt=np.zeros(N,int); eq=np.full(N,np.nan)
    for k in range(39,N):
      w=P[:,k-39:k+1]; ok=np.where(~np.isnan(P[:,k])&((~np.isnan(w)).sum(1)>=36))[0]
      if len(ok)<100: continue
      top=ok[np.argsort(-m13[ok,k])[:300]]; out[k]=100*np.mean(P[top,k]>np.nanmean(P[top,k-39:k+1],1)); cnt[k]=len(top)
    return out,cnt
  b1,c=br(raw); b2,_=br(adj)
  eq=np.ones(N)
  for k in range(1,N):
    ok=np.where(~np.isnan(adj[:,k])&~np.isnan(adj[:,k-1]))[0]
    if len(ok)<50: eq[k]=eq[k-1]; continue
    top=ok[np.argsort(-m13[ok,k-1])[:300]]; eq[k]=eq[k-1]*(1+np.mean(np.clip(adj[top,k]/adj[top,k-1]-1,-.4,.6)))
  return b1,b2,c,eq
b1,b2,cnt,eq=build(S)
if __name__=='__main__':
  print('檔數',len(S),'存活',sum(s['k']=='live' for s in S),'下市',sum(s['k']=='dead' for s in S))
  for y in range(2000,2013): i=[k for k in range(N) if ref[k][:4]==str(y)]; print(y,'納入',cnt[i].min(),cnt[i].max(),'寬度min',round(np.nanmin(b1[i])) if cnt[i].max() else None,'還原min',round(np.nanmin(b2[i])) if cnt[i].max() else None)
  P=('2000-01-01','2012-12-31')
  for nm,b in(('寬度原始',b1),('寬度還原',b2)):
    for th in(20,15,10): rep(f'{nm}<{th}',b<th,per=P,det=th==20)
  rep('寬度原始<20 vs等權一般股',b1<20,x=eq,per=P); rep('寬度還原<20 vs等權一般股',b2<20,x=eq,per=P)
  rep('寬度原始<20 含息指數2003起',b1<20,x=tri,per=('2003-01-01','2012-12-31'))
  rep('寬度>=80',b1>=80,per=P); rep('寬度<20 且 VIX>=35',(b1<20)&(vix>=35),per=P); mc=np.array([mg[i]/mg[i-52]-1 if i>=52 else np.nan for i in range(N)]); rep('寬度<20 且 融資<=-30%',(b1<20)&(mc<=-.3),per=P)
  L=build([s for s in S if s['k']=='live'])[0]; rep('只用存活股 寬度<20',L<20,per=P); m=~np.isnan(L)&~np.isnan(b1)&rng(*P); print('存活股寬度-全部寬度 平均差',np.mean((L-b1)[m]))
  ti=json.load(open('/home/claude/value-line-report/data/thermo-index.json'))
  # 分批
  sys.path.insert(0,'/tmp/w')
  def plan(a,b,buys):  # buys=[(k,比例)] 回傳 52/104週後 投入資金(未投入=現金0%)報酬與最大帳面虧損
    r=[]
    for h in(52,104):
      e=a+h
      if e>=N: r.append(np.nan);continue
      r.append(100*(sum(f*(ix[e]/ix[k]) if k<=e else f for k,f in buys)+(1-sum(f for _,f in buys))-1))
    mn=min(sum(f*(ix[j]/ix[k]) if k<=j else f for k,f in buys)+(1-sum(f for _,f in buys))-1 for j in range(a,min(N,a+53)))
    return r+[100*mn]
  import importlib
  def run(b,per,nm):
    s=np.nan_to_num(b,nan=99)<20; s&=rng(*per); T={}
    for a,_ in eps(s):
      rec=next((k for k in range(a,min(N,a+105)) if b[k]>25),None)
      T.setdefault('一次買',[]).append(plan(a,b,[(a,1)]));T.setdefault('每4週1/3',[]).append(plan(a,b,[(a+i*4,1/3) for i in range(3) if a+i*4<N]));T.setdefault('每8週1/3',[]).append(plan(a,b,[(a+i*8,1/3) for i in range(3) if a+i*8<N]));T.setdefault('等>25再買',[]).append(plan(a,b,[(rec,1)] if rec else []))
    for k,v in T.items(): v=np.array(v); print(nm,k,len(v),'段 52w',np.nanmean(v[:,0]).round(1),'最差',np.nanmin(v[:,0]).round(0),'104w',np.nanmean(v[:,1]).round(1),'最差',np.nanmin(v[:,1]).round(0),'期間最大虧損 均',np.nanmean(v[:,2]).round(1),'最差',np.nanmin(v[:,2]).round(0))
  run(b1,P,'2000-12')
  new=np.full(N,np.nan)
  for l in open('/tmp/w/br13.csv'):
    d,v=l.split(','); 
    if wk(d) in pos and v.strip()!='nan': new[pos[wk(d)]]=float(v)
  run(new,('2013-10-01','2026-12-31'),'2013-26')
  m=~np.isnan(new)&~np.isnan(b1); m[[k for k in range(N) if ref[k]>'2014-06-20']]=False; print('重疊期 成交值版vs市值版 平均差',np.mean(np.abs(new-b1)[m]),m.sum())
  import dv
  print('== 背離 2000-2012')
  dv.test('寬度原始',ix,b1,ref,P,True); dv.test('寬度還原',ix,b2,ref,P)
