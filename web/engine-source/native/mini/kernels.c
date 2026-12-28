static double minD(double a,double b){return a<b?a:b;}
static double maxD(double a,double b){return a>b?a:b;}
// freestanding Wasm. Caller owns linear memory. Offset 65536 is always free.
typedef unsigned U;
typedef float V __attribute__((vector_size(16)));
#define ROOT(i) (parent[i]<0?(i):parent[i])
static int root(int *p,int i){while(p[i]>=0){int j=p[i];if(p[j]>=0)p[i]=p[j];i=j;}return i;}
static void join(int *p,int i,int j){
 int a=root(p,i),b=root(p,j);
 if(a==b)return;
 if(p[a]>p[b]){int t=a;a=b;b=t;}
 p[a]+=p[b];p[b]=a;
}
// Collapse 8-connected plateaus, then take the midpoint of the two order
// envelopes of z minus the 7C minimum slope. This preserves order without
// pretending to compute the minimum-distance projection.
// The contact masks occupy the unused high half of each level. The order,
// masks and flattened plateaus depend only on the immutable input raster.
// Counting sort avoids walking one random linked list per level.
#define LEVEL(i) (v[i]&65535u)
void repair(int w,int n,int lo,int hi,int reuse){
 U *v=(U*)65536;
 float *z=(float*)(v+n);
 int *parent=(int*)(z+2*n),*order=parent+n,*head=order+n;
 double *sum=(double*)(head+65536+(n&1));
 const double slope=.1/65535.;
 if(!reuse){
  for(int t=lo;t<=hi;t++)head[t]=0;
  for(int i=0,x=0;i<n;i++,x=x==w-1?0:x+1){
   U value=LEVEL(i),mask=0;head[value]++;parent[i]=-1;
   #define MARK(j,k,prior) {U b=LEVEL(j);if(b<value)mask|=1u<<(16+k);else if(b>value)mask|=1u<<(24+k);else if(prior)join(parent,i,j);}
   if(x){MARK(i-1,0,1)}
   if(x<w-1){MARK(i+1,1,0)}
   if(i>=w){MARK(i-w,2,1) if(x){MARK(i-w-1,3,1)} if(x<w-1){MARK(i-w+1,4,1)}}
   if(i<n-w){MARK(i+w,5,0) if(x){MARK(i+w-1,6,0)} if(x<w-1){MARK(i+w+1,7,0)}}
   v[i]=value|mask;
  }
  int start=0;
  for(int t=lo;t<=hi;t++){int count=head[t];head[t]=start;start+=count;}
  for(int i=0;i<n;i++){
   order[head[LEVEL(i)]++]=i;
   if(parent[i]>=0)parent[i]=root(parent,i);
  }
 }
 // The two planes share a double accumulator, subsequently overwritten
 // by the upper envelope. Only non-singletons need to accumulate.
 for(int pass=0;pass<2;pass++){
  float *a=z+pass*n;
  for(int i=0;i<n;i++)if(parent[i]<-1)sum[i]=0;
  for(int i=0;i<n;i++)if(parent[i]!=-1)sum[ROOT(i)]+=a[i];
  for(int i=0;i<n;i++)if(parent[i]<0){
   double mean=parent[i]==-1?a[i]:sum[i]/(-parent[i]);
   a[i]=maxD(-lo*slope,minD(1.-hi*slope,mean-slope*LEVEL(i)));
  }
 }
 float *upper=(float*)sum;
 for(int i=0;i<2*n;i++)upper[i]=z[i];
 for(int pass=0;pass<2;pass++){
  float *a=pass?upper:z,*b=a+n;
  for(int k=0;k<n;k++){
   int i=order[pass?n-1-k:k];
   U mask=(v[i]>>(pass?24:16))&255;
   if(!mask)continue;
   int r=ROOT(i);float y=a[r],q=b[r];
   #define EDGE(j,bit) if(mask&(1u<<bit)){int t=ROOT(j);float u=a[t],f=b[t];if(pass?u<y:u>y)y=u;if(pass?f<q:f>q)q=f;}
   EDGE(i-1,0) EDGE(i+1,1) EDGE(i-w,2) EDGE(i-w-1,3)
   EDGE(i-w+1,4) EDGE(i+w,5) EDGE(i+w-1,6) EDGE(i+w+1,7)
   a[r]=y;b[r]=q;
  }
 }
 for(int i=0;i<n;i++)if(parent[i]<0){
  z[i]=minD(1.,maxD(0.,.5*(z[i]+upper[i])+slope*LEVEL(i)));
  z[n+i]=minD(1.,maxD(0.,.5*(z[n+i]+upper[n+i])+slope*LEVEL(i)));
 }
 for(int i=0;i<n;i++)if(parent[i]>=0){int r=parent[i];z[i]=z[r];z[n+i]=z[n+r];}
}

