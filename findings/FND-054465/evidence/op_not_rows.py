#!/usr/bin/env python3
"""List every OP_NOT row of p2mr_script_vectors.json and classify its key and signature.

Own code; Python standard library only. Usage: op_not_rows.py <path to p2mr_script_vectors.json>
"""
import json, sys

PQC_SIZES = {0x01: 49, 0x03: 115, 0x07: 147}

def varint(b, i):
    n = b[i]; i += 1
    if n < 0xfd:
        return n, i
    size = {0xfd: 2, 0xfe: 4, 0xff: 8}[n]
    return int.from_bytes(b[i:i + size], "little"), i + size

def witness_of_input0(txhex):
    b = bytes.fromhex(txhex); i = 4
    assert b[i] == 0 and b[i + 1] == 1, "not a segwit serialization"
    i += 2
    nin, i = varint(b, i)
    for _ in range(nin):
        i += 36
        l, i = varint(b, i); i += l + 4
    nout, i = varint(b, i)
    for _ in range(nout):
        i += 8
        l, i = varint(b, i); i += l
    stacks = []
    for _ in range(nin):
        n, i = varint(b, i); items = []
        for _ in range(n):
            l, i = varint(b, i); items.append(b[i:i + l]); i += l
        stacks.append(items)
    assert i + 4 == len(b), "trailing bytes"
    return stacks[0]

def disasm(script):
    out = []; i = 0; n = len(script)
    while i < n:
        op = script[i]; i += 1
        if 1 <= op <= 75:
            out.append((op, script[i:i + op])); i += op
        elif op == 0x4c:
            l = script[i]; i += 1; out.append((op, script[i:i + l])); i += l
        elif op == 0x4d:
            l = int.from_bytes(script[i:i + 2], "little"); i += 2; out.append((op, script[i:i + l])); i += l
        elif op == 0x4e:
            l = int.from_bytes(script[i:i + 4], "little"); i += 4; out.append((op, script[i:i + l])); i += l
        else:
            out.append((op, None))
    return out

def classify_key(leaf_version, key):
    if key is None:
        return "no key push"
    if len(key) == 0:
        return "EMPTY key"
    if leaf_version == 0xc4:
        if len(key) == 66:
            return "ECC P-521 66 B (known size)"
        if len(key) == 98:
            return "ECC P-521+secp256k1 98 B (known size)"
        return "ECC wrong size %d B" % len(key)
    t = key[0]
    if t in PQC_SIZES:
        if len(key) == PQC_SIZES[t]:
            return "PQC 0x%02x %d B (known size)" % (t, len(key))
        return "PQC 0x%02x wrong size %d B (want %d)" % (t, len(key), PQC_SIZES[t])
    return "PQC unknown type 0x%02x %d B" % (t, len(key))

rows = json.load(open(sys.argv[1]))
print("rows:", len(rows))
negated = 0
failing_nonempty_valid = []
for idx, r in enumerate(rows):
    st = witness_of_input0(r["tx"])
    if len(st) >= 2 and st[-1][:1] == b"\x50":
        st = st[:-1]  # annex
    if len(st) < 2:
        continue
    cb = st[-1]; script = st[-2]; args = st[:-2]
    ops = disasm(script)
    opcodes = [o for o, v in ops if v is None]
    if 0x91 not in opcodes:  # OP_NOT
        continue
    negated += 1
    leaf_version = cb[0] & 0xfe if cb else None
    key = None
    for o, v in ops:
        if v is not None and len(v) in (0, 32, 48, 49, 66, 97, 98, 99, 116, 146, 147, 148):
            key = v
    sig = args[0] if args else None
    kc = classify_key(leaf_version, key)
    sigdesc = "EMPTY" if not sig else "%d B" % len(sig)
    print("idx=%d leaf=0x%02x key=[%s] sig=%s ops=%s error=%r comment=%r" % (
        idx, leaf_version, kc, sigdesc,
        " ".join("OP_%02x" % o for o in opcodes), r.get("error"), r.get("comment")))
    if sig and "known size" in kc:
        failing_nonempty_valid.append(idx)

print("OP_NOT rows:", negated)
print("rows with OP_NOT + valid-size known key + non-empty signature:", failing_nonempty_valid)
