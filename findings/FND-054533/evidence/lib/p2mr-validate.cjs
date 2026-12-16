'use strict';
// Own P2MR script-path validator (Node.js standard library + own libs only; no upstream code).
// Rules: shrincsnet/bitcoin-dev doc/p2mr-pqc.md at d8b7845 ("Spending", "The PQC leaf version (0xc2)", "The ECC leaf
// version (0xc4)", "Schnorr signatures over P-521") on top of BIP 341 (control block, leaf/branch hashes, signature
// message) and BIP 342 (OP_SUCCESSx, CHECKSIGADD, no CHECKMULTISIG, minimal IF, clean stack, validation weight).
// Where the document leaves the order of two checks open (hash type byte 0x00 vs. signature size in the PQC leaf), the
// order is taken from reading the node's CheckP2MRSignature (interpreter.cpp at d8b7845, lines 1891-1976); that is
// marked "[order: node]" below. Error strings are the node's texts so that vectors can be compared literally.
const crypto = require('crypto');
const M = require('./p2mr.cjs'), S = require('./shrincs.cjs'), E = require('./ecc.cjs');

const ERR = {
  WITNESS_EMPTY: 'Witness program was passed an empty witness',
  PROGRAM_MISMATCH: 'Witness program hash mismatch',
  CONTROL_SIZE: 'Invalid Taproot control block size',
  CONTROL_BIT: 'The lowest bit of the first byte of a P2MR control block must be set',
  DEPTH_ZERO: 'P2MR script trees of a single leaf are reserved for soft-fork upgrades',
  UPGRADABLE_TAPROOT_VERSION: 'Taproot version reserved for soft-fork upgrades',
  OP_SUCCESS: 'OP_SUCCESSx reserved for soft-fork upgrades',
  BAD_OPCODE: 'Opcode missing or not understood',
  STACK_SIZE: 'Stack size limit exceeded',
  PUSH_SIZE: 'Push value size limit exceeded',
  MINIMALIF: 'OP_IF/NOTIF argument must be minimal in tapscript',
  CHECKMULTISIG: 'OP_CHECKMULTISIG(VERIFY) is not available in tapscript',
  EMPTY_PUBKEY: 'Empty public key in tapscript',
  PUBKEY_SIZE: 'Public key of a known type has the wrong size',
  UPGRADABLE_PUBKEYTYPE: 'Public key version reserved for soft-fork upgrades',
  UPGRADABLE_NOPS: 'NOPx reserved for soft-fork upgrades',
  SIG_SIZE: 'Invalid signature size for the type of the public key',
  HASHTYPE: 'Invalid Schnorr signature hash type',
  SECP_SIG: 'Invalid secp256k1 Schnorr signature of a P2MR hybrid key',
  P521_SIG: 'Invalid P-521 Schnorr signature',
  SHRINCS_SIG: 'Invalid SHRINCS signature',
  VALIDATION_WEIGHT: 'Too much signature validation relative to witness weight',
  CHECKSIGVERIFY: 'Script failed an OP_CHECKSIGVERIFY operation',
  VERIFY: 'Script failed an OP_VERIFY operation',
  EQUALVERIFY: 'Script failed an OP_EQUALVERIFY operation',
  NUMEQUALVERIFY: 'Script failed an OP_NUMEQUALVERIFY operation',
  OP_RETURN: 'OP_RETURN was encountered',
  INVALID_STACK_OPERATION: 'Operation not valid with the current stack size',
  INVALID_ALTSTACK_OPERATION: 'Operation not valid with the current altstack size',
  UNBALANCED_CONDITIONAL: 'Invalid OP_IF construction',
  CLEANSTACK: 'Stack size must be exactly one after execution',
  EVAL_FALSE: 'Script evaluated without error but finished with a false/empty top stack element',
  MINIMALDATA: 'Data push larger than necessary',
  NEGATIVE_LOCKTIME: 'Negative locktime',
  UNSATISFIED_LOCKTIME: 'Locktime requirement not satisfied',
  UNKNOWN: 'unknown error',
  SCRIPTNUM: 'Script number overflowed or is non-minimally encoded', // node d8b7845 script_error.cpp L136-137
  ECC_DISABLED: 'The ECC leaf version of P2MR is disabled',
  // HashCover (bip-checkshrincs) at node head 52785a92, only with flags.hashcover (B223); texts are descriptive here
  LARGE_ELEMENT: 'Element larger than 520 bytes copied or left as the result (HashCover)',
  SCHNORR_SIG: 'Invalid Schnorr signature',
  SCHNORR_SIG_SIZE: 'Invalid Schnorr signature size',
  SHRINCS_SIG_SIZE: 'Invalid SHRINCS signature size',
  CHECKSHRINCSVERIFY: 'Script failed an OP_CHECKSHRINCSVERIFY operation',
  // hashcover-ecdsa (3ea0f7a9), only with flags.p521ecdsa (B266): node texts, script_error.cpp L64 and L126
  P521_ECDSA_SIG: 'Invalid P-521 ECDSA signature',
  SIG_HIGH_S: 'Non-canonical signature: S value is unnecessarily high',
};
class ScriptError extends Error { constructor(code) { super(code); this.code = code; } }
const fail = (code) => { throw new ScriptError(code); };

