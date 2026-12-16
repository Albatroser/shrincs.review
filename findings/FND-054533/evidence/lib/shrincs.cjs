'use strict';
// Independent SHRINCS implementation for verification work (session "Analyse").
// Written from the text of SHRINCS.md at SHRINCS/shrincs-bip 4a01ad55578d83931ffa4b29f6a8931691725a12
// (PIN-R1-bip). No upstream code is copied or executed; every function names the spec section it follows.
// Node.js 24, standard library only. 64-bit quantities that can exceed 2^53 are handled as BigInt.

const crypto = require('crypto');

// ---------------------------------------------------------------- parameters (SHRINCS.md "Parameters")
const P = {
  WOTS_C_CHAIN_BITS: 4,
  WOTS_C_CHAIN_COUNT: 32,
  FXMSS_HEIGHT: 255,
  // R1 (4a01ad5) and the R4 BIP pin (bips 7bfbd44, bip-XXXX.md L352, L406) both use 64. BIP-363 as merged
  // (SHRINCS/bips 8a7141a3, bip-0363.md L361, L431-432) cuts both to 32, which changes every stateful signature of
  // leaf depth 33 and deeper. Default stays R1; setIndexBits(32) switches to the merged layout (B227, 19:40Z).
  BXMSS_MAX_DEPTH: 64,
  FXMSS_INDEX_BITS: 64,
  WOTS_TW_CHAIN_BITS: 4,
  SPHX_LAYER_COUNT: 5,
  SPHX_XMSS_HEIGHT: 9,
  SPHX_FORS_HEIGHT: 13,
  SPHX_FORS_COUNT: 10,
};

const ceildiv = (a, b) => {
  if (typeof a === 'bigint' || typeof b === 'bigint') { a = BigInt(a); b = BigInt(b); return (a + b - 1n) / b; }
  if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || a < 0 || b <= 0) throw new Error('ceildiv domain');
  return Math.floor((a + b - 1) / b);
};
const bitLength = (x) => { x = BigInt(x); let n = 0; while (x > 0n) { x >>= 1n; n++; } return n; };

// ---------------------------------------------------------------- derived constants ("Derived Constants"), from formulas
function deriveConstants(p) {
  const c = {};
  c.WOTS_C_CHAINS_SIZE = p.WOTS_C_CHAIN_COUNT * 16;
  // ceildiv((COUNT-1)*(2^BITS-1) + 2^BITS - 2^(BITS*COUNT-128), 2), exact integers (BigInt for the power)
  c.WOTS_C_CONSTANT_SUM = Number(ceildiv(
    BigInt(p.WOTS_C_CHAIN_COUNT - 1) * (2n ** BigInt(p.WOTS_C_CHAIN_BITS) - 1n)
    + 2n ** BigInt(p.WOTS_C_CHAIN_BITS) - 2n ** BigInt(p.WOTS_C_CHAIN_BITS * p.WOTS_C_CHAIN_COUNT - 128), 2n));
  c.FXMSS_SIGNATURE_SIZE_MIN = 2 + c.WOTS_C_CHAINS_SIZE + 16;
  c.FXMSS_SIGNATURE_SIZE_MAX = 2 + c.WOTS_C_CHAINS_SIZE + 16 * p.FXMSS_HEIGHT;
  c.SHRINCS_SF_SIGNATURE_SIZE_MIN = 1 + 16 + 1 + c.FXMSS_SIGNATURE_SIZE_MIN;
  c.SHRINCS_SF_SIGNATURE_SIZE_MAX = 1 + 16 + 8 + c.FXMSS_SIGNATURE_SIZE_MAX;
  c.WOTS_TW_CHAIN_COUNT1 = ceildiv(128, p.WOTS_TW_CHAIN_BITS);
  c.WOTS_TW_CHECKSUM_MAX = c.WOTS_TW_CHAIN_COUNT1 * (2 ** p.WOTS_TW_CHAIN_BITS - 1);
  c.WOTS_TW_CHAIN_COUNT2 = ceildiv(bitLength(c.WOTS_TW_CHECKSUM_MAX), p.WOTS_TW_CHAIN_BITS);
  c.WOTS_TW_CHAIN_COUNT = c.WOTS_TW_CHAIN_COUNT1 + c.WOTS_TW_CHAIN_COUNT2;
  c.WOTS_TW_CHAINS_SIZE = c.WOTS_TW_CHAIN_COUNT * 16;
  c.SPHX_XMSS_SIGNATURE_SIZE = c.WOTS_TW_CHAINS_SIZE + 16 * p.SPHX_XMSS_HEIGHT;
  c.HYPERTREE_SIGNATURE_SIZE = p.SPHX_LAYER_COUNT * c.SPHX_XMSS_SIGNATURE_SIZE;
  c.FORS_DIGEST_SIZE = ceildiv(p.SPHX_FORS_COUNT * p.SPHX_FORS_HEIGHT, 8);
  c.FORS_SIGNATURE_SIZE = 16 * p.SPHX_FORS_COUNT * (p.SPHX_FORS_HEIGHT + 1);
  c.SPHX_SIGNATURE_SIZE = 16 + c.FORS_SIGNATURE_SIZE + c.HYPERTREE_SIGNATURE_SIZE;
  c.SHRINCS_SL_SIGNATURE_SIZE = 1 + c.SPHX_SIGNATURE_SIZE;
  c.SPHX_TREE_INDEX_BITS = p.SPHX_XMSS_HEIGHT * (p.SPHX_LAYER_COUNT - 1);
  c.SPHX_DIGEST_TREE_INDEX_SIZE = ceildiv(c.SPHX_TREE_INDEX_BITS, 8);
  c.SPHX_DIGEST_LEAF_INDEX_SIZE = ceildiv(p.SPHX_XMSS_HEIGHT, 8);
  c.SPHX_H = p.SPHX_LAYER_COUNT * p.SPHX_XMSS_HEIGHT;
  c.SPHX_DIGEST_PREFIX_SIZE = c.FORS_DIGEST_SIZE + c.SPHX_DIGEST_TREE_INDEX_SIZE + c.SPHX_DIGEST_LEAF_INDEX_SIZE;
  return c;
}
const C = deriveConstants(P);