#ifdef __wasm_simd128__
#include <wasm_simd128.h>
static V sq(V a){return (V)wasm_f32x4_sqrt((v128_t)a);}
static V min4(V a,V b){return (V)wasm_f32x4_pmin((v128_t)a,(v128_t)b);}
static V max4(V a,V b){return (V)wasm_f32x4_pmax((v128_t)a,(v128_t)b);}
#else
static V sq(V a){for(int i=0;i<4;i++)a[i]=__builtin_sqrtf(a[i]);return a;}
static V min4(V a,V b){for(int i=0;i<4;i++)if(a[i]>b[i])a[i]=b[i];return a;}
static V max4(V a,V b){for(int i=0;i<4;i++)if(a[i]<b[i])a[i]=b[i];return a;}
typedef int v128_t __attribute__((vector_size(16)));
static v128_t wasm_v128_load(float *p){v128_t v;__builtin_memcpy(&v,p,16);return v;}
static void wasm_v128_store(float *p,v128_t v){__builtin_memcpy(p,&v,16);}
static v128_t wasm_v128_bitselect(v128_t a,v128_t b,v128_t mask){return (a&mask)|(b&~mask);}
#endif
typedef struct {V sign,offset,scale,rad,floorD;} Params;
static V vec(float x){return (V){x,x,x,x};}
static V load(float *p){return (V)wasm_v128_load(p);}
static void store(float *p,V x){wasm_v128_store(p,(v128_t)x);}
// Data layout: 1 MiB LUT, level and output (same bank), 2 padded states,
// signed duals and 5 precomputed coefficients per oriented contact.
// Four SIMD lanes are consecutive columns, including a scalar-size tail
// in zero padded memory. Edges terminating outside the raster stay zero.
void solve(int w,int h,int steps,float sigma,int lo,int hi,int first,int end,float seed){
 float *lut=(float*)65536;U *level=(U*)(lut+4*65536);
 int n=w*h,stride=(n+3)&~3;
 float *state=(float*)(level+stride),*z=state+stride;
 int pitch=stride+w+8;
 float *dual=z+pitch+4;
 Params *coeff=(Params*)(dual+4*pitch);
 int ds[4]={1,w,w+1,w-1};
 for(int i=-4;i<4*pitch;i++)dual[i]=0;
 for(int i=0;i<pitch;i++)z[i]=0;
 for(int i=0,x=0;i<stride;i++,x=x+1==w?0:x+1){
  const int a=i<n?level[i]:lo;
  state[i]=z[i]=(((float)(a-lo)*(1.f/(hi-lo)))-.5f)*seed;
  for(int k=0;k<4;k++){
   int j=i+ds[k],ok=j<n&&(k==1||(k==3?x>0:x<w-1));
   int d=ok?(int)level[j]-a:0,sign=(d>0)-(d<0);
   float *l=lut+4*__builtin_abs(d),m=k<2?1.f:.70710678f;
   float f=m*l[2],inv=1.f/(sigma+f);
   Params *p=coeff+4*(i/4)+k;
   p->sign[i%4]=sign*sigma*.5f;
   p->offset[i%4]=f*(l[3]-l[0])*inv-sigma*l[0]*inv;
   p->scale[i%4]=sign*inv;
   p->rad[i%4]=4*m*l[1]*inv;
   p->floorD[i%4]=sign*sigma*l[0];
   if(!ok)p->scale[i%4]=2.f/sigma;
  }
 }
 float eta=.006f/sigma;
 for(int it=0;it<steps;it++){
  int remain=steps-it;
  int L=first>remain?(first-remain)*w:0,R=end+remain<h?(end+remain)*w:n;
  for(int i=L&~3;i<R;i+=4){
   V a=load(z+i);
   for(int k=0;k<4;k++){
    Params p=coeff[i+k];float *q=dual+k*pitch+i;
    V u=load(q)+sigma*(load(z+i+ds[k])-a);
    V b=p.offset+p.scale*u;
    V val=u-p.floorD-p.sign*(b+sq(b*b+p.rad));
    store(q,(V)wasm_v128_bitselect((v128_t)vec(0),(v128_t)val,(v128_t)(p.scale>vec(1.f/sigma))));
   }
  }
  for(int i=L&~3;i<R;i+=4){
   V force=vec(0);
   for(int k=0;k<4;k++){
    float *q=dual+k*pitch+i;
    V back=load(q-ds[k]);
    if(i<ds[k])for(int j=0;j<4;j++)if(i+j<ds[k])back[j]=0;
    force+=load(q)-back;
   }
   V old=load(state+i),v=.5f+old+(10.f*eta)*force;
   V t=min4(v,1.f-v),y=max4(t,vec(0));
   for(int k=0;k<2;k++){V a=t-eta/(1.f-y);y=.5f*(a+sq(a*a+vec(4*eta)));}
   V next=(V)wasm_v128_bitselect((v128_t)(1.f-y),(v128_t)y,(v128_t)(v>vec(.5f)))-.5f;
   store(state+i,next);store(z+i,2.f*next-old);
  }
 }
 for(int i=first*w;i<end*w;i++)((float*)level)[i]=state[i]+.5f;
}
