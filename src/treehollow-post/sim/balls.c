// Independent ball-run simulator: six rigid spheres against real triangle meshes.
// Units: mm, s, g.  Static world = one triangle soup; the twist disc = a second soup that turns about z.
// Contacts: closest point on triangle, clustered by normal; velocity-level sequential impulses with
// Coulomb friction, restitution, rolling resistance; then a small position push-out.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
typedef double R;
typedef struct {R x,y,z;} V;
static inline V v(R x,R y,R z){V a={x,y,z};return a;}
static inline V add(V a,V b){return v(a.x+b.x,a.y+b.y,a.z+b.z);}
static inline V sub(V a,V b){return v(a.x-b.x,a.y-b.y,a.z-b.z);}
static inline V mul(V a,R s){return v(a.x*s,a.y*s,a.z*s);}
static inline R dot(V a,V b){return a.x*b.x+a.y*b.y+a.z*b.z;}
static inline V cross(V a,V b){return v(a.y*b.z-a.z*b.y,a.z*b.x-a.x*b.z,a.x*b.y-a.y*b.x);}
static inline R len(V a){return sqrt(dot(a,a));}
typedef struct {V a,b,c;} T;
typedef struct {T*t;int n;V lo;R h;int nx,ny,nz;int*start;int*item;} Soup;
static V closest(V p,const T*t){ // Ericson
  V a=t->a,b=t->b,c=t->c,ab=sub(b,a),ac=sub(c,a),ap=sub(p,a);
  R d1=dot(ab,ap),d2=dot(ac,ap); if(d1<=0&&d2<=0)return a;
  V bp=sub(p,b);R d3=dot(ab,bp),d4=dot(ac,bp); if(d3>=0&&d4<=d3)return b;
  R vc=d1*d4-d3*d2; if(vc<=0&&d1>=0&&d3<=0)return add(a,mul(ab,d1/(d1-d3)));
  V cp=sub(p,c);R d5=dot(ab,cp),d6=dot(ac,cp); if(d6>=0&&d5<=d6)return c;
  R vb=d5*d2-d1*d6; if(vb<=0&&d2>=0&&d6<=0)return add(a,mul(ac,d2/(d2-d6)));
  R va=d3*d6-d5*d4; if(va<=0&&(d4-d3)>=0&&(d5-d6)>=0)return add(b,mul(sub(c,b),(d4-d3)/((d4-d3)+(d5-d6))));
  R dn=1/(va+vb+vc); return add(a,add(mul(ab,vb*dn),mul(ac,vc*dn)));
}
static void grid(Soup*s,R pad){
  V lo=v(1e9,1e9,1e9),hi=v(-1e9,-1e9,-1e9);
  for(int i=0;i<s->n;i++){V*q=(V*)&s->t[i];for(int k=0;k<3;k++){
    lo.x=fmin(lo.x,q[k].x);lo.y=fmin(lo.y,q[k].y);lo.z=fmin(lo.z,q[k].z);
    hi.x=fmax(hi.x,q[k].x);hi.y=fmax(hi.y,q[k].y);hi.z=fmax(hi.z,q[k].z);}}
  s->h=4; lo=sub(lo,v(pad+1,pad+1,pad+1)); hi=add(hi,v(pad+1,pad+1,pad+1)); s->lo=lo;
  s->nx=(hi.x-lo.x)/s->h+1;s->ny=(hi.y-lo.y)/s->h+1;s->nz=(hi.z-lo.z)/s->h+1;
  long nc=(long)s->nx*s->ny*s->nz; s->start=calloc(nc+1,sizeof(int));
  for(int pass=0;pass<2;pass++){
    if(pass){for(long i=0;i<nc;i++)s->start[i+1]+=s->start[i]; s->item=malloc(sizeof(int)*(s->start[nc]+1));}
    int*fill=pass?calloc(nc,sizeof(int)):0;
    for(int i=0;i<s->n;i++){T*t=&s->t[i];
      R x0=fmin(t->a.x,fmin(t->b.x,t->c.x))-pad,x1=fmax(t->a.x,fmax(t->b.x,t->c.x))+pad;
      R y0=fmin(t->a.y,fmin(t->b.y,t->c.y))-pad,y1=fmax(t->a.y,fmax(t->b.y,t->c.y))+pad;
      R z0=fmin(t->a.z,fmin(t->b.z,t->c.z))-pad,z1=fmax(t->a.z,fmax(t->b.z,t->c.z))+pad;
      int ix0=(x0-lo.x)/s->h,ix1=(x1-lo.x)/s->h,iy0=(y0-lo.y)/s->h,iy1=(y1-lo.y)/s->h,iz0=(z0-lo.z)/s->h,iz1=(z1-lo.z)/s->h;
      for(int z=iz0;z<=iz1;z++)for(int y=iy0;y<=iy1;y++)for(int x=ix0;x<=ix1;x++){
        // skip cells whose centre is far from the triangle
        V cc=v(lo.x+(x+.5)*s->h,lo.y+(y+.5)*s->h,lo.z+(z+.5)*s->h);
        if(len(sub(cc,closest(cc,t)))>pad+s->h*0.8661)continue;
        long c=((long)z*s->ny+y)*s->nx+x;
        if(!pass)s->start[c+1]++; else s->item[s->start[c]+fill[c]++]=i;}
    }
    free(fill);
  }
}
static int readsoup(FILE*f,Soup*s){ int n; if(fread(&n,4,1,f)!=1)return 0; s->n=n; s->t=malloc(sizeof(T)*(n?n:1));
  float b[9]; for(int i=0;i<n;i++){ if(fread(b,4,9,f)!=9)return 0; s->t[i].a=v(b[0],b[1],b[2]);s->t[i].b=v(b[3],b[4],b[5]);s->t[i].c=v(b[6],b[7],b[8]);} return 1;}