const SHRINCS_SF_MIN = 548, SHRINCS_SF_MAX = 4619, SHRINCS_SL = 5777; // doc: "548 to 4619 bytes when stateful and 5777 bytes when stateless"
const PQC_ELEM = 6000, ECC_ELEM = 520, MAX_STACK = 1000, WEIGHT_PER_SIGOP = 50, WEIGHT_OFFSET = 50;
const VALID_HT = new Set([0x01, 0x02, 0x03, 0x81, 0x82, 0x83]);
function range(a, b) { const r = []; for (let i = a; i <= b; i++) r.push(i); return r; }
const OP_SUCCESS = new Set([80, 98, ...range(126, 129), ...range(131, 134), 137, 138, 141, 142, ...range(149, 153), ...range(187, 254)]);

// ---- script numbers and booleans (Bitcoin Core semantics) ----
function decodeNum(v, maxSize, requireMinimal) {
  // scriptnum_error -> SCRIPT_ERR_SCRIPTNUM at the node pin (interpreter.cpp L1340-1342 at d8b7845); upstream Core maps it to
  // SCRIPT_ERR_UNKNOWN_ERROR. Corrected in B86/TVS-000052 (was ERR.UNKNOWN).
  if (v.length > maxSize) fail(ERR.SCRIPTNUM);
  if (requireMinimal && v.length > 0 && (v[v.length - 1] & 0x7f) === 0 && (v.length <= 1 || (v[v.length - 2] & 0x80) === 0)) fail(ERR.SCRIPTNUM);
  if (!v.length) return 0n;
  let r = 0n; for (let i = 0; i < v.length; i++) r |= BigInt(v[i]) << BigInt(8 * i);
  if (v[v.length - 1] & 0x80) return -(r & ~(0x80n << BigInt(8 * (v.length - 1))));
  return r;
}
function encodeNum(x) {
  if (x === 0n) return Buffer.alloc(0);
  const neg = x < 0n; let a = neg ? -x : x; const out = [];
  while (a > 0n) { out.push(Number(a & 0xffn)); a >>= 8n; }
  if (out[out.length - 1] & 0x80) out.push(neg ? 0x80 : 0x00); else if (neg) out[out.length - 1] |= 0x80;
  return Buffer.from(out);
}
function castToBool(v) { for (let i = 0; i < v.length; i++) if (v[i] !== 0) return !(i === v.length - 1 && v[i] === 0x80); return false; }
const TRUE = Buffer.from([1]), FALSE = Buffer.alloc(0);

// ---- script parsing (ops with positions) ----
function parseOps(script) {
  const ops = []; let i = 0;
  while (i < script.length) {
    const op = script[i++]; let data = null, n = -1;
    if (op >= 0x01 && op <= 0x4b) n = op;
    else if (op === 0x4c) { if (i + 1 > script.length) return { ops, bad: true }; n = script[i]; i += 1; }
    else if (op === 0x4d) { if (i + 2 > script.length) return { ops, bad: true }; n = script.readUInt16LE(i); i += 2; }
    else if (op === 0x4e) { if (i + 4 > script.length) return { ops, bad: true }; n = script.readUInt32LE(i); i += 4; }
    else if (op === 0x00) n = 0;
    if (n >= 0) { if (i + n > script.length) return { ops, bad: true }; data = script.subarray(i, i + n); i += n; }
    ops.push({ op, data });
  }
  return { ops, bad: false };
}
function isMinimalPush(op, data) {
  if (data.length === 0) return op === 0x00;
  if (data.length === 1 && data[0] >= 1 && data[0] <= 16) return false; // should be OP_1..OP_16
  if (data.length === 1 && data[0] === 0x81) return false; // should be OP_1NEGATE
  if (data.length <= 75) return op === data.length;
  if (data.length <= 255) return op === 0x4c;
  if (data.length <= 65535) return op === 0x4d;
  return true;
}

