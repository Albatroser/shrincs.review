#!/usr/bin/env python3
"""Independent, read-only witness census; imports no node or contributor code."""
import json
import sys

class Reader:
    def __init__(self, raw):
        self.raw = raw
        self.pos = 0

    def take(self, size):
        if size < 0 or self.pos + size > len(self.raw):
            raise ValueError("truncated transaction")
        out = self.raw[self.pos:self.pos + size]
        self.pos += size
        return out

    def uint(self, size):
        return int.from_bytes(self.take(size), "little")

    def compact_size(self):
        first = self.uint(1)
        if first < 253:
            return first
        if first == 253:
            value = self.uint(2)
            if value < 253:
                raise ValueError("non-minimal CompactSize")
            return value
        if first == 254:
            value = self.uint(4)
            if value < 0x10000:
                raise ValueError("non-minimal CompactSize")
            return value
        value = self.uint(8)
        if value < 0x100000000:
            raise ValueError("non-minimal CompactSize")
        return value


def transaction_witnesses(hex_tx):
    r = Reader(bytes.fromhex(hex_tx))
    r.uint(4)
    has_witness = r.raw[r.pos:r.pos + 2] == b"\x00\x01"
    if has_witness:
        r.take(2)
    input_count = r.compact_size()
    for _ in range(input_count):
        r.take(32)
        r.uint(4)
        r.take(r.compact_size())
        r.uint(4)
    output_count = r.compact_size()
    for _ in range(output_count):
        r.take(8)
        r.take(r.compact_size())
    witnesses = []
    if has_witness:
        for _ in range(input_count):
            witnesses.append([r.take(r.compact_size()) for _ in range(r.compact_size())])
    r.uint(4)
    if r.pos != len(r.raw):
        raise ValueError("trailing transaction bytes")
    if has_witness and len(witnesses) != input_count:
        raise ValueError("witness count mismatch")
    return witnesses


def probe(stack, empty_guard=True, size_guard=True):
    if len(stack) >= 3 and (not empty_guard or stack[-1]) and stack[-1][0] == 0x50:
        stack = stack[:-1]
    if len(stack) < 2:
        return False
    control = stack[-1]
    if size_guard and len(control) % 32 != 1:
        return False
    return (control[0] & 0xfe) == 0xc4


def outcome(stack, **kwargs):
    try:
        return str(probe(stack, **kwargs))
    except IndexError:
        return "empty read"


def main(path):
    with open(path, encoding="utf-8") as f:
        rows = json.load(f)
    parsed = [(i, row, transaction_witnesses(row["tx"])) for i, row in enumerate(rows)]
    ecc = [(i, row, ws) for i, row, ws in parsed if row["ecc"]]
    final_empty = [(i, row, ws) for i, row, ws in parsed
                   if any(stack and not stack[-1] for stack in ws)]
    print(f"rows={len(rows)} ecc_true={len(ecc)}")
    print(f"rows_with_an_empty_final_witness_item={len(final_empty)}")
    print(f"ecc_true_rows_with_an_empty_final_witness_item={sum(any(stack and not stack[-1] for stack in ws) for _, _, ws in ecc)}")
    for i, row, witnesses in final_empty:
        shapes = [[len(item) for item in stack] for stack in witnesses]
        print(f"empty_final row_zero_based={i} comment={row['comment']!r} ecc={row['ecc']} witness_item_sizes={shapes}")
    direct = [b"", bytes([0xc5]), b""]
    two_empty = [b"", b""]
    for name, stack in [("three_items_empty_final", direct), ("two_empty_items", two_empty)]:
        print(f"{name}: pinned={outcome(stack)} without_empty_guard={outcome(stack, empty_guard=False)} "
              f"without_size_guard={outcome(stack, size_guard=False)}")
    no_guard_results = {outcome(stack, empty_guard=False) for _, _, witnesses in ecc for stack in witnesses}
    print(f"ecc_true_results_without_empty_guard={sorted(no_guard_results)}")

if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("usage: check_witnesses.py /path/to/p2mr_script_vectors.json")
    main(sys.argv[1])
