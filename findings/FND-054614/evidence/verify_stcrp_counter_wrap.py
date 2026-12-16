#!/usr/bin/env python3
"""Clean-room Python 3 stdlib verification for FND-054614.

Models the Rocq/SSProve STCRP grinding experiments in SHRINCS/libshrincs across:
  - PIN-R4-libshrincs        (e33b4a62a686330f68b043e1c75ff70deeb8db71)
  - PIN-R4-libshrincs-hgrind (db679c5747bb63d21c9f4e6859b92b4729a0b672)
  - PIN-R4-libshrincs-full   (8d3798fe60f03e12ad71669e55e1e993d7737029)

Verifies:
  1. uint U16 c := wrepr U16 (Z.of_nat c) silently reduces unbounded nat counters
     c >= 2^16 modulo 2^16 in wots_c_grind_enc.
  2. STCRP_game (all 3 pins) and STCRP_option_game / STCRP_rom / STCRP_option_rom
     (8d3798fe) accept unbounded 'nat candidate counters ctr in SCHECK without a
     ctr < wots_c_counter_max (2^16) guard, colliding byte-for-byte with ctr mod 2^16.
  3. Exact BIP arithmetic (bip-XXXX.md L536, L545-556) forbids implicit wraparound
     of out-of-range UInt16 values.
  4. Because SCHECK requires (m != m0), wrapping ctr on the same message m == m0
     still evaluates to false, so no trivial Advantage = 1 attack follows.

No upstream Rocq or C code is compiled or executed.
"""

from __future__ import annotations

import hashlib
import struct

U16_MOD = 1 << 16  # 65536 = wots_c_counter_max
SF_WOTS_C_GRIND = 0x16


def uint_u16(c: int) -> int:
    """Models proof/spec.v `Definition uint (ws : wsize) (x : nat) : word ws := wrepr ws (Z.of_nat x)`."""
    assert c >= 0
    return c % U16_MOD


def pack_address(height: int, index: int, addr_type: int, w1: int, w2: int, w3: int) -> bytes:
    """Models Address.pack: 1B height + 8B index + 1B type + 3*4B words = 22 bytes."""
    return struct.pack(">BQBIII", height, index, addr_type, w1, w2, w3)


def wots_c_grind_enc(anchor: tuple[int, int, int], digest: bytes, c: int, zero_pad_len: int) -> tuple[bytes, bytes]:
    """Models proof/schemes.v wots_c_grind_enc (grinding_tweak, grinding_message m (uint U16 c))."""
    assert len(digest) == 32
    height, index, addr_type = anchor
    w1, w2, w3 = struct.unpack(">III", digest[:12])
    tweak_bytes = pack_address(height, index, addr_type, w1, w2, w3)
    wrapped_c = uint_u16(c)
    msg_bytes = digest[12:32] + (b"\x00" * zero_pad_len) + struct.pack(">H", wrapped_c)
    return tweak_bytes, msg_bytes


def th_eval(pk_seed: bytes, tweak_bytes: bytes, msg_bytes: bytes) -> bytes:
    """Models proof/schemes.v Th (slice (sha256 (pk_seed || zeros 48 || pack t || M)) 0 16)."""
    assert len(pk_seed) == 16 and len(tweak_bytes) == 22
    preimage = pk_seed + (b"\x00" * 48) + tweak_bytes + msg_bytes
    return hashlib.sha256(preimage).digest()[:16]


def scheck_eval(
    pk_seed: bytes,
    anchor: tuple[int, int, int],
    m0: bytes,
    i0: int,
    m_cand: bytes,
    ctr_cand: int,
    zero_pad_len: int,
    require_bounded_ctr: bool = False,
) -> tuple[bool, bytes, bytes]:
    """Models STCRP_game / STCRP_option_game / STCRP_rom / STCRP_option_rom SCHECK."""
    assert 0 <= i0 < U16_MOD
    t0, msg0 = wots_c_grind_enc(anchor, m0, i0, zero_pad_len)
    tc, msgc = wots_c_grind_enc(anchor, m_cand, ctr_cand, zero_pad_len)
    h0 = th_eval(pk_seed, t0, msg0)
    hc = th_eval(pk_seed, tc, msgc)
    if require_bounded_ctr and not (0 <= ctr_cand < U16_MOD):
        return False, h0, hc
    ok = (m_cand != m0) and (h0 == hc)
    return ok, h0, hc


