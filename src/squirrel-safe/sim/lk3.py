"""lock push with heavy balls and weak gravity (same forces, a solver that converges): lk3.py built.json N iterations massx 4x2 ..."""
import sys,os; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from lock3 import *
def push2(n,click,N,seed,mx,it,mu=(.15,.45),low=.95,dur=(.3,1.2),travel=23):
    rng=np.random.default_rng(seed); s_=np.radians(7.125); g=9810*2/mx; inp=''; M=[]
    for i in range(N):
        m=rng.uniform(*mu); T=rng.uniform(*dur); lw=low if i%2 else 0; t0=.55
        inp+='%d %g .02 %g 0 0 %g -9\n0 0 0 0 0 0 0 0 0 0 0\n2 0 0 0 %g 0 %g %g %g 0 %g\n3 280 %g .9 -1 0 0 %g 0 0 0\n'%(n,m,t0+T+.3,-g,-np.cos(s_),np.sin(s_),t0,t0+T,travel,click*1e6,.4e6)
        x=46.0
        for k in range(n):
            r=5+rng.uniform(-.125,.125); x-=r+.3; q=Rot.random(random_state=int(rng.integers(1<<31))).as_matrix().reshape(-1); inp+='%g %g %g %g %g -52 %g 0 0 0 '%(r,1.2e-3*mx,rng.uniform(.3,.6),lw*r,x,19-.125*(x+7)+r+.15)+' '.join('%g'%v for v in q)+'\n'; x-=r
        M.append(m)
    o=subprocess.run([HERE+'/play4','/tmp/lock3.bin'],input=inp,capture_output=True,text=True,env=dict(os.environ,ITER=str(it))); R=[]
    for l in o.stdout.splitlines():
        a,b=l.split(' S '); R.append((float(b),np.array([float(q) for q in a.split()][2:]).reshape(-1,5)))
    return R,M
if __name__=='__main__':
    S=setup(sys.argv[1]); N,it,mx=int(sys.argv[2]),int(sys.argv[3]),float(sys.argv[4]); show=int(os.environ.get('SHOW','3'))
    for a in sys.argv[5:]:
        n,c=a.split('x'); n=int(n); R,M=push2(n,float(c),N,int(os.environ.get('SEED','5')),mx,it); d=[r[0] for r in R]
        print('row of %d, click %s N: drawer %.1f..%.1f (median %.1f), under 7.5: %d, out of the channel %d, of %d'%(n,c,min(d),max(d),np.median(d),sum(q<7.5 for q in d),sum(bool((v[:,4]>29).any()) for _,v in R),len(R)),flush=True); z=0
        for k,((b,v),m) in enumerate(zip(R,M)):
            if ((n==4 and b<7.5) or (n==3 and b>.05)) and z<show: z+=1; print('   mu %.2f %s drawer %.1f'%(m,'flat' if k%2 else 'round',b),' '.join('(%.1f,%.1f,%+.2f)'%(r[2],r[3]+52,(r[4]-(19-.125*(r[2]+7)))*.992-5) for r in v))
