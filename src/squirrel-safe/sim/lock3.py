"""The real push: tail travels its 23 mm, balls lie where they rolled to, the drawer resists with a click and friction."""
from full import *
def setup(path):
    S=Safe(path); write([np.concatenate([S.t[k] for k in('base','tray','lid','shutter')]),S.t['tail'],S.t['drawer']],'/tmp/lock3.bin'); return S
def push(S,n,click,N=24,seed=5,dur=(.3,1.2),mu=(.15,.45),low=.92,exe='./play3',trace=None):
    rng=np.random.default_rng(seed); s_=np.radians(7.125); inp=''; g=9810; M=[]
    for i in range(N):
        m=rng.uniform(*mu); T=rng.uniform(*dur); lw=low if i%2 else 0; t0=.55
        inp+='%d %g .02 %g 0 0 %g -9\n0 0 0 0 0 0 0 0 0 0 0\n2 0 0 0 %g 0 %g %g %g 0 23\n3 14 %g .9 -1 0 0 %g 0 0 0\n'%(n,m,t0+T+.5,-g,-np.cos(s_),np.sin(s_),t0,t0+T,click*1e6,.4e6)
        x=46.0
        for k in range(n):
            r=5+rng.uniform(-.125,.125); x-=r+.3; q=Rot.random(random_state=int(rng.integers(1<<31))).as_matrix().reshape(-1); inp+='%g 1.2e-3 %g %g %g -52 %g 0 0 0 '%(r,rng.uniform(.3,.6),lw*r,x,19-.125*(x+7)+r+.6)+' '.join('%g'%v for v in q)+'\n'; x-=r
        M.append(m)
    o=subprocess.run([exe,'/tmp/lock3.bin']+(['400'] if trace else []),input=inp,capture_output=True,text=True); R=[]
    for l in o.stdout.splitlines():
        a,b=l.split(' S '); v=np.array([float(q) for q in a.split()][2:]).reshape(-1,5); R.append((float(b),bool((v[:,4]>29).any())))
    return R,M,o.stderr
if __name__=='__main__':
    S=setup(sys.argv[1])
    for n in (4,3):
        for c in (1,2,4,8):
            R,M,_=push(S,n,c); print('row of %d, click %g N: drawer moves %.1f..%.1f mm (median %.1f), a ball popped up in %d of %d'%(n,c,min(r[0] for r in R),max(r[0] for r in R),np.median([r[0] for r in R]),sum(r[1] for r in R),len(R)),flush=True)
