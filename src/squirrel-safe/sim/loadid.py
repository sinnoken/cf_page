import gzip,json,base64,numpy as np,trimesh
def load(path):
    d=json.load((gzip.open if path.endswith('.gz') else open)(path)); out={}; cache={}
    for b in d['bodies']:
        s=b['shape']
        if s not in cache:
            q=d['shapes'][s]; v=np.frombuffer(base64.b64decode(q['positions']),'<f4').reshape(-1,3).astype(float); f=np.frombuffer(base64.b64decode(q['indices']),'<u4').reshape(-1,3); m=trimesh.Trimesh(v,f,process=False); m.merge_vertices(merge_tex=True,merge_norm=True); cache[s]=m
        M=np.array(b['matrix'],float).reshape(4,4)
        if abs(M[3,:3]).sum()>1e-9 and abs(M[:3,3]).sum()<1e-9: M=M.T
        out[b['id'].split('#')[-1]]=dict(mesh=cache[s],M=M,file=b['file'],color=b['color'],name=b['path'][-1])
    return out
