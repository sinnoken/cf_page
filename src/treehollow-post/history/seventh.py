import pickle
from itertools import permutations
from collections import Counter
pieces,orients,par,sols=pickle.load(open('braidset.pkl','rb'))
N=6
def comp(a,b): return tuple(b[a[i]] for i in range(N))
def rotp(p,r):
    q=[0]*N
    for i in range(N): q[(i+r)%N]=(p[i]+r)%N
    return tuple(q)
allp=set(permutations(range(N)))
miss=allp-set(par)
print("unreachable",len(miss)); 
print("classes",sorted({min(rotp(p,r) for r in range(N)) for p in miss}))
# add a duplicate of each type
def reach(multiset):
    # DP over used-count vectors
    from functools import lru_cache
    names=sorted(set(multiset)); cnt=[multiset.count(n) for n in names]
    level={tuple([0]*len(names)):{tuple(range(N))}}
    best={tuple(range(N)):0}
    seen=dict(level); depth=0
    while level:
        depth+=1; nxt={}
        for used,ps in level.items():
            for i,n in enumerate(names):
                if used[i]<cnt[i]:
                    u=list(used);u[i]+=1;u=tuple(u)
                    s=nxt.setdefault(u,set())
                    for p in ps:
                        for o in orients[n]: s.add(comp(p,o))
        for u,s in nxt.items():
            for p in s: best.setdefault(p,depth)
        level=nxt
    return best
base=list('ABCDEF')
for extra in 'ABCDEF':
    b=reach(base+[extra]); c=Counter(b.values()); print("plus",extra,len(b),dict(sorted(c.items())))
for drop in 'ABCDEF':
    b=reach([x for x in base if x!=drop]); print("without",drop,len(b),dict(sorted(Counter(b.values()).items())))
