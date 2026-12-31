"""Real part meshes for the web page, in assembled rest position."""
import sys,json,base64,os,numpy as np,trimesh,fast_simplification
import os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__))); from loadid import load
want=dict(base=14000,tray=6000,lid=6000,clover=9000,shutter=3000,tail=3500,drawer=2500,dial=2600,cap=4200,screw=1500,marble=900,ball=900); S=200.0; res={}; tot=0
for k,b in load(sys.argv[1]).items():
    kind=k.rstrip('0123456789'); 
    if kind not in want: continue
    m=b['mesh']; v=np.asarray(m.vertices)@b['M'][:3,:3].T+b['M'][:3,3]; f=np.asarray(m.faces,np.int64)
    v2,f2=(fast_simplification.simplify(v.astype(np.float32),f,target_count=want[kind],agg=5) if len(f)>want[kind] else (v,f)); q=trimesh.Trimesh(v2,f2,process=True); assert len(q.vertices)<65536
    P=np.round(q.vertices*S).astype('<i2'); res[k]=dict(color=b['color'],p=base64.b64encode(P.tobytes()).decode(),i=base64.b64encode(np.asarray(q.faces).reshape(-1).astype('<u2').tobytes()).decode()); tot+=len(q.faces)
json.dump(dict(scale=S,parts=res),open(sys.argv[2],'w')); print(len(res),'parts',tot,'triangles',os.path.getsize(sys.argv[2]),'bytes')
