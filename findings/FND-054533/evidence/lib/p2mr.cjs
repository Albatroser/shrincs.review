'use strict';
// P2MR helpers for reading SHRINCSNET spends (session "Analyse"): transaction parsing, script parsing, BIP 341/342
// signature message with the P2MR key_version rule, tapleaf hash and Merkle root, as described in
// shrincsnet/bitcoin-dev doc/p2mr-pqc.md (pin d8b7845) and BIP 341/342. Own code, standard library only.
const crypto = require('crypto');
const sha256 = (b) => crypto.createHash('sha256').update(b).digest();
const tagCache = {};
function taggedHash(tag, data) {
  const t = tagCache[tag] || (tagCache[tag] = sha256(Buffer.from(tag, 'utf8')));
  return sha256(Buffer.concat([t, t, data]));
}
function compactSize(n) {
  if (n < 0xfd) return Buffer.from([n]);
  if (n <= 0xffff) { const b = Buffer.alloc(3); b[0] = 0xfd; b.writeUInt16LE(n, 1); return b; }
  if (n <= 0xffffffff) { const b = Buffer.alloc(5); b[0] = 0xfe; b.writeUInt32LE(n, 1); return b; }
  const b = Buffer.alloc(9); b[0] = 0xff; b.writeBigUInt64LE(BigInt(n), 1); return b;
}
const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n >>> 0, 0); return b; };
const u64 = (n) => { const b = Buffer.alloc(8); b.writeBigUInt64LE(BigInt(n), 0); return b; };

// ---- raw transaction parser (segwit aware)
function parseTx(raw) {
  let o = 0; const rd = (n) => { const s = raw.subarray(o, o + n); o += n; if (s.length !== n) throw new Error('tx truncated'); return s; };
  const cs = () => { const f = raw[o++]; if (f < 0xfd) return f; if (f === 0xfd) return rd(2).readUInt16LE(0); if (f === 0xfe) return rd(4).readUInt32LE(0); return Number(rd(8).readBigUInt64LE(0)); };
  const tx = { version: rd(4).readUInt32LE(0), vin: [], vout: [] };
  let segwit = false;
  if (raw[o] === 0 && raw[o + 1] === 1) { segwit = true; o += 2; }
  const nin = cs();
  for (let i = 0; i < nin; i++) {
    const txid = Buffer.from(rd(32)).reverse().toString('hex'); const vout = rd(4).readUInt32LE(0);
    const ss = rd(cs()); const sequence = rd(4).readUInt32LE(0);
    tx.vin.push({ txid, vout, scriptSig: ss, sequence, witness: [] });
  }
  const nout = cs();
  for (let i = 0; i < nout; i++) { const value = rd(8).readBigUInt64LE(0); tx.vout.push({ value, scriptPubKey: rd(cs()) }); }
  if (segwit) for (const vin of tx.vin) { const n = cs(); for (let k = 0; k < n; k++) vin.witness.push(Buffer.from(rd(cs()))); }
  tx.locktime = rd(4).readUInt32LE(0);
  if (o !== raw.length) throw new Error('trailing bytes in tx');
  return tx;
}
function parseTxOut(raw) { // serialized CTxOut: 8-byte LE amount, compact-size script
  const value = raw.readBigUInt64LE(0); let o = 8; const f = raw[o++]; let n = f;
  if (f === 0xfd) { n = raw.readUInt16LE(o); o += 2; } else if (f === 0xfe) { n = raw.readUInt32LE(o); o += 4; }
  return { value, scriptPubKey: raw.subarray(o, o + n) };
}

// ---- BIP 341 signature message, BIP 342 extension (ext_flag = 1)
function sigMsg(tx, inIdx, prevouts, hashType, ext) {
  const out = (o) => Buffer.concat([u64(o.value), compactSize(o.scriptPubKey.length), o.scriptPubKey]);
  const outType = hashType === 0 ? 1 : (hashType & 3);
  const acp = (hashType & 0x80) !== 0;
  if (!([0x00, 0x01, 0x02, 0x03, 0x81, 0x82, 0x83].includes(hashType))) throw new Error('invalid hash type');
  const parts = [Buffer.from([0x00]), Buffer.from([hashType]), u32(tx.version), u32(tx.locktime)];
  if (!acp) {
    parts.push(sha256(Buffer.concat(tx.vin.map((v) => Buffer.concat([Buffer.from(v.txid, 'hex').reverse(), u32(v.vout)])))));
    parts.push(sha256(Buffer.concat(prevouts.map((p) => u64(p.value)))));
    parts.push(sha256(Buffer.concat(prevouts.map((p) => Buffer.concat([compactSize(p.scriptPubKey.length), p.scriptPubKey])))));
    parts.push(sha256(Buffer.concat(tx.vin.map((v) => u32(v.sequence)))));
  }
  if (outType !== 2 && outType !== 3) parts.push(sha256(Buffer.concat(tx.vout.map(out))));
  const annex = ext.annex || null;
  parts.push(Buffer.from([2 * 1 + (annex ? 1 : 0)])); // ext_flag 1
  if (acp) {
    const v = tx.vin[inIdx], p = prevouts[inIdx];
    parts.push(Buffer.from(v.txid, 'hex').reverse(), u32(v.vout), u64(p.value), compactSize(p.scriptPubKey.length), p.scriptPubKey, u32(v.sequence));
  } else parts.push(u32(inIdx));
  if (annex) parts.push(sha256(Buffer.concat([compactSize(annex.length), annex])));
  if (outType === 3) {
    if (inIdx >= tx.vout.length) throw new Error('SIGHASH_SINGLE without matching output');
    parts.push(sha256(out(tx.vout[inIdx])));
  }
  parts.push(ext.leafHash, Buffer.from([ext.keyVersion]), u32(ext.codesepPos == null ? 0xffffffff : ext.codesepPos));
  return taggedHash('TapSighash', Buffer.concat(parts));
}
const leafHash = (leafVersion, script) => taggedHash('TapLeaf', Buffer.concat([Buffer.from([leafVersion]), compactSize(script.length), script]));
function merkleRoot(leafH, control) {
  let k = leafH;
  for (let i = 1; i + 32 <= control.length; i += 32) {
    const e = control.subarray(i, i + 32);
    k = Buffer.compare(k, e) < 0 ? taggedHash('TapBranch', Buffer.concat([k, e])) : taggedHash('TapBranch', Buffer.concat([e, k]));
  }
  return k;
}

// ---- script parsing into ops (pushes carry their data)
function parseScript(s) {
  const ops = []; let o = 0;
  while (o < s.length) {
    const op = s[o++]; let n = -1;
    if (op >= 1 && op <= 75) n = op;
    else if (op === 0x4c) { n = s[o]; o += 1; } else if (op === 0x4d) { n = s.readUInt16LE(o); o += 2; } else if (op === 0x4e) { n = s.readUInt32LE(o); o += 4; }
    if (n >= 0) { const d = s.subarray(o, o + n); if (d.length !== n) return { ops, error: 'truncated push' }; ops.push({ op, data: d }); o += n; }
    else ops.push({ op, data: op === 0 ? Buffer.alloc(0) : null });
  }
  return { ops };
}

module.exports = { sha256, taggedHash, compactSize, parseTx, parseTxOut, sigMsg, leafHash, merkleRoot, parseScript };
