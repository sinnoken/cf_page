from solver import *
import pickle, random, json
best,bysub=pickle.load(open('./best.pkl','rb'))
from pick_util import cyc, moves
rnd=random.Random(20261225)
cards=[]
def add(ch,title,ms,p,note='',free=False):
    t=bysub.get(tuple(ms)) or table(ms); s=t[p]; tot=sum(len(v) for v in t.values())
    cards.append(dict(n=len(cards)+1,chapter=ch,title=title,use=list(ms),target=list(p),stacks=tot,answers=len(s),solution=[list(x) for x in s[0]],note=note,free=free,need=best[p][0]))
# chapter 1: one new piece at a time
add(1,'借過一下',(1,),rot(PIECES[1],2)); add(1,'三對鄰居',(4,),rot(PIECES[4],1)); add(1,'兩岸互換',(3,),rot(PIECES[3],1)); add(1,'隔壁也換了',(2,),rot(PIECES[2],3))
add(1,'大家往右挪',(5,),PIECES[5]); add(1,'大家往左挪',(6,),PIECES[6]); add(1,'白繞一圈',(5,6),ID); add(1,'雙胞胎的把戲',(2,2),ID)
def pickone(ms,cy,n,avoid=()):
    t=bysub[ms]; c=[p for p,s in t.items() if len(s)==1 and best[p][0]==n and cyc(p)==cy and p not in avoid]
    c.sort(); return rnd.choice(c)
used=set()
# order matters: the same two pieces, the same two turns, only which one is on top differs
t=bysub[(1,4)]
pairs=[]
for p,s in t.items():
    if len(s)==1 and best[p][0]==2:
        (a,b)=s[0]; q=[pp for pp,ss in t.items() if ss==[(b,a)]]
        if q and best[q[0]][0]==2 and a[0]==1: pairs.append((p,q[0]))
p,q=rnd.choice(sorted(pairs)); add(2,'誰先誰後（上）',(1,4),p); add(2,'誰先誰後（下）',(1,4),q); used|={p,q}
for ms,cy in [((1,3),(3,2,1)),((3,4),(4,1,1)),((1,2),(4,1,1)),((2,4),(6,)),((2,3),(4,2)),((2,2),(3,3)),((1,2),(3,2,1)),((2,2),(5,1))]:
    p=pickone(ms,cy,2,used); used.add(p); add(2,'?',ms,p)
for ms,cy in [((2,3,4),(3,2,1)),((1,3,4),(3,1,1,1)),((2,2,4),(6,)),((1,3,4),(5,1)),((2,2,3),(2,2,1,1)),((2,2,3),(3,3)),((1,2,4),(3,1,1,1)),((1,2,4),(4,2)),((2,2,4),(3,2,1)),((1,2,3),(6,)),((1,2,3),(4,1,1)),((1,2,2),(3,2,1))]:
    p=pickone(ms,cy,3,used); used.add(p); add(3,'?',ms,p)
def rare(ms,k,avoid):
    t=bysub[ms]; c=sorted((len(s),p) for p,s in t.items() if best[p][0]==4 and p not in avoid); m=c[0][0]; return rnd.choice([p for n,p in c if n==m])
add(4,'通通送到對門',(2,2,3,4),tuple((i+3)%6 for i in range(6)))
p=rare((1,3,4,5),0,used); used.add(p); add(4,'?',(1,3,4,5),p)
p=rare((1,2,2,6),0,used); used.add(p); add(4,'?',(1,2,2,6),p)
add(4,'照鏡子',(1,2,2,4),tuple((-i)%6 for i in range(6)))
p=rare((1,2,3,4),0,used); used.add(p); add(4,'?',(1,2,3,4),p)
add(4,'門縫裡的鏡子',(1,2,2,3),tuple((1-i)%6 for i in range(6)))
p=rare((2,2,3,4),0,used); used.add(p); add(4,'?',(2,2,3,4),p)
p=rare((1,2,2,3),0,used); used.add(p); add(4,'?',(1,2,2,3),p)
L2=tuple((i-2)%6 for i in range(6)); R2=tuple((i+2)%6 for i in range(6))
add(5,'都往左兩扇門',(2,2,3,4,5),L2,free=True); add(5,'都往右兩扇門',(2,2,3,4,6),R2,free=True)
if __name__=='__main__':
    for c in cards: print(c['n'],c['chapter'],c['title'],c['use'],'target',c['target'],'cyc',cyc(tuple(c['target'])),'%d/%d'%(c['answers'],c['stacks']),'need',c['need'],'top->bottom',c['solution'])
    json.dump(cards,open('./deck.json','w'),ensure_ascii=False,indent=0)
