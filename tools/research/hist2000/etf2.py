import sys; sys.path.insert(0,'/tmp/w')
from etf import *
R='/home/claude/value-line-report/data/'
os.system('cd /home/claude/value-line-report && git show origin/main:data/thermo-index.json > /tmp/w/mi.json && git show origin/main:data/thermo-hist.json > /tmp/w/mh.json')
W=[w for w in json.load(open('/tmp/w/mh.json'))['weeks']+json.load(open('/tmp/w/mi.json'))['weeks'] if w['ix']]
def le(d,lim):
  j=bisect.bisect_right(days,d)-1; k=days[j]
  return k if (D.date.fromisoformat(d)-D.date.fromisoformat(k)).days<=lim else None
def ser(f):
  o=[]
  for w in W:
    a=le(w['d'],10) if w['d']>='2012' else None; b=le((D.date.fromisoformat(w['d'])-D.timedelta(364)).isoformat(),14) if a else None
    o.append(100*(f(a)/f(b)-1) if a and b else None)
  return o
V={'A 含ETF':ser(lambda d:tot[d])}
for k in(1,1.22): V[f'B 扣全部ETF x{k}']=ser(lambda d:tot[d]-k*etf[d]); V[f'C 留台股正二 x{k}']=ser(lambda d:tot[d]-k*(etf[d]-lev[d]))
ck=[abs(x-w['mg']) for x,w in zip(V['A 含ETF'],W) if x is not None and w['mg'] is not None]; print('A重算vs網站 最大差',max(ck))
fw=lambda i:100*(W[i+52]['ix']/W[i]['ix']-1) if i+52<len(W) else None
def st(s,a,b,th=30):
  K=[i for i,w in enumerate(W) if a<=w['d']<=b and s[i] is not None and s[i]>=th]; f=[x for x in map(fw,K) if x is not None]
  return f"{len(K)}週 {sum(f)/len(f):+.1f}% 漲率{100*sum(x>0 for x in f)/len(f):.0f}%" if f else f'{len(K)}週 —'
for n,s in V.items(): print(n,'|',' | '.join(st(s,a,b) for a,b in(('2013-01-01','2026-12-31'),('2013-01-01','2019-12-31'),('2020-01-01','2026-12-31'))),'| 最新 %.1f'%s[-1])
A=V['A 含ETF']
for n,s in list(V.items())[1:]:
  g=[(W[i]['d'],round(A[i],1),round(s[i],1)) for i in range(len(W)) if A[i] is not None and (A[i]>=30)!=(s[i]>=30)]
  print(n,'判斷不同',len(g),'少響',sum(x[1]>=30 for x in g),'多響',sum(x[1]<30 for x in g),g[:6],g[-6:])
  print('   平均差',round(sum(abs(A[i]-s[i]) for i in range(len(W)) if A[i] is not None)/sum(a is not None for a in A),1))