// Values printed in the spec tables (CONST markers / table cells), for the unit check.
const SPEC_TABLE = {
  WOTS_C_CHAINS_SIZE: 512, WOTS_C_CONSTANT_SUM: 240, FXMSS_SIGNATURE_SIZE_MIN: 530, FXMSS_SIGNATURE_SIZE_MAX: 4594,
  SHRINCS_SF_SIGNATURE_SIZE_MIN: 548, SHRINCS_SF_SIGNATURE_SIZE_MAX: 4619, WOTS_TW_CHAIN_COUNT1: 32,
  WOTS_TW_CHECKSUM_MAX: 480, WOTS_TW_CHAIN_COUNT2: 3, WOTS_TW_CHAIN_COUNT: 35, WOTS_TW_CHAINS_SIZE: 560,
  SPHX_XMSS_SIGNATURE_SIZE: 704, HYPERTREE_SIGNATURE_SIZE: 3520, FORS_DIGEST_SIZE: 17, FORS_SIGNATURE_SIZE: 2240,
  SPHX_SIGNATURE_SIZE: 5776, SHRINCS_SL_SIGNATURE_SIZE: 5777, SPHX_TREE_INDEX_BITS: 36, SPHX_DIGEST_TREE_INDEX_SIZE: 5,
  SPHX_DIGEST_LEAF_INDEX_SIZE: 2, SPHX_H: 45, SPHX_DIGEST_PREFIX_SIZE: 24,
};

const FXMSS_SHAPE_UNBALANCED = 0;
const FXMSS_SHAPE_BALANCED = 1;

// ADRS types ("ADRS Types")
const T = {
  SL_WOTS_TW_HASH: 0, SL_WOTS_TW_PK: 1, SL_XMSS_TREE: 2, SL_FORS_TREE: 3, SL_FORS_ROOTS: 4, SL_WOTS_TW_PRF: 5,
  SL_FORS_PRF: 6, SF_WOTS_C_HASH: 16, SF_WOTS_C_PK: 17, SF_FXMSS_TREE: 18, SF_WOTS_C_PRF: 21, SF_WOTS_C_GRIND: 22,
};

// ---------------------------------------------------------------- byte helpers ("Utilities")
function toBytes(x, n) {
  // n-byte big-endian encoding of 0 <= x < 2^(8n); a value that does not fit is an error, never truncated.
  let v = BigInt(x);
  if (v < 0n || v >= (1n << BigInt(8 * n))) throw new RangeError(`to_bytes: ${x} does not fit in ${n} bytes`);
  const out = Buffer.alloc(n);
  for (let i = n - 1; i >= 0; i--) { out[i] = Number(v & 0xffn); v >>= 8n; }
  return out;
}
function fromBytes(s) { let v = 0n; for (const b of s) v = (v << 8n) | BigInt(b); return v; }
const zeros = (n) => Buffer.alloc(n);
const replicate = (b, n) => Buffer.alloc(n, b);
const cat = (...xs) => Buffer.concat(xs);
function xor(a, b) { if (a.length !== b.length) throw new Error('xor length'); const o = Buffer.alloc(a.length); for (let i = 0; i < a.length; i++) o[i] = a[i] ^ b[i]; return o; }

// base_2b exactly as in "base_2b(...)", including the zero-extension of a short input.
function base_2b(x, b, outLen) {
  if (!(b > 0) || !(outLen > 0)) throw new Error('base_2b domain');
  const out = new Array(outLen).fill(0);
  let j = 0, bits = 0, total = 0n;
  for (let o = 0; o < outLen; o++) {
    const refill = ceildiv(b > bits ? b - bits : 0, 8);
    for (let r = 0; r < refill; r++) { total = (total << 8n) + BigInt(j < x.length ? x[j] : 0); j++; bits += 8; }
    bits -= b;
    const val = total >> BigInt(bits);
    out[o] = val <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(val) : val; // b > 53 (never used by SHRINCS) stays exact
    total %= (1n << BigInt(bits));
  }
  return out;
}

// ---------------------------------------------------------------- SHA-256 with compression accounting
// cachedCompressions: compressions when a prepared padSeed(pk_seed) state is reused (only calls whose first block is
// exactly that). hmacPadBlocks: the HMAC key-pad blocks, which a different precomputation would save.
const stats = { calls: 0, compressions: 0, cachedCompressions: 0, hmacPadBlocks: 0, byFn: {} };
function resetStats() { stats.calls = 0; stats.compressions = 0; stats.cachedCompressions = 0; stats.hmacPadBlocks = 0; stats.byFn = {}; }
const blocksFor = (len) => Math.floor(len / 64) + ((len % 64) < 56 ? 1 : 2); // FIPS 180-4 padding
function account(fn, len, cachedBlocks) {
  const b = blocksFor(len);
  stats.calls++; stats.compressions += b; stats.cachedCompressions += b - cachedBlocks;
  const e = stats.byFn[fn] || (stats.byFn[fn] = { calls: 0, compressions: 0, cached: 0 });
  e.calls++; e.compressions += b; e.cached += b - cachedBlocks;
  if (stats.onHash) stats.onHash(fn, len); // optional observer (B137), no effect on results
}
function sha256raw(buf) { return crypto.hash('sha256', buf, 'buffer'); }
function sha256(buf, fn = 'sha256', cachedBlocks = 0) { account(fn, buf.length, cachedBlocks); return sha256raw(buf); }

// hmac_sha256 as written in "hmac_sha256(...)": key of at most 64 bytes, zero-padded.
function hmac_sha256(key, message, fn = 'hmac') {
  if (key.length > 64) throw new Error('hmac key too long');
  const padded = cat(key, zeros(64 - key.length));
  // The first block of each half is the HMAC key pad, keyed by sk_prf — not padSeed(pk_seed). A "prepared public seed
  // state" therefore saves nothing here, so cachedBlocks is 0; the key pad is counted separately as hmacPadBlocks.
  // (Corrected 19:20Z while checking DIG-core-protocol-0036, which my accounting undercut by exactly these 2 blocks.)
  stats.hmacPadBlocks += 2;
  const inner = sha256(cat(xor(padded, replicate(0x36, 64)), message), fn + '.inner', 0);
  return sha256(cat(xor(padded, replicate(0x5c, 64)), inner), fn + '.outer', 0);
}

