"""Print check that owes nothing to the CAD kernel: (1) slice layer by layer and look for plastic laid on air,
(2) run PrusaSlicer with supports off and read time and filament from its G-code."""
import sys, os, re, subprocess, numpy as np, trimesh
from shapely.ops import unary_union
from shapely.geometry import Polygon, MultiPolygon
from shapely import maximum_inscribed_circle
def polys(sec):
    if sec is None: return Polygon()
    try: g=unary_union([p.buffer(0) for p in sec.polygons_full])
    except Exception: g=Polygon()
    return g
def parts(g): return [] if g.is_empty else (list(g.geoms) if hasattr(g,'geoms') else [g])
def layers(m,h=0.2):
    z0,z1=m.bounds[:,2]; zs=np.arange(h/2,z1-z0,h)
    secs=m.section_multiplane([0,0,z0],[0,0,1],zs)
    return zs,[polys(s) for s in secs]
def check(path,h=0.2):
    m=trimesh.load(path,force='mesh'); out={}
    out['watertight']=bool(m.is_watertight); out['size']=[round(float(x),2) for x in m.extents]; out['cm3']=round(abs(m.volume)/1000,2)
    zs,ls=layers(m,h); isl=[]; worst=[]; prev=None
    for z,g in zip(zs,ls):
        g=g.buffer(0)
        if prev is not None:
            for p in parts(g):
                if p.area>0.05 and p.intersection(prev).area<0.02*p.area+0.01: isl.append((round(float(z),2),round(p.area,2),[round(c,1) for c in p.centroid.coords[0]]))
            air=g.difference(prev.buffer(0.001))
            for a in parts(air):
                if a.area<0.05: continue
                r=maximum_inscribed_circle(a).length   # half width of the strip that has nothing under it
                worst.append((2*r,round(float(z),2),round(a.area,2),[round(c,1) for c in a.representative_point().coords[0]]))
        prev=g
    worst.sort(key=lambda t:-t[0]); out['islands']=isl; out['first_layer_mm2']=round(ls[0].area,1); out['first_layer_pieces']=len(parts(ls[0]))
    out['widest_unsupported_strips_mm']=[(round(w,2),z,a,c,'%.0f deg'%np.degrees(np.arctan(w/h))) for w,z,a,c in worst[:6]]
    return out
def slic(path,ini='./pla.ini',extra=()):
    g=path.rsplit('.',1)[0]+'.gcode'
    r=subprocess.run(['prusa-slicer','--export-gcode','--load',ini,'--center','110,110','-o',g,*extra,path],capture_output=True,text=True)
    if not os.path.exists(g): return {'error':(r.stdout+r.stderr)[-600:]}
    t=open(g).read(); f=lambda k: (re.findall(k+r'\s*=\s*(.+)',t) or [''])[-1]
    kinds={}
    cur=None
    for l in t.splitlines():
        if l.startswith(';TYPE:'): cur=l[6:]
        elif l.startswith('G1') and ' E' in l and cur: kinds[cur]=kinds.get(cur,0)+1
    return {'grams':f('; total filament used \\[g\\]') or f('; filament used \\[g\\]'),'time':f('; estimated printing time \\(normal mode\\)'),'messages':[x for x in (r.stdout+r.stderr).splitlines() if x.strip() and not re.match(r'^\d+ =>|^10 =>|Slicing|Processing',x)][:8],'moves':kinds}
if __name__=="__main__":
    for p in sys.argv[1:]:
        print(p); o=check(p); [print('  ',k,v) for k,v in o.items()]; [print('  ',k,v) for k,v in slic(p).items()]
