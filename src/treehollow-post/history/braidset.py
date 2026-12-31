# Enumerate every way six balls can move by at most one door, then what the set can do.
from itertools import permutations, combinations, product
from collections import defaultdict, Counter
N=6
def rot(p,r):   # piece turned by r steps: port i+r -> p[i]+r
    q=[0]*N
    for i in range(N): q[(i+r)%N]=(p[i]+r)%N
    return tuple(q)
def comp(first,second):  # ball falls through first (upper) then second
    return tuple(second[first[i]] for i in range(N))
ident=tuple(range(N))
all_one=[p for p in permutations(range(N)) if all((p[i]-i)%N in (0,1,N-1) for i in range(N))]
print("permutations with every move <= 1 door:",len(all_one))
orb={}
for p in all_one:
    k=min(rot(p,r) for r in range(N)); orb.setdefault(k,set()).add(p)
print("types up to turning:",len(orb)-1,"(+ the do-nothing one)")
for k,v in orb.items(): print(k,"orientations",len(v))
def parity(p):
    s=0
    for i in range(N):
        for j in range(i): s^= p[j]>p[i]
    return s
pieces={
 'A':(1,0,2,3,4,5),      # one swap
 'B':(1,0,3,2,4,5),      # two swaps next to each other
 'C':(1,0,2,4,3,5),      # two swaps opposite
 'D':(1,0,3,2,5,4),      # three swaps
 'E':tuple((i+1)%N for i in range(N)), # whirl +
 'F':tuple((i-1)%N for i in range(N)), # whirl -
}
for k,p in pieces.items(): print(k,p,"orient",len({rot(p,r) for r in range(N)}),"parity",parity(p))
orients={k:sorted({rot(p,r) for r in range(N)}) for k,p in pieces.items()}
# reach by number of pieces, each used once
par={ident:0}
sols=defaultdict(Counter)
names=list(pieces)
for n in range(1,7):
    new=0
    for order in permutations(names,n):
        cur={ident:1}
        cur=Counter({ident:1})
        for k in order:
            nxt=Counter()
            for p,c in cur.items():
                for o in orients[k]: nxt[comp(p,o)]+=c
            cur=nxt
        for p,c in cur.items():
            sols[frozenset(order)][p]+=c
            if p not in par: par[p]=n; new+=1
    print(n,"pieces: newly reachable",new,"total",len(par))
print(Counter(par.values()))
import pickle; pickle.dump((pieces,orients,par,dict(sols)),open('braidset.pkl','wb'))
