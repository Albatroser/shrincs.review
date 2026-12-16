#define _GNU_SOURCE
#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <time.h>
static void *noop(void *p){return p;}
static double now(void){struct timespec t;clock_gettime(CLOCK_MONOTONIC,&t);return t.tv_sec+t.tv_nsec*1e-9;}
int main(int argc,char**argv){
 int trials=argc>1?atoi(argv[1]):20;
 int tc[]={1,2,4,8,16,32,64,128};
 printf("threads\tmedian_us\tmin_us\n");
 for(int k=0;k<8;k++){
  int T=tc[k]; double v[100];
  for(int r=0;r<trials;r++){
   pthread_t th[256];
   double t0=now();
   for(int i=0;i<T;i++) pthread_create(&th[i],NULL,noop,NULL);
   for(int i=0;i<T;i++) pthread_join(th[i],NULL);
   v[r]=(now()-t0)*1e6;
  }
  for(int i=0;i<trials;i++)for(int j=i+1;j<trials;j++)if(v[j]<v[i]){double x=v[i];v[i]=v[j];v[j]=x;}
  printf("%d\t%.1f\t%.1f\n",T,v[trials/2],v[0]);
 }
}
