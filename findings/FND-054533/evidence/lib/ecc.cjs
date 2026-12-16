'use strict';
// Own BigInt elliptic-curve code (Node.js standard library only; no upstream code):
//  - BIP 340 Schnorr verification over secp256k1;
//  - the P-521 Schnorr variant of shrincsnet/bitcoin-dev doc/p2mr-pqc.md at d8b7845, section "Schnorr signatures over
//    P-521": numbers 66 bytes big-endian, x-only keys with even Y, SHA-512 tagged hashes,
//    e = int(hash_"P521Schnorr/challenge"(bytes(r) || bytes(P) || m)) without reduction, R = s*G - e*P, fail if R is
//    infinity, has odd Y, or x(R) != r; fail early if r >= p, s >= n or P is not on the curve.
// Verification (and public-key derivation for self-tests) only. Not constant time; data checks only.
const crypto = require('crypto');

const mod = (a, m) => { const r = a % m; return r < 0n ? r + m : r; };
function modPow(b, e, m) { let r = 1n; b = mod(b, m); while (e > 0n) { if (e & 1n) r = (r * b) % m; b = (b * b) % m; e >>= 1n; } return r; }
function modInv(a, m) {
  let r0 = mod(a, m), r1 = m, s0 = 1n, s1 = 0n;
  while (r1 !== 0n) { const q = r0 / r1; [r0, r1] = [r1, r0 - q * r1]; [s0, s1] = [s1, s0 - q * s1]; }
  if (r0 !== 1n) throw new Error('not invertible');
  return mod(s0, m);
}
const toInt = (b) => (b.length ? BigInt('0x' + Buffer.from(b).toString('hex')) : 0n);
function toBytes(x, len) { const h = x.toString(16).padStart(len * 2, '0'); if (h.length > len * 2) throw new Error('value too large'); return Buffer.from(h, 'hex'); }
const sha256 = (b) => crypto.createHash('sha256').update(b).digest();
const sha512 = (b) => crypto.createHash('sha512').update(b).digest();

function makeCurve({ name, p, a, b, n, Gx, Gy, size }) {
  if (p % 4n !== 3n) throw new Error('sqrt needs p = 3 mod 4');
  const f = (x) => mod(x, p);
  // Jacobian points [X, Y, Z]; null is the point at infinity.
  function dbl(P) {
    if (P === null) return null;
    const [X, Y, Z] = P; if (Y === 0n) return null;
    const YY = f(Y * Y), S = f(4n * X * YY), ZZ = f(Z * Z);
    const M = f(3n * X * X + a * ZZ * ZZ);
    const X3 = f(M * M - 2n * S);
    return [X3, f(M * (S - X3) - 8n * YY * YY), f(2n * Y * Z)];
  }
  function add(P, Q) {
    if (P === null) return Q; if (Q === null) return P;
    const [X1, Y1, Z1] = P, [X2, Y2, Z2] = Q;
    const Z1Z1 = f(Z1 * Z1), Z2Z2 = f(Z2 * Z2);
    const U1 = f(X1 * Z2Z2), U2 = f(X2 * Z1Z1), S1 = f(Y1 * Z2 * Z2Z2), S2 = f(Y2 * Z1 * Z1Z1);
    if (U1 === U2) return S1 === S2 ? dbl(P) : null;
    const H = f(U2 - U1), R = f(S2 - S1), HH = f(H * H), HHH = f(H * HH), V = f(U1 * HH);
    const X3 = f(R * R - HHH - 2n * V);
    return [X3, f(R * (V - X3) - S1 * HHH), f(Z1 * Z2 * H)];
  }
  const neg = (P) => (P === null ? null : [P[0], f(-P[1]), P[2]]);
  function mul(k, P) { let R = null; for (const bit of k.toString(2)) { R = dbl(R); if (bit === '1') R = add(R, P); } return R; }
  function affine(P) { if (P === null) return null; const zi = modInv(P[2], p), zi2 = f(zi * zi); return [f(P[0] * zi2), f(P[1] * zi2 * zi)]; }
  const onCurve = (x, y) => f(y * y - (x * x * x + a * x + b)) === 0n;
  function liftX(x) {
    if (x >= p) return null;
    const c = f(x * x * x + a * x + b), y = modPow(c, (p + 1n) / 4n, p);
    if (f(y * y) !== c) return null;
    return [x, (y & 1n) === 0n ? y : p - y];
  }
  const G = [Gx, Gy, 1n];
  return { name, p, a, b, n, size, G, dbl, add, neg, mul, affine, onCurve, liftX };
}

const secp256k1 = makeCurve({
  name: 'secp256k1', size: 32, a: 0n, b: 7n,
  p: 2n ** 256n - 2n ** 32n - 977n,
  n: 0xfffffffffffffffffffffffffffffffebaaedce6af48a03bbfd25e8cd0364141n,
  Gx: 0x79be667ef9dcbbac55a06295ce870b07029bfcdb2dce28d959f2815b16f81798n,
  Gy: 0x483ada7726a3c4655da4fbfc0e1108a8fd17b448a68554199c47d08ffb10d4b8n,
});
const P521_P = 2n ** 521n - 1n;
const p521 = makeCurve({
  name: 'P-521', size: 66, p: P521_P, a: P521_P - 3n,
  b: 0x0051953eb9618e1c9a1f929a21a0b68540eea2da725b99b315f3b8b489918ef109e156193951ec7e937b1652c0bd3bb1bf073573df883d2c34f1ef451fd46b503f00n,
  n: 0x01fffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffffa51868783bf2f966b7fcc0148f709a5d03bb5c9b8899c47aebb6fb71e91386409n,
  Gx: 0x00c6858e06b70404e9cd9e3ecb662395b4429c648139053fb521f828af606b4d3dbaa14b5e77efe75928fe1dc127a2ffa8de3348b3c1856a429bf97e7e31c2e5bd66n,
  Gy: 0x011839296a789a3bc0045c8a5fb42c7d1bd998f54449579b446817afbd17273e662c97ee72995ef42640c550b9013fad0761353c7086a272c24088be94769fd16650n,
});