// ---------------------------------------------------------------- ADRS ("ADRS", "ADRS Payloads")
function pack(height, index, type, w1 = 0, w2 = 0, w3 = 0) {
  const a = Buffer.alloc(22);
  if (!(height >= 0 && height < 256)) throw new RangeError('ADRS height');
  a[0] = height;
  a.writeBigUInt64BE(BigInt(index), 1); // throws if index is not in [0, 2^64)
  a[9] = type;
  a.writeUInt32BE(w1, 10); a.writeUInt32BE(w2, 14); a.writeUInt32BE(w3, 18); // throw if not UInt32
  return a;
}
const A = {
  WotsTwHash: (layer, tree, kp, chain, hash) => pack(layer, tree, T.SL_WOTS_TW_HASH, kp, chain, hash),
  WotsTwPrf: (layer, tree, kp, chain) => pack(layer, tree, T.SL_WOTS_TW_PRF, kp, chain, 0),
  WotsTwPk: (layer, tree, kp) => pack(layer, tree, T.SL_WOTS_TW_PK, kp, 0, 0),
  XmssTree: (layer, tree, th, ti) => pack(layer, tree, T.SL_XMSS_TREE, 0, th, ti),
  ForsTree: (layer, tree, kp, th, ti) => pack(layer, tree, T.SL_FORS_TREE, kp, th, ti),
  ForsRoots: (layer, tree, kp) => pack(layer, tree, T.SL_FORS_ROOTS, kp, 0, 0),
  ForsPrf: (layer, tree, kp, ti) => pack(layer, tree, T.SL_FORS_PRF, kp, 0, ti),
  WotsCHash: (h, i, chain, hash) => pack(h, i, T.SF_WOTS_C_HASH, 0, chain, hash),
  WotsCPrf: (h, i, shape, depth, chain) => {
    // R1 has no range check here: a depth of 256 carries into the shape byte, (0 << 24) + (256 << 16) == (1 << 24), so
    // UXMSS depth 256 lands on the PRF address of BXMSS depth 0 (TVS-000013/443-depth256-h0-i1; scripts/depth256-carry.js
    // confirms the carry and rules out a wrap to 0). Keep the check by default; LENIENT mirrors R1 (09:35Z).
    if (!LENIENT && !(shape >= 0 && shape < 256 && depth >= 0 && depth < 256)) throw new RangeError('WotsCPrf shape/depth');
    return pack(h, i, T.SF_WOTS_C_PRF, (shape * 2 ** 24) + (depth << 16), chain, 0);
  },
  WotsCPk: (h, i) => pack(h, i, T.SF_WOTS_C_PK),
  WotsCGrind: (h, i) => pack(h, i, T.SF_WOTS_C_GRIND),
  FxmssTree: (h, i) => pack(h, i, T.SF_FXMSS_TREE),
};

// ---------------------------------------------------------------- tweakable hashes and PRFs
// LENIENT (residual analysis only, default off): mirror the R1 reference, which does not check the byte lengths of
// pk_seed or of the message digest inside the internal functions. Used only to recompute vectors that feed such inputs.
let LENIENT = false;
function setLenient(b) { LENIENT = !!b; }
function padSeed(pk_seed) { if (!LENIENT && pk_seed.length !== 16) throw new Error('pk_seed length'); return cat(pk_seed, zeros(48)); }
function tweak(fn, pk_seed, adrs, m, expectLen) {
  if (adrs.length !== 22) throw new Error('ADRS length');
  if (!LENIENT && m.length !== expectLen) throw new Error(`${fn}: input length ${m.length} != ${expectLen}`);
  return sha256(cat(padSeed(pk_seed), adrs, m), fn, 1).subarray(0, 16);
}
const T_sl = (pk_seed, adrs, M) => tweak('T_sl', pk_seed, adrs, M, C.WOTS_TW_CHAINS_SIZE);
const T_sf = (pk_seed, adrs, M) => tweak('T_sf', pk_seed, adrs, M, C.WOTS_C_CHAINS_SIZE);
const T_k = (pk_seed, adrs, M) => tweak('T_k', pk_seed, adrs, M, P.SPHX_FORS_COUNT * 16);
const F = (pk_seed, adrs, M) => tweak('F', pk_seed, adrs, M, 16);
const H = (pk_seed, adrs, M) => tweak('H', pk_seed, adrs, M, 32);
// Residual analysis only: older spec windows (a5891ec5, 4cd63a6, 0329bb2, 86cfca6) pad H_grind with zeros(4). Default 8 = R1.
let GRIND_PAD_VARIANT = 8;
function setGrindPad(n) { GRIND_PAD_VARIANT = n; }
// Residual analysis only: switch the FXMSS leaf-index width between R1/R4-pin (64) and BIP-363 as merged (32).
// Changes the index bytes of every stateful signature of leaf depth 33 and deeper, and the balanced-depth cap.
function setIndexBits(n) { if (n !== 32 && n !== 64) throw new Error('index bits must be 32 or 64'); P.FXMSS_INDEX_BITS = n; P.BXMSS_MAX_DEPTH = n; }
function H_grind(pk_seed, adrs, digest, counter) {
  if (!LENIENT && digest.length !== 32) throw new Error('H_grind digest length');
  return sha256(cat(padSeed(pk_seed), adrs.subarray(0, 10), digest, zeros(GRIND_PAD_VARIANT), toBytes(counter, 2)), 'H_grind', 1).subarray(0, 16);
}
function PRF(pk_seed, sk_seed, adrs) {
  if (!LENIENT && sk_seed.length !== 16) throw new Error('sk_seed length');
  return sha256(cat(padSeed(pk_seed), adrs, sk_seed), 'PRF', 1).subarray(0, 16);
}
function PRF_msg_sl(sk_prf, opt_rand, M) {
  if (!LENIENT && (sk_prf.length !== 16 || opt_rand.length !== 16)) throw new Error('PRF_msg_sl lengths');
  return hmac_sha256(sk_prf, cat(opt_rand, M), 'PRF_msg_sl').subarray(0, 16);
}
function PRF_msg_sf(sk_prf, pk_seed, leaf_height, leaf_index, M) {
  const leaf = cat(toBytes(leaf_height, 1), toBytes(leaf_index, 8));
  return hmac_sha256(cat(sk_prf, replicate(0xff, 48)), cat(pk_seed, leaf, M), 'PRF_msg_sf').subarray(0, 16);
}
function H_msg_sl(R, pk_seed, sl_root, M) {
  const inner = sha256(cat(R, pk_seed, sl_root, M), 'H_msg_sl.inner');
  return sha256(cat(R, pk_seed, inner, zeros(4)), 'H_msg_sl.outer');
}
function H_msg_sf(R, pk_seed, sf_root, leaf_height, leaf_index, M) {
  const leaf = cat(toBytes(leaf_height, 1), toBytes(leaf_index, 8));
  const inner = sha256(cat(R, pk_seed, sf_root, leaf, M), 'H_msg_sf.inner');
  return sha256(cat(R, pk_seed, inner, leaf), 'H_msg_sf.outer');
}

