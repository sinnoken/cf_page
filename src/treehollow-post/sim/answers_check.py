"""Build every card's printed answer from the real part meshes and drop the balls: does the card come true?"""
import sys, json, numpy as np, time
from run import *
from deck_titles import full
K=Kit(sys.argv[1]); rng=np.random.default_rng(40); bad=0; n=0; t0=time.time()
part=int(sys.argv[2]) if len(sys.argv)>2 else 0; of=int(sys.argv[3]) if len(sys.argv)>3 else 1
for c in full():
    if c['n']%of!=part: continue
    st=[tuple(x) for x in c['solution']][::-1]; assert list(predict(st))==c['target'],c['n']
    K.world(st,f'/tmp/wa{part}.bin',jitter=.35,rng=rng); jobs=[dict(r=r,mu=mu,e=e,rr=.02,start=K.start(r),tt=tt,tmax=5) for r,mu,e,tt in [(6,.3,.5,.3),(6,.45,.75,.15),(6.35,.2,.65,.45)]]
    for o in sim(f'/tmp/wa{part}.bin',jobs):
        got=[K.nest_of(p) for p in o['P']]; n+=6
        if got!=c['target']: bad+=1; print('card',c['n'],'wanted',c['target'],'got',got,o['P'].round(1).tolist())
print('cards',40//of,'balls',n,'drops that missed',bad,'%.0f s'%(time.time()-t0))