// ---- BIP 342 tapscript in a P2MR 0xc0 leaf with HashCover (flags.hashcover; node head 52785a92, B223) ----
// EvalChecksigTapscript (BIP 342): weight is charged for a non-empty signature before the key checks.
function checkSigTapscript(ctx, sig, pubkey) {
  const success = sig.length > 0;
  if (success) { ctx.weight -= WEIGHT_PER_SIGOP; if (ctx.weight < 0) fail(ERR.VALIDATION_WEIGHT); }
  if (pubkey.length === 0) fail(ERR.EMPTY_PUBKEY);
  if (pubkey.length !== 32) { if (ctx.flags.standard) fail(ERR.UPGRADABLE_PUBKEYTYPE); return success; }
  if (!success) return false;
  ctx.stats.sigChecks++;
  let s = sig, ht = 0x00;
  if (s.length === 65) { ht = s[64]; s = s.subarray(0, 64); if (ht === 0x00) fail(ERR.HASHTYPE); } else if (s.length !== 64) fail(ERR.SCHNORR_SIG_SIZE);
  if (!VALID_HT.has(ht) && ht !== 0x00) fail(ERR.HASHTYPE);
  if ((ht & 0x03) === 0x03 && ctx.inIdx >= ctx.tx.vout.length) fail(ERR.HASHTYPE);
  const m = M.sigMsg(ctx.tx, ctx.inIdx, ctx.prevouts, ht, { leafHash: ctx.leafHash, keyVersion: 0x00, codesepPos: ctx.codesep, annex: ctx.annex });
  if (ctx.flags.onSig) ctx.flags.onSig({ lv: ctx.lv, keyVersion: 0x00, pubkey, sig: s, ht, m, parts: { secp: pubkey } });
  if (!E.bip340Verify(pubkey, m, s)) fail(ERR.SCHNORR_SIG);
  return true;
}
// shrincs::SignatureSize at the head (shrincs.cpp L337-L344): the indicator byte fixes the length.
const shrincsSigSize = (ind) => (ind === 255 ? SHRINCS_SL : 531 + Math.ceil(Math.min(255 - ind, 64) / 8) + 16 * (255 - ind));
const TAPSCRIPT_CTX = Buffer.from('bitcoin/tapscript');
// EvalCheckShrincs + CheckShrincsSignature + VerifyShrincsTapscriptSignature (interpreter.cpp L468-L500, L2081-L2110).
function checkShrincsTapscript(ctx, sig, pubkey) {
  const success = sig.length > 0;
  if (pubkey.length === 0) fail(ERR.EMPTY_PUBKEY);
  if (pubkey.length !== 48) { if (ctx.flags.standard) fail(ERR.UPGRADABLE_PUBKEYTYPE); return success; }
  if (!success) return false;
  ctx.weight -= sig[0] === 255 ? 750 : 75;                 // charged by the indicator byte, before verification
  if (ctx.weight < 0) fail(ERR.VALIDATION_WEIGHT);
  ctx.stats.sigChecks++;
  const len = shrincsSigSize(sig[0]);
  if (sig.length !== len && sig.length !== len + 1) fail(ERR.SHRINCS_SIG_SIZE);
  let s = sig, ht = 0x00;
  if (sig.length === len + 1) { ht = sig[len]; s = sig.subarray(0, len); if (ht === 0x00) fail(ERR.HASHTYPE); }
  if (!VALID_HT.has(ht) && ht !== 0x00) fail(ERR.HASHTYPE);
  if ((ht & 0x03) === 0x03 && ctx.inIdx >= ctx.tx.vout.length) fail(ERR.HASHTYPE);
  const m = M.sigMsg(ctx.tx, ctx.inIdx, ctx.prevouts, ht, { leafHash: ctx.leafHash, keyVersion: 0x03, codesepPos: ctx.codesep, annex: ctx.annex });
  if (ctx.flags.onSig) ctx.flags.onSig({ lv: ctx.lv, keyVersion: 0x03, pubkey, sig: s, ht, m, parts: { shrincs: pubkey } });
  if (!S.shrincs_verify(m, s, TAPSCRIPT_CTX, pubkey)) fail(ERR.SHRINCS_SIG);
  return true;
}

