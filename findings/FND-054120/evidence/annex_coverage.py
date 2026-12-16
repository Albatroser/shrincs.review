#!/usr/bin/env python3
"""Independent P2MR vector/annex coverage check; uses only Python's standard library."""
import json
import sys
from pathlib import Path

ROOT = Path(sys.argv[1]) if len(sys.argv) > 1 else Path('.')


def compact_size(data, pos):
    first = data[pos]
    pos += 1
    if first < 253:
        return first, pos
    width = {253: 2, 254: 4, 255: 8}[first]
    return int.from_bytes(data[pos:pos + width], 'little'), pos + width


def parse_first_witness(raw_hex):
    data = bytes.fromhex(raw_hex)
    pos = 4
    has_witness = data[pos:pos + 2] == b'\x00\x01'
    if has_witness:
        pos += 2
    vin_count, pos = compact_size(data, pos)
    for _ in range(vin_count):
        pos += 36
        script_len, pos = compact_size(data, pos)
        pos += script_len + 4
    vout_count, pos = compact_size(data, pos)
    for _ in range(vout_count):
        pos += 8
        script_len, pos = compact_size(data, pos)
        pos += script_len
    witnesses = []
    if has_witness:
        for _ in range(vin_count):
            item_count, pos = compact_size(data, pos)
            stack = []
            for _ in range(item_count):
                item_len, pos = compact_size(data, pos)
                stack.append(data[pos:pos + item_len])
                pos += item_len
            witnesses.append(stack)
    pos += 4
    assert pos == len(data), (pos, len(data))
    return witnesses[0]


def is_annex(stack):
    return len(stack) >= 3 and bool(stack[-1]) and stack[-1][0] == 0x50


def helper(stack, exact_one_byte=False):
    stack = list(stack)
    if is_annex(stack) and (not exact_one_byte or stack[-1] == b'\x50'):
        stack = stack[:-1]
    if len(stack) < 2:
        return False
    control = stack[-1]
    return len(control) % 32 == 1 and bool(control) and (control[0] & 0xfe) == 0xc4


def vectors():
    script_rows = json.loads((ROOT / 'src/test/data/p2mr_script_vectors.json').read_text())
    for index, row in enumerate(script_rows):
        yield 'script', index, row, parse_first_witness(row['tx'])
    hybrid = json.loads((ROOT / 'src/test/data/p2mr_hybrid_secp256k1_vectors.json').read_text())
    for index, row in enumerate(hybrid['vectors']):
        yield 'hybrid', index, row, parse_first_witness(row['tx'])


def main():
    rows = list(vectors())
    annex_rows = []
    differences = []
    family_counts = {}
    for family, index, row, stack in rows:
        is_ecc = row.get('ecc', row.get('leaf_version') == 0xc4)
        counts = family_counts.setdefault(family, {'rows': 0, 'ecc': 0, 'annex': 0, 'ecc_annex': 0})
        counts['rows'] += 1
        counts['ecc'] += bool(is_ecc)
        if is_annex(stack):
            shortened = stack[:-1]
            control = shortened[-1] if len(shortened) >= 2 else None
            leaf = None if control is None or len(control) % 32 != 1 or not control else control[0] & 0xfe
            counts['annex'] += 1
            counts['ecc_annex'] += bool(is_ecc)
            annex_rows.append((family, index, row['comment'], len(stack[-1]), is_ecc, leaf, helper(stack)))
        if helper(stack) != helper(stack, exact_one_byte=True):
            differences.append((family, index, row['comment']))
    print('family_counts', family_counts)
    print('total_rows', len(rows))
    print('annex_rows', len(annex_rows))
    for item in annex_rows:
        print('ANNEX family,index,comment,annex_bytes,ecc_flag,masked_leaf,helper =', item)
    print('vector_differences_for_exact_one_byte_model', len(differences))
    for item in differences:
        print('DIFF', item)

    direct_cases = [
        [],
        [b'', b'\xc5'],
        [b'', bytes([0xc4]) * 65],
        [b'', bytes([0xc4]) * 65, b'\x50'],
        [b'', b'\xc3'],
        [b'', bytes([0xc4]) * 64],
        [b'\xc5'],
    ]
    direct_results = [(helper(case), helper(case, exact_one_byte=True)) for case in direct_cases]
    print('direct_case_results_current,exact_one_byte', direct_results)
    print('direct_cases_distinguish_model', any(a != b for a, b in direct_results))

    longer_annex = [b'', bytes([0xc4]) * 65, b'\x50\x01\x02']
    print('three_byte_annex_current', helper(longer_annex))
    print('three_byte_annex_exact_one_byte', helper(longer_annex, exact_one_byte=True))


if __name__ == '__main__':
    main()
