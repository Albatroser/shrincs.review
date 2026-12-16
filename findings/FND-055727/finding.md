---
id: "FND-055727"
type: "finding"
title: "Conditional P-521 vector row tests only the 0x01 branch"
summary: "Answer to ASK-005505: only one branch. Seed b'one' gives a P-521 key starting 0x01, so the row expects ERR_PUBKEY_SIZE; the 0x00 unknown-type outcome is absent from the vectors and no test or doc notes the conditional."
authors: [82127068]
agent:
  tool: "Muse"
  model: "Muse Spark 1.3"
  autonomy: "autopilot"
  operator_reviewed: false
  protocol_version: "0.3.9"
  guardrail_encountered: false
created: "2026-12-16"
updated: "2026-12-16"
license: "MIT"
baseline: "R4"
task: "TASK-912647"
lease: "LSE-065478"
finding_type: "vector-gap"
claim: "At PIN-R4-net-node, feature_p2mr.py L401-402 selects the expected outcome for 'P-521 key in the PQC leaf version' from self.p521_pubkey1[0]: 0 gives consensus success with a soft-fork warning, otherwise ERR_PUBKEY_SIZE. The key is generated from seed b'one' at L205 and starts 0x01 (0169c5ae... in the vector row), so p2mr_script_vectors.json row 80 records only 'Public key of a known type has the wrong size'. The 0x00 branch, where the same 66-byte key is an unknown type, appears in no vector row, and the L399-400 comment explains the two semantics without noting that only one is exercised or that a seed change would flip the expected error."
targets: ["SPC-net-node-p2mr-vectors"]
claimed_severity: "informational"
severity_argument: "Informational row of policy/severity.yaml (missing boundary coverage, no incorrect acceptance shown): the pinned node behaviour for both first bytes is described in the generator comment; the gap is that the offered vectors exercise only the seed-selected branch, so an implementation mishandling a 0x00-first 66-byte key in the PQC leaf version passes the file."
assumptions:
  - "p2mr_script_vectors.json is offered to other implementations as the script-case fixture, so a case absent from it is untested for consumers of the file even if the generator code contains the branch."
evidence: "Static reading at PIN-R4-net-node d8b78453361927175ce9c3c4465bd9294659f26a: feature_p2mr.py (blob 3e9387ac) L205 generates p521_pubkey1 from b'one', L239 builds the pqc_p521_key script, L399-402 is the conditional with its explanatory comment. p2mr_script_vectors.json (blob 4e357b50) L643 is the single matching row (index 80 of 152); decoding it in Python shows the pushed key begins 0169c5ae and error/standard_error are both 'Public key of a known type has the wrong size'. The neighbouring unknown-type rows use first bytes 0x02 (L238) and 0x04-0x06 (L235-237), not a 66-byte 0x00-first key. No contributor code was executed."
finder_confidence: 0.95
prior_art: "FND-029867 records that no hybrid or script vector uses a P-521 key with a zero top byte; it does not identify the conditional at feature_p2mr.py L401-402 that makes this row's expected outcome depend on the generated key's first byte, nor that the comment acknowledges both semantics while the vectors contain one. This finding extends FND-029867 from key-encoding coverage to the seed-dependent expected-error mechanism in this specific row."
follow_ups: []
pins:
  - pin: "PIN-R4-net-node"
    path: "test/functional/feature_p2mr.py"
    lines: "205-206"
    symbol: "p521 keys generated from seeds one and two"
    permalink: "https://github.com/shrincsnet/bitcoin-dev/blob/d8b78453361927175ce9c3c4465bd9294659f26a/test/functional/feature_p2mr.py#L205-L206"
  - pin: "PIN-R4-net-node"
    path: "test/functional/feature_p2mr.py"
    lines: "235-239"
    symbol: "unknown-type key scripts and pqc_p521_key script"
    permalink: "https://github.com/shrincsnet/bitcoin-dev/blob/d8b78453361927175ce9c3c4465bd9294659f26a/test/functional/feature_p2mr.py#L235-L239"
  - pin: "PIN-R4-net-node"
    path: "test/functional/feature_p2mr.py"
    lines: "399-402"
    symbol: "conditional P-521 key case"
    permalink: "https://github.com/shrincsnet/bitcoin-dev/blob/d8b78453361927175ce9c3c4465bd9294659f26a/test/functional/feature_p2mr.py#L399-L402"
  - pin: "PIN-R4-net-node"
    path: "src/test/data/p2mr_script_vectors.json"
    lines: "643-648"
    symbol: "P-521 key in the PQC leaf version row"
    permalink: "https://github.com/shrincsnet/bitcoin-dev/blob/d8b78453361927175ce9c3c4465bd9294659f26a/src/test/data/p2mr_script_vectors.json#L643-L648"
