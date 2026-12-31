import random, itertools, sys
def play(D,strat,per,rng):
    s=[rng.randrange(6) for _ in range(D)]; cand=list(itertools.product(range(6),repeat=D)); cur=[rng.randrange(6) for _ in range(D)]; cost=0
    g=tuple(cur)
    while True:
        cost+=per; r=sum(a==b for a,b in zip(g,s))
        if r==D: return cost
        cand=[c for c in cand if sum(a==b for a,b in zip(g,c))==r]
        cl=lambda c: sum((c[d]-g[d])%6 for d in range(D))
        if strat=='cheap': m=min(map(cl,cand)); n=rng.choice([c for c in cand if cl(c)==m])
        elif strat=='any': n=rng.choice(cand)
        elif strat=='onestep':
            if len(cand)==1: n=cand[0]
            else:
                best=None
                for d in range(D):
                    q=list(g); q[d]=(q[d]+1)%6; h={}
                    for c in cand: k=sum(a==b for a,b in zip(q,c)); h[k]=h.get(k,0)+1
                    if len(h)>1:
                        w=sum(v*v for v in h.values()); 
                        if best is None or w<best[0]: best=(w,tuple(q))
                n=best[1] if best else min(cand,key=cl)
        else: # best worst-case split per cost among still-possible codes and small moves
            best=None; opts=set(rng.sample(cand,min(40,len(cand))))
            for mv in itertools.product(range(3),repeat=D):
                if 0<sum(mv)<=4: opts.add(tuple((g[d]+mv[d])%6 for d in range(D)))
            N=len(cand)
            for q in opts:
                if q==g: continue
                h={}
                for c in cand: k=sum(a==b for a,b in zip(q,c)); h[k]=h.get(k,0)+1
                import math
                gain=math.log2(N)-sum(v*math.log2(v) for v in h.values())/N+(1.0*h.get(D,0)/N)
                if gain<1e-6: continue
                v=gain/(cl(q)+per)
                if best is None or v>best[0]: best=(v,q)
            n=best[1] if best else cand[0]
        cost+=cl(n); g=n
rng=random.Random(5)
for per in (3,4):
    for st,N in (('any',800),('cheap',800),('onestep',400),('smart',150)):
        x=sorted(play(4,st,per,rng) for _ in range(N)); q=lambda p: x[int(p*len(x))]
        print(per,st,'mean %.1f'%(sum(x)/N),'20%%:%d 35%%:%d 50%%:%d 80%%:%d 90%%:%d 95%%:%d'%tuple(q(p) for p in (.2,.35,.5,.8,.9,.95)))
