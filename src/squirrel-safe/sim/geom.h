// shared geometry: vectors, closest point on triangle, triangle grid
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
