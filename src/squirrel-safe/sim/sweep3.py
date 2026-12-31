"""Independent overlap sweep of every moving part on the final meshes."""
import sys; import os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from loadid import load; import numpy as np, manifold3d as m3
B=load(sys.argv[1]); 
def man(b): m=b['mesh']; v=m.vertices@b['M'][:3,:3].T+b['M'][:3,3]; q=m3.Manifold(m3.Mesh(np.asarray(v,np.float32),np.asarray(m.faces,np.uint32))); return q
G={k:man(b) for k,b in B.items()}; print({k:str(g.status()) for k,g in G.items() if str(g.status())!='Error.NoError'})
ov=lambda a,b: (a^b).volume()
def report(name,vals): w=max(vals,key=lambda t:t[1]); print('%-34s poses %d, biggest overlap %.2f mm3 at %s'%(name,len(vals),w[1],w[0]),flush=True)
names=list(G); vals=[((a,b),ov(G[a],G[b])) for i,a in enumerate(names) for b in names[i+1:]]
bad=[(k,round(v,2)) for k,v in vals if v>0.05]; print('at rest, pairs',len(vals),'overlapping',bad)
fixed=['base','tray','lid']
rotz=lambda g,a,x,y: g.translate([-x,-y,0]).rotate([0,0,a]).translate([x,y,0])
ax={1:(28.6,28.6),2:(-28.6,28.6),3:(-28.6,-28.6),4:(28.6,-28.6)}
# dials: every detent, and between detents lifted by the crown (3.8 mm play)
for i in (1,4):
    d,c=G[f'dial{i}'],G[f'cap{i}']; V=[]
    for k in range(6):
        for n in ['base','tray','lid','clover']: V.append(((f'dial{i}',60*k,n),ov(rotz(d,60*k,*ax[i]),G[n]))); V.append(((f'cap{i}',60*k,n),ov(rotz(c,60*k,*ax[i]),G[n])))
    report(f'dial {i} + cap at 6 clicks',V)
    V=[(a,min((ov(rotz(d,a,*ax[i]).translate([0,0,h]),G['tray']+G['lid']),h) for h in np.arange(0,3.81,.2))) for a in range(5,60,5)]; print('   between clicks the dial must rise by',[(a,round(float(q[1]),1),round(q[0],2)) for a,q in V])
    report(f'dial {i} upside down (dropped 3.7)',[((60*k),ov(rotz(d,60*k,*ax[i]).translate([0,0,3.7]),G['lid'])) for k in (0,1)])
report('clover 0..45 deg',[((a,n),ov(rotz(G['clover'],a,0,0),G[n])) for a in range(0,46,3) for n in('lid','cap1','cap2','cap3','cap4')])
report('clip with clover',[(a,ov(rotz(G['clip'],a,0,0),G['lid']+G['dial1']+G['dial2']+G['dial3']+G['dial4'])) for a in range(0,46,5)])
report('gate lifts 0..33',[((h,n),ov(G['shutter'].translate([0,0,h]),G[n])) for h in range(0,34,3) for n in('base','lid','tail')])
u=np.array([.99228,0,-.12403]); 
for s in (-23,-18,-13.5,-9,-4,0,4,8,12.5):
    t=G['tail'].translate(list(u*s)); d=G['drawer'].translate([min(0,(s+13.5))*0.99 if s<-13.5 else 0,0,0]); print('  tail %6.1f: base %.2f tray %.2f gate %.2f drawer %.2f screws %.2f'%(s,ov(t,G['base']),ov(t,G['tray']),ov(t,G['shutter']),ov(t,d),ov(t,G['screw4'])),flush=True)
report('drawer out 0..45',[(x,ov(G['drawer'].translate([-x,0,0]),G['base']+G['tray'])) for x in range(0,46,5)])
