from solver import *
import pickle, collections
best,bysub=pickle.load(open('best.pkl','rb'))
def moves(p): return [min((p[i]-i)%6,(i-p[i])%6) for i in range(6)]
def cyc(p):
    seen=set();c=[]
    for i in range(6):
        if i in seen: continue
        n=0;j=i
        while j not in seen: seen.add(j);j=p[j];n+=1
        c.append(n)
    return tuple(sorted(c,reverse=True))
for n in (2,3):
    for ms in multisets(n):
        t=bysub[ms]; tot=sum(len(v) for v in t.values())
        u=[p for p,s in t.items() if len(s)==1 and best[p][0]==n]
        if not u: continue
        print(ms,"stacks",tot,"unique and truly need",n,":",len(u), collections.Counter(cyc(p) for p in u).most_common(5))
for ms in multisets(4):
    t=bysub[ms]; tot=sum(len(v) for v in t.values())
    u=sorted((len(s),p) for p,s in t.items() if best[p][0]==4)
    if u: print(ms,"stacks",tot,"need 4:",len(u),"fewest solutions",u[:3], 'rarest rate 1/%d'%(tot//u[0][0]))
