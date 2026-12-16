'use strict';
// TASK-911992 / ASK-004982 (own code; reads vector data only, runs nothing from the pin). For the node's P2MR script
// vectors (src/test/data/p2mr_script_vectors.json, blob 4e357b50 at shrincsnet/bitcoin-dev d8b78453 = PIN-R4-net-node):
//  (1) grid: for every signature check a row reaches, the hash types under which each signature part (secp256k1, P-521,
//      SHRINCS) verifies, compared with the trailing hash-type byte of the witness item;
//  (2) mutants: verifiers that ignore the trailing byte when they build the message of some parts (a fixed SIGHASH_ALL or
//      SIGHASH_DEFAULT instead), and which rows' expected results (consensus and standard error strings) notice them.
// Model: lib/p2mr-validate.js (doc/p2mr-pqc.md at d8b78453; all 152 rows agree, scripts/check-node-p2mr-vectors.js).
// The validator is not changed: this script wraps the module functions it calls (sigMsg and the three part verifiers).
//   node scripts/ask4982-hashtype-grid.cjs <p2mr_script_vectors.json> [out.json]
const fs = require('fs');
const M = require('../lib/p2mr.cjs'), V = require('../lib/p2mr-validate.cjs'), E = require('../lib/ecc.cjs'), S = require('../lib/shrincs.cjs');
const [file, outFile] = process.argv.slice(2);
const text = fs.readFileSync(file, 'utf8');
const rows = JSON.parse(text);
// line range of each row in the file (1-based): a row opens with a line "{"
const starts = []; text.split('\n').forEach((l, i) => { if (l.trim() === '{') starts.push(i + 1); });
if (starts.length !== rows.length) throw new Error(`rows ${rows.length}, "{" lines ${starts.length}`);
const lines = (i) => `${starts[i]}-${starts[i] + 7}`;
const B = (h) => Buffer.from(h, 'hex');
const hx = (b) => '0x' + b.toString(16).padStart(2, '0');

// ---- wrappers (the validator calls M.sigMsg, E.bip340Verify, E.p521Verify, S.shrincs_verify through the module objects)
const orig = { sigMsg: M.sigMsg, secp: E.bip340Verify, p521: E.p521Verify, shrincs: S.shrincs_verify };
let last = null, cur = null, mutant = null;
M.sigMsg = (tx, idx, prevouts, ht, opts) => { last = { tx, idx, prevouts, ht, opts }; return orig.sigMsg(tx, idx, prevouts, ht, opts); };
const remsg = (msg, part) => {
  if (!mutant || !cur || !mutant.parts(part, cur) || !mutant.scope(cur)) return msg;
  return Buffer.concat([orig.sigMsg(last.tx, last.idx, last.prevouts, mutant.ht, last.opts), msg.subarray(32)]);
};
E.bip340Verify = (pk, msg, sig) => orig.secp(pk, remsg(msg, 'secp'), sig);
E.p521Verify = (pk, msg, sig, ...r) => orig.p521(pk, remsg(msg, 'p521'), sig, ...r);
S.shrincs_verify = (msg, sig, ctx, pk) => orig.shrincs(remsg(msg, 'shrincs'), sig, ctx, pk);

