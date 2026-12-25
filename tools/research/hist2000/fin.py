from longlib import *
new=np.full(N,np.nan)
for l in open('br13.csv'):
  d,v=l.split(',')
  if wk(d) in pos and v.strip()!='nan': new[pos[wk(d)]]=float(v)
mc=np.array([mg[i]/mg[i-52]-1 if i>=52 else np.nan for i in range(N)]); P=('2013-10-01','2026-12-31')
rep('寬度<20',new<20,per=P,det=True); rep('寬度<20且VIX>=35',(new<20)&(vix>=35),per=P,det=True); rep('寬度<20且VIX<35',(new<20)&(vix<35),per=P)
rep('寬度<20且融資<=-30%',(new<20)&(mc<=-.3),per=P,det=True)
print([(ref[i],round(ix[i]),round(new[i],1),round(vix[i],1),round(100*mc[i])) for i in range(N-12,N)])
