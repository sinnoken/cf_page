// Rigid balls of any size and mass (optionally with a printed flat) against real meshes, some of which move.
// usage: play world.bin < jobs
#include "geom.h"
typedef struct {R m[9];} M3;
static V app(const M3*q,V a){return v(q->m[0]*a.x+q->m[1]*a.y+q->m[2]*a.z,q->m[3]*a.x+q->m[4]*a.y+q->m[5]*a.z,q->m[6]*a.x+q->m[7]*a.y+q->m[8]*a.z);}
static void spin3(M3*q,V w,R dt){ R a=len(w)*dt; if(a<1e-12)return; V u=mul(w,1/len(w)); R c=cos(a),s=sin(a),k=1-c; M3 r={{c+u.x*u.x*k,u.x*u.y*k-u.z*s,u.x*u.z*k+u.y*s,u.y*u.x*k+u.z*s,c+u.y*u.y*k,u.y*u.z*k-u.x*s,u.z*u.x*k-u.y*s,u.z*u.y*k+u.x*s,c+u.z*u.z*k}};
  M3 o; for(int i=0;i<3;i++)for(int j=0;j<3;j++)o.m[3*i+j]=r.m[3*i]*q->m[j]+r.m[3*i+1]*q->m[3+j]+r.m[3*i+2]*q->m[6+j]; *q=o; }
