// One marble in one bowl while the box is turned over, shaken and set down. Which cup does it end in?
// Works in the box's own frame: gravity turns, shaking adds acceleration; the bowl slides up and down by its play and may turn.
#include "geom.h"
#include <stdint.h>
typedef struct {V n,p;R depth;} H;
static uint64_t rs; static R U01(){rs^=rs<<13;rs^=rs>>7;rs^=rs<<17;return (rs>>11)*1.0/9007199254740992.0;} static R G1(){return sqrt(-2*log(U01()+1e-300))*cos(2*M_PI*U01());}
static int query(Soup*s,V p,R r,H*out,int max){ int ix=(int)floor((p.x-s->lo.x)/s->h),iy=(int)floor((p.y-s->lo.y)/s->h),iz=(int)floor((p.z-s->lo.z)/s->h);
  if(ix<0||iy<0||iz<0||ix>=s->nx||iy>=s->ny||iz>=s->nz)return 0; long c=((long)iz*s->ny+iy)*s->nx+ix; int n=0;
  for(int k=s->start[c];k<s->start[c+1];k++){V q=closest(p,&s->t[s->item[k]]);V d=sub(p,q);R l=len(d);if(l>r+.25||l<1e-9)continue;V nn=mul(d,1/l);R dep=r-l;int m=-1;for(int i=0;i<n;i++)if(dot(out[i].n,nn)>.97){m=i;break;}
    if(m>=0){if(dep>out[m].depth){out[m].n=nn;out[m].p=q;out[m].depth=dep;}}else if(n<max){out[n].n=nn;out[n].p=q;out[n].depth=dep;n++;}} return n;}
