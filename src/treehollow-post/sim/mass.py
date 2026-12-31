import numpy as np, sys, time, collections, json
from run import *
from solver import STOCK
def one(K,rng,file,nmin=1,nmax=5,jit=0.3,per=6):
    n=rng.integers(nmin,nmax+1); ks=list(rng.permutation(STOCK)[:n]); stack=[(int(k),int(rng.integers(6))) for k in ks]
    K.world(stack,file,jitter=jit,rng=rng); jobs=[]
    for _ in range(per):
        r=float(rng.choice([5.9,6.0,6.0,6.35])); jobs.append(dict(r=r,mu=float(rng.uniform(.12,.55)),e=float(rng.uniform(.25,.8)),rr=float(rng.uniform(.005,.06)),start=K.start(r),tt=float(rng.uniform(.12,.6)),tmax=5))
    return stack,jobs,sim(file,jobs)
if __name__=='__main__':
    N=int(sys.argv[1]); seed=int(sys.argv[2]); K=Kit(*(sys.argv[3:4])); rng=np.random.default_rng(seed); bad=[]; tot=0; t0=time.time(); T=[]; V=[]
    for i in range(N):
        stack,jobs,out=one(K,rng,f'/tmp/w{seed}.bin'); pr=predict(stack)
        for j,o in zip(jobs,out):
            got=[K.nest_of(p) for p in o['P']]; tot+=6; T.append(o['t']); V.append(o['vmax'])
            for b in range(6):
                if got[b]!=pr[b]: bad.append((stack,{k:(round(v,3) if isinstance(v,float) else 0) for k,v in j.items()},b,'want',pr[b],'got',got[b],o['P'][b].round(1).tolist(),round(float(np.linalg.norm(o['P'][b])),1)))
    print('stacks',N,'balls',tot,'wrong or lost',len(bad),'time to rest median %.2f max %.2f'%(np.median(T),max(T)),'left the toy',sum(b[7]>62 for b in bad),'stopped short',sum(b[7]<=62 for b in bad),'top speed %.0f mm/s'%max(V),'wall %.0fs'%(time.time()-t0))
    for b in bad[:14]: print(b)
