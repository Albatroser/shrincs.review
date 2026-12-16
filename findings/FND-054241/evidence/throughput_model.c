#define _GNU_SOURCE
#include <pthread.h>
#include <stdatomic.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>

static const uint32_t K[64] = {
0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2};
static inline uint32_t ror(uint32_t x,unsigned n){return (x>>n)|(x<<(32-n));}
__attribute__((noinline)) static void hash_ctr(uint32_t ctr, unsigned char out[32]) {
    uint32_t st[8]={0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19};
    uint8_t blk[64]; memset(blk,0,64); blk[0]=ctr>>24; blk[1]=ctr>>16; blk[2]=ctr>>8; blk[3]=ctr; blk[63]=32;
    uint32_t w[64];
    for(int i=0;i<16;i++) w[i]=((uint32_t)blk[4*i]<<24)|((uint32_t)blk[4*i+1]<<16)|((uint32_t)blk[4*i+2]<<8)|blk[4*i+3];
    for(int i=16;i<64;i++){uint32_t s0=ror(w[i-15],7)^ror(w[i-15],18)^(w[i-15]>>3);uint32_t s1=ror(w[i-2],17)^ror(w[i-2],19)^(w[i-2]>>10);w[i]=w[i-16]+s0+w[i-7]+s1;}
    uint32_t a=st[0],b=st[1],c=st[2],d=st[3],e=st[4],f=st[5],g=st[6],h=st[7];
    for(int i=0;i<64;i++){uint32_t S1=ror(e,6)^ror(e,11)^ror(e,25);uint32_t ch=(e&f)^((~e)&g);uint32_t t1=h+S1+ch+K[i]+w[i];uint32_t S0=ror(a,2)^ror(a,13)^ror(a,22);uint32_t maj=(a&b)^(a&c)^(b&c);uint32_t t2=S0+maj;h=g;g=f;f=e;e=d+t1;d=c;c=b;b=a;a=t1+t2;}
    uint32_t outw[8]={st[0]+a,st[1]+b,st[2]+c,st[3]+d,st[4]+e,st[5]+f,st[6]+g,st[7]+h};
    for(int i=0;i<8;i++){out[4*i]=outw[i]>>24;out[4*i+1]=outw[i]>>16;out[4*i+2]=outw[i]>>8;out[4*i+3]=outw[i];}
}
typedef struct { atomic_ullong ctr,ops; unsigned chunk; double deadline; int do_hash; atomic_int stop; } S;
typedef struct { S *s; } A;
static double now(void){struct timespec t;clock_gettime(CLOCK_MONOTONIC,&t);return t.tv_sec+t.tv_nsec*1e-9;}
static void *work(void *vp){
 A *a=vp; S *s=a->s; unsigned char out[32]={0}; unsigned long long local=0; volatile unsigned long long sink=0;
 while(!atomic_load_explicit(&s->stop,memory_order_relaxed)){
  uint64_t base = atomic_fetch_add_explicit(&s->ctr,s->chunk,memory_order_relaxed);
  for(unsigned k=0;k<s->chunk;k++){
    if(s->do_hash){ hash_ctr((uint32_t)(base+k),out); sink += out[0]; }
    local++;
    if((local & 1023)==0 && now()>=s->deadline){ atomic_store_explicit(&s->stop,1,memory_order_relaxed); goto done; }
  }
 }
done:
 atomic_fetch_add_explicit(&s->ops,local,memory_order_relaxed);
 return (void*)(uintptr_t)sink;
}
static double one(int T,unsigned C,int hashmode,double secs,double *ops_out){
 S s; memset(&s,0,sizeof s); s.chunk=C; s.deadline=now()+secs; s.do_hash=hashmode; atomic_init(&s.stop,0);
 pthread_t th[256]; A a[256];
 for(int i=0;i<T;i++){a[i].s=&s;pthread_create(&th[i],NULL,work,&a[i]);}
 for(int i=0;i<T;i++) pthread_join(th[i],NULL);
 double ops=(double)atomic_load(&s.ops); *ops_out=ops; return ops/secs;
}
int main(int argc,char**argv){
 int hashmode=argc>1?atoi(argv[1]):1;
 int tc[]={1,2,4,8,16,32,64,128};
 unsigned cc[]={1,8,32,128,1024};
 double secs=argc>2?atof(argv[2]):0.25;
 printf("hash=%d secs=%.2f\nthreads\tchunk\tops/sec\tns/candidate\n",hashmode,secs);
 for(int ti=0;ti<8;ti++){
  int T=tc[ti];
  for(int ci=0;ci<5;ci++){
   unsigned C=cc[ci]; double ops; double rate=one(T,C,hashmode,secs,&ops);
   printf("%d\t%u\t%.0f\t%.1f\n",T,C,rate,1e9/rate);
  }
 }
 return 0;
}