// ---- (1) grid
const HT = [0x00, 0x01, 0x02, 0x03, 0x81, 0x82, 0x83];
const keyClass = (lv, kv) => (lv === 0xc4 ? (kv === 0x06 ? '0xc4 P-521+secp256k1' : '0xc4 P-521') : `0xc2 key 0x${kv.toString(16).padStart(2, '0')}`);
const grid = [];
let recs = [];
const onSig = (info) => { cur = { lv: info.lv, kv: info.keyVersion, first: info.parts.secp ? 'secp' : info.parts.p521 ? 'p521' : 'shrincs' }; recs.push({ ...info, args: last }); };
for (const [i, v] of rows.entries()) {
  const tx = M.parseTx(B(v.tx)), prevouts = [M.parseTxOut(B(v.prevout))], w = tx.vin[0].witness;
  recs = [];
  const res = V.validateP2MRInput(tx, 0, prevouts, w, { standard: false, onSig });
  const checks = recs.map((r) => {
    const s = r.sig, comps = []; let o = 0;
    if (r.parts.secp) { comps.push({ part: 'secp256k1', pk: r.parts.secp, sig: s.subarray(0, 64), pre: Buffer.alloc(0), f: orig.secp }); o = 64; }
    if (r.parts.p521) { comps.push({ part: 'P-521', pk: r.parts.p521, sig: s.subarray(o, o + 132), pre: s.subarray(0, o), f: orig.p521 }); o += 132; }
    if (r.parts.shrincs) comps.push({ part: 'SHRINCS', pk: r.parts.shrincs, sig: s.subarray(o), pre: s.subarray(0, o), f: null });
    for (const c of comps) {
      c.ok = HT.filter((h) => {
        let m; try { m = orig.sigMsg(r.args.tx, r.args.idx, r.args.prevouts, h, r.args.opts); } catch (e) { return false; }
        const msg = Buffer.concat([m, c.pre]);
        return c.f ? c.f(c.pk, msg, c.sig) : orig.shrincs(msg, c.sig, Buffer.alloc(0), c.pk);
      });
    }
    return { cls: keyClass(r.lv, r.keyVersion), ht: r.ht, comps: comps.map((c) => ({ part: c.part, ok: c.ok })) };
  });
  // the trailing byte of the first non-empty witness item that is not script or control (for rows that stop before a check)
  grid.push({ i, lines: lines(i), comment: v.comment, want: v.error, got: res.error, checks });
}
const verdict = (c, ht) => (c.ok.includes(ht) ? 'own' : c.ok.length ? 'OTHER ' + c.ok.map(hx).join('/') : 'none');
console.log(`file ${file}: ${rows.length} rows`);
console.log('row  lines      class                   byte  parts (verifies under its own byte / OTHER hash types / none)      expected error | comment');
for (const g of grid) for (const c of g.checks) {
  console.log(`${String(g.i).padStart(3)}  ${g.lines.padEnd(9)}  ${c.cls.padEnd(22)}  ${hx(c.ht)}  ${c.comps.map((p) => p.part + ':' + verdict(p, c.ht)).join(', ').padEnd(56)}  ${String(g.want)} | ${g.comment}`);
}
const swapped = []; for (const g of grid) for (const c of g.checks) for (const p of c.comps) if (!p.ok.includes(c.ht) && p.ok.length) swapped.push({ row: g.i, lines: g.lines, cls: c.cls, byte: hx(c.ht), part: p.part, signedUnder: p.ok.map(hx), comment: g.comment, want: g.want });
console.log(`\nparts that verify under another hash type than their trailing byte: ${swapped.length}`);
for (const s of swapped) console.log(`  row ${s.row} (lines ${s.lines}) ${s.cls}: ${s.part} signed under ${s.signedUnder.join('/')}, byte ${s.byte}; expected ${s.want} | ${s.comment}`);
// per class: which trailing bytes appear on checks whose parts all verify under their own byte (valid signatures)
const used = {};
for (const g of grid) for (const c of g.checks) { const all = c.comps.every((p) => p.ok.includes(c.ht)); (used[c.cls] ||= { valid: new Set(), checks: 0 }); used[c.cls].checks++; if (all) used[c.cls].valid.add(hx(c.ht)); }
console.log('\nhash types of fully valid signature checks, by key class:');
for (const [k, u] of Object.entries(used)) console.log(`  ${k.padEnd(22)} checks ${String(u.checks).padStart(3)}; valid under: ${[...u.valid].sort().join(', ')}`);
// rows of a class that stop before any signature check because of the hash-type byte
console.log('\nrows that fail on the hash-type byte before any part is checked:');
for (const g of grid) if (!g.checks.length && /hash type|hashtype/i.test(String(g.want))) console.log(`  row ${g.i} (lines ${g.lines}): ${g.want} | ${g.comment}`);

