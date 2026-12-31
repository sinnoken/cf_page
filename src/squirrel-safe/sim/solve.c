// Code-breaking analysis. D dials, S symbols, answer = number of loaded dials that are right.
// A query gives each dial a symbol 1..S or 0 (no ball). Win = all D loaded and all right.
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <stdint.h>
static int D,S,N,Q; static uint8_t code[2401][5], qry[20000][5]; static int qn[20000]; static int full[20000];
static uint8_t *ans; // Q x N
static uint64_t rs=88172645463325252ULL; static double U(){rs^=rs<<13;rs^=rs>>7;rs^=rs<<17;return (rs>>11)*1.0/9007199254740992.0;}
static double lg[3000];
// mode 0: best entropy over every query (subsets allowed); 1: best entropy over still-possible codes only; 2: random still-possible code;
// 3: best entropy, all D loaded only
static int pick(int mode,int*c,int n,int turn){
  if(n==1){ for(int q=0;q<Q;q++) if(full[q]&&!memcmp(qry[q],code[c[0]],D)) return q; }
  if(mode==2){ int k=c[(int)(U()*n)]; for(int q=0;q<Q;q++) if(full[q]&&!memcmp(qry[q],code[k],D)) return q; }
  double best=1e18; int bq=-1, ties=0;
  for(int q=0;q<Q;q++){
    if(mode==3&&!full[q]) continue;
    int cnt[6]={0}; uint8_t*a=ans+(size_t)q*N;
    if(mode==1){ if(!full[q]) continue; }
    int possible=0;
    for(int i=0;i<n;i++) cnt[a[c[i]]]++;
    if(full[q]&&cnt[D]>0) possible=1;
    if(mode==1&&!possible) continue;
    double h=0; for(int k=0;k<=D;k++) h+=cnt[k]*lg[cnt[k]];
    h/=n; h-= possible? 0.35/n*0+0.02:0; // small preference for a guess that can win
    if(h<best-1e-9){best=h;bq=q;ties=1;} else if(h<best+1e-9){ ties++; if(U()*ties<1){bq=q;} }
  }
  return bq;
}
int main(int argc,char**argv){
  D=atoi(argv[1]);S=atoi(argv[2]);int mode=atoi(argv[3]);int games=atoi(argv[4]);
  N=1;for(int i=0;i<D;i++)N*=S; int QQ=1;for(int i=0;i<D;i++)QQ*=S+1; Q=0;
  for(int i=0;i<N;i++){int x=i;for(int d=0;d<D;d++){code[i][d]=x%S+1;x/=S;}}
  for(int i=1;i<QQ;i++){int x=i,n=0;for(int d=0;d<D;d++){qry[Q][d]=x%(S+1);n+=qry[Q][d]>0;x/=S+1;}qn[Q]=n;full[Q]=n==D;Q++;}
  ans=malloc((size_t)Q*N);
  for(int q=0;q<Q;q++)for(int i=0;i<N;i++){int h=0;for(int d=0;d<D;d++)h+=qry[q][d]==code[i][d];ans[(size_t)q*N+i]=h;}
  for(int i=1;i<3000;i++)lg[i]=log2(i);
  int hist[40]={0};double sum=0,balls=0;int partial=0,turns=0; int c[2401];
  int first=-1;
  for(int g=0;g<games;g++){
    int secret= games>=N&&g<N*(games/N)? g%N:(int)(U()*N); int n=N;for(int i=0;i<N;i++)c[i]=i; int t=0;
    while(1){ int q; if(t==0&&mode!=2&&first>=0)q=first; else q=pick(mode,c,n,t); if(t==0)first=q; t++; turns++; balls+=qn[q]; partial+=!full[q];
      int a=ans[(size_t)q*N+secret]; if(full[q]&&a==D)break; int m=0; for(int i=0;i<n;i++) if(ans[(size_t)q*N+c[i]]==a) c[m++]=c[i]; n=m; if(t>38)break; }
    hist[t]++;sum+=t;
  }
  printf("D=%d S=%d mode=%d games=%d avg=%.2f balls=%.1f partial-load turns=%.0f%% |",D,S,mode,games,sum/games,balls/games,100.0*partial/turns);
  int cum=0;for(int t=1;t<40;t++)if(hist[t]){cum+=hist[t];printf(" %d:%.0f%%",t,100.0*cum/games);} printf("\n");
}
