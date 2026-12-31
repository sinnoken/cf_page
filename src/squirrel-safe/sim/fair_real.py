from full import *
def setup(path,out='/tmp/fair_real.bin'):
    S=Safe(path); mv=lambda t:(lambda q: spinz(q,-(225+6)))(t-np.array([A,A,S.F],np.float32)); crop=lambda t: t[(np.abs(t.mean(1)[:,:2]).max(1)<36)]
    write([np.concatenate([crop(mv(S.t['lid'])),crop(mv(S.t['tray']))]),mv(S.t['dial1'])],out); return out
if __name__=='__main__':
    f=setup(sys.argv[1]); runs=int(sys.argv[2])
    for dur,amp in ((1,1.5),(3,1.5),(5,1.0)):
        o=subprocess.run(['./shake',f],input='%g %g %g %d %g %g 4 %d\n'%(8.67,18,3.8,runs,dur,amp,int(dur*7+amp*10)),capture_output=True,text=True).stdout.splitlines(); r=[[float(x) for x in l.split()] for l in o]; n=len(r)
        mv=collections.Counter(int(x[1]-x[0])%6 for x in r); fx=collections.Counter(int(x[2]) for x in r); chi=lambda c: sum((c[k]-n/6)**2/(n/6) for k in range(6))
        print('real parts, shake %g s at %g g: n %d, not in a cup %d | moved by %s chi2 %.1f | over the test place %s chi2 %.1f (5%% limit 11.1)'%(dur,amp,n,sum(x[3]==0 for x in r),[mv[k] for k in range(6)],chi(mv),[fx[k] for k in range(6)],chi(fx)),flush=True)
