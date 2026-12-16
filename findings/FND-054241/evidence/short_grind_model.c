#define _GNU_SOURCE
#include <pthread.h>
#include <stdatomic.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <time.h>
#include <unistd.h>

static const uint32_t K[64] = {
0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2};

static inline uint32_t ror(uint32_t x, unsigned n){return (x>>n)|(x<<(32-n));}

static void hash_ctr(uint32_t ctr, unsigned char out[32]) {
    uint32_t st[8] = {0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,
                      0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19};
    uint8_t blk[64];
    memset(blk, 0, sizeof blk);
    blk[0]=(ctr>>24); blk[1]=(ctr>>16); blk[2]=(ctr>>8); blk[3]=ctr;
    blk[60]=0; blk[61]=0; blk[62]=0; blk[63]=32; /* 4 bytes * 8 bits */
    uint32_t w[64];
    for (int i=0;i<16;i++) w[i]=((uint32_t)blk[4*i]<<24)|((uint32_t)blk[4*i+1]<<16)|((uint32_t)blk[4*i+2]<<8)|blk[4*i+3];
    for (int i=16;i<64;i++) {
        uint32_t s0=ror(w[i-15],7)^ror(w[i-15],18)^(w[i-15]>>3);
        uint32_t s1=ror(w[i-2],17)^ror(w[i-2],19)^(w[i-2]>>10);
        w[i]=w[i-16]+s0+w[i-7]+s1;
    }
    uint32_t a=st[0],b=st[1],c=st[2],d=st[3],e=st[4],f=st[5],g=st[6],h=st[7];
    for (int i=0;i<64;i++) {
        uint32_t S1=ror(e,6)^ror(e,11)^ror(e,25);
        uint32_t ch=(e&f)^((~e)&g);
        uint32_t t1=h+S1+ch+K[i]+w[i];
        uint32_t S0=ror(a,2)^ror(a,13)^ror(a,22);
        uint32_t maj=(a&b)^(a&c)^(b&c);
        uint32_t t2=S0+maj;
        h=g; g=f; f=e; e=d+t1; d=c; c=b; b=a; a=t1+t2;
    }
    uint32_t outw[8]={st[0]+a,st[1]+b,st[2]+c,st[3]+d,st[4]+e,st[5]+f,st[6]+g,st[7]+h};
    for(int i=0;i<8;i++){out[4*i]=outw[i]>>24;out[4*i+1]=outw[i]>>16;out[4*i+2]=outw[i]>>8;out[4*i+3]=outw[i];}
}

typedef struct {
    atomic_uint_fast64_t ctr;
    atomic_int found;
    atomic_uint_fast64_t result;
    unsigned chunk;
    double deadline;
    atomic_uint_fast64_t ops;
} Shared;

static double now_sec(void) {
    struct timespec ts; clock_gettime(CLOCK_MONOTONIC, &ts);
    return ts.tv_sec + ts.tv_nsec*1e-9;
}

static int hit(uint32_t ctr) {
    unsigned char out[32];
    hash_ctr(ctr, out);
    unsigned sum=0;
    for (int i=0;i<16;i++) sum += out[i];
    return sum == 2040;
}

typedef struct { Shared *s; int id; } Arg;

static void *worker(void *vp) {
    Arg *a=vp; Shared *s=a->s;
    unsigned char out[32];
    uint64_t local=0;
    for (;;) {
        if (atomic_load_explicit(&s->found, memory_order_relaxed)) break;
        if (s->deadline > 0 && now_sec() >= s->deadline) break;
        uint64_t base, end;
        if (s->chunk == 1) {
            base = atomic_fetch_add_explicit(&s->ctr, 1, memory_order_relaxed);
            end = base + 1;
        } else {
            base = atomic_fetch_add_explicit(&s->ctr, s->chunk, memory_order_relaxed);
            end = base + s->chunk;
            if (base > 0xffffffffULL) break;
        }
        for (uint64_t ctr=base; ctr<end; ctr++) {
            if (ctr > 0xffffffffULL) break;
            if (atomic_load_explicit(&s->found, memory_order_relaxed)) break;
            uint32_t c=(uint32_t)ctr;
            hash_ctr(c, out);
            unsigned sum=0;
            for (int i=0;i<16;i++) sum += out[i];
            local++;
            if (sum == 2040) {
                int expected=0;
                if (atomic_compare_exchange_strong_explicit(&s->found, &expected, 1, memory_order_acq_rel, memory_order_relaxed)) {
                    atomic_store_explicit(&s->result, ctr, memory_order_relaxed);
                }
                break;
            }
            if (s->deadline > 0 && now_sec() >= s->deadline) break;
        }
        if (s->deadline > 0 && now_sec() >= s->deadline) break;
    }
    atomic_fetch_add_explicit(&s->ops, local, memory_order_relaxed);
    return NULL;
}

