#!/usr/bin/env python3
"""Decode every row of p2mr_script_vectors.json and report leaf-script size
and non-push opcode counts against MAX_SCRIPT_SIZE (10,000) and
MAX_OPS_PER_SCRIPT (201).  Stdlib only; reads the JSON file only.

Usage: python3 check_limits.py <path/to/p2mr_script_vectors.json>
"""
import json
import sys

OP_16 = 0x60  # EvalScript counts opcodes > OP_16 toward MAX_OPS_PER_SCRIPT


def rd_varint(b, i):
    v = b[i]
    if v < 0xfd:
        return v, i + 1
    if v == 0xfd:
        return int.from_bytes(b[i + 1:i + 3], "little"), i + 3
    if v == 0xfe:
        return int.from_bytes(b[i + 1:i + 5], "little"), i + 5
    return int.from_bytes(b[i + 1:i + 9], "little"), i + 9


def witness_stacks(tx_hex):
    b = bytes.fromhex(tx_hex)
    i = 4
    has_witness = b[4] == 0 and b[5] == 1
    if has_witness:
        i = 6
    nin, i = rd_varint(b, i)
    for _ in range(nin):
        i += 36
        sl, i = rd_varint(b, i)
        i += sl + 4
    nout, i = rd_varint(b, i)
    for _ in range(nout):
        i += 8
        sl, i = rd_varint(b, i)
        i += sl
    stacks = []
    if has_witness:
        for _ in range(nin):
            nit, i = rd_varint(b, i)
            st = []
            for _ in range(nit):
                l, i = rd_varint(b, i)
                st.append(b[i:i + l])
                i += l
            stacks.append(st)
    return stacks


def count_ops(script):
    """Return (non_push_count, total_ops); skip push data payloads."""
    i = 0
    n = len(script)
    nonpush = 0
    total = 0
    while i < n:
        op = script[i]
        i += 1
        total += 1
        if op <= 0x4b:
            i += op
        elif op == 0x4c:
            i += 1 + script[i]
        elif op == 0x4d:
            i += 2 + int.from_bytes(script[i:i + 2], "little")
        elif op == 0x4e:
            i += 4 + int.from_bytes(script[i:i + 4], "little")
        else:
            if op > OP_16:
                nonpush += 1
    return nonpush, total


def main():
    rows = json.load(open(sys.argv[1]))
    max_acc = {"0xc2": (0, 0), "0xc4": (0, 0)}
    max_all = {"0xc2": (0, 0), "0xc4": (0, 0)}
    over_size = []
    over_ops = []
    accepted_pqc = accepted_ecc = 0
    for idx, r in enumerate(rows, 1):
        st = list(witness_stacks(r["tx"])[0])
        if len(st) >= 2 and len(st[-1]) >= 1 and st[-1][0] == 0x50:
            st.pop()  # annex
        ctrl, script = st[-1], st[-2]
        lv = (ctrl[0] & 0xfe) if ctrl else None
        key = "0xc2" if lv == 0xc2 else "0xc4" if lv == 0xc4 else None
        nonpush, total = count_ops(script)
        accepts = r["error"] is None
        if key:
            if len(script) > max_all[key][0]:
                max_all[key] = (len(script), idx)
            if accepts:
                if key == "0xc2":
                    accepted_pqc += 1
                else:
                    accepted_ecc += 1
                if len(script) > max_acc[key][0]:
                    max_acc[key] = (len(script), idx)
            if len(script) > 10000:
                over_size.append((idx, key, len(script)))
            if nonpush > 201:
                over_ops.append((idx, key, nonpush))
    print("rows total:", len(rows))
    print("accepted 0xc2 rows:", accepted_pqc)
    print("accepted 0xc4 rows:", accepted_ecc)
    print("0xc2 max accepting script bytes (size, row):", max_acc["0xc2"])
    print("0xc4 max accepting script bytes (size, row):", max_acc["0xc4"])
    print("0xc2 max any script bytes (size, row):", max_all["0xc2"])
    print("0xc4 max any script bytes (size, row):", max_all["0xc4"])
    print("rows with script > 10,000 bytes:", over_size)
    print("rows with > 201 non-push opcodes:", over_ops)


if __name__ == "__main__":
    main()