// ---- (2) mutants
const MUT = [];
const scopes = {
  'every leaf and key': () => true,
  '0xc2 key 0x01': (c) => c.lv === 0xc2 && c.kv === 0x01,
  '0xc2 key 0x03': (c) => c.lv === 0xc2 && c.kv === 0x03,
  '0xc2 key 0x07': (c) => c.lv === 0xc2 && c.kv === 0x07,
  '0xc4 P-521': (c) => c.lv === 0xc4 && c.kv === 0x00,
  '0xc4 P-521+secp256k1': (c) => c.lv === 0xc4 && c.kv === 0x06,
};
const partSets = {
  'all parts': () => true,
  'ECC parts only': (p) => p !== 'shrincs',
  'first-checked part only': (p, c) => p === c.first,
};
for (const [sn, scope] of Object.entries(scopes)) for (const [pn, parts] of Object.entries(partSets)) for (const ht of [0x01, 0x00]) {
  if (sn === '0xc2 key 0x01' && pn !== 'all parts') continue;   // a 0x01 key has one part
  MUT.push({ name: `${sn}, ${pn}, message built with fixed ${ht === 1 ? 'SIGHASH_ALL (0x01)' : 'SIGHASH_DEFAULT (0x00)'}`, scope, parts, ht });
}
// baseline: the unmodified model must give every row's expected consensus and standard error strings
{
  let agree = 0; const off = [];
  for (const [i, v] of rows.entries()) {
    const tx = M.parseTx(B(v.tx)), prevouts = [M.parseTxOut(B(v.prevout))], w = tx.vin[0].witness;
    const c = V.validateP2MRInput(tx, 0, prevouts, w, { standard: false }).error, s = V.validateP2MRInput(tx, 0, prevouts, w, { standard: true }).error;
    if (c === v.error && s === v.standard_error) agree++; else off.push(i);
  }
  console.log(`\nbaseline, unmodified model: ${agree}/${rows.length} rows give the expected consensus and standard results${off.length ? '; differ: ' + off.join(', ') : ''}`);
}
console.log('\nmutants (the validator builds the named parts\' messages with a fixed hash type instead of the trailing byte):');
const mutOut = [];
for (const mu of MUT) {
  mutant = mu; const caught = [];
  for (const [i, v] of rows.entries()) {
    const tx = M.parseTx(B(v.tx)), prevouts = [M.parseTxOut(B(v.prevout))], w = tx.vin[0].witness;
    cur = null;
    const on = (info) => { cur = { lv: info.lv, kv: info.keyVersion, first: info.parts.secp ? 'secp' : info.parts.p521 ? 'p521' : 'shrincs' }; };
    const c = V.validateP2MRInput(tx, 0, prevouts, w, { standard: false, onSig: on }).error;
    const s = V.validateP2MRInput(tx, 0, prevouts, w, { standard: true, onSig: on }).error;
    if (c !== v.error || s !== v.standard_error) caught.push(`${i} (${lines(i)}: ${v.comment}; consensus ${c === null ? 'valid' : c} vs ${v.error === null ? 'valid' : v.error})`);
  }
  mutant = null;
  mutOut.push({ mutant: mu.name, caughtBy: caught });
  console.log(`  ${caught.length ? 'caught by ' + String(caught.length).padStart(2) + ' rows' : 'NOT CAUGHT        '} | ${mu.name}${caught.length ? '\n        first: ' + caught.slice(0, 3).join('\n               ') : ''}`);
}
// ---- (3) the missing rows, built the way the file builds its 0x01 row "SHRINCS, other hash type than signed": take a
// valid SIGHASH_ALL row of a key class and change only the trailing byte 0x01 into SIGHASH_NONE (0x02). No new signature.
// Expected result under the node model, and the verdict of the fixed-SIGHASH_ALL mutants of the same class.
console.log('\nderived rows: a valid SIGHASH_ALL row with its trailing byte changed from 0x01 to 0x02 (nothing re-signed):');
const derivedOut = [];
const pick = { '0xc2 key 0x03': '0xc2 key 0x03', '0xc2 key 0x07': '0xc2 key 0x07', '0xc4 P-521': '0xc4 P-521', '0xc4 P-521+secp256k1': '0xc4 P-521+secp256k1' };
for (const cls of Object.keys(pick)) {
  const g = grid.find((x) => x.want === null && x.checks.length === 1 && x.checks[0].cls === cls && x.checks[0].ht === 0x01 && x.checks[0].comps.every((p) => p.ok.includes(0x01)));
  if (!g) { console.log(`  ${cls}: no single-check SIGHASH_ALL row`); continue; }
  const v = rows[g.i], tx = M.parseTx(B(v.tx)), prevouts = [M.parseTxOut(B(v.prevout))];
  const w = tx.vin[0].witness.map((x) => Buffer.from(x));
  const si = w.findIndex((x) => x.length > 100 && x[x.length - 1] === 0x01 && x !== w[w.length - 1]);
  w[si][w[si].length - 1] = 0x02;
  const node = V.validateP2MRInput(tx, 0, prevouts, w, { standard: false }).error;
  const sc = Object.entries(scopes).find(([n]) => n === cls)[1];
  const res = {};
  for (const [pn, parts] of Object.entries(partSets)) {
    mutant = { scope: sc, parts, ht: 0x01 };
    const on = (info) => { cur = { lv: info.lv, kv: info.keyVersion, first: info.parts.secp ? 'secp' : info.parts.p521 ? 'p521' : 'shrincs' }; };
    res[pn] = V.validateP2MRInput(tx, 0, prevouts, w, { standard: false, onSig: on }).error;
    mutant = null;
  }
  derivedOut.push({ cls, fromRow: g.i, lines: g.lines, comment: g.comment, node, mutants: res });
  console.log(`  ${cls.padEnd(22)} from row ${g.i} (lines ${g.lines}, "${g.comment}"): node model -> ${node === null ? 'valid' : node}`);
  for (const [pn, e] of Object.entries(res)) console.log(`      fixed SIGHASH_ALL, ${pn.padEnd(24)} -> ${e === null ? 'valid' : e}${e !== node ? '   (differs: the row would catch this mutant)' : ''}`);
}
if (outFile) fs.writeFileSync(outFile, JSON.stringify({ file, rows: rows.length, grid, swapped, mutants: mutOut, derived: derivedOut }, null, 1));
