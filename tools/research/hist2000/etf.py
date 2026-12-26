import json,glob,os,bisect,datetime as D,sys
B='/home/claude/value-line-report/research-data/'
wg=dict(l.split(',') for l in """12/24,3902.4
12/23,3897.19
12/22,3941.23
12/21,3939.19
12/18,3915.54
12/17,3931.41
12/16,3882.69
12/15,3873.45
12/14,3891.51
12/11,3930.73
12/10,4022.93
12/09,3984.16
12/08,3985.05
12/07,3972.76
12/04,4065.42
12/03,4059.79
12/02,4017.64
12/01,4003.11
11/30,3964.49
11/27,3952.82
11/26,3985.16
11/25,3933.31
11/24,4057.55
11/23,3991.04
11/20,4024.22
11/19,4457.43
11/18,4714.15
11/17,4743.48
11/16,4907.16
11/13,5031.42""".split())
tot={x['date']:x['TodayBalance']/1e8 for x in json.load(open(B+'margin.json')) if x['name']=='MarginPurchaseMoney'}
days=sorted(tot); L={}; odd=[]
for p in glob.glob(B+'etf/0*.json'):
  i=os.path.basename(p)[:-5]; loan=0.; lots=0; last=None; s={}
  for d,b,se,c,t,px in json.load(open(p)):
    px=px or last
    if px is None: s[d]=0.; lots=t; continue
    e=lots+b-se-c
    if lots>0 and e>0 and (t/e>1.5 or t/e<.67) and abs(t-e)>200: odd.append((i,d,lots,t,round(t/e,2))); lots=e; loan_l=loan
    if lots<=0: loan=b*px*1000*.6; 
    else: loan+=b*px*1000*.6-(se+c)*(loan/lots)
    if t<=0: loan=0.
    loan=max(loan,0.); lots=t; last=px; s[d]=loan/1e8
  L[i]=s
def upto(s,d,ks={}):
  k=ks.setdefault(id(s),sorted(s)); j=bisect.bisect_right(k,d)-1
  return s[k[j]] if j>=0 and (D.date.fromisoformat(d)-D.date.fromisoformat(k[j])).days<=10 else 0.
LV=['00631L','00663L','00675L','00685L']
etf={d:sum(upto(s,d) for s in L.values()) for d in days if d>='2010'}; lev={d:sum(upto(L[i],d) for i in LV if i in L) for d in etf}
if __name__=='__main__':
  print('ETF檔',len(L),'張數跳動',odd[:20],len(odd))
  er=[]
  for k,v in sorted(wg.items()):
    d='2026-'+k.replace('/','-'); 
    if d in tot: a=tot[d]-float(v); er.append(abs(etf[d]/a-1)); print(d,'實際ETF %.0f 估 %.0f 台股正二 %.0f'%(a,etf[d],lev[d]),end=' | ')
  print('\n平均誤差 %.1f%% 最大 %.1f%%'%(100*sum(er)/len(er),100*max(er)))
  d='2026-12-24'; print(sorted(((round(upto(s,d),1),i) for i,s in L.items()),reverse=True)[:15])
  for y in range(2013,2027):
    d=[x for x in days if x[:4]==str(y)][-1]; print(d,'總 %.0f ETF %.0f (%.1f%%) 正二 %.0f'%(tot[d],etf[d],100*etf[d]/tot[d],lev[d]))
