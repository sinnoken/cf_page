from solver import *
import pickle, collections
best={ID:(0,[()])}; bysub={}
for n in range(1,6):
    for ms in multisets(n):
        t=table(ms); bysub[ms]=t
        for p,s in t.items():
            if p not in best or best[p][0]>n: best[p]=(n,[(ms,len(s))])
            elif best[p][0]==n: best[p][1].append((ms,len(s)))
print("reached",len(best),collections.Counter(v[0] for v in best.values()))
pickle.dump((best,bysub),open('best.pkl','wb'))
sp={'opposite i+3':tuple((i+3)%6 for i in range(6)),'i+2':tuple((i+2)%6 for i in range(6)),'i-2':tuple((i-2)%6 for i in range(6)),
 'mirror through doors':tuple((-i)%6 for i in range(6)),'mirror between doors':tuple((1-i)%6 for i in range(6)),
 'swap front/back only':(3,1,2,0,4,5),'swap two apart':(2,1,0,3,4,5),'three-cycle':(1,2,0,3,4,5),'three-cycle spread':(2,1,4,3,0,5),'two three-cycles':(2,3,4,5,0,1)}
for k,p in sp.items(): print(k,p,best[p][0],best[p][1][:8])
five=[p for p,v in best.items() if v[0]==5]; print("need five:",[(p,best[p][1]) for p in five])
four=[p for p,v in best.items() if v[0]==4]; print("need four",len(four))