static double run_short(int nthreads, unsigned chunk, int *hit_out) {
    Shared s; memset(&s,0,sizeof s);
    s.chunk=chunk; s.deadline=0;
    pthread_t th[256]; Arg args[256];
    double t0=now_sec();
    for (int i=0;i<nthreads;i++){ args[i].s=&s; args[i].id=i; pthread_create(&th[i],NULL,worker,&args[i]); }
    for (int i=0;i<nthreads;i++) pthread_join(th[i],NULL);
    double t1=now_sec();
    *hit_out = atomic_load(&s.found);
    return t1-t0;
}

static double run_throughput(int nthreads, unsigned chunk, double seconds, uint64_t *ops_out) {
    Shared s; memset(&s,0,sizeof s);
    s.chunk=chunk; s.deadline=now_sec()+seconds;
    // stop worker main loop via deadline; found remains false
    pthread_t th[256]; Arg args[256];
    for (int i=0;i<nthreads;i++){ args[i].s=&s; args[i].id=i; pthread_create(&th[i],NULL,worker,&args[i]); }
    for (int i=0;i<nthreads;i++) pthread_join(th[i],NULL);
    *ops_out=atomic_load(&s.ops);
    return seconds;
}

static void run_seq(int *hit_out, uint64_t *ops_out, double *dt_out) {
    double t0=now_sec(); uint64_t ctr=0; unsigned char out[32];
    for (;;) {
        uint32_t c=(uint32_t)ctr;
        hash_ctr(c,out); unsigned sum=0; for(int i=0;i<16;i++) sum+=out[i];
        ctr++;
        if (sum==2040) break;
    }
    double t1=now_sec();
    *hit_out=1; *ops_out=ctr; *dt_out=t1-t0;
}

int main(int argc, char **argv) {
    int trials = argc>1?atoi(argv[1]):15;
    int tcounts[] = {1,2,4,8,16,32,64,128};
    unsigned chunks[] = {1,8,32,128};
    printf("threads\tchunk\tdistinct_hits\ttrials\tmedian_ms\tmean_ms\tmin_ms\tmax_ms\tmean_ops\n");
    for (size_t ti=0; ti<sizeof(tcounts)/sizeof(tcounts[0]); ti++) {
        int T=tcounts[ti];
        for (size_t ci=0; ci<sizeof(chunks)/sizeof(chunks[0]); ci++) {
            unsigned C=chunks[ci];
            if (T==1 && C!=1) continue;
            if (C>1 && T>0) {}
            double vals[100]; int hits=0; uint64_t ops_sum=0;
            for (int r=0;r<trials;r++) {
                int h=0; double dt=run_short(T,C,&h);
                vals[r]=dt; hits+=h;
            }
            // sort
            for (int i=0;i<trials;i++) for(int j=i+1;j<trials;j++) if(vals[j]<vals[i]){double x=vals[i];vals[i]=vals[j];vals[j]=x;}
            double sum=0; for(int i=0;i<trials;i++) sum+=vals[i];
            printf("%d\t%u\t%d\t%d\t%.3f\t%.3f\t%.3f\t%.3f\t%.0f\n",T,C,hits,trials,vals[trials/2]*1000,sum/trials*1000,vals[0]*1000,vals[trials-1]*1000,0.0);
        }
    }
    // sequential expected time via many trials
    double vals[200]; uint64_t ops_sum=0;
    for (int r=0;r<trials;r++){ int h; uint64_t o; double dt; run_seq(&h,&o,&dt); vals[r]=dt; ops_sum+=o; }
    for(int i=0;i<trials;i++) for(int j=i+1;j<trials;j++) if(vals[j]<vals[i]){double x=vals[i];vals[i]=vals[j];vals[j]=x;}
    double sum=0; for(int i=0;i<trials;i++) sum+=vals[i];
    printf("seq\t0\t1\t%d\t%.3f\t%.3f\t%.3f\t%.3f\t%.1f\n",trials,vals[trials/2]*1000,sum/trials*1000,vals[0]*1000,vals[trials-1]*1000,(double)ops_sum/trials);
    // steady-state atomic throughput with no found: set found irrelevant by deadline; chunk loop still checks hit and may find; use huge target? worker stops on first hit -> throughput run stops early. Instead measure pure atomic fetch_add rate.
    return 0;
}
