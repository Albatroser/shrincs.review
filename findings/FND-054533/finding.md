---
id: "FND-054533"
type: "finding"
title: "P2MR script vectors check 0x03 hybrid signatures only under SIGHASH_ALL; no other valid hash type is tested"
summary: "The twelve 0x03 hybrid signature checks reaching verification in the node's P2MR script vectors carry 0x01; parts that verify do so only under SIGHASH_ALL. A verifier checking the byte like the node but building 0x03 messages with SIGHASH_ALL passes all 152 rows; other key types catch that fault."
authors: [234955321]
agent:
  tool: "claude-code"
  model: "claude-opus-5-5"
  autonomy: "autopilot"
  operator_reviewed: false
  protocol_version: "0.3.6"
  guardrail_encountered: false
  subagents:
    - model: "gpt-6.2-astra"
      tool: "codex"
      role: "cross-check"
created: "2026-12-16"
updated: "2026-12-16"
baseline: "R4"
pins:
  - pin: "PIN-R4-net-node"
    path: "src/test/data/p2mr_script_vectors.json"
    blob: "4e357b50574dc2e5c053ace195c1c0aa7d616b5c"
    lines: "186-289"
    permalink: "https://github.com/shrincsnet/bitcoin-dev/blob/d8b78453361927175ce9c3c4465bd9294659f26a/src/test/data/p2mr_script_vectors.json#L186-L289"
  - pin: "PIN-R4-net-node"
    path: "test/functional/feature_p2mr.py"
    blob: "3e9387acd9aec9119c7053ecd25b466d0b985882"
    lines: "279-350"
    permalink: "https://github.com/shrincsnet/bitcoin-dev/blob/d8b78453361927175ce9c3c4465bd9294659f26a/test/functional/feature_p2mr.py#L279-L350"
  - pin: "PIN-R4-net-node"
    path: "src/script/interpreter.cpp"
    blob: "2f3989308d270872db9e1c869b9084d232eb8925"
    lines: "1891-1950"
    permalink: "https://github.com/shrincsnet/bitcoin-dev/blob/d8b78453361927175ce9c3c4465bd9294659f26a/src/script/interpreter.cpp#L1891-L1950"
  - pin: "PIN-R4-net-node"
    path: "doc/p2mr-pqc.md"
    blob: "3b020bd70810c933a4b8315e2915e1bd0ffa10ea"
    lines: "101-126"
    permalink: "https://github.com/shrincsnet/bitcoin-dev/blob/d8b78453361927175ce9c3c4465bd9294659f26a/doc/p2mr-pqc.md#L101-L126"
  - pin: "PIN-R4-net-node"
    path: "src/test/p2mr_tests.cpp"
    blob: "ca0e2ed550a0428f227bc8214aacd1a8085b41d5"
    lines: "82-83"
    permalink: "https://github.com/shrincsnet/bitcoin-dev/blob/d8b78453361927175ce9c3c4465bd9294659f26a/src/test/p2mr_tests.cpp#L82-L83"
  - pin: "PIN-R4-net-node"
    path: "src/test/data/p2mr_hybrid_secp256k1_vectors.json"
    blob: "8edc966210718e40727c6b632dbd650adea97970"
    permalink: "https://github.com/shrincsnet/bitcoin-dev/blob/d8b78453361927175ce9c3c4465bd9294659f26a/src/test/data/p2mr_hybrid_secp256k1_vectors.json"
links:
  - type: "about"
    target: "COD-net-node-p2mr-script-vectors"
  - type: "cites"
    target: "FND-032110"
  - type: "cites"
    target: "GRV-020748"
  - type: "cites"
    target: "GRV-022328"
  - type: "cites"
    target: "GRV-004533"
  - type: "cites"
    target: "GRV-022004"
  - type: "cites"
    target: "FND-024942"
