"""Exact peak comparisons for all prefixes of a 256-leaf tree."""
from fractions import Fraction as F
from math import comb

def size(d):
    return 531 + 16*d + (min(d,64)+7)//8

g = [min(8,i.bit_length()) for i in range(1,257)]
P = F(709,660)
A = F(55,51)

def score(depths):
    assert len(depths)==256 and sum(F(1,2**d) for d in depths)==1
    peak = 0
    extra = []
    ratios = []
    for d,h in zip(depths,g):
        peak=max(peak,size(d))
        extra.append(peak-size(h))
        ratios.append(F(peak,size(h)))
    return max(extra),max(ratios)

def strict_caps(delta,ratio):
    return [max(d for d in range(1,256) if size(d)-size(h)<=delta
                and F(size(d),size(h))<ratio) for h in g]

base = [h+2 for h in g]
assert sum(F(1,2**d) for d in base)==F(1025,1024)
assert strict_caps(47,100)==strict_caps(48,A)==strict_caps(10000,P)==base
# Enforce the 48-byte cap and attain 55/51.
a=base.copy()
a[15]+=1
for i in range(127,130):
    a[i]-=1
assert score(a)==(48,A)
print('48-byte cap',A)
# All possible numbers of tight individual positions at the best ratio.
for k in range(64):
    d=base.copy()
    d[127:129+2*k]=[11]*(2+2*k)
    for j in range(k//2):
        d[63+j]-=1
    if k%2:
        d[-1]-=1
    assert score(d)==(49,P)
    assert sum(size(v)-size(h)==49 for v,h in zip(d,g))==2+2*k
print('49-byte cap',P,'tight counts 2,4,...,128')
print('Orders with exactly two tight positions',comb(129,2))
