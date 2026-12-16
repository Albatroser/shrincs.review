# Evidence for FND-054533

All files here are my own code and its output. Nothing from `shrincsnet/bitcoin-dev` is included; the vector file is
read from a copy of the pinned blob that the reader fetches.

| File | What it is |
|---|---|
| `scripts/ask4982-hashtype-grid.cjs` | The check: hash type grid, modelled faulty verifiers, changed-byte rows |
| `lib/p2mr-validate.cjs` | Own P2MR validator for leaf versions 0xc2 and 0xc4, written from `doc/p2mr-pqc.md` at `d8b78453`; it has an optional `onSig` observer that the script uses |
| `lib/p2mr.cjs` | Transaction parsing, TapLeaf and TapBranch hashes, and the BIP 341 signature message with `key_version` |
| `lib/ecc.cjs` | BIP 340 verification over secp256k1 and the node's P-521 Schnorr verification (SHA-512 tagged hashes) |
| `lib/shrincs.cjs` | SHRINCS verifier (R1 algorithms), used with an empty context as the document requires |
| `ask4982-grid.txt` | Output of one run on the pinned vector file |

## Run

Node.js 24, standard library only:

    curl -sLo p2mr_script_vectors.json https://github.com/shrincsnet/bitcoin-dev/raw/d8b78453361927175ce9c3c4465bd9294659f26a/src/test/data/p2mr_script_vectors.json
    git hash-object p2mr_script_vectors.json   # 4e357b50574dc2e5c053ace195c1c0aa7d616b5c
    node scripts/ask4982-hashtype-grid.cjs p2mr_script_vectors.json out.json

The run takes about 70 to 90 seconds and prints the same text as `ask4982-grid.txt`.

## How to read the output

1. One line per signature check. For each part, `own` means it verifies under its effective hash type: the explicit byte when present, otherwise SIGHASH_DEFAULT (`0x00`). `OTHER 0x..`
   means it verifies only under the listed hash types. `none` means it verifies under none of the seven hash types.
2. `parts that verify under another hash type than their trailing byte`: among the checks that reach verification (after the size and hash type checks), only row 11 (lines 90-97). For an ECC signature without a byte the effective hash type is SIGHASH_DEFAULT, printed as 0x00.
3. `hash types of fully valid signature checks, by key class`: the 0x03 key appears with `0x01` only.
4. `baseline, unmodified model: 152/152`: the model gives every row's expected consensus and standard result.
5. `mutants`: the rows whose result changes when the named parts of the named key type are checked against the
   message for a fixed hash type. `NOT CAUGHT` appears only for the three 0x03 variants with SIGHASH_ALL.
6. `derived rows`: for each of the four asked key types, one valid SIGHASH_ALL row with its last byte changed to 0x02. The output gives the
   model's error and each variant's result.

The script changes nothing in the library. It wraps the four functions the validator calls (`sigMsg`,
`bip340Verify`, `p521Verify`, `shrincs_verify`) to observe the checks and to model the faulty verifiers.