// ---------------------------------------------------------------- WOTS-TW
function wots_tw_chain_iter(node, start, stop, pk_seed, layer, tree, kp, chain) {
  if (!(start <= stop && stop < 2 ** P.WOTS_TW_CHAIN_BITS)) throw new Error('wots_tw_chain_iter bounds');
  for (let j = start; j < stop; j++) node = F(pk_seed, A.WotsTwHash(layer, tree, kp, chain, j), node);
  return node;
}
function wots_tw_message_to_indexes(message) {
  // R1 has no length check here either: base_2b zero-fills a short input and reads only the first 128 bits of a long
  // one (TVS-000009/439-msg15 and -msg17). Keep my check on by default, but let LENIENT mirror R1 (05:35Z).
  if (!LENIENT && message.length !== 16) throw new Error('WOTS-TW message length');
  const msg = base_2b(message, P.WOTS_TW_CHAIN_BITS, C.WOTS_TW_CHAIN_COUNT1);
  const checksum = C.WOTS_TW_CHECKSUM_MAX - msg.reduce((a, b) => a + b, 0);
  const cs = new Array(C.WOTS_TW_CHAIN_COUNT2).fill(0);
  for (let i = 0; i < C.WOTS_TW_CHAIN_COUNT2; i++) {
    cs[C.WOTS_TW_CHAIN_COUNT2 - 1 - i] = Math.floor(checksum / 2 ** (P.WOTS_TW_CHAIN_BITS * i)) % 2 ** P.WOTS_TW_CHAIN_BITS;
  }
  return msg.concat(cs);
}
function wots_tw_message_to_indexes_alt(message) {
  const shift = (8 - (P.WOTS_TW_CHAIN_BITS * C.WOTS_TW_CHAIN_COUNT2) % 8) % 8;
  const byteLen = ceildiv(C.WOTS_TW_CHAIN_COUNT2 * P.WOTS_TW_CHAIN_BITS, 8);
  const msg = base_2b(message, P.WOTS_TW_CHAIN_BITS, C.WOTS_TW_CHAIN_COUNT1);
  const checksum = (C.WOTS_TW_CHECKSUM_MAX - msg.reduce((a, b) => a + b, 0)) * 2 ** shift;
  return msg.concat(base_2b(toBytes(checksum, byteLen), P.WOTS_TW_CHAIN_BITS, C.WOTS_TW_CHAIN_COUNT2));
}
function wots_tw_pubkey_gen(sk_seed, pk_seed, layer, tree, kp) {
  const pk = [];
  for (let i = 0; i < C.WOTS_TW_CHAIN_COUNT; i++) {
    const sk = PRF(pk_seed, sk_seed, A.WotsTwPrf(layer, tree, kp, i));
    pk.push(wots_tw_chain_iter(sk, 0, 2 ** P.WOTS_TW_CHAIN_BITS - 1, pk_seed, layer, tree, kp, i));
  }
  return T_sl(pk_seed, A.WotsTwPk(layer, tree, kp), cat(...pk));
}
function wots_tw_sign(message, sk_seed, pk_seed, layer, tree, kp) {
  const idx = wots_tw_message_to_indexes(message);
  const sig = [];
  for (let i = 0; i < C.WOTS_TW_CHAIN_COUNT; i++) {
    const sk = PRF(pk_seed, sk_seed, A.WotsTwPrf(layer, tree, kp, i));
    sig.push(wots_tw_chain_iter(sk, 0, idx[i], pk_seed, layer, tree, kp, i));
  }
  return cat(...sig);
}
function wots_tw_pubkey_from_sig(signature, message, pk_seed, layer, tree, kp) {
  if (signature.length !== C.WOTS_TW_CHAINS_SIZE) throw new Error('WOTS-TW signature length');
  const idx = wots_tw_message_to_indexes(message);
  const pk = [];
  for (let i = 0; i < C.WOTS_TW_CHAIN_COUNT; i++) {
    pk.push(wots_tw_chain_iter(signature.subarray(i * 16, (i + 1) * 16), idx[i], 2 ** P.WOTS_TW_CHAIN_BITS - 1, pk_seed, layer, tree, kp, i));
  }
  return T_sl(pk_seed, A.WotsTwPk(layer, tree, kp), cat(...pk));
}

// ---------------------------------------------------------------- WOTS+C
function wots_c_chain_iter(node, start, stop, pk_seed, h, i, chain) {
  if (!(start <= stop && stop < 2 ** P.WOTS_C_CHAIN_BITS)) throw new Error('wots_c_chain_iter bounds');
  for (let j = start; j < stop; j++) node = F(pk_seed, A.WotsCHash(h, i, chain, j), node);
  return node;
}
function wots_c_map_digest(pk_seed, digest, h, i, counter) {
  const hashed = H_grind(pk_seed, A.WotsCGrind(h, i), digest, counter);
  const idx = base_2b(hashed, P.WOTS_C_CHAIN_BITS, P.WOTS_C_CHAIN_COUNT);
  return idx.reduce((a, b) => a + b, 0) === targetSum() ? idx : null;
}
// Vector sets force an unreachable target sum to exercise the exhaustion branch (TVS-000005/437-exhaust-forced,
// TVS-000029/neg-exhaust-forced-sum-481). 32 chains of at most 15 cap the sum at 480, so any target above that can
// never be met. Allow the target to be overridden for such a row; the default stays the real constant (05:20Z).
let TARGET_SUM = null;
function setTargetSum(n) { TARGET_SUM = n === null || n === undefined ? null : Number(n); }
function targetSum() { return TARGET_SUM === null ? C.WOTS_C_CONSTANT_SUM : TARGET_SUM; }
function wots_c_grind_to_constant_sum(pk_seed, digest, h, i) {
  for (let ctr = 0; ctr < 2 ** 16; ctr++) {
    const idx = wots_c_map_digest(pk_seed, digest, h, i, ctr);
    if (idx !== null) return { counter: ctr, indexes: idx };
  }
  return { err: 'WotsCGrindExhausted' };
}
function wots_c_pubkey_gen(sk_seed, pk_seed, h, i, shape, depth) {
  const pk = [];
  for (let c = 0; c < P.WOTS_C_CHAIN_COUNT; c++) {
    const sk = PRF(pk_seed, sk_seed, A.WotsCPrf(h, i, shape, depth, c));
    pk.push(wots_c_chain_iter(sk, 0, 2 ** P.WOTS_C_CHAIN_BITS - 1, pk_seed, h, i, c));
  }
  return T_sf(pk_seed, A.WotsCPk(h, i), cat(...pk));
}
function wots_c_sign(digest, sk_seed, pk_seed, h, i, shape, depth) {
  const g = wots_c_grind_to_constant_sum(pk_seed, digest, h, i);
  if (g.err) return g;
  const sig = [];
  for (let c = 0; c < P.WOTS_C_CHAIN_COUNT; c++) {
    const sk = PRF(pk_seed, sk_seed, A.WotsCPrf(h, i, shape, depth, c));
    sig.push(wots_c_chain_iter(sk, 0, g.indexes[c], pk_seed, h, i, c));
  }
  return cat(toBytes(g.counter, 2), ...sig);
}
function wots_c_pubkey_from_sig(signature, digest, pk_seed, h, i) {
  if (signature.length !== 2 + C.WOTS_C_CHAINS_SIZE) throw new Error('WOTS+C signature length');
  const counter = Number(fromBytes(signature.subarray(0, 2)));
  const idx = wots_c_map_digest(pk_seed, digest, h, i, counter);
  if (idx === null) return null;
  const pk = [];
  for (let c = 0; c < P.WOTS_C_CHAIN_COUNT; c++) {
    pk.push(wots_c_chain_iter(signature.subarray(2 + c * 16, 2 + (c + 1) * 16), idx[c], 2 ** P.WOTS_C_CHAIN_BITS - 1, pk_seed, h, i, c));
  }
  return T_sf(pk_seed, A.WotsCPk(h, i), cat(...pk));
}

