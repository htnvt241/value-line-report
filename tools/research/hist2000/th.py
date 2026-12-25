import json,glob,bisect,datetime as D,numpy as np,statistics as S
import sys; sys.path.insert(0,'/tmp/w')
from cb import F as F0, adjusted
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
