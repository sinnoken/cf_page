"""Stack real meshes, drop six balls, compare each ball's nest with the solver's prediction."""
import trimesh, numpy as np, subprocess, struct, sys, time, json, os
from meshes import load
from solver import PIECES, ORI, rot, comp, ID
Z=np.array
def rz(a): c,s=np.cos(a),np.sin(a); return Z([[c,-s,0],[s,c,0],[0,0,1.0]])
class Kit:
    def __init__(s,path='parts-mesh.json.gz',check=False):
        s.t={}
        import fast_simplification
        for k,b in load(path).items():
            n=b['file'].replace('.part','')
            if n in s.t or n.startswith('letter'): continue
            m=b['mesh']; v,f=np.asarray(m.vertices,np.float32),np.asarray(m.faces,np.int64)
            v2,f2=fast_simplification.simplify(v,f,target_count=max(6000,int(len(f)*0.16)),agg=3)
            q=trimesh.Trimesh(v2,f2,process=False); s.err=getattr(s,'err',{}); 
            smp=m.sample(4000,seed=1) if check else None
            if check: s.err[n]=(len(f),len(f2),float(np.abs(trimesh.proximity.closest_point(q,smp)[1]).max()))
            s.t[n]=q.triangles.astype(np.float32)
        s.pitch=44.0; s.seat=32.0; s.floor=24.0; s.load_r=26.0; s.nest_r=48.0
    def world(s,stack,file,jitter=0.0,rng=None,tiltdeg=0.0):
        """stack: bottom->top list of (kind,turn)."""
        tris=[s.t['roots']]; z=s.seat
        for i,(k,t) in enumerate(stack):
            a=np.radians(60*t); d=np.zeros(3)
            if jitter and rng is not None: a+=rng.uniform(-1,1)*jitter/28.5; d[:2]=rng.uniform(-1,1,2)*jitter
            tris.append((s.t[f'trunk{k}']@rz(a).T+[d[0],d[1],z]).astype(np.float32)); z+=s.pitch
        d=np.zeros(3); a=0
        if jitter and rng is not None: a+=rng.uniform(-1,1)*jitter/28.5; d[:2]=rng.uniform(-1,1,2)*jitter
        tris.append((s.t['crown']@rz(a).T+[d[0],d[1],z]).astype(np.float32)); s.crownz=z
        w=np.concatenate(tris); di=(s.t['dial']+[0,0,z+s.floor]).astype(np.float32)
        with open(file,'wb') as f:
            for x in (w,di): f.write(struct.pack('<i',len(x))); f.write(x.reshape(-1).tobytes())
    def start(s,r,a0=30.0):
        return [(s.load_r*np.cos(np.radians(-90+60*k+a0)),s.load_r*np.sin(np.radians(-90+60*k+a0)),s.crownz+s.floor+r+0.05) for k in range(6)]
    def nest_of(s,p):
        r=np.hypot(p[0],p[1]); a=(np.degrees(np.arctan2(p[1],p[0]))+90)%360; k=int(round(a/60))%6
        da=abs((a-60*k+180)%360-180); near=np.hypot(p[0]-s.nest_r*np.cos(np.radians(-90+60*k)),p[1]-s.nest_r*np.sin(np.radians(-90+60*k)))
        return k if near<6 and p[2]<14 else -1
def sim(file,jobs,trace=False):
    """jobs: list of dict(r,mu,e,rr,a0,a1,ts,tt,tmax,start)"""
    inp=''.join('%g %g %g %g %g %g %g %g %g 0\n'%(j['r'],j['mu'],j['e'],j['rr'],np.radians(j.get('a0',30)),np.radians(j.get('a1',0)),j.get('ts',0.15),j.get('tt',0.3),j.get('tmax',4))+' '.join('%g %g %g'%tuple(p) for p in j['start'])+'\n' for j in jobs)
    q=subprocess.run(['./balls',file]+(['t'] if trace else []),input=inp,capture_output=True,text=True)
    out=[]
    for l in q.stdout.splitlines():
        v=[float(x) for x in l.split()]; out.append(dict(t=v[0],vmax=v[1],P=np.array(v[2:]).reshape(6,3)))
    return (out,q.stderr) if trace else out
def predict(stack):
    p=ID
    for k,t in reversed(stack): p=comp(p,rot(PIECES[k],t))
    return p
if __name__=='__main__':
    K=Kit(); 
    for k in range(1,7):
        t0=time.time(); K.world([(k,0)],'/tmp/w.bin'); o=sim('/tmp/w.bin',[dict(r=6,mu=.3,e=.5,rr=.02,start=K.start(6))])[0]
        got=[K.nest_of(p) for p in o['P']]; print(k,'got',got,'predicted',list(predict([(k,0)])),'t',o['t'],'vmax',o['vmax'],'wall %.1fs'%(time.time()-t0)); 
        if -1 in got: print(o['P'].round(1).tolist())