// ---------------------------------------------------------------- XMSS (stateless) and hypertree
function xmss_node(sk_seed, idx, height, pk_seed, layer, tree) {
  if (!(height <= P.SPHX_XMSS_HEIGHT && idx < 2 ** (P.SPHX_XMSS_HEIGHT - height))) throw new Error('xmss_node bounds');
  if (height === 0) return wots_tw_pubkey_gen(sk_seed, pk_seed, layer, tree, idx);
  const l = xmss_node(sk_seed, idx * 2, height - 1, pk_seed, layer, tree);
  const r = xmss_node(sk_seed, idx * 2 + 1, height - 1, pk_seed, layer, tree);
  return H(pk_seed, A.XmssTree(layer, tree, height, idx), cat(l, r));
}
function xmss_sign(message, sk_seed, kp, pk_seed, layer, tree) {
  if (!(kp < 2 ** P.SPHX_XMSS_HEIGHT)) throw new Error('xmss_sign kp');
  const sig = wots_tw_sign(message, sk_seed, pk_seed, layer, tree, kp);
  const auth = [];
  for (let j = 0; j < P.SPHX_XMSS_HEIGHT; j++) auth.push(xmss_node(sk_seed, (kp >> j) ^ 1, j, pk_seed, layer, tree));
  return cat(sig, ...auth);
}
function xmss_pubkey_from_sig(kp, signature, message, pk_seed, layer, tree) {
  if (!(kp < 2 ** P.SPHX_XMSS_HEIGHT)) throw new Error('xmss kp');
  const wsig = signature.subarray(0, C.WOTS_TW_CHAINS_SIZE);
  const auth = signature.subarray(C.WOTS_TW_CHAINS_SIZE, C.SPHX_XMSS_SIGNATURE_SIZE);
  let node = wots_tw_pubkey_from_sig(wsig, message, pk_seed, layer, tree, kp);
  for (let k = 0; k < P.SPHX_XMSS_HEIGHT; k++) {
    const parent = A.XmssTree(layer, tree, k + 1, kp >> (k + 1));
    const sib = auth.subarray(k * 16, (k + 1) * 16);
    node = ((kp >> k) % 2 === 1) ? H(pk_seed, parent, cat(sib, node)) : H(pk_seed, parent, cat(node, sib));
  }
  return node;
}
// tree_index < 2^36 is kept as a Number (safe below 2^53); shifts use division.
function hypertree_sign(message, sk_seed, pk_seed, tree, leaf) {
  if (!(tree < 2 ** C.SPHX_TREE_INDEX_BITS && leaf < 2 ** P.SPHX_XMSS_HEIGHT)) throw new Error('hypertree bounds');
  const sigs = [];
  for (let j = 0; j < P.SPHX_LAYER_COUNT; j++) {
    const ls = xmss_sign(message, sk_seed, leaf, pk_seed, j, tree);
    message = xmss_pubkey_from_sig(leaf, ls, message, pk_seed, j, tree);
    leaf = tree % 2 ** P.SPHX_XMSS_HEIGHT;
    tree = Math.floor(tree / 2 ** P.SPHX_XMSS_HEIGHT);
    sigs.push(ls);
  }
  return cat(...sigs);
}
function hypertree_root_from_sig(message, signature, pk_seed, tree, leaf) {
  for (let j = 0; j < P.SPHX_LAYER_COUNT; j++) {
    const ls = signature.subarray(j * C.SPHX_XMSS_SIGNATURE_SIZE, (j + 1) * C.SPHX_XMSS_SIGNATURE_SIZE);
    message = xmss_pubkey_from_sig(leaf, ls, message, pk_seed, j, tree);
    leaf = tree % 2 ** P.SPHX_XMSS_HEIGHT;
    tree = Math.floor(tree / 2 ** P.SPHX_XMSS_HEIGHT);
  }
  return message;
}
function hypertree_verify(message, signature, pk_seed, tree, leaf, sl_root) {
  // R1 impl/shrincs.py L1192-L1193 assert both index ranges here (B216, 15:12Z); callers reduce them first (L1587-L1588).
  if (!(tree >= 0 && tree < 2 ** C.SPHX_TREE_INDEX_BITS)) throw new Error('hypertree_verify: tree_index out of range');
  if (!(leaf >= 0 && leaf < 2 ** P.SPHX_XMSS_HEIGHT)) throw new Error('hypertree_verify: leaf_index out of range');
  return hypertree_root_from_sig(message, signature, pk_seed, tree, leaf).equals(sl_root);
}