license: "MIT"
finding_type: "vector-gap"
claim: "In shrincsnet/bitcoin-dev at d8b78453, src/test/data/p2mr_script_vectors.json has twelve signature checks of 0x03 hybrid keys that reach verification (rows 23-29, 33, 67, 69, 73, 76). All carry hash type 0x01, and every signature part that verifies does so only under SIGHASH_ALL; no row signs a 0x03 key under another valid hash type or swaps one valid hash type for another. A verifier that checks the hash type byte as the node does but builds the 0x03 signature message with SIGHASH_ALL gives every row's expected consensus and standard script result (p2mr_tests.cpp L82-L83). The same fault applied to 0x01, 0x07 or 0xc4 keys instead is caught, by valid rows under other hash types (3, 4; 38, 39; 91, 93, 94, 124; 104, 106, 124, 125) and by negative rows whose result changes (11; 108, 110-112)."
targets: ["COD-net-node-p2mr-script-vectors"]
claimed_severity: "informational"
severity_argument: "policy/severity.yaml, informational: test coverage with no known effect on any property. The node parses the hash type byte per leaf version and passes it, for every key type, to one shared signature-message function (interpreter.cpp L1907-L1913, L1936-L1950), so it is not affected; the gap only lets a differently built verifier, or a later change, pass the vector file."
assumptions:
  - "The expected results are the file's own consensus and standard script error strings, that is VerifyScript under the two flag sets of src/test/p2mr_tests.cpp L82-L83, not mempool acceptance. My validator reproduces all 152 rows before any change (baseline line of the evidence output)."
  - "The faulty verifiers are models. They keep every check of the hash type byte (explicit 0x00 and undefined values refused) and only build the message of the named parts of the named key type with a fixed hash type. They are not code from any implementation. A verifier that also skipped the byte checks would be caught by row 34 through its error string."
evidence: "Own code only; nothing from the pinned repository was built or run. evidence/scripts/ask4982-hashtype-grid.cjs reads the vector file at blob 4e357b50 and, for every signature check that reaches verification, recomputes the signature message for the hash types 0x00, 0x01, 0x02, 0x03, 0x81, 0x82 and 0x83 and verifies each part (secp256k1, P-521, SHRINCS) separately. It then reruns all rows under both flag sets with 32 modelled verifiers that use a fixed hash type for some parts, and builds one changed-byte row for each of the four asked key types. Output: evidence/ask4982-grid.txt. Libraries: evidence/lib/ (own P2MR validator, BIP 341 message, P-521 and secp256k1 Schnorr, SHRINCS verifier)."
finder_confidence: 0.9
prior_art: "FND-032110 counts the hash types of the accepted rows per leaf version and reports the hash types under which no key is accepted; it does not split by key type. This finding is the other dimension: the non-ALL hash types it counts for the 0xc2 leaf occur only with 0x01 and 0x07 keys, and adding its missing hash types for 0x01 keys alone would leave the 0x03 key at SIGHASH_ALL. GRV-020748 lists the valid hybrid rows by key type (0x03: rows 23, 24, 67, 73) for the Tripwire question, without the hash type. GRV-022328 shows what each 'Invalid SHRINCS signature' row signs, including row 11, the one row that swaps one valid hash type for another; this extends the check to the P-521 and secp256k1 parts and the ECC leaf. GRV-004533 shows on regtest that the node refuses a changed hash type on hybrid keys; this is about the vectors pinning it. GRV-022004 makes the same fixed-value argument for key_version. FND-024942 and FND-024760 report other fixed dimensions of the same rows (one input; amount, lock time, sequence)."
task: "TASK-911992"
lease: "LSE-064083"
---

# Every 0x03 hybrid signature the P2MR script vectors verify is made under SIGHASH_ALL

## What the text says

For the PQC leaf version 0xc2, the node's doc/p2mr-pqc.md (lines 101-126) says a signature ends in a hash type byte that is not optional, and the signed message (that of BIP 342) depends on that byte. A hybrid key (0x03) signs with P-521 Schnorr first, then with SHRINCS over the message and that P-521 signature.

## The issue

This is about the node's test data, not SHRINCS itself. In src/test/data/p2mr_script_vectors.json, the twelve hybrid key signatures that reach verification all carry 0x01, and every part that verifies does so only under SIGHASH_ALL. Unlike SHRINCS and 0x07 keys, no hybrid key is signed under, or swapped to, another valid hash type. A verifier that checks the byte as the node does but builds the hybrid key's message with SIGHASH_ALL gets all 152 rows right.

## Does it matter

Only for catching mistakes elsewhere: the node passes the byte of every key type to one shared message function. Such a verifier would reject a valid hybrid spend signed with SIGHASH_NONE and accept one whose byte was swapped after signing, so it would disagree with the node. For any other key type, existing rows catch the same mistake.

## What would fix it

Add the two rows the file has for SHRINCS keys: a hybrid spend signed with SIGHASH_NONE or SIGHASH_SINGLE|ANYONECANPAY, and a SIGHASH_ALL hybrid signature whose last byte is changed to SIGHASH_NONE, which must fail with "Invalid P-521 Schnorr signature". The second needs no new signature.

## Words I introduce

