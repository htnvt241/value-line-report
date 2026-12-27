"""營運天數「死亡交叉」（今年和去年同季比）驗證。需要 numpy、pandas。
用法（在 repo 根目錄）：[PART=old] python3 tools/research/turnover-cross-test.py <tw-earnings 資料夾> <XQ 匯出 CSV>...
XQ 匯出檔（平均售貨天數、平均收帳天數，單季）不放在公開 repo；PART=old 只看 2020Q2 以前。
規則（跑之前寫定）
- 營運天數＝售貨＋收帳天數（XQ 單季）；任一為 0 視為資料不足；排除金融、建材營造
- 死亡交叉：上一季 今年>去年同季、這一季 今年<去年同季；黃金交叉相反；其餘「持續較低」「持續較高」
- 進場＝法定期限後第一個週收盤；看 26、52 週：期末上漲、期間曾漲20%以上、報酬
- 比較對象＝同一期限日、同股票池、其他全部有資料的公司；差距先算每期再平均（避免多頭年份灌水）
- 有效標準：26 週平均差>0 且 t>=2，並且前後兩段期間都為正
- 延伸檢查：差距門檻(3%、5%、10%)、產業、扣除營收加速、交叉原因、公布前13週
"""
import bisect, collections, csv, json, os, sys
import numpy as np, pandas as pd
FILES=sys.argv[2:]
def num(s):
    try: return float(s.replace(',',''))
    except: return None
def qk(s): return f"{s[:4]}Q{int(s[4:6])//3}" if len(s)==8 and s.isdigit() and s[4:6] in('03','06','09','12') else None
def load(f):
    L=open(f,'rb').read().decode('cp950','replace').splitlines(); h=next(i for i,l in enumerate(L) if '"代碼"' in l)
    H=next(csv.reader([L[h]])); at=[i for i,x in enumerate(H) if x.startswith('財報年季')]
    assert all(H[i+1].startswith('平均售貨') and H[i+2].startswith('平均收帳') for i in at)
    X={};nm={};ind={};bad=0
    for r in csv.reader(l.replace('\t','') for l in L[h+1:] if l.strip()):
        c=r[1].split('.')[0]; nm[c]=r[2]; ind[c]=r[at[-1]+3] if len(r)>at[-1]+3 else ''; X[c]={}
        for i in at:
            k=qk(r[i].strip())
            if k: X[c].setdefault(k,(num(r[i+1]),num(r[i+2])))
            else: bad+=1
    return X,nm,ind,[H[i] for i in at],bad
P=[load(f) for f in FILES]
X={};name={};ind={}
for x,n,d,_,_ in P[::-1]:
    name.update(n);ind.update(d)
    for c,v in x.items(): X.setdefault(c,{}).update(v)
s = open('tools/research/chart-factor-test.py', encoding='utf-8').read()
exec(s[:s.index("pd.set_option")])   # 共用股價、報酬、期限日等函式
def pmx(i,d,h):
    ds,cs,bad=W[i]; j=bisect.bisect_left(ds,d); k=bisect.bisect_left(ds,add(d,7*h))
    if k>=len(ds) or ds[j]>add(d,14) or any(ds[j]<x<=ds[k] for x in bad): return np.nan
    return max(cs[j+1:k+1])/cs[j]-1
