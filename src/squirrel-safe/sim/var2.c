// Par for each mission rule. D dials, 6 symbols. rule: 0 plain, 1 at most K dials change between tries, 2 each dial stays or moves one click clockwise,
// 3 at most K balls per try except when trying to win, 4 prediction: a try whose count you called right is free, 5 fewest balls in total
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <math.h>
#include <stdint.h>
static int D,N,Q;static uint8_t code[1296][4],q_[2401][4];static int qn[2401];static uint8_t ans[2401][1296];static double lg[1300];
static uint64_t rs=88172645463325252ULL;static double U(){rs^=rs<<13;rs^=rs>>7;rs^=rs<<17;return (rs>>11)*1.0/9007199254740992.0;}
static int ok(int rule,int K,int q,int*prev,int t){
  if(rule==3) return qn[q]<=K||qn[q]==D; if(rule==5) return 1; if(rule==9&&t>0){if(qn[q]!=D)return 0;for(int d=0;d<D;d++)if(q_[q][d]==prev[d])return 0;return 1;} if(rule==6) return qn[q]==K||qn[q]==D; if(rule==7&&t==0){if(qn[q]!=D)return 0;for(int d=1;d<D;d++)if(q_[q][d]!=q_[q][0])return 0;return 1;} if(qn[q]!=D) return 0; if(t==0) return 1;
  if(rule==1){int c=0;for(int d=0;d<D;d++)c+=q_[q][d]!=prev[d];return c<=K;}
  if(rule==2){for(int d=0;d<D;d++){int s=(q_[q][d]-prev[d]+6)%6;if(s>1)return 0;}return 1;}
  return 1;}
int main(int a,char**v){D=atoi(v[1]);int rule=atoi(v[2]),K=atoi(v[3]),human=atoi(v[4]),games=atoi(v[5]);N=1;for(int i=0;i<D;i++)N*=6;int QQ=1;for(int i=0;i<D;i++)QQ*=7;
  for(int i=0;i<N;i++){int x=i;for(int d=0;d<D;d++){code[i][d]=x%6+1;x/=6;}}for(int i=1;i<QQ;i++){int x=i,n=0;for(int d=0;d<D;d++){q_[Q][d]=x%7;n+=q_[Q][d]>0;x/=7;}qn[Q++]=n;}
  for(int q=0;q<Q;q++)for(int i=0;i<N;i++){int h=0;for(int d=0;d<D;d++)h+=q_[q][d]==code[i][d];ans[q][i]=h;}for(int i=1;i<1300;i++)lg[i]=log2(i);
  int hist[90]={0},bh[160]={0};double sum=0,bs=0;static int c[1296];
  for(int g=0;g<games;g++){int freeb=0;int s=(int)(U()*N),n=N,t=0,cost=0,balls=0,prev[4]={0};for(int i=0;i<N;i++)c[i]=i;
    while(t<80){int bq=-1;double best=1e18;int ties=0;
      if(human&&rule==8&&t>0){int bc=99,cnt=0;for(int k=0;k<n;k++){int id=0,m=1,cl=0;for(int d=0;d<D;d++){id+=code[c[k]][d]*m;m*=7;cl+=(code[c[k]][d]-prev[d]+6)%6;}if(cl<bc){bc=cl;cnt=1;bq=id-1;}else if(cl==bc){cnt++;if(U()*cnt<1)bq=id-1;}}}
      else if(human&&rule!=5&&rule!=6){ // careful amateur: any code that could still be right and is allowed; if none is allowed, the best allowed split
        for(int k=0;k<n;k++){for(int q=0;q<Q;q++){}break;}
        int cnt=0;for(int k=0;k<n;k++){int id=0,m=1;for(int d=0;d<D;d++){id+=code[c[k]][d]*m;m*=7;}id-=1; if(ok(rule,K,id,prev,t)){cnt++;if(U()*cnt<1)bq=id;}} }
      if(bq<0){for(int q=0;q<Q;q++){if(!ok(rule,K,q,prev,t))continue;int h[5]={0};for(int k=0;k<n;k++)h[ans[q][c[k]]]++;double e=0;for(int k=0;k<=D;k++)e+=h[k]*lg[h[k]];e/=n;if(qn[q]==D&&h[D])e-=.03; if(rule==1){int md=9;for(int k=0;k<n;k++){int w=0;for(int d=0;d<D;d++)w+=code[c[k]][d]!=q_[q][d];if(w<md)md=w;}e+=.9*md;} if(rule==6&&qn[q]==D){double p=(double)h[D]/n;e+=(1-p)*1.0;} if(rule==5){double gain=lg[n]-e;if(gain<1e-6&&!(n==1&&qn[q]==D))continue;e=n==1?(qn[q]==D&&h[D]?-1:9):-(gain+(qn[q]==D?1.0*h[D]/n:0))/(qn[q]+1);} if(rule==8&&t>0){double gain=lg[n]-e;int cl=0;for(int d=0;d<D;d++)cl+=(q_[q][d]-prev[d]+6)%6;if(cl==0)continue;e=n==1?(h[D]?-9:9):(gain<1e-6?9:-(gain+1.5*h[D]/n)/(cl+1.0));} if(rule==9){int md=9;for(int k=0;k<n;k++){int w=0;for(int d=0;d<D;d++)w+=code[c[k]][d]==q_[q][d];if(w<md)md=w;}e+=.4*md;}
          if(e<best-1e-9){best=e;bq=q;ties=1;}else if(e<best+1e-9){ties++;if(U()*ties<1)bq=q;}}}
      int h[5]={0};for(int k=0;k<n;k++)h[ans[bq][c[k]]]++;int guess=0;for(int k=1;k<=D;k++)if(h[k]>h[guess])guess=k;
      int r=ans[bq][s];t++;if(rule==6&&qn[bq]==D&&r<D)cost++;balls+=qn[bq]+(rule==5);if(rule==8){if(t>1)for(int d=0;d<D;d++)cost+=(q_[bq][d]-prev[d]+6)%6;}else cost+=(rule==4&&freeb<3&&guess==r&&!(qn[bq]==D&&r==D))?(freeb++,0):1;for(int d=0;d<D;d++)if(q_[bq][d])prev[d]=q_[bq][d];
      if(qn[bq]==D&&r==D)break;int m=0;for(int k=0;k<n;k++)if(ans[bq][c[k]]==r)c[m++]=c[k];n=m;}
    if(cost>89)cost=89;hist[cost]++;sum+=cost;if(balls>159)balls=159;bh[balls]++;bs+=balls;}
  printf("D%d rule%d K%d %s avg %.2f |",D,rule,K,human?"amateur":"expert ",sum/games);int cu=0;for(int i=0;i<90;i++)if(hist[i]){cu+=hist[i];if(cu>.03*games)printf(" %d:%.0f",i,100.*cu/games);}
  if(rule==5){printf(" || balls avg %.1f",bs/games);cu=0;for(int i=0;i<160;i++)if(bh[i]){cu+=bh[i];if(cu>.2*games&&cu<.97*games)printf(" %d:%.0f",i,100.*cu/games);}}printf("\n");}