// ---- signature check of one key (EvalChecksigP2MR and CheckP2MRSignature semantics from the document) ----
function checkSig(ctx, sig, pubkey) {
  if (ctx.lv === 0xc0) return checkSigTapscript(ctx, sig, pubkey);
  const success = sig.length > 0;
  if (success) { ctx.weight -= WEIGHT_PER_SIGOP; if (ctx.weight < 0) fail(ERR.VALIDATION_WEIGHT); }
  if (pubkey.length === 0) fail(ERR.EMPTY_PUBKEY);
  // flags.p521ecdsa (B266): hashcover-ecdsa 3ea0f7a9, P-521 keys are 67-byte compressed SEC 1 points (else 66-byte x-only):
  // 0xc4 keys 67 / 99 bytes, 0xc2 hybrid keys 116 (0x03) / 148 (0x07) bytes (doc/p2mr-pqc.md key tables at 3ea0f7a9)
  const ecdsa = !!ctx.flags.p521ecdsa, PK521 = ecdsa ? 67 : 66;
  let kind; // known | malformed | unknown
  if (ctx.lv === 0xc4) kind = (pubkey.length === PK521 || pubkey.length === PK521 + 32) ? 'known' : 'unknown';
  else { const t = pubkey[0], want = { 1: 49, 3: 49 + PK521, 7: 49 + PK521 + 32 }[t]; kind = want ? (pubkey.length === want ? 'known' : 'malformed') : 'unknown'; }
  if (kind === 'malformed') fail(ERR.PUBKEY_SIZE); // "with or without a signature"
  if (kind === 'unknown') { if (ctx.flags.standard) fail(ERR.UPGRADABLE_PUBKEYTYPE); return success; }
  if (!success) return false;
  ctx.stats.sigChecks++;
  let s = sig, ht = 0x00, keyVersion, parts = {};
  if (ctx.lv === 0xc4) {
    const hybrid = pubkey.length === PK521 + 32; parts.p521 = pubkey.subarray(0, PK521); if (hybrid) parts.secp = pubkey.subarray(PK521);
    keyVersion = hybrid ? 0x06 : 0x00;
    const size = (hybrid ? 64 : 0) + 132;
    if (s.length !== size && s.length !== size + 1) fail(ERR.SIG_SIZE);
    if (s.length === size + 1) { ht = s[size]; s = s.subarray(0, size); if (ht === 0x00) fail(ERR.HASHTYPE); }
  } else {
    keyVersion = pubkey[0]; parts.shrincs = pubkey.subarray(1, 49);
    if (keyVersion & 2) parts.p521 = pubkey.subarray(49, 49 + PK521);
    if (keyVersion & 4) parts.secp = pubkey.subarray(49 + PK521, 49 + PK521 + 32);
    ht = s[s.length - 1]; s = s.subarray(0, s.length - 1);
    if (ht === 0x00) fail(ERR.HASHTYPE); // [order: node] 0x00 is refused before the size check
    const ecc = (parts.secp ? 64 : 0) + (parts.p521 ? 132 : 0), shr = s.length - ecc;
    if (s.length < ecc || !(shr === SHRINCS_SL || (shr >= SHRINCS_SF_MIN && shr <= SHRINCS_SF_MAX))) fail(ERR.SIG_SIZE);
  }
  if (!(ht === 0x00 || VALID_HT.has(ht))) fail(ERR.HASHTYPE);
  if ((ht & 0x03) === 0x03 && ctx.inIdx >= ctx.tx.vout.length) fail(ERR.HASHTYPE); // SIGHASH_SINGLE without output
  const m = M.sigMsg(ctx.tx, ctx.inIdx, ctx.prevouts, ht, { leafHash: ctx.leafHash, keyVersion, codesepPos: ctx.codesep, annex: ctx.annex });
  if (ctx.flags.onSig) ctx.flags.onSig({ lv: ctx.lv, keyVersion, pubkey, sig: s, ht, m, parts }); // optional observer (analysis scripts)
  let o = 0, p521sig = null;
  if (parts.secp) { if (!E.bip340Verify(parts.secp, m, s.subarray(0, 64))) fail(ERR.SECP_SIG); o = 64; }
  if (parts.p521) {
    p521sig = s.subarray(o, o + 132);
    const msg = Buffer.concat([m, s.subarray(0, o)]);
    if (!(ecdsa ? E.p521EcdsaVerify(parts.p521, msg, p521sig) : E.p521Verify(parts.p521, msg, p521sig))) fail(ecdsa ? ERR.P521_ECDSA_SIG : ERR.P521_SIG);
    o += 132;
  }
  if (parts.shrincs) { if (!S.shrincs_verify(Buffer.concat([m, s.subarray(0, o)]), s.subarray(o), Buffer.alloc(0), parts.shrincs)) fail(ERR.SHRINCS_SIG); }
  // hashcover-ecdsa EvalChecksigP2MR (interpreter.cpp L457-L462 at 3ea0f7a9): after a successful check, SCRIPT_VERIFY_LOW_S
  // (one of the standard flags, policy.h L129) requires the low s of the P-521 part; consensus accepts both s and n - s.
  if (ecdsa && ctx.flags.standard && p521sig && !E.p521IsLowS(p521sig)) fail(ERR.SIG_HIGH_S);
  return true;
}

// ---- locktime checks (BIP 65 / BIP 112) ----
function checkLockTime(ctx, n) {
  const lt = BigInt(ctx.tx.locktime);
  if (!((lt < 500000000n && n < 500000000n) || (lt >= 500000000n && n >= 500000000n))) return false;
  if (n > lt) return false;
  if (ctx.tx.vin[ctx.inIdx].sequence === 0xffffffff) return false;
  return true;
}
function checkSequence(ctx, n) {
  const seq = BigInt(ctx.tx.vin[ctx.inIdx].sequence >>> 0);
  if ((ctx.tx.version >>> 0) < 2) return false;
  if (seq & (1n << 31n)) return false;
  const mask = (1n << 22n) | 0xffffn, a = seq & mask, b = n & mask;
  if (!((a < (1n << 22n) && b < (1n << 22n)) || (a >= (1n << 22n) && b >= (1n << 22n)))) return false;
  return b <= a;
}