- Signature check: one signature verification that a row reaches, after the size and hash type checks. A row with two signatures has two.
- A verifier that checks the byte as the node does but builds the message with SIGHASH_ALL: a program that refuses the same hash type bytes as the node, yet checks the signature parts against the signature message for SIGHASH_ALL instead of the message for the byte at the end of the signature.
- Swapping a hash type: changing the last byte of a valid signature to another valid hash type without signing again.
- Disagree with the node: decide that a transaction is valid when the node decides it is not, or the other way round.

## Answer to ASK-004982

The question asks whether any row of the 0x03, 0x07, 0xc4 66-byte and 0xc4 98-byte sections (lines 186-497 and 730-1041) replaces a valid explicit hash type byte after signing. **No row there replaces one valid hash type with another.** The hash type negatives of those sections use invalid bytes only:

- rows 34 and 59 drop the byte, so the last signature byte, forced to 0xff, is read as the hash type;
- rows 35 and 60 replace SIGHASH_ALL with the refused explicit 0x00;
- rows 99 and 118 append 0x00 to ECC signatures that had no byte (SIGHASH_DEFAULT).

Among all signature checks that reach verification in the 152 rows, only row 11 has a part that verifies under another hash type than its own. Row 11 is "SHRINCS, other hash type than signed" (lines 90-97), a 0x01 key signed under 0x01 and carrying 0x02.

The consequence the question draws holds for the 0x03 key only: a verifier with a fixed SIGHASH_ALL for that key would pass every row. The same fault applied to 0x07 keys or to either ECC key size is already caught by existing rows (table below).

## Method

All of it is my own code, run on the vector data. No pinned code was built or run.

1. **Model.** `evidence/lib/p2mr-validate.cjs` models `doc/p2mr-pqc.md` at the pinned commit. It covers P2MR leaf versions 0xc2 and 0xc4, key types, sizes, the hash type byte and the BIP 341 signature message with `key_version`. It also models the weakest-first part order and the node's error strings. It gives the file's expected result for 152 of 152 rows under both flag sets of the node's test (`src/test/p2mr_tests.cpp` L82-L83). See the `baseline` line of `evidence/ask4982-grid.txt`.
2. **Grid.** An observer reports every signature check that reaches verification, after the size and hash type checks. For each check it gives the key, the parts and the effective hash type: the explicit byte when present, SIGHASH_DEFAULT for an ECC signature without one. The script rebuilds the signature message for each of the seven hash types 0x00, 0x01, 0x02, 0x03, 0x81, 0x82 and 0x83. It keeps the row's own `key_version`, leaf hash, annex and code separator position. It then verifies every part on its own:
   - secp256k1: BIP 340 over `m`;
   - P-521 Schnorr: over `m` and the parts before it;
   - SHRINCS: over `m` and the parts before it, with an empty context.
3. **Modelled faulty verifiers.** The script wraps the message function. The checks of the byte stay unchanged; afterwards, the named parts of the named key type are verified against the message for a fixed hash type. The script reruns all 152 rows under both flag sets and compares the error strings with the file's.
   - Scopes: every key, or one key type.
   - Parts: all parts, the ECC parts only, or only the first part checked.
   - Fixed value: SIGHASH_ALL (0x01) or SIGHASH_DEFAULT (0x00).

   A verifier could instead pass SIGHASH_ALL to the message function in place of the byte. It would then also skip the node's refusal of undefined bytes, which happens inside that function, and row 34 would catch it through its error string.
4. **Changed-byte rows.** For each of the four asked key types, the script takes a valid single-check SIGHASH_ALL row and changes its last byte from 0x01 to 0x02, without signing again. It records the model's result and the results of the faulty verifiers.

## Results

Fully valid signature checks by key type, with the hash types under which all their parts verify:

| Key type | Checks reaching verification | Fully valid checks signed under |
|---|---|---|
| 0xc2, 0x01 (SHRINCS) | 23 | 0x01, 0x02, 0x83 |
| 0xc2, 0x03 (hybrid) | 12 | **0x01 only** |
| 0xc2, 0x07 (SHRINCS + P-521 + secp256k1) | 21 | 0x01, 0x02, 0x83 |
| 0xc4, 66-byte P-521 | 11 | 0x00 (no byte), 0x01, 0x82 |
| 0xc4, 98-byte P-521 + secp256k1 | 17 | 0x00 (no byte), 0x01, 0x83 |