// ---------------------------------------------------------------- FXMSS (indices as BigInt)
function fxmss_node(sk_seed, idx, height, pk_seed, shape, depth) {
  idx = BigInt(idx);
  if (!(shape === FXMSS_SHAPE_UNBALANCED || shape === FXMSS_SHAPE_BALANCED)) throw new Error('fxmss_node shape');
  if (!(P.FXMSS_HEIGHT - height <= depth)) throw new Error('fxmss_node depth');
  if (!(idx < (1n << BigInt(P.FXMSS_HEIGHT - height)))) throw new Error('fxmss_node index');
  if (!(shape !== FXMSS_SHAPE_BALANCED || depth <= P.FXMSS_INDEX_BITS)) throw new Error('fxmss_node balanced depth');
  if (!(shape === FXMSS_SHAPE_BALANCED || idx === 0n || idx === 1n)) throw new Error('fxmss_node spine');
  const nodeDepth = P.FXMSS_HEIGHT - height;
  if (nodeDepth === depth || (shape === FXMSS_SHAPE_UNBALANCED && idx === 1n)) {
    return wots_c_pubkey_gen(sk_seed, pk_seed, height, idx, shape, depth);
  }
  const l = fxmss_node(sk_seed, idx << 1n, height - 1, pk_seed, shape, depth);
  const r = fxmss_node(sk_seed, (idx << 1n) + 1n, height - 1, pk_seed, shape, depth);
  return H(pk_seed, A.FxmssTree(height, idx), cat(l, r));
}
function fxmss_sign(digest, sk_seed, leafIdx, leafH, pk_seed, shape, depth) {
  leafIdx = BigInt(leafIdx);
  if (!(shape === FXMSS_SHAPE_UNBALANCED || shape === FXMSS_SHAPE_BALANCED)) throw new Error('fxmss_sign shape');
  if (!(P.FXMSS_HEIGHT - depth <= leafH && leafH < P.FXMSS_HEIGHT)) throw new Error('fxmss_sign height');
  if (!(leafIdx < (1n << BigInt(P.FXMSS_HEIGHT - leafH)))) throw new Error('fxmss_sign index');
  if (!(shape !== FXMSS_SHAPE_BALANCED || depth <= P.FXMSS_INDEX_BITS)) throw new Error('fxmss_sign balanced depth');
  if (!(shape === FXMSS_SHAPE_BALANCED || leafIdx === 0n || leafIdx === 1n)) throw new Error('fxmss_sign spine');
  if (!(P.FXMSS_HEIGHT - leafH === depth || (shape === FXMSS_SHAPE_UNBALANCED && leafIdx === 1n))) throw new Error('fxmss_sign not a leaf');
  const leafDepth = P.FXMSS_HEIGHT - leafH;
  const sig = wots_c_sign(digest, sk_seed, pk_seed, leafH, leafIdx, shape, depth);
  if (sig.err) return sig;
  const auth = [];
  for (let level = 0; level < leafDepth; level++) {
    auth.push(fxmss_node(sk_seed, (leafIdx >> BigInt(level)) ^ 1n, leafH + level, pk_seed, shape, depth));
  }
  return cat(sig, ...auth);
}
function fxmss_pubkey_from_sig(leafIdx, leafH, signature, digest, pk_seed) {
  leafIdx = BigInt(leafIdx);
  if (signature.length !== 2 + C.WOTS_C_CHAINS_SIZE + 16 * (P.FXMSS_HEIGHT - leafH)) throw new Error('fxmss signature length');
  const wsig = signature.subarray(0, 2 + C.WOTS_C_CHAINS_SIZE);
  const auth = signature.subarray(2 + C.WOTS_C_CHAINS_SIZE);
  const leafDepth = P.FXMSS_HEIGHT - leafH;
  let node = wots_c_pubkey_from_sig(wsig, digest, pk_seed, leafH, leafIdx);
  if (node === null) return null;
  for (let level = 0; level < leafDepth; level++) {
    const anc = leafIdx >> BigInt(level);
    const parent = A.FxmssTree(leafH + level + 1, anc >> 1n);
    const sib = auth.subarray(level * 16, (level + 1) * 16);
    node = (anc % 2n === 0n) ? H(pk_seed, parent, cat(node, sib)) : H(pk_seed, parent, cat(sib, node));
  }
  return node;
}

// ---------------------------------------------------------------- FORS
const fors_sk_gen = (sk_seed, pk_seed, layer, tree, kp, idx) => PRF(pk_seed, sk_seed, A.ForsPrf(layer, tree, kp, idx));
function fors_node(sk_seed, idx, height, pk_seed, layer, tree, kp) {
  if (!(height <= P.SPHX_FORS_HEIGHT && idx < P.SPHX_FORS_COUNT * 2 ** (P.SPHX_FORS_HEIGHT - height))) throw new Error('fors_node bounds');
  if (height === 0) {
    const pre = fors_sk_gen(sk_seed, pk_seed, layer, tree, kp, idx);
    return F(pk_seed, A.ForsTree(layer, tree, kp, 0, idx), pre);
  }
  const l = fors_node(sk_seed, idx * 2, height - 1, pk_seed, layer, tree, kp);
  const r = fors_node(sk_seed, idx * 2 + 1, height - 1, pk_seed, layer, tree, kp);
  return H(pk_seed, A.ForsTree(layer, tree, kp, height, idx), cat(l, r));
}
function fors_sign(md, sk_seed, pk_seed, layer, tree, kp) {
  if (md.length !== C.FORS_DIGEST_SIZE) throw new Error('FORS digest length');
  const set = base_2b(md, P.SPHX_FORS_HEIGHT, P.SPHX_FORS_COUNT);
  const out = [];
  for (let i = 0; i < P.SPHX_FORS_COUNT; i++) {
    const ti = i * 2 ** P.SPHX_FORS_HEIGHT + set[i];
    out.push(fors_sk_gen(sk_seed, pk_seed, layer, tree, kp, ti));
    for (let j = 0; j < P.SPHX_FORS_HEIGHT; j++) out.push(fors_node(sk_seed, (ti >> j) ^ 1, j, pk_seed, layer, tree, kp));
  }
  return cat(...out);
}
function fors_pubkey_from_sig(sig, md, pk_seed, layer, tree, kp) {
  if (sig.length !== C.FORS_SIGNATURE_SIZE) throw new Error('FORS signature length');
  const set = base_2b(md, P.SPHX_FORS_HEIGHT, P.SPHX_FORS_COUNT);
  const roots = [];
  for (let i = 0; i < P.SPHX_FORS_COUNT; i++) {
    const off = i * 16 * (P.SPHX_FORS_HEIGHT + 1);
    const ti = i * 2 ** P.SPHX_FORS_HEIGHT + set[i];
    let node = F(pk_seed, A.ForsTree(layer, tree, kp, 0, ti), sig.subarray(off, off + 16));
    for (let j = 0; j < P.SPHX_FORS_HEIGHT; j++) {
      const parent = A.ForsTree(layer, tree, kp, j + 1, ti >> (j + 1));
      const so = off + 16 * (j + 1);
      const sib = sig.subarray(so, so + 16);
      node = ((ti >> j) % 2 === 1) ? H(pk_seed, parent, cat(sib, node)) : H(pk_seed, parent, cat(node, sib));
    }
    roots.push(node);
  }
  return T_k(pk_seed, A.ForsRoots(layer, tree, kp), cat(...roots));
}