// ---- tapscript-like interpreter for leaf versions 0xc2 / 0xc4 ----
function evalScript(ctx, script, stack) {
  const { ops } = parseOps(script); const alt = [], vfExec = [];
  const maxElem = ctx.lv === 0xc2 ? PQC_ELEM : ECC_ELEM, std = ctx.flags.standard;
  const need = (n) => { if (stack.length < n) fail(ERR.INVALID_STACK_OPERATION); };
  const top = (i) => stack[stack.length + i];
  const num = (v, max = 4) => decodeNum(v, max, std);
  // HashCover (0xc0 + flags.hashcover): copy opcodes fail on an element larger than 520 bytes (IsLarge, head L463-L466)
  const noLarge = (...vs) => { if (ctx.lv === 0xc0 && vs.some((v) => v.length > ECC_ELEM)) fail(ERR.LARGE_ELEMENT); };
  const hashcover = ctx.lv === 0xc0 && ctx.flags.hashcover;
  ctx.codesep = 0xffffffff;
  for (let pos = 0; pos < ops.length; pos++) {
    const { op, data } = ops[pos];
    const exec = vfExec.every((x) => x);
    if (data !== null && data.length > maxElem) fail(ERR.PUSH_SIZE);
    if (op === 0x65 || op === 0x66) fail(ERR.BAD_OPCODE); // OP_VERIF / OP_VERNOTIF fail even when not executed
    if (exec && data !== null) { if (std && !isMinimalPush(op, data)) fail(ERR.MINIMALDATA); stack.push(Buffer.from(data)); }
    else if (exec || (op >= 0x63 && op <= 0x68)) {
      switch (op) {
        case 0x4f: stack.push(encodeNum(-1n)); break;
        case 0x51: case 0x52: case 0x53: case 0x54: case 0x55: case 0x56: case 0x57: case 0x58: case 0x59: case 0x5a: case 0x5b: case 0x5c: case 0x5d: case 0x5e: case 0x5f: case 0x60:
          stack.push(encodeNum(BigInt(op - 0x50))); break;
        case 0x61: break; // NOP
        case 0xb0: case 0xb3: case 0xb4: case 0xb5: case 0xb6: case 0xb7: case 0xb8: case 0xb9: if (std) fail(ERR.UPGRADABLE_NOPS); break;
        case 0xb1: { need(1); const n = num(top(-1), 5); if (n < 0n) fail(ERR.NEGATIVE_LOCKTIME); if (!checkLockTime(ctx, n)) fail(ERR.UNSATISFIED_LOCKTIME); break; }
        case 0xb2: { need(1); const n = num(top(-1), 5); if (n < 0n) fail(ERR.NEGATIVE_LOCKTIME); if ((n & (1n << 31n)) === 0n && !checkSequence(ctx, n)) fail(ERR.UNSATISFIED_LOCKTIME); break; }
        case 0x63: case 0x64: {
          let v = false;
          if (exec) {
            // node interpreter.cpp L724-L725 at d8b7845 (same at the head): an empty stack is a stack error here, as Core's
            // script_tests.json expects ("NOP" / "IF 1 ENDIF" -> INVALID_STACK_OPERATION); was UNBALANCED_CONDITIONAL until
            // 2026-12-16 (text only, both reject; TVS-000061 rows opcode-c2/c4-63/64 showed it)
            if (!stack.length) fail(ERR.INVALID_STACK_OPERATION);
            const c = top(-1); if (c.length > 1 || (c.length === 1 && c[0] !== 1)) fail(ERR.MINIMALIF);
            v = castToBool(c); if (op === 0x64) v = !v; stack.pop();
          }
          vfExec.push(v); break;
        }
        case 0x67: if (!vfExec.length) fail(ERR.UNBALANCED_CONDITIONAL); vfExec[vfExec.length - 1] = !vfExec[vfExec.length - 1]; break;
        case 0x68: if (!vfExec.length) fail(ERR.UNBALANCED_CONDITIONAL); vfExec.pop(); break;
        case 0x69: need(1); if (!castToBool(top(-1))) fail(ERR.VERIFY); stack.pop(); break;
        case 0x6a: fail(ERR.OP_RETURN); break;
        case 0x6b: need(1); alt.push(stack.pop()); break;
        case 0x6c: if (!alt.length) fail(ERR.INVALID_ALTSTACK_OPERATION); stack.push(alt.pop()); break;
        case 0x6d: need(2); stack.pop(); stack.pop(); break;
        case 0x6e: need(2); noLarge(top(-2), top(-1)); stack.push(top(-2), top(-1)); break;
        case 0x6f: need(3); noLarge(top(-3), top(-2), top(-1)); stack.push(top(-3), top(-2), top(-1)); break;
        case 0x70: need(4); noLarge(top(-4), top(-3)); stack.push(top(-4), top(-3)); break;
        case 0x71: { need(6); const a = stack.splice(stack.length - 6, 2); stack.push(...a); break; }
        case 0x72: { need(4); const a = stack.splice(stack.length - 4, 2); stack.push(...a); break; }
        case 0x73: need(1); if (castToBool(top(-1))) { noLarge(top(-1)); stack.push(top(-1)); } break;
        case 0x74: stack.push(encodeNum(BigInt(stack.length))); break;
        case 0x75: need(1); stack.pop(); break;
        case 0x76: need(1); noLarge(top(-1)); stack.push(top(-1)); break;
        case 0x77: need(2); stack.splice(stack.length - 2, 1); break;
        case 0x78: need(2); noLarge(top(-2)); stack.push(top(-2)); break;
        case 0x79: case 0x7a: { need(2); const n = num(top(-1)); stack.pop(); if (n < 0n || n >= BigInt(stack.length)) fail(ERR.INVALID_STACK_OPERATION);
          const idx = stack.length - 1 - Number(n); const x = stack[idx]; if (op === 0x7a) stack.splice(idx, 1); else noLarge(x); stack.push(x); break; }
        case 0x7b: { need(3); const x = stack.splice(stack.length - 3, 1)[0]; stack.push(x); break; }
        case 0x7c: { need(2); const a = stack.pop(), b = stack.pop(); stack.push(a, b); break; }
        case 0x7d: { need(2); noLarge(top(-1)); const a = stack.pop(), b = stack.pop(); stack.push(a, b, a); break; }
        case 0x82: need(1); stack.push(encodeNum(BigInt(top(-1).length))); break;
        case 0x87: case 0x88: { need(2); const eq = top(-2).equals(top(-1)); stack.pop(); stack.pop(); stack.push(eq ? TRUE : FALSE);
          if (op === 0x88) { if (eq) stack.pop(); else fail(ERR.EQUALVERIFY); } break; }
        case 0x8b: case 0x8c: case 0x8f: case 0x90: case 0x91: case 0x92: {
          need(1); const a = num(top(-1)); stack.pop();
          const r = op === 0x8b ? a + 1n : op === 0x8c ? a - 1n : op === 0x8f ? -a : op === 0x90 ? (a < 0n ? -a : a) : op === 0x91 ? (a === 0n ? 1n : 0n) : (a !== 0n ? 1n : 0n);
          stack.push(encodeNum(r)); break; }
        case 0x93: case 0x94: case 0x9a: case 0x9b: case 0x9c: case 0x9d: case 0x9e: case 0x9f: case 0xa0: case 0xa1: case 0xa2: case 0xa3: case 0xa4: {
          need(2); const a = num(top(-2)), b = num(top(-1)); stack.pop(); stack.pop();
          const B = (x) => (x ? 1n : 0n);
          const r = { 0x93: a + b, 0x94: a - b, 0x9a: B(a !== 0n && b !== 0n), 0x9b: B(a !== 0n || b !== 0n), 0x9c: B(a === b), 0x9d: B(a === b), 0x9e: B(a !== b),
            0x9f: B(a < b), 0xa0: B(a > b), 0xa1: B(a <= b), 0xa2: B(a >= b), 0xa3: a < b ? a : b, 0xa4: a > b ? a : b }[op];
          stack.push(encodeNum(r));
          if (op === 0x9d) { if (castToBool(top(-1))) stack.pop(); else fail(ERR.NUMEQUALVERIFY); }
          break; }
        case 0xa5: { need(3); const x = num(top(-3)), mn = num(top(-2)), mx = num(top(-1)); stack.pop(); stack.pop(); stack.pop(); stack.push(mn <= x && x < mx ? TRUE : FALSE); break; }
        case 0xa6: need(1); stack.push(crypto.createHash('ripemd160').update(stack.pop()).digest()); break;
        case 0xa7: need(1); stack.push(crypto.createHash('sha1').update(stack.pop()).digest()); break;
        case 0xa8: need(1); stack.push(crypto.createHash('sha256').update(stack.pop()).digest()); break;
        case 0xa9: need(1); stack.push(crypto.createHash('ripemd160').update(crypto.createHash('sha256').update(stack.pop()).digest()).digest()); break;
        case 0xaa: need(1); stack.push(M.sha256(M.sha256(stack.pop()))); break;
        case 0xab: ctx.codesep = pos; break;
        case 0xac: case 0xad: { need(2); const sig = top(-2), pk = top(-1); const ok = checkSig(ctx, sig, pk); stack.pop(); stack.pop(); stack.push(ok ? TRUE : FALSE);
          if (op === 0xad) { if (ok) stack.pop(); else fail(ERR.CHECKSIGVERIFY); } break; }
        case 0xba: { need(3); const sig = top(-3), n = num(top(-2)), pk = top(-1); const ok = checkSig(ctx, sig, pk); stack.splice(stack.length - 3, 3); stack.push(encodeNum(n + (ok ? 1n : 0n))); break; }
        case 0xae: case 0xaf: fail(ERR.CHECKMULTISIG); break;
        case 0xd2: case 0xd3: { if (!hashcover) fail(ERR.BAD_OPCODE); need(2); const sig = top(-2), pk = top(-1); const ok = checkShrincsTapscript(ctx, sig, pk); stack.pop(); stack.pop();
          if (op === 0xd3) { if (!ok) fail(ERR.CHECKSHRINCSVERIFY); } else stack.push(ok ? TRUE : FALSE); break; }
        case 0xd4: { if (!hashcover) fail(ERR.BAD_OPCODE); need(3); const n = num(top(-2)); const ok = checkShrincsTapscript(ctx, top(-3), top(-1)); stack.splice(stack.length - 3, 3); stack.push(encodeNum(n + (ok ? 1n : 0n))); break; }
        default: fail(ERR.BAD_OPCODE); // OP_INVALIDOPCODE and anything not covered (OP_SUCCESSx were handled before)
      }
    }
    if (stack.length + alt.length > MAX_STACK) fail(ERR.STACK_SIZE);
  }
  if (vfExec.length) fail(ERR.UNBALANCED_CONDITIONAL);
}