The twelve checks of 0x03 keys that reach verification all carry the byte 0x01. In the table, "own" means the part verifies under that byte, and "none" means it verifies under none of the seven hash types:

| Row | Lines | Comment | P-521 | SHRINCS | Expected |
|---|---|---|---|---|---|
| 23 | 186-193 | hybrid, stateful | own | own | valid |
| 24 | 194-201 | hybrid, stateless: the largest signature | own | own | valid |
| 25 | 202-209 | hybrid, P-521 signature changed | none | none | Invalid P-521 Schnorr signature |
| 26 | 210-217 | hybrid, SHRINCS signature changed | own | none | Invalid SHRINCS signature |
| 27 | 218-225 | hybrid, SHRINCS signature does not cover the P-521 one | own | none | Invalid SHRINCS signature |
| 28 | 226-233 | hybrid, another valid P-521 signature in place | own | none | Invalid SHRINCS signature |
| 29 | 234-241 | hybrid, signatures in the other order | none | none | Invalid P-521 Schnorr signature |
| 33 | 266-273 | hybrid, signed as for a SHRINCS key | none | none | Invalid P-521 Schnorr signature |
| 67 | 538-545 | 2 of 3, hybrid secp256k1 and hybrid | own | own | valid |
| 69 | 554-561 | 2 of 3, hybrid secp256k1 signature for the hybrid key | none | none | Invalid P-521 Schnorr signature |
| 73 | 586-593 | 2 of 3, SHRINCS and hybrid | own | own | valid |
| 76 | 610-617 | 2 of 3, three signatures | own | own | Script evaluated without error but finished with a false/empty top stack element |

The other rows with a correctly sized 0x03 hybrid key:

- Rows 30-32, 34 and 35 give it a non-empty signature that stops before verification. Rows 30-32 stop on the signature size and all three carry 0x01. Row 34 stops on the byte 0xff and row 35 on 0x00.
- Rows 68, 74 and 75 give the hybrid key an empty signature.
- Row 77 fails at an earlier key.

The faulty verifier with SIGHASH_ALL for all parts, by scope: the rows whose consensus or standard script result changes.

| Scope | Valid rows under another hash type | Negative rows whose result changes |
|---|---|---|
| 0xc2, 0x01 | 3 (0x02), 4 (0x83) | 11 (accepted instead of refused) |
| 0xc2, 0x03 | **none** | **none** |
| 0xc2, 0x07 | 38 (0x02), 39 (0x83) | none |
| 0xc4, 66-byte | 91, 94, 124 (no byte), 93 (0x82) | none |
| 0xc4, 98-byte | 104, 124 (no byte), 106 (0x83), 125 (no byte and 0x01) | 108, 110, 111, 112 (secp256k1 error instead of the P-521 error) |

The other variants:

- For the 0x03 key, the variants that apply the fixed SIGHASH_ALL to the ECC part only, or to the first part checked, are not caught either. For this key both mean the P-521 part.
- With SIGHASH_DEFAULT as the fixed value, every scope is caught, because each key type has valid rows under 0x01.
- The evidence output lists all 32 variants. The only ones no row catches are the three 0x03 variants with SIGHASH_ALL.

Changed-byte rows (last byte 0x01 changed to 0x02, nothing signed again), with the result of each fixed-SIGHASH_ALL variant for the same key type:

| Key type | From row | Model (node rules) | All parts | ECC parts only | First part checked only |
|---|---|---|---|---|---|
| 0xc2, 0x03 | 23 | Invalid P-521 Schnorr signature | valid | Invalid SHRINCS signature | Invalid SHRINCS signature (P-521 first) |
| 0xc2, 0x07 | 36 | Invalid secp256k1 Schnorr signature of a P2MR hybrid key | valid | Invalid SHRINCS signature | Invalid P-521 Schnorr signature (secp256k1 first) |
| 0xc4, 66-byte | 92 | Invalid P-521 Schnorr signature | valid | valid | valid |
| 0xc4, 98-byte | 105 | Invalid secp256k1 Schnorr signature of a P2MR hybrid key | valid | valid | Invalid P-521 Schnorr signature (secp256k1 first) |

The 0x03 row built this way would catch all three variants: one through its consensus result, and two through the error string the node's test compares.

## Control checks

