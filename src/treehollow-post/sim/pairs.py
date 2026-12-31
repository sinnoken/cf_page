"""Every piece that can sit on every other, at all six turns, pushed 0.3 mm to six sides: does plastic meet plastic?"""
import numpy as np, manifold3d as mf, time, trimesh
from meshes import load
S={}
for b in load('parts-mesh.json.gz').values():
    n=b['file'].replace('.part','')
    if n in S: continue
    m=b['mesh']; S[n]=mf.Manifold(mf.Mesh(np.asarray(m.vertices,np.float32),np.asarray(m.faces,np.uint32)))
def slab(m,z0,z1): return m.trim_by_plane([0,0,1],z0).trim_by_plane([0,0,-1],-z1)
up={n:slab(S[n],-1,13) for n in ['trunk%d'%k for k in range(1,7)]+['crown']}
low={**{'trunk%d'%k:slab(S['trunk%d'%k],40,49).translate([0,0,-44]) for k in range(1,7)},'roots':slab(S['roots'],28,37).translate([0,0,-32])}
t0=time.time(); n=0; worst=0; worstpush=0; tight=0
for a,L in low.items():
    for b,U in up.items():
        for t in range(6):
            q=U.rotate([0,0,60*t]).translate([0,0,0.02]); v=(L^q).volume(); n+=1; worst=max(worst,v)
            d=np.radians(60*((n)%6)+15*(n%2)); v2=(L^q.translate([0.3*np.cos(d),0.3*np.sin(d),0])).volume(); worstpush=max(worstpush,v2)
print('pairings',n,'largest overlap seated %.4f mm3'%worst,'pushed 0.3 mm sideways %.4f mm3'%worstpush,'%.0f s'%(time.time()-t0))