// BIP 341 VerifyTaprootCommitment (head interpreter.cpp L2301-L2313, Core's XOnlyPubKey::CheckTapTweak): the internal
// key from control[1..33], the Merkle root from the path after it, Q = P + TapTweak(P || root)·G; x(Q) must be the
// program and the parity of Q's y must be the control byte's low bit. Own transcription; secp256k1 from lib/ecc.js.
function taprootCommitmentOk(control, program, leafHash) {
  const C = E.secp256k1, px = control.subarray(1, 33);
  const P = C.liftX(E.toInt(px));
  if (!P) return false;
  let k = leafHash;
  for (let pos = 33; pos < control.length; pos += 32) {
    const e = control.subarray(pos, pos + 32);
    k = M.taggedHash('TapBranch', Buffer.compare(k, e) <= 0 ? Buffer.concat([k, e]) : Buffer.concat([e, k]));
  }
  const t = E.toInt(M.taggedHash('TapTweak', Buffer.concat([px, k])));
  if (t >= C.n) return false;
  const Q = C.affine(C.add([P[0], P[1], 1n], C.mul(t, C.G)));
  if (!Q) return false;
  return E.toBytes(Q[0], 32).equals(program) && Number(Q[1] & 1n) === (control[0] & 1);
}

// Validate input inIdx of tx (parsed by lib/p2mr.js, witness as Buffers) against its P2MR prevout.
// flags: { standard: boolean, eccDisabled: boolean, hashcover: boolean, taproot: boolean }. Returns { error: string|null,
// leafVersion, depth, stats }. With flags.taproot (B257) a witness v1 output is taken too: the BIP 341 script path as the
// head runs it (interpreter.cpp L2345-L2386); its 0xc0 leaf is BIP 342 tapscript, with CHECKSHRINCS only under
// flags.hashcover (SigVersion::TAPSCRIPT && SCRIPT_VERIFY_CHECKSHRINCS, L1288/L1307/L2217). The key path is not modeled
// and throws, so a caller never mistakes it for a verdict.
function validateP2MRInput(tx, inIdx, prevouts, witness, flags = { standard: false }) {
  const stats = { sigChecks: 0 };
  const out = (error, extra = {}) => ({ error, stats, ...extra });
  try {
    const spk = prevouts[inIdx].scriptPubKey;
    const v1 = !!flags.taproot && spk.length === 34 && spk[0] === 0x51 && spk[1] === 0x20;
    if (!v1 && !(spk.length === 34 && spk[0] === 0x52 && spk[1] === 0x20)) throw new Error('not a P2MR output');
    const program = spk.subarray(2);
    const st = witness.map((b) => Buffer.from(b));
    if (st.length === 0) fail(ERR.WITNESS_EMPTY);
    if (v1) {
      let annex = null;
      if (st.length >= 2 && st[st.length - 1].length > 0 && st[st.length - 1][0] === 0x50) annex = st.pop();
      if (st.length === 1) throw new Error('taproot key path not modeled');
      const control = st.pop(), script = st.pop();
      if (control.length < 33 || control.length > 33 + 32 * 128 || (control.length - 33) % 32 !== 0) fail(ERR.CONTROL_SIZE);
      const lv = control[0] & 0xfe, leafHash = M.leafHash(lv, script);
      if (!taprootCommitmentOk(control, program, leafHash)) fail(ERR.PROGRAM_MISMATCH);
      const depth = (control.length - 33) / 32;
      if (lv !== 0xc0) { if (flags.standard) fail(ERR.UPGRADABLE_TAPROOT_VERSION); return out(null, { leafVersion: lv, depth, taproot: true }); }
      return runLeaf({ tx, inIdx, prevouts, witness, flags, lv, leafHash, annex, script, st, hc: !!flags.hashcover, depth, stats, out, taproot: true });
    }
    if (st.length < 2) fail(ERR.PROGRAM_MISMATCH);
    let annex = null;
    if (st[st.length - 1].length > 0 && st[st.length - 1][0] === 0x50) { if (st.length === 2) fail(ERR.PROGRAM_MISMATCH); annex = st.pop(); }
    const control = st.pop(), script = st.pop();
    if (control.length < 1 || control.length > 1 + 32 * 128 || (control.length - 1) % 32 !== 0) fail(ERR.CONTROL_SIZE);
    if (!(control[0] & 1)) fail(ERR.CONTROL_BIT);
    const lv = control[0] & 0xfe, leafHash = M.leafHash(lv, script);
    if (!M.merkleRoot(leafHash, control).equals(program)) fail(ERR.PROGRAM_MISMATCH);
    const depth = (control.length - 1) / 32;
    // HashCover at the node head 52785a92 runs a 0xc0 leaf as BIP 342 tapscript at every depth (GRV-006983); only
    // with flags.hashcover, so the d8b7845 rules stay the default (B223).
    const tapscript = lv === 0xc0 && !!flags.hashcover;
    if (depth === 0 && !tapscript) { if (flags.standard) fail(ERR.DEPTH_ZERO); return out(null, { leafVersion: lv, depth }); }
    // Tripwire (doc "The Tripwire"): once tripped, every spend through the ECC leaf version fails, whatever the script.
    // Placed after the commitment and depth-zero checks (a spend whose root does not match spends through no leaf).
    if (lv === 0xc4 && flags.eccDisabled) fail(ERR.ECC_DISABLED);
    if (lv !== 0xc2 && lv !== 0xc4 && !tapscript) { if (flags.standard) fail(ERR.UPGRADABLE_TAPROOT_VERSION); return out(null, { leafVersion: lv, depth }); }
    return runLeaf({ tx, inIdx, prevouts, witness, flags, lv, leafHash, annex, script, st, hc: tapscript, depth, stats, out });
  } catch (e) {
    if (e instanceof ScriptError) return out(e.code);
    throw e;
  }
}