function taggedHash(H, tag, msg) { const t = H(Buffer.from(tag, 'utf8')); return H(Buffer.concat([t, t, msg])); }

// Generic x-only Schnorr verify. reduceE: BIP 340 reduces e mod n; the P-521 variant does not (n > 2^512).
function schnorrVerify(C, H, tag, reduceE, pk, msg, sig, why) {
  const L = C.size, out = (ok, r) => { if (why) why.reason = r; return ok; };
  if (pk.length !== L) return out(false, 'pubkey length');
  if (sig.length !== 2 * L) return out(false, 'signature length');
  const Pa = C.liftX(toInt(pk)); if (!Pa) return out(false, 'pubkey not on curve or >= p');
  const r = toInt(sig.subarray(0, L)), s = toInt(sig.subarray(L));
  if (r >= C.p) return out(false, 'r >= p');
  if (s >= C.n) return out(false, 's >= n');
  let e = toInt(taggedHash(H, tag, Buffer.concat([sig.subarray(0, L), pk, msg])));
  if (reduceE) e = mod(e, C.n);
  const R = C.affine(C.add(C.mul(s, C.G), C.neg(C.mul(e, [Pa[0], Pa[1], 1n]))));
  if (R === null) return out(false, 'R at infinity');
  if (R[1] & 1n) return out(false, 'R has odd Y');
  if (R[0] !== r) return out(false, 'x(R) != r');
  return out(true, 'ok');
}
const bip340Verify = (pk, msg, sig, why) => schnorrVerify(secp256k1, sha256, 'BIP0340/challenge', true, pk, msg, sig, why);
const p521Verify = (pk, msg, sig, why) => schnorrVerify(p521, sha512, 'P521Schnorr/challenge', false, pk, msg, sig, why);
// x-only public key of a secret scalar (for self-tests against vectors that name their secret key)
function xonlyPub(C, d) { const A = C.affine(C.mul(d, C.G)); return toBytes(A[0], C.size); }

// ECDSA, B266: the P-521 rules of shrincsnet/bitcoin-dev hashcover-ecdsa (3ea0f7a9; doc/p2mr-pqc.md "ECDSA signatures
// over P-521", crypto/p521.h): FIPS 186-5 / SEC 1 v2 section 4.1.4 with SHA-512. Keys are compressed SEC 1 points
// 0x02/0x03 || X (1 + size bytes), signatures r || s (size + size bytes, the fixed-size IEEE P1363 form);
// z = int(H(msg)), cut to the bit length of n only if the hash is longer (not for SHA-512 on P-521: 512 < 521);
// r, s in [1, n-1]; R = (z/s)G + (r/s)Q; valid iff R is not infinity and x(R) mod n = r. Both s and n - s verify;
// low s is a policy matter (IsLowS: s <= n/2). Cross-checked with OpenSSL in scripts/p521-ecdsa-check.js (99/99).
function secDecompress(C, pk) {
  if (pk.length !== C.size + 1 || (pk[0] !== 0x02 && pk[0] !== 0x03)) return null;
  const A = C.liftX(toInt(pk.subarray(1)));            // null for x >= p or x not on the curve; A has even Y
  if (!A) return null;
  return [A[0], (A[1] & 1n) === BigInt(pk[0] & 1) ? A[1] : mod(C.p - A[1], C.p)];
}
function ecdsaVerify(C, H, pk, msg, sig, why) {
  const L = C.size, out = (ok, r) => { if (why) why.reason = r; return ok; };
  const Q = secDecompress(C, pk); if (!Q) return out(false, 'pubkey not a compressed point on the curve');
  if (sig.length !== 2 * L) return out(false, 'signature length');
  const r = toInt(sig.subarray(0, L)), s = toInt(sig.subarray(L));
  if (r < 1n || r >= C.n) return out(false, 'r out of range');
  if (s < 1n || s >= C.n) return out(false, 's out of range');
  const h = H(msg), nb = C.n.toString(2).length;
  let z = toInt(h); if (8 * h.length > nb) z >>= BigInt(8 * h.length - nb);
  const w = modInv(s, C.n);
  const R = C.affine(C.add(C.mul(mod(z * w, C.n), C.G), C.mul(mod(r * w, C.n), [Q[0], Q[1], 1n])));
  if (R === null) return out(false, 'R at infinity');
  if (mod(R[0], C.n) !== r) return out(false, 'x(R) mod n != r');
  return out(true, 'ok');
}
const p521EcdsaVerify = (pk, msg, sig, why) => ecdsaVerify(p521, sha512, pk, msg, sig, why);
const p521IsLowS = (sig) => sig.length === 2 * p521.size && toInt(sig.subarray(p521.size)) <= p521.n >> 1n;
// compressed SEC 1 public key of a secret scalar (self-tests)
function compressedPub(C, d) { const A = C.affine(C.mul(d, C.G)); return Buffer.concat([Buffer.from([(A[1] & 1n) ? 0x03 : 0x02]), toBytes(A[0], C.size)]); }

module.exports = { mod, modPow, modInv, toInt, toBytes, sha256, sha512, taggedHash, makeCurve, secp256k1, p521, schnorrVerify, bip340Verify, p521Verify, xonlyPub,
  secDecompress, ecdsaVerify, p521EcdsaVerify, p521IsLowS, compressedPub };
