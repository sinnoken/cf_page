"""Whole toy, real meshes: marbles in random cups, balls in the clover, twist, wait until everything rests, read gauge and miss lane."""
import sys,json,time,collections,subprocess,numpy as np
import os; HERE=os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0,HERE)
from loadid import load
from model import write
from scipy.spatial.transform import Rotation as Rot
import trimesh, fast_simplification
F=43.0; A=28.6; R=18.0; LIDTOP=77.4
AX=[(A,A),(-A,A),(-A,-A),(A,-A)]; FD=[225,315,45,135]
def world(b): return np.asarray(b['mesh'].vertices)@b['M'][:3,:3].T+b['M'][:3,3]
def tri(b,err=None,name=''):
    m=b['mesh']; v=np.asarray(m.vertices,np.float32); f=np.asarray(m.faces,np.int64); M=b['M']
    if len(f)>9000:
        v2,f2=fast_simplification.simplify(v,f,target_count=max(8000,int(len(f)*0.2)),agg=3)
        q=trimesh.Trimesh(v2,f2,process=False)
        if err is not None: err[name]=(len(f),len(f2),round(float(np.abs(trimesh.proximity.closest_point(q,m.sample(3000,seed=1))[1]).max()),3))
        v,f=np.asarray(v2),np.asarray(f2)
    w=v@M[:3,:3].T+M[:3,3]; return w[f].astype(np.float32)
def spinz(t,deg,x=0,y=0):
    a=np.radians(deg); c,s=np.cos(a),np.sin(a); q=t.copy(); X=t[...,0]-x; Y=t[...,1]-y; q[...,0]=x+c*X-s*Y; q[...,1]=y+s*X+c*Y; return q
class Safe:
    def __init__(s,path,check=False):
        s.b=load(path); s.err={}; e=s.err if check else None; s.t={k:tri(b,e,k) for k,b in s.b.items() if not k.startswith(('marble','ball','cap','screw'))}
        global F,LIDTOP
        F=float(s.t['dial1'][...,2].min()); w=s.t['lid'][...,2]; LIDTOP=round(float(np.asarray(s.b['clover']['mesh'].vertices@s.b['clover']['M'][:3,:3].T+s.b['clover']['M'][:3,3])[:,2].max()),2) if 0 else F+34.4; s.F=F
        if check: print('shape loss mm',s.err,'dials rest at',round(F,2),'lid top',round(LIDTOP,2))
    def static(s,skip=()): return [s.t[k] for k in ('base','tray','lid','shutter','tail','drawer') if k in s.t and k not in skip]
def where(p):
    x,y,z=p
    if y<-44:
        if z<14.5: return 'miss'
        return 'hit' if z<26.5 and x>3 else 'entry'
    if z<27.5 and abs(x)<25: return 'miss'
    return 'cup' if z>F-1 else 'tray'
def one(S,rng,file,per,opt):
    nud=rng.uniform(-1,1,4)*opt.get('nudge',2.0); D=[spinz(S.t[f'dial{i+1}'],nud[i],*AX[i]) for i in range(4)]
    st=np.concatenate(S.static()+D); write([st,S.t['clover']],file); jobs='';info=[]; g=9810
    for _ in range(per):
        hit=[0 if rng.random()<opt.get('hitp',.45) else int(rng.integers(1,6)) for _ in range(4)]; bonus=opt.get('bonus',0)
        mu=rng.uniform(.12,.5); rr=rng.uniform(.005,.06); tt=rng.uniform(.12,.6); tl=np.radians(rng.uniform(0,opt.get('tilt',2))); az=rng.uniform(0,6.283); e=rng.uniform(.25,.75); low=opt.get('low',0)
        s='%d %g %g %g %g %g %g %g\n0 0 0 0 0 0 0 0 0 0 0\n1 0 0 0 0 0 0 .05 %g 0 %g\n'%(8,mu,rr,opt.get('tmax',4),g*np.sin(tl)*np.cos(az),g*np.sin(tl)*np.sin(az),-g*np.cos(tl),-3,.05+tt,np.radians(45))
        for i in range(4):
            d=10+rng.uniform(-.25,.25); t=np.radians(90*i); q=Rot.random(random_state=int(rng.integers(1<<31))).as_matrix() if low else np.eye(3)
            s+='%g %g %g %g %g %g %g 0 0 0 '%(d/2,1.2e-3,e,low*d/2,22.45*np.cos(t),22.45*np.sin(t),LIDTOP+d/2+.05)+' '.join('%g'%v for v in q.reshape(-1))+'\n'
        for i,(x,y) in enumerate(AX):
            t=np.radians(FD[i]+6+60*hit[i]+nud[i]); M=16+rng.uniform(-.4,.4); zc=F+4.8+np.sqrt((M/2)**2-49)
            s+='%g 2.5e-3 %g 0 %g %g %g 0 0 0 1 0 0 0 1 0 0 0 1\n'%(M/2,e,x+R*np.cos(t),y+R*np.sin(t),zc+.03)
        jobs+=s; info.append((hit,dict(mu=round(mu,2),e=round(e,2),tt=round(tt,2),tilt=round(float(np.degrees(tl)),1))))
    out=subprocess.run([HERE+'/play',file]+(['80'] if opt.get('trace') else []),input=jobs,capture_output=True,text=True)
    res=[]
    for l,(h,i) in zip(out.stdout.splitlines(),info):
        v=[float(x) for x in l.split()]; P=np.array(v[2:]).reshape(8,5)[:,2:]; res.append((h,i,v[0],P))
    return res,nud,out.stderr
def mass(path,N,per,seed,opt={},show=8,tag=''):
    S=Safe(path,check=True); rng=np.random.default_rng(seed); n=bad=0; B=[]; T=[]; t0=time.time(); C=collections.Counter(); wrongcount=0
    for w in range(N):
        res,nud,_=one(S,rng,f'/tmp/full{seed}.bin',per,opt)
        for h,i,t,P in res:
            T.append(t); got=[where(P[k]) for k in range(4)]
            for k in range(4):
                n+=1; want='hit' if h[k]==0 else 'miss'; C[(want,got[k])]+=1
                if got[k]!=want: bad+=1; B.append((want,got[k],'dial',k+1,'cup',h[k],i,round(float(nud[k]),1),P[k].round(1).tolist()))
    short=sum(1 for q in B if q[1] in('entry','cup','tray')); print(tag,'balls',n,'false answers',bad-short,'balls short',short,dict(C),'rest after %.2f s median %.2f max'%(np.median(T),max(T)),'%.0fs'%(time.time()-t0),flush=True)
    for b in B[:show]: print('   ',b,flush=True)
if __name__=='__main__': mass(sys.argv[1],int(sys.argv[2]),int(sys.argv[3]),int(sys.argv[4]),eval(sys.argv[5]) if len(sys.argv)>5 else {})
