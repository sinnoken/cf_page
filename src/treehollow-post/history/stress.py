"""final strength tests. final.py K        -> trial files sq/pu in v_K/project
                         final.py project  -> the three kept tests in the real project (weakest ones given on the command line)"""
import sys, json, math, trimesh, numpy as np
STL='stl'
mm=lambda v:[f'{x:.2f} mm' for x in v]
def ray(m,deg,z,t):
    a=math.radians(deg); u=np.array([math.cos(a),math.sin(a),0]); w=np.array([-math.sin(a),math.cos(a),0])
    loc,_,tri=m.ray.intersects_location([u*60+w*t+np.array([0,0,z])],[-u],multiple_hits=True)
    if len(loc)==0: return None,None
    r=loc@u; i=int(np.argmax(r)); return r[i],loc[i]
Z=22.8
def lip(m,deg,side):
    """1.2 mm in from the slot's edge, on the given side (+1/-1)"""
    prev=None
    for t in np.arange(0,9,0.1):
        r,p=ray(m,deg,Z,side*t)
        if r is None: break
        if prev is not None and r-prev>4:   # jumped from the channel's far wall to the outer skin
            edge=side*t; break
        prev=r
    # lean of the slot from the edge at two heights
    def edge_at(z):
        pr=None
        for t in np.arange(-3,12,0.05):
            r,_=ray(m,deg,z,side*t)
            if pr is not None and r is not None and r-pr>4: return side*t
            pr=r
    e1,e2=edge_at(Z-3),edge_at(Z+3); lean=math.atan2(abs(e2-e1),6)
    t=edge+side*1.2/math.cos(lean); r,p=ray(m,deg,Z,t); return p,edge,math.degrees(lean)
def foot(): return [{"name":"握住底座","faces":[mm([28.5*math.cos(math.radians(-90+60*k)),28.5*math.sin(math.radians(-90+60*k)),2.5]) for k in range(6)],"between":{"z":[0,"4 mm"]}}]
def squeeze(k,places,body=None):
    m=trimesh.load(f'{STL}/trunk{k}.stl'); fs=[]
    for i,(deg,side) in enumerate(places):
        p,e,l=lip(m,deg,side); a=math.radians(deg); print('squeeze',k,deg,side,'slot edge %.2f lean %.0f'%(e,l),p.round(2))
        fs.append({"name":["拇指","食指","中指"][i],"spot":mm(p),"force":[f'{-60*math.cos(a):.3f} N',f'{-60*math.sin(a):.3f} N',0],"supports":False})
    d={"title":"單手用力握","format":"4.0","target":3,"duration":0,"down":[0,0,-1],"clamps":foot(),"forces":fs,"inputs":[]}
    if body: d['body']=body
    return d
def push(k,deg,body=None):
    m=trimesh.load(f'{STL}/trunk{k}.stl'); r,p=ray(m,deg,46.,0); a=math.radians(deg)
    d={"title":"側推杯口","format":"4.0","target":3,"duration":0,"down":[0,0,-1],"clamps":foot(),
      "forces":[{"name":"側推","spot":mm(p),"force":[f'{-40*math.cos(a):.3f} N',f'{-40*math.sin(a):.3f} N',0],"supports":False}],"inputs":[]}
    if body: d['body']=body
    return d
def back(body=None):
    m=trimesh.load(f'{STL}/roots.stl'); loc,_,_=m.ray.intersects_location([[0,-48,21.]],[[0,-1.,0]],multiple_hits=True); p=loc[np.argmax(loc[:,1])]
    d={"title":"扳靠背","format":"4.0","target":3,"duration":0,"down":[0,0,-1],
     "clamps":[{"name":"按住底座","faces":[mm([0,0,0])],"between":{"x":["-25 mm","25 mm"],"y":["-25 mm","25 mm"]}}],
     "forces":[{"name":"外扳","spot":mm(p),"force":[0,"-40 N",0],"supports":False}],"inputs":[]}
    if body: d['body']=body
    return d
P={1:[(30,1),(210,1)],2:[(-60,1),(60,1)],3:[(-60,1),(120,1)],4:[(-60,1),(60,1),(180,1)],5:[(0,1),(180,1)],6:[(0,-1),(180,-1)]}
def write(path,d): open(path,'w').write(json.dumps(d,ensure_ascii=False,indent=1)+'\n')
if __name__=='__main__':
    if sys.argv[1]!='project':
        for k in map(int,sys.argv[1:]):
            v=f'v_{k}/project'; write(v+'/sq.test.txt',squeeze(k,P[k])); write(v+'/pu.test.txt',push(k,90))
            import os
            for f in ('lip.test.txt','lip.stress.txt'):
                if os.path.exists(v+'/'+f): os.remove(v+'/'+f)