// ---------------------------------------------------------------- SLH-DSA
// DIGEST_HOOK (analysis only, default null): receives every stateless digest split, for vector-coverage statistics.
let DIGEST_HOOK = null;
function setDigestHook(f) { DIGEST_HOOK = f; }
function slh_dsa_digest_message(R, pk_seed, sl_root, message) {
  const d = H_msg_sl(R, pk_seed, sl_root, message);
  const fors = d.subarray(0, C.FORS_DIGEST_SIZE);
  const tid = d.subarray(C.FORS_DIGEST_SIZE, C.FORS_DIGEST_SIZE + C.SPHX_DIGEST_TREE_INDEX_SIZE);
  const lid = d.subarray(C.FORS_DIGEST_SIZE + C.SPHX_DIGEST_TREE_INDEX_SIZE, C.SPHX_DIGEST_PREFIX_SIZE);
  const tree = Number(fromBytes(tid) % (1n << BigInt(C.SPHX_TREE_INDEX_BITS)));
  const leaf = Number(fromBytes(lid) % (1n << BigInt(P.SPHX_XMSS_HEIGHT)));
  if (DIGEST_HOOK) DIGEST_HOOK({ fors, tree, leaf, digest: d });
  return { fors, tree, leaf, digest: d };
}
const ctxPrefix = (ctx) => cat(toBytes(0, 1), toBytes(ctx.length, 1), ctx);
function slh_dsa_sign(message, ctx, sk_seed, sk_prf, pk_seed, sl_root, opt_rand) {
  if (ctx.length > 255) throw new Error('ctx too long');
  const cm = cat(ctxPrefix(ctx), message);
  if (opt_rand == null) opt_rand = pk_seed;
  const R = PRF_msg_sl(sk_prf, opt_rand, cm);
  const { fors, tree, leaf } = slh_dsa_digest_message(R, pk_seed, sl_root, cm);
  const fsig = fors_sign(fors, sk_seed, pk_seed, 0, tree, leaf);
  const fpk = fors_pubkey_from_sig(fsig, fors, pk_seed, 0, tree, leaf);
  const ht = hypertree_sign(fpk, sk_seed, pk_seed, tree, leaf);
  return cat(R, fsig, ht);
}
function slh_dsa_verify(message, signature, ctx, pk_seed, sl_root) {
  const cm = cat(ctxPrefix(ctx), message);
  if (signature.length !== C.SPHX_SIGNATURE_SIZE) return false;
  const R = signature.subarray(0, 16);
  const fsig = signature.subarray(16, 16 + C.FORS_SIGNATURE_SIZE);
  const ht = signature.subarray(16 + C.FORS_SIGNATURE_SIZE, C.SPHX_SIGNATURE_SIZE);
  const { fors, tree, leaf } = slh_dsa_digest_message(R, pk_seed, sl_root, cm);
  const fpk = fors_pubkey_from_sig(fsig, fors, pk_seed, 0, tree, leaf);
  return hypertree_verify(fpk, ht, pk_seed, tree, leaf, sl_root);
}

// ---------------------------------------------------------------- SHRINCS
function checkStructure(shape, depth) {
  if (shape !== FXMSS_SHAPE_UNBALANCED && shape !== FXMSS_SHAPE_BALANCED) return 'InvalidFxmssStructure';
  if (depth === 0) return 'InvalidFxmssStructure';
  if (shape === FXMSS_SHAPE_BALANCED && depth > P.BXMSS_MAX_DEPTH) return 'InvalidFxmssStructure';
  return null;
}
function shrincs_keygen(seed, sf_structure) {
  // R1 slices the seed without a length check, so a 47-byte seed yields a 15-byte pk_seed and a 47-byte public key
  // (TVS-000017/447-seed-47, TVS-000044 status out_of_type_inert_in_r1). subarray clamps exactly like Python slicing, so
  // LENIENT mirrors that. The structure stays strict: R1 unpacks it into two values and raises otherwise (10:10Z).
  if ((!LENIENT && seed.length !== 48) || sf_structure.length !== 2) throw new Error('keygen input lengths');
  const [shape, depth] = sf_structure;
  const e = checkStructure(shape, depth); if (e) return { err: e };
  const sk_seed = seed.subarray(0, 16), sk_prf = seed.subarray(16, 32), pk_seed = seed.subarray(32, 48);
  const sl_root = xmss_node(sk_seed, 0, P.SPHX_XMSS_HEIGHT, pk_seed, P.SPHX_LAYER_COUNT - 1, 0);
  const sf_root = fxmss_node(sk_seed, 0n, P.FXMSS_HEIGHT, pk_seed, shape, depth);
  return { seckey: cat(sk_seed, sk_prf, pk_seed, sl_root, sf_structure, sf_root), pubkey: cat(pk_seed, sl_root, sf_root) };
}
const shrincs_pubkey_from_seckey = (sk) => cat(sk.subarray(32, 64), sk.subarray(66, 82));
function shrincs_sf_leaf_select(sf_structure, state_ctr) {
  // R1 unpacks the structure into exactly two values, so anything but two bytes raises there (impl L1765). My
  // destructuring silently ignored extra bytes; found 04:40Z by TVS-000018/448-st-3 once the prose rows were checked.
  if (sf_structure.length !== 2) throw new Error('sf_structure length');
  const [shape, depth] = sf_structure;
  if (checkStructure(shape, depth)) throw new Error('leaf_select precondition');
  if (state_ctr == null) return null;
  const ctr = BigInt(state_ctr);
  if (shape === FXMSS_SHAPE_UNBALANCED) {
    if (ctr === BigInt(depth)) return { index: 0n, height: P.FXMSS_HEIGHT - depth };
    if (ctr < BigInt(depth)) return { index: 1n, height: P.FXMSS_HEIGHT - 1 - Number(ctr) };
  } else if (shape === FXMSS_SHAPE_BALANCED) {
    if (depth >= P.FXMSS_INDEX_BITS || ctr < (1n << BigInt(depth))) return { index: ctr, height: P.FXMSS_HEIGHT - depth };
  }
  return null;
}
function shrincs_sign(message, ctx, sk, state_ctr, opt_rand) {
  if (ctx.length > 255) return { err: 'ContextTooLong' };
  const sk_seed = sk.subarray(0, 16), sk_prf = sk.subarray(16, 32), pk_seed = sk.subarray(32, 48);
  const sl_root = sk.subarray(48, 64), sf_structure = sk.subarray(64, 66), sf_root = sk.subarray(66, 82);
  const [shape, depth] = sf_structure;
  const e = checkStructure(shape, depth); if (e) return { err: e };
  const pos = shrincs_sf_leaf_select(sf_structure, state_ctr);
  if (pos === null) {
    return cat(toBytes(P.FXMSS_HEIGHT, 1), slh_dsa_sign(cat(sf_root, message), ctx, sk_seed, sk_prf, pk_seed, sl_root, opt_rand));
  }
  const { index, height } = pos;
  const bound = cat(toBytes(0, 1), toBytes(ctx.length, 1), ctx, sl_root, message);
  const R = PRF_msg_sf(sk_prf, pk_seed, height, index, bound);
  const md = H_msg_sf(R, pk_seed, sf_root, height, index, bound);
  const fs = fxmss_sign(md, sk_seed, index, height, pk_seed, shape, depth);
  if (fs.err) return fs;
  const leafDepth = P.FXMSS_HEIGHT - height;
  const lib = toBytes(index, ceildiv(Math.min(leafDepth, P.FXMSS_INDEX_BITS), 8));
  return cat(toBytes(height, 1), R, lib, fs);
}
function shrincs_verify(message, signature, ctx, pubkey, why) {
  const no = (r) => { if (why) why.reason = r; return false; };
  if (ctx.length > 255) return no('ctx>255');
  if (pubkey.length !== 48) return no('pubkey length');
  const pk_seed = pubkey.subarray(0, 16), sl_root = pubkey.subarray(16, 32), sf_root = pubkey.subarray(32, 48);
  if (signature.length === 0) return no('empty');
  const ind = signature[0];
  if (ind === P.FXMSS_HEIGHT) {
    const ok = slh_dsa_verify(cat(sf_root, message), signature.subarray(1), ctx, pk_seed, sl_root);
    return ok ? true : no(signature.length !== C.SHRINCS_SL_SIGNATURE_SIZE ? 'stateless length' : 'stateless root mismatch');
  }
  if (ind < P.FXMSS_HEIGHT) {
    if (!(C.SHRINCS_SF_SIGNATURE_SIZE_MIN <= signature.length && signature.length <= C.SHRINCS_SF_SIGNATURE_SIZE_MAX)) return no('stateful length range');
    const R = signature.subarray(1, 17);
    const leafH = ind, leafDepth = P.FXMSS_HEIGHT - leafH;
    const lis = ceildiv(Math.min(leafDepth, P.FXMSS_INDEX_BITS), 8);
    const leafIdx = fromBytes(signature.subarray(17, 17 + lis));
    if (leafDepth < P.FXMSS_INDEX_BITS && leafIdx >= (1n << BigInt(leafDepth))) return no('leaf index out of range');
    const fs = signature.subarray(17 + lis);
    if (fs.length !== 2 + C.WOTS_C_CHAINS_SIZE + leafDepth * 16) return no('fxmss length');
    const bound = cat(toBytes(0, 1), toBytes(ctx.length, 1), ctx, sl_root, message);
    const md = H_msg_sf(R, pk_seed, sf_root, leafH, leafIdx, bound);
    const root = fxmss_pubkey_from_sig(leafIdx, leafH, fs, md, pk_seed);
    if (root === null) return no('grind counter not constant-sum');
    return root.equals(sf_root) ? true : no('stateful root mismatch');
  }
  return no('indicator > FXMSS_HEIGHT');
}

