"""Concept model of the safe's top half: four dials, hidden marbles, lid with drop holes, clover release."""
import numpy as np, struct, subprocess, sys, time
from manifold3d import Manifold, CrossSection
Z=np.array
def cyl(r,z0,z1,x=0,y=0,r2=None,n=72): return Manifold.cylinder(z1-z0,r,r if r2 is None else r2,n).translate([x,y,z0])
def box(x0,y0,z0,x1,y1,z1): return Manifold.cube([x1-x0,y1-y0,z1-z0]).translate([x0,y0,z0])
def union(l): 
    o=l[0]
    for q in l[1:]: o=o+q
    return o
def tris(m):
    q=m.to_mesh(); v=np.asarray(q.vert_properties)[:,:3]; f=np.asarray(q.tri_verts); return v[f].astype(np.float32)
P0=dict(a=31.0,R=17.0,M=16.0,d=10.0,hole=13.0,cham=17.2,pt=6.0,Rp=28.0,H=21.0,play=3.8,T=3.6,boss=6.0,delta=2.0,bore=11.4,gap=14.0,shaft=8.5,knob=10.5,cup=11.4,cupz=9.0,mid=14.0,stub=6.0,stubz=7.0,bevel=2.4)
def cells(p): 
    a=p['a']; return [(a,a),(-a,a),(-a,-a),(a,-a)]
def inward(x,y): return np.degrees(np.arctan2(-y,-x))
def dial(p,turn=0.0,at=(0,0),face=0.0):
    """pockets at face + 60k + turn (deg)"""
    pt,Rp,R=p['pt'],p['Rp'],p['R']; b=p['bevel']
    m=cyl(Rp,0,pt-b)+cyl(Rp,pt-b,pt,r2=Rp-b)
    for k in range(6):
        t=np.radians(60*k); x,y=R*np.cos(t),R*np.sin(t); h=p['hole']/2; c=p['cham']/2; dz=c-h
        m=m-cyl(h,-1,pt+1,x,y)-cyl(h-0.01,pt-dz,pt+0.02,x,y,r2=c+0.02)
    m=m+cyl(p['shaft'],0,pt+p['H']-0.5)+cyl(p['knob'],pt+p['H']-0.5,pt+p['H']+p['T']+p['boss']+10)
    return m.rotate([0,0,face+turn]).translate([at[0],at[1],0])
def lid(p):
    zl=p['pt']+p['H']; T=p['T']; w=p['a']+30; o=[box(-w,-w,zl,w,w,zl+T), cyl(p['a']*np.sqrt(2)-p['knob']-1.2,zl+T-0.1,zl+T+p['boss'],n=128)]
    m=union(o); r=p['R']+p['delta']
    for x,y in cells(p):
        f=inward(x,y); m=m-cyl(p['knob']+0.35,zl-1,zl+T+p['boss']+1,x,y)
        for k in range(6):
            t=np.radians(f+60*k); X,Y=x+r*np.cos(t),y+r*np.sin(t)
            m=m-(cyl(p['bore']/2,zl-1,zl+T+p['boss']+1,X,Y) if k==0 else cyl(p['bore']/2,zl-1,zl+2.6,X,Y))
        half=30-np.degrees(np.arcsin(p['gap']/2/26))
        for k in range(6):
            t=np.radians(np.linspace(f+30+60*k-half,f+30+60*k+half,9)); pts=[(x+26*np.cos(s),y+26*np.sin(s)) for s in t]+[(x+28.5*np.cos(s),y+28.5*np.sin(s)) for s in t[::-1]]
            m=m+Manifold.extrude(CrossSection([pts]),p['H']-p['play']+0.1).translate([0,0,p['pt']+p['play']])
    m=m+cyl(p['stub'],zl-p['stubz'],zl+0.1)
    return m
def floor(p):
    w=p['a']+30; m=box(-w,-w,-3,w,w,0)-cyl(p['mid'],-4,1)
    for x,y in cells(p):
        t=np.radians(inward(x,y)); m=m-cyl(7.5,-4,1,x+p['R']*np.cos(t),y+p['R']*np.sin(t))
    return m
def clover(p):
    z=p['pt']+p['H']+p['T']+p['boss']; r=p['a']*np.sqrt(2)-p['R']-p['delta']; m=cyl(r+p['cup']/2+1.8,z+0.1,z+p['cupz'],n=128)
    for k in range(4):
        t=np.radians(90*k); m=m-cyl(p['cup']/2,z-1,z+p['cupz']+1,r*np.cos(t),r*np.sin(t))
    return m
def write(soups,file):
    with open(file,'wb') as f:
        f.write(struct.pack('<i',len(soups)))
        for t in soups: f.write(struct.pack('<i',len(t))); f.write(np.asarray(t,np.float32).reshape(-1).tobytes())
def seat_z(p):
    """height of a seated marble's centre"""
    h=p['hole']/2; c=p['cham']/2; dz=c-h; r=p['M']/2; pt=p['pt']
    # touches the lower edge of the 45 degree chamfer, or the cone itself if that is steeper there
    return pt-dz+np.sqrt(r*r-h*h) if h/r>np.sin(np.pi/4) else pt-dz+ (r*np.sqrt(2)-h)
