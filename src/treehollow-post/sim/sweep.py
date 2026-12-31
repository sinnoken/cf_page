"""Turn the disc from loading to dropping in 1 degree steps on the crown, and past both stops: where does plastic meet plastic?"""
import numpy as np, manifold3d as mf
from meshes import load
S={}
for b in load('parts-mesh.json.gz').values():
    n=b['file'].replace('.part','')
    if n not in S: m=b['mesh']; S[n]=mf.Manifold(mf.Mesh(np.asarray(m.vertices,np.float32),np.asarray(m.faces,np.uint32)))
crown,dial=S['crown'],S['dial'].translate([0,0,24.02])
v=[(a,(crown^dial.rotate([0,0,a])).volume()) for a in range(0,31)]
print('0 to 30 degrees: largest overlap %.4f mm3'%max(x for _,x in v))
for a in (-6,-5,-4,-3,-2,-1,31,32,33,34,35,36): print('  at %d deg: overlap %.2f mm3'%(a,(crown^dial.rotate([0,0,a])).volume()))
# play of the disc: how far it can shift sideways before it touches the axle
for r in (.2,.3,.4): print('  shifted %.1f mm: %.3f mm3'%(r,max((crown^dial.rotate([0,0,15]).translate([r*np.cos(t),r*np.sin(t),0])).volume() for t in np.linspace(0,6.28,12,endpoint=False))))
# balls that wait on the crown floor inside the disc: nothing squeezes them
ball=mf.Manifold.sphere(6.35,96)
w=0
for k in range(6):
    t=np.radians(-90+60*k+30); w=max(w,((crown+dial.rotate([0,0,30]))^ball.translate([26*np.cos(t),26*np.sin(t),24+6.37])).volume())
print('12.7 mm balls waiting in the disc: overlap %.4f mm3'%w)