PART=__import__('os').environ.get('PART','all'); out=[]
for i in F:
    if i not in X or any(x in (ind[i] or '') for x in ('金融','建材')): continue
    m=dict(F[i].get('mr') or [])
    T=lambda k:(sum(X[i][k]) if k in X[i] and all(X[i][k]) else None)
    for k in X[i]:
        a,b,c,e=T(k),T(back(k,4)),T(back(k,1)),T(back(k,5))
        if None in (a,b,c,e): continue
        d=deadline(k); g,g0=a/b-1,c/e-1
        st='死亡交叉' if g<0<g0 else '黃金交叉' if g>0>g0 else '持續較低' if g<0 else '持續較高'
        ym=max((x for x in m if pm(x,-1)+'-11'<=d),default=None); acc=np.nan
        if ym:
            f=lambda n:[ [m.get(pm(ym,x+z)) for x in range(n)] for z in (0,12)]
            y=[sum(p)/sum(q)-1 if None not in p+q and sum(q)>0 else np.nan for p,q in (f(3),f(12))]; acc=y[0]-y[1]
        dv=X[i][k][0]-X[i][back(k,4)][0]; da=X[i][k][1]-X[i][back(k,4)][1]
        out.append(dict(id=i,k=k,d=d,st=st,g=g,g0=g0,acc=acc,src='存貨' if dv<da else '收款',ind=ind[i][2:],cap=cap(i,d),
          pre=ret(i,d,-13,0),r13=ret(i,d,0,13),r26=ret(i,d,0,26),r52=ret(i,d,0,52),m26=pmx(i,d,26),m52=pmx(i,d,52)))
t=pd.DataFrame(out); t['cr']=t.groupby('k').cap.rank(ascending=False)
t=t[(t.k<='2020Q2') if PART=='old' else (t.k>='0')].copy()
print(len(t),'筆',t.id.nunique(),'檔',t.k.min(),t.k.max(),dict(t.st.value_counts()))
def cmp(x,mask,h,least=5):
    y=x.dropna(subset=['r%d'%h]); mk=mask.reindex(y.index); D_=[];DM=[]
    n=0
    for k,g in y.groupby('k'):
        a,b=g[mk[g.index]],g[~mk[g.index]]
        if len(a)<least or len(b)<20: continue
        n+=len(a); D_.append((k,a['r%d'%h].mean()-b['r%d'%h].mean(),a['r%d'%h].median()-b['r%d'%h].median()))
    v=np.array([q[1] for q in D_]); 
    if len(v)<3: return None
    z=y[mk]; o=y[~mk]; hf=len(v)//2; q=lambda c:(z[c]>0).mean()*100
    r=dict(期數=len(v),件數=n,平均差=v.mean()*100,中位差=np.mean([q[2] for q in D_])*100,t=v.mean()/(v.std(ddof=1)/len(v)**.5),正期=(v>0).sum(),前半=v[:hf].mean()*100,後半=v[hf:].mean()*100,上漲=q('r%d'%h),他上漲=(o['r%d'%h]>0).mean()*100)
    if h in(26,52): r|=dict(曾漲20=(z['m%d'%h]>=.2).mean()*100,他曾漲20=(o['m%d'%h]>=.2).mean()*100)
    return r
def show(title,L): print('\n'+title); print(pd.DataFrame({n:r for n,r in L if r}).T.round(1).to_string())
pd.set_option('display.width',230,'display.unicode.east_asian_width',True)
S=['死亡交叉','持續較低','黃金交叉','持續較高']
for h in (13,26,52): show(f'{h}週',[(s,cmp(t,t.st==s,h)) for s in S])
show('公布前13週（含公布期間）26→pre',[(s,(lambda y:dict(死=0) and dict(平均=y[t.st==s].mean()*100,其他=y[t.st!=s].mean()*100))(t.pre)) for s in S])
for h in (26,52): show(f'死亡交叉 門檻 {h}週',[(f'差≥{int(p*100)}%',cmp(t,(t.st=='死亡交叉')&(t.g<=-p),h)) for p in (0,.03,.05,.1)]+[('前後都≥3%',cmp(t,(t.st=='死亡交叉')&(t.g<=-.03)&(t.g0>=.03),h))])
show('市值前200 26週',[(s,cmp(t[t.cr<=200],t[t.cr<=200].st==s,26)) for s in S])
x=t.dropna(subset=['acc'])
show('依營收加速分組後 26週（組內比較）',[(nm,cmp(x[q],x[q].st=='死亡交叉',26)) for nm,q in (('營收加速>0',x.acc>0),('營收加速<=0',x.acc<=0))])
show('營收加速單獨、合併 26週',[('加速>0',cmp(x,x.acc>0,26)),('死叉且加速>0',cmp(x,(x.st=='死亡交叉')&(x.acc>0),26)),('死叉且加速<=0',cmp(x,(x.st=='死亡交叉')&(x.acc<=0),26))])
print('死亡交叉中營收加速比例',(x[x.st=='死亡交叉'].acc>0).mean(),'其他',(x[x.st!='死亡交叉'].acc>0).mean())
show('交叉原因 26週',[(s,cmp(t,(t.st=='死亡交叉')&(t.src==s),26)) for s in ('存貨','收款')])
G={'半導體':['半導體'],'電子零組件':['電子零組件'],'光電':['光電'],'電腦週邊':['電腦及週邊設備'],'通信網路':['通信網路'],'其他電子＋通路':['其他電子','電子通路'],'電機':['電機機械'],'生技':['生技醫療'],'傳產原物料':['塑膠','鋼鐵','化工','水泥','橡膠','玻璃陶瓷','造紙','紡織纖維'],}
show('產業內比較 26週',[(n,cmp(t[t.ind.isin(v)],t[t.ind.isin(v)].st=='死亡交叉',26,2)) for n,v in G.items()])
print(t[t.id=='1101'][['k','st','g','r26']].tail(8).to_string())

