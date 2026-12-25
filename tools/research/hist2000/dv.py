import numpy as np
def test(name,x,ind,ref,per,det=False,gaps=(5,3,10)):
  N=len(x); R=np.array(ref); inp=(R>=per[0])&(R<=per[1])
  fw=lambda k,h:100*(x[k+h]/x[k]-1) if k+h<N else np.nan
  md=lambda k,h:100*(np.nanmin(x[k:k+h+1])/x[k]-1) if k+h<N else np.nan
  mu=lambda k,h:100*(np.nanmax(x[k:k+h+1])/x[k]-1) if k+h<N else np.nan
  for side in('高','低'):
    for g in gaps:
      D=[];C=[]
      for k in range(52,N):
        if not inp[k] or np.isnan(ind[k]) or np.isnan(ind[k-26:k]).sum()>4: continue
        w=x[k-51:k+1]
        if side=='高':
          if x[k]<np.nanmax(w): continue
          j=k-26+int(np.nanargmax(ind[k-26:k])); d=ind[j]-ind[k]
        else:
          if x[k]>np.nanmin(w): continue
          j=k-26+int(np.nanargmin(ind[k-26:k])); d=ind[k]-ind[j]
        (D if d>=g and k-j>=4 else C).append((k,j))
      def st(L):
        a=np.array([[fw(k,26),fw(k,52),md(k,26),mu(k,26)] for k,_ in L]).reshape(-1,4)
        if not len(a) or np.isnan(a[:,0]).all(): return f'{len(L)}週(無完整)'
        seg=1+sum(L[i+1][0]-L[i][0]>8 for i in range(len(L)-1))
        return f'{len(L)}週{seg}段 26w {np.nanmean(a[:,0]):.1f} 52w {np.nanmean(a[:,1]):.1f} 半年最大跌 {np.nanmean(a[:,2]):.1f} 跌>15% {100*np.mean(a[~np.isnan(a[:,2]),2]<-15):.0f}% 半年最多再漲 {np.nanmean(a[:,3]):.0f}'
      print(f'{name} {side}檔 差{g} | 背離 {st(D)} || 無背離 {st(C)}')
      if det and g==5:
        last=-99
        for k,j in D:
          if k-last>8: print('     段首',ref[k],f'指{x[k]:.0f} 指標{ind[k]:.0f}(前極值{ind[j]:.0f}@{ref[j]}) 26w {fw(k,26):.0f} 52w {fw(k,52):.0f} 半年最大跌 {md(k,26):.0f} 最多漲 {mu(k,26):.0f}')
          last=k