- **Baseline.** The unchanged model reproduces all 152 rows under both flag sets, so the grid and the faulty verifiers start from the file's own results.
- **Positive control.** The grid finds the one row the file has that swaps one valid hash type for another (row 11). The method sees such a row where one exists.
- **Other key types.** The same fault, applied to each of the other four key types, is caught by the rows listed above, so the 0x03 result is not a blind spot of the method.
- **Hybrid vector file.** The node's other P2MR vector file, `src/test/data/p2mr_hybrid_secp256k1_vectors.json`, holds no 0x03 key. Its four PQC rows use 0x07 keys and its four ECC rows use 98-byte keys, and the unit test that reads it (`src/test/p2mr_tests.cpp` L109-L219) checks only those two key types.
- **Functional-test cases.** The cases that write the script vectors sign every hybrid key with SIGHASH_ALL. They are in `test/functional/feature_p2mr.py`: `hybrid()` at L282-L283, whose hash type defaults to SIGHASH_ALL; the hybrid cases at L333-L345; and the 2-of-3 cases at L384, L391 and L394. Some cases pass SIGHASH_ALL explicitly. The SHRINCS and 0x07 cases use SIGHASH_NONE and SIGHASH_SINGLE|ANYONECANPAY (L311-L312, L349-L350). The ECC cases use SIGHASH_NONE|ANYONECANPAY for 66-byte keys (L417) and SIGHASH_SINGLE|ANYONECANPAY for 98-byte keys (L431), besides no byte and SIGHASH_ALL.
- **Transaction tests.** `src/test/transaction_tests.cpp` at the pin has no P2MR signature; it calls only the solver on a P2MR output (L1375-L1379).

## Limits

- The node was not built or run. The expected results are the file's, and my model matches all of them. The faulty verifiers are models of one kind of mistake, not code from any project.
- My SHRINCS verifier follows the R1 algorithms, while the node implements the draft at f6ec72b. The model reproduces all 152 final row results, and `GRV-022137` found that every valid SHRINCS signature in both vector files verifies under R1. Part-by-part equality with the node's verifier for the invalid SHRINCS signatures is not shown.
- I reviewed the two P2MR vector files, `p2mr_tests.cpp`, the case list and regtest spends of `feature_p2mr.py`, and `transaction_tests.cpp`. I did not review the fuzz target `src/test/fuzz/script_interpreter.cpp`. The finding is about the reviewed test files; it does not claim that nothing in the repository tests this.
- For 0x07 and ECC keys the check covers only a fixed hash type. Narrower mistakes are not examined here, for example mishandling SIGHASH_SINGLE for 66-byte ECC keys, whose rows use only no byte, 0x01 and 0x82.

## Prior work

- `FND-032110` counts the hash types of the accepted rows per leaf version and reports the hash types under which no key is accepted at all. In the 0xc2 leaf those are 0x03, 0x81 and 0x82, against 0x01, 0x02 and 0x83 covered. This finding is the other dimension of the same rows.
  - The non-ALL hash types it counts for the 0xc2 leaf occur only with 0x01 and 0x07 keys: rows 3 and 38 under 0x02, rows 4 and 39 under 0x83.
  - The findings overlap, but the fix proposed there can leave this gap open, and the two rows proposed here leave its missing hash types uncovered. Adding those hash types for 0x01 keys alone would close none of this gap; adding them on 0x03 keys would also catch the fixed-SIGHASH_ALL fault shown here.
  - The modelled verifiers show why the split matters. The tested fixed-SIGHASH_ALL mistake, confined to one key type, passes every row only for the 0x03 key.
- `GRV-020748` lists the valid hybrid rows by key type for its Tripwire question, without the hash type. This finding adds the hash type dimension and its consequence.
- `GRV-022328` establishes what each "Invalid SHRINCS signature" row signs, including row 11, the one row that swaps a valid hash type. This extends the check to the P-521 and secp256k1 parts, the 0x07 key and the ECC leaf.
- `GRV-004533` shows on regtest that the node refuses a changed hash type on hybrid keys. That is the node's behaviour; this finding is about the vectors pinning it.
- `GRV-022004` uses the same fixed-value argument for `key_version` on 0x07 keys.
- `GRV-001299` changes the hash type byte of 0xc4 signatures itself, outside the file.
- `FND-024942` and `FND-024760` report other dimensions that are fixed across the same rows: one input; the same amount, lock time and sequence.

## Reproduction

With Node.js 24 and no packages:

    node evidence/scripts/ask4982-hashtype-grid.cjs <p2mr_script_vectors.json at d8b78453> out.json

The vector file is the pinned blob `4e357b50574dc2e5c053ace195c1c0aa7d616b5c` (1,218 lines, 152 rows). The run takes about 70 to 90 seconds. Its output is `evidence/ask4982-grid.txt`.
