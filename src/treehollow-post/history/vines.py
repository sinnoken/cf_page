import numpy as np, itertools, math
R=18.5; H=42.0
def pt(r,deg,z):
    a=math.radians(deg-90); return np.array([r*math.cos(a),r*math.sin(a),z])
def bent(pts,rb,step=0.25):
    """polyline with circular bends, sampled"""
    pts=[np.array(p,float) for p in pts]; out=[pts[0]]; ok=True; info=[]
    prevT=0
    segs=[np.linalg.norm(pts[i+1]-pts[i]) for i in range(len(pts)-1)]
    Ts=[0]
    for i in range(1,len(pts)-1):
        d1=(pts[i]-pts[i-1])/segs[i-1]; d2=(pts[i+1]-pts[i])/segs[i]
        phi=math.acos(np.clip(d1@d2,-1,1)); T=rb*math.tan(phi/2); Ts.append(T); info.append(math.degrees(phi))
    Ts.append(0)
    for i in range(len(segs)):
        if Ts[i]+Ts[i+1]>segs[i]+1e-9: ok=False
    poly=[]
    def line(a,b):
        n=max(2,int(np.linalg.norm(b-a)/step)+1)
        for t in np.linspace(0,1,n): poly.append(a+(b-a)*t)
    cur=pts[0]
    for i in range(1,len(pts)-1):
        d1=(pts[i]-pts[i-1])/segs[i-1]; d2=(pts[i+1]-pts[i])/segs[i]
        a=pts[i]-d1*Ts[i]; b=pts[i]+d2*Ts[i]
        line(cur,a)
        phi=math.acos(np.clip(d1@d2,-1,1))
        if phi>1e-6:
            n=d2-d1*(d1@d2); n/=np.linalg.norm(n); c=a+n*rb
            m=max(3,int(rb*phi/step)+1)
            for t in np.linspace(0,phi,m): poly.append(c-n*rb*math.cos(t)+d1*rb*math.sin(t))
        cur=b
    line(cur,pts[-1])
    P=[poly[0]]
    for q in poly[1:]:
        if np.linalg.norm(q-P[-1])>1e-6: P.append(q)
    return np.array(P),ok,info,Ts,segs
def tilt(P):
    d=np.diff(P,axis=0); d/=np.linalg.norm(d,axis=1)[:,None]; return np.degrees(np.arccos(np.clip(d[:,2],-1,1))).max()
def mind(A,B):
    d=np.linalg.norm(A[:,None,:]-B[None,:,:],axis=2); i=np.unravel_index(d.argmin(),d.shape); return d[i],A[i[0]],B[i[1]]
def vine(a,b,rM,z1,z2,rb,zm=None):
    zm=(z1+z2)/2 if zm is None else zm
    if a==b: P=np.array([pt(R,60*a,z) for z in np.arange(0,H+.1,.25)]); return P,True,[],[],[]
    return bent([pt(R,60*a,0),pt(R,60*a,z1),pt(rM,60*(a+b)/2,zm),pt(R,60*b,z2),pt(R,60*b,H)],rb)
if __name__=="__main__":
    for rb in (12,14,16,18,20):
      for z1,z2 in ((5,37),(6,36),(7,35)):
        for ro in (28,29,30,31):
            P,ok,info,Ts,segs=vine(0,1,ro,z1,z2,rb)
            rr=np.hypot(P[:,0],P[:,1])
            for ri in (8.5,9.5,10.5):
                Q,ok2,info2,_,_=vine(1,0,ri,z1,z2,rb)
                d,_,_=mind(P,Q)
                if ok and ok2 and d>=16.1 and tilt(P)<=46:
                    print(rb,z1,z2,"ro",ro,"ri",ri,"tilt %.1f/%.1f"%(tilt(P),tilt(Q)),"rmax %.1f"%rr.max(),"rmin %.1f"%np.hypot(Q[:,0],Q[:,1]).min(),"cross %.2f"%d,"turns",[round(x) for x in info])