// ---------------------------------------------------------------- signature parser (structure only, no hashing)
function parseSignature(sig) {
  const r = { length: sig.length, errors: [] };
  if (sig.length === 0) { r.kind = 'empty'; r.errors.push('empty'); return r; }
  r.indicator = sig[0];
  if (r.indicator === P.FXMSS_HEIGHT) {
    r.kind = 'stateless';
    if (sig.length !== C.SHRINCS_SL_SIGNATURE_SIZE) r.errors.push(`length ${sig.length} != ${C.SHRINCS_SL_SIGNATURE_SIZE}`);
    r.R = sig.subarray(1, 17);
    r.fors = []; let o = 17;
    for (let i = 0; i < P.SPHX_FORS_COUNT; i++) {
      r.fors.push({ sk: sig.subarray(o, o + 16), auth: sig.subarray(o + 16, o + 16 * (P.SPHX_FORS_HEIGHT + 1)) });
      o += 16 * (P.SPHX_FORS_HEIGHT + 1);
    }
    r.layers = [];
    for (let j = 0; j < P.SPHX_LAYER_COUNT; j++) {
      r.layers.push({ wots: sig.subarray(o, o + C.WOTS_TW_CHAINS_SIZE), auth: sig.subarray(o + C.WOTS_TW_CHAINS_SIZE, o + C.SPHX_XMSS_SIGNATURE_SIZE) });
      o += C.SPHX_XMSS_SIGNATURE_SIZE;
    }
    r.end = o;
    return r;
  }
  r.kind = 'stateful';
  r.leafHeight = r.indicator; r.leafDepth = P.FXMSS_HEIGHT - r.indicator;
  r.leafIndexSize = ceildiv(Math.min(r.leafDepth, P.FXMSS_INDEX_BITS), 8);
  r.expectedLength = 1 + 16 + r.leafIndexSize + 2 + C.WOTS_C_CHAINS_SIZE + 16 * r.leafDepth;
  if (sig.length !== r.expectedLength) r.errors.push(`length ${sig.length} != expected ${r.expectedLength} for indicator ${r.indicator}`);
  r.R = sig.subarray(1, 17);
  r.leafIndex = fromBytes(sig.subarray(17, 17 + r.leafIndexSize));
  if (r.leafDepth < P.FXMSS_INDEX_BITS && r.leafIndex >= (1n << BigInt(r.leafDepth))) r.errors.push('leaf index out of range');
  const o = 17 + r.leafIndexSize;
  r.counter = sig.length >= o + 2 ? sig.readUInt16BE(o) : null;
  r.chains = sig.subarray(o + 2, o + 2 + C.WOTS_C_CHAINS_SIZE);
  r.auth = sig.subarray(o + 2 + C.WOTS_C_CHAINS_SIZE);
  return r;
}

module.exports = {
  setGrindPad, setIndexBits, setLenient, setDigestHook, setTargetSum,
  P, C, SPEC_TABLE, deriveConstants, T, A, FXMSS_SHAPE_UNBALANCED, FXMSS_SHAPE_BALANCED,
  ceildiv, bitLength, toBytes, fromBytes, zeros, replicate, cat, xor, base_2b,
  stats, resetStats, blocksFor, sha256, sha256raw, hmac_sha256, pack,
  T_sl, T_sf, T_k, F, H, H_grind, PRF, PRF_msg_sl, PRF_msg_sf, H_msg_sl, H_msg_sf,
  wots_tw_chain_iter, wots_tw_message_to_indexes, wots_tw_message_to_indexes_alt, wots_tw_pubkey_gen, wots_tw_sign,
  wots_tw_pubkey_from_sig, wots_c_chain_iter, wots_c_map_digest, wots_c_grind_to_constant_sum, wots_c_pubkey_gen,
  wots_c_sign, wots_c_pubkey_from_sig, xmss_node, xmss_sign, xmss_pubkey_from_sig, hypertree_sign,
  hypertree_root_from_sig, hypertree_verify, fxmss_node, fxmss_sign, fxmss_pubkey_from_sig, fors_sk_gen, fors_node,
  fors_sign, fors_pubkey_from_sig, slh_dsa_digest_message, slh_dsa_sign, slh_dsa_verify, shrincs_keygen,
  shrincs_pubkey_from_seckey, shrincs_sf_leaf_select, shrincs_sign, shrincs_verify, parseSignature, checkStructure,
};