# 較嚴格的檢查：期間重疊（Newey-West）、極端值、同時控制營收加速與先前漲幅
def ser(m,h,x=t):
    y=x.dropna(subset=[h]); o=[]
    for k,g in y.groupby('k'):
        a,b=g[m[g.index]][h],g[~m[g.index]][h]
        if len(a)>=5 and len(b)>=20:o.append(a.mean()-b.mean())
    return np.array(o)
def nw(v,L):
    e=v-v.mean();n=len(v);s=e@e/n+sum(2*(1-l/(L+1))*(e[l:]@e[:-l])/n for l in range(1,L+1));return v.mean()*100,v.mean()/(s/n)**.5
M={'死叉':t.st=='死亡交叉','死叉前後≥3%':(t.st=='死亡交叉')&(t.g<=-.03)&(t.g0>=.03),'黃金交叉':t.st=='黃金交叉','加速>0':t.acc>0}
for n,m in M.items(): print(n,'26週 NW',[round(z,1) for z in nw(ser(m,'r26'),2)],'只取半年一次',[ (round(v.mean()*100,1),int((v>0).sum()),len(v)) for v in (ser(m,'r26')[::2],ser(m,'r26')[1::2])],'52週 NW',[round(z,1) for z in nw(ser(m,'r52'),4)])
# 去掉最高 1% 極端值
c=t.copy();c['r26']=c.groupby('k').r26.transform(lambda s:s.clip(upper=s.quantile(.98)))
print('去極端',{n:round(ser(m,'r26',c).mean()*100,1) for n,m in M.items()})
# 每期迴歸：死叉 + 營收加速排名 + 前13週漲幅排名
B=[]
for k,g in t.dropna(subset=['r26','acc','pre']).groupby('k'):
    if len(g)<100: continue
    A=np.c_[np.ones(len(g)),(g.st=='死亡交叉'),g.acc.rank(pct=True)-.5,g.pre.rank(pct=True)-.5].astype(float);B.append(np.linalg.lstsq(A,g.r26.clip(upper=g.r26.quantile(.98)).values,rcond=None)[0])
B=np.array(B);print('迴歸 死叉,加速,前漲',(B.mean(0)*100).round(1),'NW t',[round(nw(B[:,j],2)[1],1) for j in(1,2,3)],len(B))
y=t[t.st=='死亡交叉'];print('每季死叉檔數',y.groupby('k').size().median());print(y.dropna(subset=['r26']).assign(yr=lambda z:z.k.str[:4]).groupby('yr').r26.apply(lambda s:(round((s>0).mean()*100),len(s))).to_dict()); print('同年其他',t[(t.st!='死亡交叉')].dropna(subset=['r26']).assign(yr=lambda z:z.k.str[:4]).groupby('yr').r26.apply(lambda s:round((s>0).mean()*100)).to_dict())