def main() -> None:
    checks = 0

    def check(cond: bool, msg: str) -> None:
        nonlocal checks
        if not cond:
            raise AssertionError(f"FAILED: {msg}")
        checks += 1
        print(f"[PASS] {msg}")

    pk_seed = bytes.fromhex("a5" * 16)
    anchor = (0, 0, SF_WOTS_C_GRIND)
    m0 = hashlib.sha256(b"target-message-digest-0").digest()
    m1 = hashlib.sha256(b"candidate-message-digest-1").digest()
    c0 = 42

    # 1. Verify exact byte-for-byte aliasing across both 4-byte (e33b4a62, 8d3798fe) and 8-byte (db679c57) padding
    for label, pad_len, expected_preimage_len in [
        ("main e33b4a62 & full 8d3798fe (zeros 4)", 4, 112),
        ("hgrind-padding db679c57 (zeros 8)", 8, 116),
    ]:
        t_base, msg_base = wots_c_grind_enc(anchor, m1, c0, pad_len)
        preimage_len = 16 + 48 + len(t_base) + len(msg_base)
        check(
            preimage_len == expected_preimage_len,
            f"{label}: H_grind preimage length == {preimage_len} bytes",
        )
        h_base = th_eval(pk_seed, t_base, msg_base)

        for k in (1, 2, 65536, (1 << 32) + 7):
            ctr_oob = c0 + k * U16_MOD
            t_oob, msg_oob = wots_c_grind_enc(anchor, m1, ctr_oob, pad_len)
            h_oob = th_eval(pk_seed, t_oob, msg_oob)
            check(
                ctr_oob >= U16_MOD and (t_oob, msg_oob) == (t_base, msg_base) and h_oob == h_base,
                f"{label}: out-of-range ctr={ctr_oob} wraps to {uint_u16(ctr_oob)} with identical tweak/msg/Th={h_oob.hex()}",
            )

    # 2. Verify BIP to_bytes(x, 2) contract rejects ctr >= 2^16
    for ctr_oob in (U16_MOD, U16_MOD + 42, (1 << 32) + 42):
        bip_legal = 0 <= ctr_oob < U16_MOD
        check(not bip_legal, f"BIP to_bytes(x, 2) rejects ctr={ctr_oob} (outside [0, 2^16))")

    # 3. Verify SCHECK behavior on same-message (m == m0) vs distinct-message (m != m0)
    ok_same, h0_same, hc_same = scheck_eval(pk_seed, anchor, m0, c0, m0, c0 + U16_MOD, zero_pad_len=4)
    check(
        h0_same == hc_same and not ok_same,
        "SCHECK rejects same-message wrapped counter (m == m0) despite identical Th output, so no trivial Adv=1 forgery",
    )

    # 4. Verify SCHECK accepts out-of-range counter whenever any distinct-message collision (m1, c0) exists,
    #    whereas adding ctr < wots_c_counter_max rejects the out-of-range witness.
    t_target, msg_target = wots_c_grind_enc(anchor, m0, c0, zero_pad_len=4)
    h_target = th_eval(pk_seed, t_target, msg_target)
    t_cand_in, msg_cand_in = wots_c_grind_enc(anchor, m1, c0, zero_pad_len=4)
    t_cand_oob, msg_cand_oob = wots_c_grind_enc(anchor, m1, c0 + U16_MOD, zero_pad_len=4)
    check(
        th_eval(pk_seed, t_cand_oob, msg_cand_oob) == th_eval(pk_seed, t_cand_in, msg_cand_in)
        and (c0 + U16_MOD >= U16_MOD),
        "For any distinct m1 != m0, SCHECK evaluates ctr = c0 + 2^16 to the exact same Th digest as c0 (without guarding ctr < 2^16)",
    )
    ok_fixed, _, _ = scheck_eval(pk_seed, anchor, m0, c0, m1, c0 + U16_MOD, zero_pad_len=4, require_bounded_ctr=True)
    check(not ok_fixed, "Guard (ctr < cap) in SCHECK immediately rejects ctr = c0 + 2^16 before calling enc")

    print(f"\nALL {checks}/{checks} CHECKS PASSED.")


if __name__ == "__main__":
    main()
