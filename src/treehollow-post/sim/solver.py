"""Exhaustive solver for the tower.  Ports 0..5 counter-clockwise from above, 0 = front.
A piece maps the port a ball enters on top to the port it leaves by below."""
from itertools import permutations, product, combinations
from collections import Counter, defaultdict
N=6
ID=tuple(range(N))
PIECES={1:(1,0,2,3,4,5), 2:(1,0,3,2,4,5), 3:(1,0,2,4,3,5), 4:(1,0,3,2,5,4),
        5:tuple((i+1)%N for i in range(N)), 6:tuple((i-1)%N for i in range(N))}  # 5 = every ball one door to the right (seen from outside), 6 = left
STOCK=[1,2,2,3,4,5,6]
def rot(p,r):
    q=[0]*N
    for i in range(N): q[(i+r)%N]=(p[i]+r)%N
    return tuple(q)
ORI={}
for k,p in PIECES.items():
    d={}
    for r in range(N): d.setdefault(rot(p,r),r)
    ORI[k]=[(r,o) for o,r in d.items()]          # distinct turns only
def comp(first,second): return tuple(second[first[i]] for i in range(N))
def stacks(ms):
    """all distinct stacks of the multiset, listed from the TOP down: ((kind,turn),...) , perm"""
    for order in sorted(set(permutations(ms))):
        for turns in product(*[ORI[k] for k in order]):
            p=ID
            for r,o in turns: p=comp(p,o)
            yield tuple((k,t[0]) for k,t in zip(order,turns)), p
def table(ms):
    d=defaultdict(list)
    for s,p in stacks(ms): d[p].append(s)
    return d
def multisets(n): return sorted(set(combinations(STOCK,n)))
if __name__=="__main__":
    for n in range(1,6):
        for ms in multisets(n):
            t=table(ms); tot=sum(len(v) for v in t.values()); c=Counter(len(v) for v in t.values())
            print(ms,"stacks",tot,"targets",len(t),"unique",c.get(1,0),"fewest",min(c))