#define MB 12
#define MW 6
#define SKIN 0.7
typedef struct {V at;int ok,n;int*id;int cap;} Near;
typedef struct {V n,p;R depth;} H;
static void refill(Soup*s,Near*q,V p,R lim){ q->at=p;q->ok=1;q->n=0;
  int ix=(int)floor((p.x-s->lo.x)/s->h),iy=(int)floor((p.y-s->lo.y)/s->h),iz=(int)floor((p.z-s->lo.z)/s->h);
  if(ix<0||iy<0||iz<0||ix>=s->nx||iy>=s->ny||iz>=s->nz)return;
  long c=((long)iz*s->ny+iy)*s->nx+ix;
  for(int k=s->start[c];k<s->start[c+1];k++){ T*t=&s->t[s->item[k]]; V d=sub(p,closest(p,t)); if(dot(d,d)>lim*lim)continue;
    if(q->n==q->cap){q->cap=q->cap?q->cap*2:128;q->id=realloc(q->id,sizeof(int)*q->cap);} q->id[q->n++]=s->item[k]; }
}
static int query(Soup*s,Near*q,V p,R r,R margin,H*out,int max){
  V mv=sub(p,q->at); if(!q->ok||dot(mv,mv)>SKIN*SKIN)refill(s,q,p,r+margin+SKIN);
  int n=0;
  for(int k=0;k<q->n;k++){ V c=closest(p,&s->t[q->id[k]]); V d=sub(p,c); R l2=dot(d,d); if(l2>(r+margin)*(r+margin)||l2<1e-18)continue; R l=sqrt(l2);
    V nn=mul(d,1/l); R dep=r-l; int m=-1; for(int i=0;i<n;i++) if(dot(out[i].n,nn)>0.97){m=i;break;}
    if(m>=0){ if(dep>out[m].depth){out[m].n=nn;out[m].p=c;out[m].depth=dep;} } else if(n<max){out[n].n=nn;out[n].p=c;out[n].depth=dep;n++;} }
  return n;
}
#define NK 42
typedef struct {R r,im,iI,e,low,fl;V p,u,w;M3 q;V kc[NK];int out;R tout;V pout;Near nb[MW],nk[NK][MW];} Ball;
typedef struct {Soup s;int kind;V c,d;R t0,t1,a0,a1; R a,om,ca,sa;} Body; // kind 0 fixed, 1 turns about a vertical axis through c, 2 slides along d
static Ball B[MB]; static Body Wd[MW]; static int nb,nw;
static V toL(Body*b,V p){ if(b->kind==1){V q=sub(p,b->c);return add(b->c,v(b->ca*q.x+b->sa*q.y,-b->sa*q.x+b->ca*q.y,q.z));} if(b->kind>=2)return sub(p,mul(b->d,b->a)); return p; }
static V dirW(Body*b,V n){ return b->kind==1?v(b->ca*n.x-b->sa*n.y,b->sa*n.x+b->ca*n.y,n.z):n; }
static V velW(Body*b,V p){ if(b->kind==1){V q=sub(p,b->c);return v(-b->om*q.y,b->om*q.x,0);} if(b->kind>=2)return mul(b->d,b->om); return v(0,0,0); }
typedef struct {int i,j;V n,ai,aj,vs,t1,t2;R depth,tg,jn,j1,j2,mn,m1,m2,e;Body*w;} K;
static K con[1200];
static R emass(K*c,V d){ R s=B[c->i].im; V q=cross(c->ai,d); s+=dot(q,q)*B[c->i].iI; if(c->j>=0){s+=B[c->j].im;q=cross(c->aj,d);s+=dot(q,q)*B[c->j].iI;} if(c->w){R k=dot(d,c->w->d);s+=k*k/c->w->c.x;} return 1/s; }
static V rel(K*c){ V a=add(B[c->i].u,cross(B[c->i].w,c->ai)); V b=c->j>=0?add(B[c->j].u,cross(B[c->j].w,c->aj)):c->w?mul(c->w->d,c->w->om):c->vs; return sub(a,b); }
static void push(K*c,V J){ Ball*a=&B[c->i]; a->u=add(a->u,mul(J,a->im)); a->w=add(a->w,mul(cross(c->ai,J),a->iI)); if(c->j>=0){Ball*b=&B[c->j]; b->u=sub(b->u,mul(J,b->im)); b->w=sub(b->w,mul(cross(c->aj,J),b->iI));} if(c->w)c->w->om-=dot(J,c->w->d)/c->w->c.x; }
int main(int argc,char**argv){
  FILE*f=fopen(argv[1],"rb"); if(!f)return 2; int n0; if(fread(&n0,4,1,f)!=1)return 2; nw=n0; for(int i=0;i<nw;i++){ if(!readsoup(f,&Wd[i].s))return 2; grid(&Wd[i].s,9.5); } fclose(f);
  int trace=argc>2?atoi(argv[2]):0; R mu,rr,tmax,gx,gy,gz,zout; 
  // job: nb mu rr tmax gx gy gz zout ; per body: kind cx cy cz dx dy dz t0 t1 a0 a1 ; per ball: r dens e low px py pz ux uy uz q0..q8
  while(scanf("%d %lf %lf %lf %lf %lf %lf %lf",&nb,&mu,&rr,&tmax,&gx,&gy,&gz,&zout)==8){
    R tlast=0; for(int k=0;k<nw;k++){Body*b=&Wd[k]; if(scanf("%d %lf %lf %lf %lf %lf %lf %lf %lf %lf %lf",&b->kind,&b->c.x,&b->c.y,&b->c.z,&b->d.x,&b->d.y,&b->d.z,&b->t0,&b->t1,&b->a0,&b->a1)!=11)return 3; if(b->kind&&b->kind<3&&b->t1>tlast)tlast=b->t1;}
    for(int i=0;i<nb;i++){Ball*b=&B[i]; R dn; if(scanf("%lf %lf %lf %lf %lf %lf %lf %lf %lf %lf",&b->r,&dn,&b->e,&b->low,&b->p.x,&b->p.y,&b->p.z,&b->u.x,&b->u.y,&b->u.z)!=10)return 4; for(int k=0;k<9;k++)if(scanf("%lf",&b->q.m[k])!=1)return 5;
      R m=dn*4.0/3*M_PI*b->r*b->r*b->r; b->im=1/m; b->iI=1/(0.4*m*b->r*b->r); b->w=v(0,0,0); b->out=0;b->tout=-1; for(int k=0;k<nw;k++){b->nb[k].ok=0;for(int z=0;z<NK;z++)b->nk[z][k].ok=0;}
      if(b->low>0){ b->fl=sqrt(b->r*b->r-b->low*b->low); R rho=0.35; int c=0; for(int z=0;z<18;z++){R t=2*M_PI*z/18;b->kc[c++]=v((b->fl-rho*.41)*cos(t),(b->fl-rho*.41)*sin(t),-b->low+rho);} for(int z=0;z<24;z++){R t=2*M_PI*(z+.5)/24;b->kc[c++]=v((b->fl-rho*.41)*cos(t),(b->fl-rho*.41)*sin(t),-b->low+rho);} } }
    const int ITER=getenv("ITER")?atoi(getenv("ITER")):16; const R dt=1.0/8000; int steps=tmax/dt; R still=0,tend=tmax,vmax=0; V G=v(gx,gy,gz);
    for(int k=0;k<steps;k++){ R t=k*dt; for(int q=0;q<nw;q++){Body*b=&Wd[q]; if(!b->kind)continue; if(b->kind==3){R fr=(b->a<b->c.z?b->c.y:b->t0)*dt/b->c.x;b->om=b->om>fr?b->om-fr:b->om<-fr?b->om+fr:0;if(k==0){b->a=0;b->om=0;}b->a+=b->om*dt;if(b->a<0){b->a=0;if(b->om<0)b->om=0;}continue;} R s=b->t1>b->t0?(t-b->t0)/(b->t1-b->t0):1; s=s<0?0:s>1?1:s; b->a=b->a0+(b->a1-b->a0)*s*s*(3-2*s); b->om=(s>0&&s<1)?(b->a1-b->a0)*6*s*(1-s)/(b->t1-b->t0):0; b->ca=cos(b->a);b->sa=sin(b->a);}
      int n=0; for(int i=0;i<nb;i++){Ball*b=&B[i]; if(b->out)continue; b->u=add(b->u,mul(G,dt)); V ax=b->low>0?app(&b->q,v(0,0,-1)):v(0,0,0); R cc=b->low>0?b->low/b->r:2;
        for(int q=0;q<nw;q++){Body*w=&Wd[q]; H o[12]; int m=query(&w->s,&b->nb[q],toL(w,b->p),b->r,0.25,o,12); int cap=0;
          for(int j=0;j<m;j++){V nn=dirW(w,o[j].n); if(b->low>0&&-dot(nn,ax)>cc){cap=1;continue;} K*c=&con[n++];c->i=i;c->j=-1;c->n=nn;c->ai=mul(nn,-b->r);c->depth=o[j].depth;c->vs=velW(w,add(b->p,c->ai));c->e=b->e;c->w=w->kind==3?w:0;}
          if(cap)for(int z=0;z<NK;z++){V a=app(&b->q,b->kc[z]); H oo[4]; int mm=query(&w->s,&b->nk[z][q],toL(w,add(b->p,a)),0.35,0.25,oo,4); for(int j=0;j<mm&&n<1100;j++){V nn=dirW(w,oo[j].n);K*c=&con[n++];c->i=i;c->j=-1;c->n=nn;c->ai=sub(a,mul(nn,0.35));c->depth=oo[j].depth;c->vs=velW(w,add(b->p,c->ai));c->e=b->e;c->w=w->kind==3?w:0;}} }
        for(int j=i+1;j<nb;j++){Ball*b2=&B[j]; if(b2->out)continue; V d=sub(b->p,b2->p); R l=len(d),s=b->r+b2->r; if(l<s+0.25&&l>1e-6){K*c=&con[n++];c->i=i;c->j=j;c->n=mul(d,1/l);c->ai=mul(c->n,-b->r);c->aj=mul(c->n,b2->r);c->depth=s-l;c->vs=v(0,0,0);c->e=0.5*(b->e+b2->e);c->w=0;}} }
      for(int j=0;j<n;j++){K*c=&con[j];c->jn=c->j1=c->j2=0;V a=fabs(c->n.x)<.9?v(1,0,0):v(0,1,0);c->t1=cross(c->n,a);c->t1=mul(c->t1,1/len(c->t1));c->t2=cross(c->n,c->t1);c->mn=emass(c,c->n);c->m1=emass(c,c->t1);c->m2=emass(c,c->t2);
        R vn=dot(rel(c),c->n),gap=c->depth<0?-c->depth/dt:0,rest=(vn<-60&&gap<-vn)?-c->e*vn:0;c->tg=rest>0?rest:-gap;}
      for(int it=0;it<ITER;it++)for(int j=0;j<n;j++){K*c=&con[j];R dj=(c->tg-dot(rel(c),c->n))*c->mn,nj=c->jn+dj;if(nj<0)nj=0;dj=nj-c->jn;c->jn=nj;push(c,mul(c->n,dj));
        V r=rel(c);R n1=c->j1-dot(r,c->t1)*c->m1,n2=c->j2-dot(r,c->t2)*c->m2,lim=mu*c->jn,l=sqrt(n1*n1+n2*n2);if(l>lim){R q=l>0?lim/l:0;n1*=q;n2*=q;} V J=add(mul(c->t1,n1-c->j1),mul(c->t2,n2-c->j2));c->j1=n1;c->j2=n2;push(c,J);}
      R act=0; static R N[MB]; for(int i=0;i<nb;i++)N[i]=0; for(int j=0;j<n;j++){N[con[j].i]+=con[j].jn;if(con[j].j>=0)N[con[j].j]+=con[j].jn;}
      for(int i=0;i<nb;i++){Ball*b=&B[i]; if(b->out)continue; R wl=len(b->w),dw=rr*N[i]*b->iI; if(wl>0)b->w=mul(b->w,wl>dw?(wl-dw)/wl:0); b->p=add(b->p,mul(b->u,dt)); if(b->low>0)spin3(&b->q,b->w,dt); R sp=len(b->u); if(sp>vmax)vmax=sp; if(sp>1.5||len(b->w)*b->r>3)act=1;
        if(trace&&k%trace==0)fprintf(stderr,"%d %.4f %.3f %.3f %.3f\n",i,t,b->p.x,b->p.y,b->p.z);
        if(b->p.z<zout){b->out=1;b->tout=t;b->pout=b->p;} }
      for(int j=0;j<n;j++){K*c=&con[j]; if(c->depth>0.01){R q=0.2*(c->depth-0.01); if(c->j>=0){R a=B[c->i].im,z=B[c->j].im;B[c->i].p=add(B[c->i].p,mul(c->n,q*a/(a+z)));B[c->j].p=sub(B[c->j].p,mul(c->n,q*z/(a+z)));}else B[c->i].p=add(B[c->i].p,mul(c->n,B[c->i].low>0?q*.6:q));}}
      if(t>tlast+0.05&&!act){still+=dt;if(still>0.12){tend=t;break;}}else still=0; }
    printf("%.4f %.0f",tend,vmax); for(int i=0;i<nb;i++){V p=B[i].out?B[i].pout:B[i].p; printf(" %d %.4f %.3f %.3f %.3f",B[i].out,B[i].tout,p.x,p.y,p.z);} for(int q=0;q<nw;q++)if(Wd[q].kind==3)printf(" S %.3f",Wd[q].a); printf("\n"); fflush(stdout); }
  return 0; }
