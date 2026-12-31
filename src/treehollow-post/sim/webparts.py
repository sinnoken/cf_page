"""Pack the real part meshes for the web page: decimated, 16-bit, one JSON file of base64."""
import sys, json, base64, numpy as np, trimesh, fast_simplification
from meshes import load
src=sys.argv[1] if len(sys.argv)>1 else 'parts-mesh.json.gz'; out=sys.argv[2] if len(sys.argv)>2 else './web/parts.json'
want={'roots':13000,'crown':8000,'dial':9000,'trunk1':9000,'trunk2':9000,'trunk3':9000,'trunk4':9500,'trunk5':9000,'trunk6':9000}
S=250.0 # units per mm (0.004 mm)
res={}; tot=0
for name,b in load(src).items():
    n=b['file'].replace('.part','')
    if n not in want or n in res: continue
    m=b['mesh']; v,f=np.asarray(m.vertices,np.float32),np.asarray(m.faces,np.int64)
    v2,f2=fast_simplification.simplify(v,f,target_count=want[n],agg=5)
    q=trimesh.Trimesh(v2,f2,process=True); dev=np.abs(trimesh.proximity.closest_point(q,m.sample(3000,seed=2))[1]).max()
    P=np.round(q.vertices*S).astype('<i2'); I=np.asarray(q.faces).reshape(-1); assert len(q.vertices)<65536
    res[n]=dict(color=b['color'],title=name,p=base64.b64encode(P.tobytes()).decode(),i=base64.b64encode(I.astype('<u2').tobytes()).decode()); tot+=len(q.faces)
    print(n,len(f),'->',len(q.faces),'verts',len(q.vertices),'max deviation %.3f mm'%dev)
json.dump(dict(scale=S,parts=res),open(out,'w')); import os; print('triangles',tot,'bytes',os.path.getsize(out))