// ExecuteWitnessScript (head L2200-L2252) for a leaf that runs: P2MR 0xc2/0xc4, or a 0xc0 tapscript leaf (P2MR with
// HashCover, or Taproot). hc = CHECKSHRINCS active in this tapscript. Throws ScriptError; the caller turns it into out().
function runLeaf({ tx, inIdx, prevouts, witness, flags, lv, leafHash, annex, script, st, hc, depth, stats, out, taproot }) {
  const extra = taproot ? { leafVersion: lv, depth, taproot: true } : { leafVersion: lv, depth };
  // BIP 342: OP_SUCCESSx scan first (it overrides everything), then initial stack limits. With HashCover the opcodes
  // 0xd2-0xd4 are no longer OP_SUCCESS, and their presence lifts the initial element limit (head L2205-L2240).
  const parsed = parseOps(script);
  let large = false;
  for (const o of parsed.ops) {
    if (o.data !== null) continue;
    if (hc && o.op >= 0xd2 && o.op <= 0xd4) { large = true; continue; }
    if (OP_SUCCESS.has(o.op)) { if (flags.standard) fail(ERR.OP_SUCCESS); return out(null, { ...extra, opSuccess: true }); }
  }
  if (parsed.bad) fail(ERR.BAD_OPCODE);
  if (st.length > MAX_STACK) fail(ERR.STACK_SIZE);
  const maxElem = lv === 0xc2 ? PQC_ELEM : ECC_ELEM;
  if (!large) for (const el of st) if (el.length > maxElem) fail(ERR.PUSH_SIZE);
  // validation weight budget: serialized size of the whole witness + 50
  const wsize = M.compactSize(witness.length).length + witness.reduce((a, b) => a + M.compactSize(b.length).length + b.length, 0);
  const ctx = { tx, inIdx, prevouts, lv, leafHash, annex, flags, weight: wsize + WEIGHT_OFFSET, codesep: 0xffffffff, stats };
  evalScript(ctx, script, st);
  if (st.length !== 1) fail(ERR.CLEANSTACK);
  if (hc && st[0].length > ECC_ELEM) fail(ERR.LARGE_ELEMENT); // a large element is never the result (head L2248-L2249)
  if (!castToBool(st[0])) fail(ERR.EVAL_FALSE);
  return out(null, extra);
}

module.exports = { ERR, validateP2MRInput, parseOps, decodeNum, encodeNum, castToBool };