int main(int argc,char**argv){ // world: soup 0 lid+floor, soup 1 bowl centred on the axis with cup 0 at angle 0
  FILE*f=fopen(argv[1],"rb");int nw;if(!f||fread(&nw,4,1,f)!=1)return 2;Soup S[2];for(int i=0;i<2;i++){if(!readsoup(f,&S[i]))return 2;grid(&S[i],9.5);}fclose(f);
  R seat,ringR,play;int runs;R dur,amp,freq;unsigned long seed; if(scanf("%lf %lf %lf %d %lf %lf %lf %lu",&seat,&ringR,&play,&runs,&dur,&amp,&freq,&seed)!=8)return 3; rs=88172645463325252ULL^(seed*2654435761ULL); for(int i=0;i<20;i++)U01();
  for(int q=0;q<runs;q++){ int start=(int)(U01()*6); R th=start*M_PI/3; R a0=0; // bowl angle
    V p=v(ringR*cos(th),ringR*sin(th),seat+.05),u=v(0,0,0),w=v(0,0,0); R r=8*(1+.02*(2*U01()-1)),zb=0,vb=0,om=0,ab=a0; R mu=.15+.25*U01(),e=.3+.4*U01(); const R dt=1.0/6000,g=9810;
    R az=2*M_PI*U01(); R t1=.5,t2=t1+dur,t3=t2+.45,tend=t3+.8; R f1=freq*(.8+.4*U01()),f2=freq*(.6+.8*U01()),f3=freq*(.6+.8*U01()),ph1=6.28*U01(),ph2=6.28*U01(),ph3=6.28*U01();R lift=0;
    for(R t=0;t<tend;t+=dt){ R ang= t<t1? M_PI*(t/t1)*(t/t1)*(3-2*t/t1): t<t2? M_PI+.35*sin(5*t+ph1): t<t3? M_PI+(M_PI)*((t-t2)/(t3-t2))*((t-t2)/(t3-t2))*(3-2*(t-t2)/(t3-t2)) : 2*M_PI;
      V gr=v(-g*sin(ang)*cos(az),-g*sin(ang)*sin(az),-g*cos(ang)); if(t>t1&&t<t2){gr.x+=amp*g*sin(6.283*f1*t+ph1);gr.y+=amp*g*sin(6.283*f2*t+ph2);gr.z+=amp*g*.7*sin(6.283*f3*t+ph3);}
      vb+=gr.z*dt; zb+=vb*dt; if(zb<0){zb=0;if(vb<0)vb=-.2*vb;} if(zb>play){zb=play;if(vb>0)vb=-.2*vb;} if(zb<.02&&t>t3)om=0; ab+=om*dt; if(zb>play-.05||zb<.05)om*=1-3*dt;
      u=add(u,mul(gr,dt)); H o[14];V vs[28];H c[28];int n=query(&S[0],p,r,o,12);for(int j=0;j<n;j++){c[j]=o[j];vs[j]=v(0,0,0);} R ca=cos(ab),sa=sin(ab);V pl=v(ca*p.x+sa*p.y,-sa*p.x+ca*p.y,p.z-zb);int m=query(&S[1],pl,r,o,12);
      for(int j=0;j<m;j++){V nn=o[j].n,pp=o[j].p;c[n].n=v(ca*nn.x-sa*nn.y,sa*nn.x+ca*nn.y,nn.z);c[n].p=v(ca*pp.x-sa*pp.y,sa*pp.x+ca*pp.y,pp.z+zb);c[n].depth=o[j].depth;vs[n]=v(-om*c[n].p.y,om*c[n].p.x,vb);n++;}
      R jn[28]={0};V jt[28];R tg[28];for(int j=0;j<n;j++){jt[j]=v(0,0,0);V arm=mul(c[j].n,-r);R vn=dot(sub(add(u,cross(w,arm)),vs[j]),c[j].n);R gap=c[j].depth<0?-c[j].depth/dt:0;R rest=(vn<-60&&gap<-vn)?-e*vn:0;tg[j]=rest>0?rest:-gap;}
      R Lz=0; for(int it=0;it<12;it++)for(int j=0;j<n;j++){V arm=mul(c[j].n,-r);V rel=sub(add(u,cross(w,arm)),vs[j]);R dj=tg[j]-dot(rel,c[j].n),nj=jn[j]+dj;if(nj<0)nj=0;dj=nj-jn[j];jn[j]=nj;u=add(u,mul(c[j].n,dj));
        rel=sub(add(u,cross(w,arm)),vs[j]);V tn=sub(rel,mul(c[j].n,dot(rel,c[j].n)));V J=sub(jt[j],mul(tn,2.0/7));R l=len(J);if(l>mu*jn[j])J=mul(J,l>0?mu*jn[j]/l:0);V d=sub(J,jt[j]);jt[j]=J;u=add(u,d);w=add(w,mul(cross(arm,d),1/(.4*r*r)));}
      for(int j=0;j<n;j++)if(len(vs[j])>0||1){ V J=add(mul(c[j].n,jn[j]),jt[j]); if(j>=n-m)Lz-=c[j].p.x*J.y-c[j].p.y*J.x; } om+=Lz*(1.0/ (6.0*400)); // bowl about six times the marble's mass at 20 mm
      w=mul(w,1-1.5*dt); p=add(p,mul(u,dt)); for(int j=0;j<n;j++)if(c[j].depth>.01)p=add(p,mul(c[j].n,.2*(c[j].depth-.01))); }
    // cup index in the bowl, and where that cup stands relative to the fixed test position (angle 0), snapping the bowl to its nearest detent
    R turn=ab/(M_PI/3); int det=(int)lround(turn); R al=atan2(p.y,p.x)-ab; int cup=((int)lround(al/(M_PI/3))%6+6)%6; R rad=hypot(p.x,p.y); int ok=fabs(rad-ringR)<2.5&&p.z<seat+3&&p.z>seat-1.5; int fixedpos=((cup+det)%6+6)%6;
    printf("%d %d %d %d %.2f %.2f %.2f\n",start,cup,fixedpos,ok,rad,p.z,ab); }
  return 0; }