typedef struct {V n,p;R depth;V vs;R jn,jt1,jt2,target;V t1,t2;int other;} C;
#define NB 6
static V P[NB],U[NB],W[NB];
static inline V rotz(V a,R c,R s){return v(c*a.x-s*a.y,s*a.x+c*a.y,a.z);}
#define SKIN 0.7
typedef struct {V at;int ok,n;int*id;int cap;} Near;
static Near nearS[NB],nearD[NB];
static void refill(Soup*s,Near*q,V p,R lim){ q->at=p;q->ok=1;q->n=0;
  int ix=(int)floor((p.x-s->lo.x)/s->h),iy=(int)floor((p.y-s->lo.y)/s->h),iz=(int)floor((p.z-s->lo.z)/s->h);
  if(ix<0||iy<0||iz<0||ix>=s->nx||iy>=s->ny||iz>=s->nz)return;
  long c=((long)iz*s->ny+iy)*s->nx+ix;
  for(int k=s->start[c];k<s->start[c+1];k++){ T*t=&s->t[s->item[k]]; V d=sub(p,closest(p,t)); if(dot(d,d)>lim*lim)continue;
    if(q->n==q->cap){q->cap=q->cap?q->cap*2:256;q->id=realloc(q->id,sizeof(int)*q->cap);} q->id[q->n++]=s->item[k]; }
}
static int query(Soup*s,Near*q,V p,R r,R margin,C*out,int max){
  V mv=sub(p,q->at); if(!q->ok||dot(mv,mv)>SKIN*SKIN)refill(s,q,p,r+margin+SKIN);
  int n=0;
  for(int k=0;k<q->n;k++){
    V c=closest(p,&s->t[q->id[k]]); V d=sub(p,c); R l2=dot(d,d); if(l2>(r+margin)*(r+margin)||l2<1e-18)continue; R l=sqrt(l2);
    V nn=mul(d,1/l); R dep=r-l; int m=-1;
    for(int i=0;i<n;i++) if(dot(out[i].n,nn)>0.97){m=i;break;}
    if(m>=0){ if(dep>out[m].depth){out[m].n=nn;out[m].p=c;out[m].depth=dep;} }
    else if(n<max){out[n].n=nn;out[n].p=c;out[n].depth=dep;n++;}
  }
  return n;
}
static int query_old(Soup*s,V p,R r,R margin,C*out,int max){
  int ix=(int)floor((p.x-s->lo.x)/s->h),iy=(int)floor((p.y-s->lo.y)/s->h),iz=(int)floor((p.z-s->lo.z)/s->h);
  if(ix<0||iy<0||iz<0||ix>=s->nx||iy>=s->ny||iz>=s->nz)return 0;
  long c=((long)iz*s->ny+iy)*s->nx+ix; int n=0;
  for(int k=s->start[c];k<s->start[c+1];k++){
    V q=closest(p,&s->t[s->item[k]]); V d=sub(p,q); R l=len(d); if(l>r+margin||l<1e-9)continue;
    V nn=mul(d,1/l); R dep=r-l; int m=-1;
    for(int i=0;i<n;i++) if(dot(out[i].n,nn)>0.97){m=i;break;}
    if(m>=0){ if(dep>out[m].depth){out[m].n=nn;out[m].p=q;out[m].depth=dep;} }
    else if(n<max){out[n].n=nn;out[n].p=q;out[n].depth=dep;n++;}
  }
  return n;
}
int main(int argc,char**argv){
  // argv: world.bin   stdin: r mu e rollres dens turn0 turn1 tstart tturn tmax floorz  then 6 start positions
  FILE*f=fopen(argv[1],"rb"); Soup st,di; if(!f||!readsoup(f,&st)||!readsoup(f,&di)){fprintf(stderr,"bad mesh\n");return 2;} fclose(f);
  grid(&st,7.4); grid(&di,7.4);
  R r,mu,e,rr,a0,a1,ts,tt,tmax,floorz; int trace=argc>2;
  while(scanf("%lf %lf %lf %lf %lf %lf %lf %lf %lf %lf",&r,&mu,&e,&rr,&a0,&a1,&ts,&tt,&tmax,&floorz)==10){
    for(int i=0;i<NB;i++){ if(scanf("%lf %lf %lf",&P[i].x,&P[i].y,&P[i].z)!=3)return 3; U[i]=W[i]=v(0,0,0);nearS[i].ok=nearD[i].ok=0;}
    const R dt=1.0/8000, g=9810; int steps=tmax/dt; R still=0; R vmax=0; R tend=tmax; R tpass[NB]; for(int i=0;i<NB;i++)tpass[i]=-1;
    for(int k=0;k<steps;k++){ R t=k*dt;
      R s=(t-ts)/tt; s=s<0?0:s>1?1:s; R ss=s*s*(3-2*s); R ang=a0+(a1-a0)*ss; R om=(s>0&&s<1)?(a1-a0)*6*s*(1-s)/tt:0;
      R ca=cos(ang),sa=sin(ang); R ke=0;
      static C con[NB][40]; int nc[NB];
      for(int i=0;i<NB;i++){ U[i].z-=g*dt; }
      for(int i=0;i<NB;i++){
        int n=query(&st,&nearS[i],P[i],r,0.25,con[i],14); for(int j=0;j<n;j++){con[i][j].vs=v(0,0,0);con[i][j].other=-1;}
        if(di.n){ V q=rotz(P[i],ca,-sa); C tmp[14]; int m=query(&di,&nearD[i],q,r,0.25,tmp,14);
          for(int j=0;j<m;j++){C*o=&con[i][n++];*o=tmp[j];o->n=rotz(tmp[j].n,ca,sa);o->p=rotz(tmp[j].p,ca,sa);o->vs=v(-om*o->p.y,om*o->p.x,0);o->other=-1;} }
        if(P[i].z-r<floorz+0.25){C*o=&con[i][n++];o->n=v(0,0,1);o->p=v(P[i].x,P[i].y,floorz);o->depth=floorz-(P[i].z-r);o->vs=v(0,0,0);o->other=-1;}
        for(int b=i+1;b<NB;b++){V d=sub(P[i],P[b]);R l=len(d);if(l<2*r+0.25&&l>1e-6){C*o=&con[i][n++];o->n=mul(d,1/l);o->p=add(P[b],mul(d,.5));o->depth=2*r-l;o->vs=v(0,0,0);o->other=b;}}
        nc[i]=n;
        for(int j=0;j<n;j++){C*o=&con[i][j];o->jn=o->jt1=o->jt2=0;
          V a=fabs(o->n.x)<.9?v(1,0,0):v(0,1,0); o->t1=cross(o->n,a);o->t1=mul(o->t1,1/len(o->t1));o->t2=cross(o->n,o->t1);
          V rel=sub(U[i],o->vs); if(o->other>=0)rel=sub(U[i],U[o->other]); R vn=dot(rel,o->n);
          R gap=o->depth<0?-o->depth/dt:0; // allow approach up to touching
          R rest=(vn<-60&&gap<-vn)?-e*vn:0; o->target=rest>0?rest:-gap;}
      }
      // unit mass balls; inertia 0.4 r^2.  effective tangential mass = 1/(1+1/0.4)=2/7
      for(int it=0;it<14;it++)for(int i=0;i<NB;i++)for(int j=0;j<nc[i];j++){C*o=&con[i][j]; int b=o->other;
        V arm=mul(o->n,-r); V vi=add(U[i],cross(W[i],arm)); V vo=o->vs; if(b>=0)vo=add(U[b],cross(W[b],mul(o->n,r)));
        V rel=sub(vi,vo); R vn=dot(rel,o->n); R mn=b>=0?0.5:1.0; R dj=(o->target-vn)*mn; R nj=o->jn+dj; if(nj<0)nj=0; dj=nj-o->jn;o->jn=nj;
        U[i]=add(U[i],mul(o->n,dj)); if(b>=0)U[b]=sub(U[b],mul(o->n,dj));
        vi=add(U[i],cross(W[i],arm)); if(b>=0)vo=add(U[b],cross(W[b],mul(o->n,r))); rel=sub(vi,vo);
        R mt=(b>=0?0.5:1.0)*2.0/7; R d1=-dot(rel,o->t1)*mt,d2=-dot(rel,o->t2)*mt; R n1=o->jt1+d1,n2=o->jt2+d2; R lim=mu*o->jn,l=sqrt(n1*n1+n2*n2);
        if(l>lim){R q=l>0?lim/l:0;n1*=q;n2*=q;} d1=n1-o->jt1;d2=n2-o->jt2;o->jt1=n1;o->jt2=n2;
        V J=add(mul(o->t1,d1),mul(o->t2,d2)); U[i]=add(U[i],J); W[i]=add(W[i],mul(cross(arm,J),1/(0.4*r*r)));
        if(b>=0){U[b]=sub(U[b],J);W[b]=add(W[b],mul(cross(mul(o->n,r),mul(J,-1)),1/(0.4*r*r)));}
      }
      for(int i=0;i<NB;i++){ // rolling resistance: torque up to rr*N
        R N=0;for(int j=0;j<nc[i];j++)N+=con[i][j].jn; R wl=len(W[i]); R dw=rr*N/(0.4*r*r); if(wl>0)W[i]=mul(W[i],wl>dw?(wl-dw)/wl:0);
        P[i]=add(P[i],mul(U[i],dt));
        for(int j=0;j<nc[i];j++){C*o=&con[i][j]; if(o->depth>0.01){R c=0.2*(o->depth-0.01)*(o->other>=0?.5:1);P[i]=add(P[i],mul(o->n,c)); if(o->other>=0)P[o->other]=sub(P[o->other],mul(o->n,c));}}
        R sp=len(U[i]); if(sp>vmax)vmax=sp; ke+=sp;
        if(trace&&k%80==0)fprintf(stderr,"%d %.4f %.3f %.3f %.3f\n",i,t,P[i].x,P[i].y,P[i].z);
      }
      if(t>ts+tt+0.1&&ke<NB*3){still+=dt;if(still>0.12){tend=t;break;}}else still=0;
    }
    printf("%.3f %.0f",tend,vmax); for(int i=0;i<NB;i++)printf(" %.3f %.3f %.3f",P[i].x,P[i].y,P[i].z); printf("\n"); fflush(stdout);
  }
  return 0;
}
