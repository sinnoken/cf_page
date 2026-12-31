import json,base64,numpy as np,trimesh,sys,os
def load(path='parts-mesh.json.gz'):
    d=json.load((__import__('gzip').open if path.endswith('.gz') else open)(path)); out={}
    for b in d['bodies']:
        s=d['shapes'][b['shape']]
        v=np.frombuffer(base64.b64decode(s['positions']),'<f4').reshape(-1,3).astype(float)
        f=np.frombuffer(base64.b64decode(s['indices']),'<u4').reshape(-1,3)
        m=trimesh.Trimesh(v,f,process=False); m.merge_vertices(merge_tex=True,merge_norm=True)
        M=np.array(b['matrix'],float).reshape(4,4)
        if abs(M[3,:3]).sum()>1e-9 and abs(M[:3,3]).sum()<1e-9: M=M.T
        out[b['path'][-1] if isinstance(b['path'],list) else b['path']]=dict(mesh=m,M=M,file=b['file'],color=b['color'],vol=s['volume'])
    return out
if __name__=='__main__':
    o=load(*(sys.argv[1:2])); os.makedirs('stl',exist_ok=True); seen=set()
    for k,b in o.items():
        m=b['mesh']; print(k,b['file'],'tris',len(m.faces),'watertight',m.is_watertight,'vol',round(m.volume/1000,2),'kernel',round(b['vol']/1000,2),'z',m.bounds[:,2].round(2),'xy',m.extents[:2].round(1),'at',b['M'][:3,3].round(2))
        n=b['file'].replace('.part','')
        if n not in seen: seen.add(n); m.export(f'stl/{n}.stl')
