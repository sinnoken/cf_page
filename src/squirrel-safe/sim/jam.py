import sys; sys.path[:0]=[__file__.rsplit('/',1)[0] if '/' in __file__ else '.']
import numpy as np, subprocess, struct, itertools, collections
from meshes import load
from scipy.spatial.transform import Rotation as Rot
import os; LOW=float(os.environ.get('LOW','.95'))
which,js,N,seed=sys.argv[1],sys.argv[2],int(sys.argv[3]),int(sys.argv[4]); B=load(js)
def w(name):
    for b in B.values():
        if b['file']==name+'.part':
            m=b['mesh'].copy(); m.apply_transform(b['M']); return m.triangles.astype(np.float32)
W=np.concatenate([w('base'),w('tray'),w('tail'),w('drawer')]); bn=f'/tmp/jam_{which}_{seed}.bin'
with open(bn,'wb') as f: f.write(struct.pack('<i',1)); f.write(struct.pack('<i',len(W))); f.write(W.reshape(-1).tobytes())
rng=np.random.default_rng(seed); inp=''; meta=[]; J=[]
G=[(10.82,31.42),(-31.42,10.82),(-10.82,-31.42),(31.42,-10.82)]; T=[(17.27,14.61),(-14.61,17.27),(-17.27,-14.61),(14.61,-17.27)]
pts=G if which=='hub' else T
sets=[(0,1,2,3)] if which=='hub' else [(0,1,2,3),(2,3),(0,1),(0,2,3),(1,2,3),(1,3),(0,1,2),(1,2),(0,2)]
for i in range(N):
    S=sets[i%len(sets)]; flat=rng.random()<.5; same=rng.random()<.5; e=rng.uniform(.25,.72); tilt=np.radians(rng.uniform(0,2)); az=rng.uniform(0,6.283); g=9810
    inp+='%d %g %g 5 %g %g %g -5\n0 0 0 0 0 0 0 0 0 0 0\n'%(len(S),rng.uniform(.15,.4),rng.uniform(.01,.06),g*np.sin(tilt)*np.cos(az),g*np.sin(tilt)*np.sin(az),-g*np.cos(tilt)); meta.append((S,flat,round(e,2)))
    z0=(54 if which=='hub' else 41)
    J.append([])
    for b in S:
        x,y=pts[b]; r=5+rng.uniform(-.12,.12); q=Rot.random(random_state=int(rng.integers(1<<31))).as_matrix().reshape(-1); j=.8 if same else 1.8
        inp+='%g 1.2e-3 %g %g %g %g %g %g %g 0 '%(r,e,r*LOW if flat else 0,x+rng.uniform(-j,j),y+rng.uniform(-j,j),z0+(0 if same else rng.uniform(0,9)),*rng.uniform(-60,60,2))+' '.join('%g'%c for c in q)+'\n'; J[-1].append((r,e,flat,q))
o=subprocess.run([os.environ.get('PLAY','./play'),bn],input=inp,capture_output=True,text=True).stdout.splitlines(); bad=0; balls=0; T_=[]; c=collections.Counter()
for l,(S,flat,e) in zip(o,meta):
    v=[float(x) for x in l.split()]; P=[v[4+5*b:7+5*b] for b in range(len(S))]; T_.append(v[0]); balls+=len(S)
    ok=(lambda p:p[1]<-46 and p[1]>-58 and p[2]<26) if which=='hub' else (lambda p:p[1]<-60)
    n=sum(ok(p) for p in P); 
    if n<len(S): bad+=1; c[flat]+=1; print('  short',n,'of',S,'flat' if flat else 'round','e',e,'t %.2f'%v[0],[[round(q,1) for q in p] for p in P])

def again(k,P,gv,tm):
    s='%d %g %g %g %g %g %g -5\n0 0 0 0 0 0 0 0 0 0 0\n'%(len(P),.3,.04,tm,*gv)
    for (r,e,fl,q),p in zip(J[k],P): s+='%g 1.2e-3 %g %g %.4f %.4f %.4f 0 0 0 '%(r,e,r*LOW if fl else 0,*p)+' '.join('%g'%c for c in q)+'\n'
    v=[float(x) for x in subprocess.run([os.environ.get('PLAY','./play'),bn],input=s,capture_output=True,text=True).stdout.split()]
    return [v[4+5*b:7+5*b] for b in range(len(P))]
for k,(l,(S,flat,e)) in enumerate(zip(o,meta)):
    v=[float(x) for x in l.split()]; P=[v[4+5*b:7+5*b] for b in range(len(S))]
    if all(ok(p) for p in P): continue
    res=[]
    for d in ((1,0),(-1,0),(0,1),(0,-1)):
        Q=again(k,P,(4905*d[0],4905*d[1],-9810),.1); Q=again(k,Q,(0,0,-9810),5); res.append(sum(ok(p) for p in Q))
    print('  jolt 0.5 g for 0.1 s, right/left/back/front: balls through',res,'of',len(S))
print(which,'runs',len(o),'balls',balls,'runs with a ball short',bad,dict(c),'median time %.2f max %.2f'%(np.median(T_),max(T_)))