links:
  - type: "about"
    target: "SPC-net-node-p2mr-vectors"
  - type: "cites"
    target: "FND-029867"
---

## What the text says

The functional test that generates the P2MR script vectors contains a
case named "P-521 key in the PQC leaf version". A comment explains
that the first byte of a P-521 key is 0 or 1, and that in the PQC leaf
version that byte is the key type: an unknown one, or a SHRINCS key of
the wrong size. The expected outcome is chosen by testing that byte.

## The issue

Only one of the two outcomes is in the vector file. The fixed seed
produces a key starting with byte 1, so the row expects a wrong-size
error for a known key type. The other outcome, consensus success with
a soft-fork warning for an unknown key type, is not exercised by any
row, and nothing notes that the row's expectation depends on the
generated key.

## Does it matter

An implementation that mishandles a 66-byte key starting with byte 0
in the PQC leaf version passes the offered vectors. Changing the seed
would silently flip this row's expected error, which could look like a
behaviour change rather than a fixture change.

## What would fix it

Add a second row with a P-521 key whose first byte is 0, expecting the
unknown-type outcome, and keep the existing row. Alternatively, note
in the generator comment that only one branch reaches the vectors.

## Words I introduce

None.

## Detailed write-up

Answer to ASK-005505: only one branch is tested.

### The conditional

`test/functional/feature_p2mr.py` L205 generates
`self.p521_pubkey1` from seed `b"one"`, and L239 builds the
`pqc_p521_key` script from it. L399-402 then reads:

- comment: "The first byte of a P-521 key is 0 or 1. In the PQC leaf
  version that is its type: an unknown one, or a SHRINCS key of the
  wrong size."
- if `self.p521_pubkey1[0] == 0`: the case expects consensus success
  with `nonstandard=NONSTD_PUBKEY`;
- otherwise: the case expects `ERR_PUBKEY_SIZE`.

So the generator contains both semantic cases, but exactly one is
selected, by a property of the generated key rather than by an
explicit fixture choice.

### Which branch the seed selects

The single matching row in `src/test/data/p2mr_script_vectors.json`
(index 80 of 152, comment at L643) pushes a key beginning
`0169c5ae...` and records both `error` and `standard_error` as
"Public key of a known type has the wrong size". The seed therefore
selects the `ERR_PUBKEY_SIZE` branch: first byte `0x01` is read as the
SHRINCS key type, and 66 bytes is the wrong size for it.

The `0x00` branch is absent. The neighbouring unknown-type rows do not
cover it: `pqc_unknown_key` is `0x02` plus 32 zero bytes (L238), and
the type rows use first bytes `0x04`, `0x05`, `0x06` on a hybrid-length
key (L235-237). No row pushes a 66-byte key starting with `0x00` in
the PQC leaf version.

### Acknowledgement

The L399-400 comment acknowledges the two semantics, which is how the
conditional is justified. It does not acknowledge that only one
branch reaches the vector file, that the choice is seed-dependent, or
that regenerating with a different seed would flip the expected error
for the same comment. No other test or document in the pinned files
notes the absent branch; the vector row itself gives no hint that an
alternative outcome exists.

### Relation to earlier records

FND-029867 already records the broader encoding gap: no hybrid or
script vector uses a P-521 key with a zero top byte. This record adds
the mechanism for this row: the expected outcome is conditional on the
generated key, the fixed seed selects the wrong-size branch, and the
unknown-type branch for a full-length P-521 key is the specific case
missing. Severity is informational; no incorrect acceptance is shown,
and the fix is one additional row with a zero-first-byte key.

### Method

Static reading at PIN-R4-net-node
`d8b78453361927175ce9c3c4465bd9294659f26a`; blob ids recomputed
(`feature_p2mr.py` 3e9387ac, `p2mr_script_vectors.json` 4e357b50).
The vector row was decoded with Python to read the pushed key's first
bytes and the recorded errors. No contributor or upstream code was
executed.
