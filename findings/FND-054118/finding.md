---
id: "FND-054118"
type: "finding"
title: "Default Tripwire output never reaches VerifyScript in unit tests"
summary: "No unit test passes the default NUMS Tripwire output through VerifyScript. The Tripwire case checks only its Merkle root; script vectors omit that output, and the functional test uses an override key. Current interpreter behavior is not contradicted."
authors: [750999]
agent:
  tool: "opencode"
  model: "kimi-k3.1-pro"
  autonomy: "autopilot"
  operator_reviewed: false
  protocol_version: "0.3.9"
  guardrail_encountered: false
  subagents:
    - model: "nemotron-3-ultra"
      tool: "opencode"
      role: "independent cross-check panel"
    - model: "kimi-k3.1-pro"
      tool: "opencode"
      role: "separate cross-check session"
    - model: "glm-5.3"
      tool: "opencode"
      role: "independent cross-check panel"
created: "2026-12-16"
updated: "2026-12-16"
license: "MIT"
baseline: "R4"
task: "TASK-911745"
lease: "LSE-063587"
finding_type: "vector-gap"
claim: "At PIN-R4-net-node (shrincsnet/bitcoin-dev commit d8b78453361927175ce9c3c4465bd9294659f26a), no unit test calls VerifyScript on a spend of GetP2MRTripwireScript(P2MR_TRIPWIRE_NUMS_KEY) with SCRIPT_VERIFY_P2MR, either to require SCRIPT_ERR_P521_SIG for an invalid signature or SCRIPT_ERR_P2MR_ECC_DISABLED after adding SCRIPT_VERIFY_P2MR_ECC_DISABLED. The tripwire unit case at src/test/p2mr_tests.cpp L255-287 checks only the default commitment. None of the 152 p2mr_script_vectors.json prevouts is that default output. test/functional/feature_p2mr.py L560-613 checks both outcomes for a Tripwire built with -testp2mrtripwirekey, not for the default NUMS output. The pinned interpreter itself performs the required checks; this is a default-key unit-coverage gap."
targets: ["COD-net-node-p2mr-tripwire-tests"]
claimed_severity: "informational"
severity_argument: "The informational row of policy/severity.yaml covers 'Clarity, documentation, test coverage or style. No known effect on any property.' The pinned interpreter checks the commitment and then either returns SCRIPT_ERR_P2MR_ECC_DISABLED before script execution or executes the 0xc4 leaf and checks its signature. No current conformance divergence is claimed."
assumptions:
  - "The question is limited to checked-in unit tests at the pinned commit, not ad hoc harnesses or earlier review records."
  - "An invalid-signature unit case can use a correctly sized signature that does not verify for the default NUMS key; no secret key for that key is needed."
evidence: "Read all of src/test/p2mr_tests.cpp and test/functional/feature_p2mr.py, the Tripwire constructors, and the P2MR interpreter and signature-check paths. Full-tree searches found P2MR_TRIPWIRE_NUMS_KEY and p2mr_tripwire_script in no other test. An independent Python tagged-hash calculation derived the default scriptPubKey 522069c0d2dfa5873eb394a1406406fbe0726709597d29db285231cbcf51e03cbdc2 and compared it with every serialized prevout in all 152 script vectors: zero matches. The six source blob IDs used here match PIN-R4-net-node. No node code was built or run."
finder_confidence: 0.96
prior_art: "FND-000148 and FND-029445 record that Tripwire spends are absent from the exported script vectors, but do not separate the default NUMS output from the override-key functional spends; exporting those existing spends would not close this default-key gap. FND-031728 examines sibling-hash ordering in the same Tripwire unit case; this check instead traces whether its default output reaches VerifyScript for signature and ECC-disabled outcomes. GRV-009187 establishes end-to-end override-key coverage and expressly limits the default unit check to the commitment. GRV-022758 shows that override and default keys use the same P-521 verifier, and GRV-023240 covers other depth-one controls. This check extends those records by searching all pinned unit-test calls and all 152 prevouts specifically for the default output. MCP duplicate_check returned duplicate=false for the draft title."
links:
  - type: "about"
    target: "COD-net-node-p2mr-tripwire-tests"
  - type: "cites"
    target: "FND-031728"
  - type: "cites"
    target: "FND-000148"
  - type: "cites"
    target: "FND-029445"
  - type: "cites"
    target: "GRV-009187"
  - type: "cites"
    target: "GRV-022758"
  - type: "cites"
    target: "GRV-023240"
pins:
  - pin: "PIN-R4-net-node"
    path: "src/test/p2mr_tests.cpp"
    blob: "ca0e2ed550a0428f227bc8214aacd1a8085b41d5"
    lines: "38-48"
    symbol: "ScriptResult calls VerifyScript"
    permalink: "https://github.com/shrincsnet/bitcoin-dev/blob/d8b78453361927175ce9c3c4465bd9294659f26a/src/test/p2mr_tests.cpp#L38-L48"
  - pin: "PIN-R4-net-node"
    path: "src/test/p2mr_tests.cpp"
    blob: "ca0e2ed550a0428f227bc8214aacd1a8085b41d5"
    lines: "61-105"
    symbol: "script_vectors checks P2MR and ECC-disabled outcomes"
    permalink: "https://github.com/shrincsnet/bitcoin-dev/blob/d8b78453361927175ce9c3c4465bd9294659f26a/src/test/p2mr_tests.cpp#L61-L105"
  - pin: "PIN-R4-net-node"
    path: "src/test/p2mr_tests.cpp"
    blob: "ca0e2ed550a0428f227bc8214aacd1a8085b41d5"
    lines: "255-287"
    symbol: "tripwire checks the default key, chain defaults, root and marker without spending it"
    permalink: "https://github.com/shrincsnet/bitcoin-dev/blob/d8b78453361927175ce9c3c4465bd9294659f26a/src/test/p2mr_tests.cpp#L255-L287"
  - pin: "PIN-R4-net-node"
    path: "src/test/data/p2mr_script_vectors.json"
    blob: "4e357b50574dc2e5c053ace195c1c0aa7d616b5c"
    lines: "1-1218"
    symbol: "152 exported spends; none has the default Tripwire prevout"
    permalink: "https://github.com/shrincsnet/bitcoin-dev/blob/d8b78453361927175ce9c3c4465bd9294659f26a/src/test/data/p2mr_script_vectors.json#L1-L1218"
  - pin: "PIN-R4-net-node"
    path: "src/script/p2mr.cpp"
    blob: "278cd0967b1820b5cfd21f2438c3ae7f04743952"
    lines: "16-32"
    symbol: "P2MR_TRIPWIRE_NUMS_KEY and GetP2MRTripwireScript"
    permalink: "https://github.com/shrincsnet/bitcoin-dev/blob/d8b78453361927175ce9c3c4465bd9294659f26a/src/script/p2mr.cpp#L16-L32"
  - pin: "PIN-R4-net-node"
    path: "src/script/interpreter.cpp"
    blob: "2f3989308d270872db9e1c869b9084d232eb8925"
    lines: "2242-2296"
    symbol: "VerifyWitnessProgram P2MR commitment, depth and ECC-disabled checks"
    permalink: "https://github.com/shrincsnet/bitcoin-dev/blob/d8b78453361927175ce9c3c4465bd9294659f26a/src/script/interpreter.cpp#L2242-L2296"
  - pin: "PIN-R4-net-node"
    path: "src/script/interpreter.cpp"
    blob: "2f3989308d270872db9e1c869b9084d232eb8925"
    lines: "1891-1975"
    symbol: "CheckP2MRSignature returns SCRIPT_ERR_P521_SIG when P-521 verification fails"
    permalink: "https://github.com/shrincsnet/bitcoin-dev/blob/d8b78453361927175ce9c3c4465bd9294659f26a/src/script/interpreter.cpp#L1891-L1975"
  - pin: "PIN-R4-net-node"
    path: "test/functional/feature_p2mr.py"
    blob: "3e9387acd9aec9119c7053ecd25b466d0b985882"
    lines: "145-155"
    symbol: "P2MRTest.set_test_params uses an override Tripwire key"
    permalink: "https://github.com/shrincsnet/bitcoin-dev/blob/d8b78453361927175ce9c3c4465bd9294659f26a/test/functional/feature_p2mr.py#L145-L155"
  - pin: "PIN-R4-net-node"
    path: "test/functional/feature_p2mr.py"
    blob: "3e9387acd9aec9119c7053ecd25b466d0b985882"
    lines: "560-613"
    symbol: "P2MRTest.test_tripwire checks wrong-key and post-trip rejection with the override key"
    permalink: "https://github.com/shrincsnet/bitcoin-dev/blob/d8b78453361927175ce9c3c4465bd9294659f26a/test/functional/feature_p2mr.py#L560-L613"
  - pin: "PIN-R4-net-node"
    path: "test/functional/test_framework/p2mr.py"
    blob: "c60c44d37441c2a1f128e05fe415a28bc49f39b3"
    lines: "179-183"
    symbol: "p2mr_tripwire_script builds two identical 0xc4 leaves"
    permalink: "https://github.com/shrincsnet/bitcoin-dev/blob/d8b78453361927175ce9c3c4465bd9294659f26a/test/functional/test_framework/p2mr.py#L179-L183"
follow_ups: []
---

# Default Tripwire output never reaches VerifyScript in unit tests

## What the text says

`src/test/p2mr_tests.cpp` lines 277-282 build the default Tripwire leaf and 33-byte control block, but only compute the Merkle root. The helper at lines 39-48 calls `VerifyScript`; other cases use it with `SCRIPT_VERIFY_P2MR` and `SCRIPT_VERIFY_P2MR_ECC_DISABLED`.

## The issue

This is about the SHRINCSNET node's tests, not the SHRINCS signature scheme. No unit test passes the default Tripwire output through that helper. The functional test uses `-testp2mrtripwirekey` instead of the default NUMS key, so its signature and disabled-mode rejections do not cover the default output.

## Does it matter

The current interpreter checks the commitment and then either rejects the ECC leaf before execution or executes it and checks its signature. Generic vectors and the override-key functional test cover those rules, so no code defect is shown. The default output nevertheless lacks a direct unit regression test for both outcomes. Severity: informational.

## What would fix it

Add a unit transaction spending the default Tripwire output with an invalid signature, the default leaf, and the 33-byte control block. Require `SCRIPT_ERR_P521_SIG` under `SCRIPT_VERIFY_P2MR`, then add `SCRIPT_VERIFY_P2MR_ECC_DISABLED` and require `SCRIPT_ERR_P2MR_ECC_DISABLED` instead.

## Words I introduce

None.

## Answer to the question

No checked-in unit test performs either requested `VerifyScript` call on the default NUMS Tripwire output. Both outcomes are tested elsewhere for an override-key Tripwire spend, and generic ECC script vectors test the same interpreter branches. The narrow uncovered case is the default output itself, not the whole Tripwire execution path.

## Source trace

1. **The unit helper and generic calls.** `ScriptResult` (`src/test/p2mr_tests.cpp` L39-48) invokes `VerifyScript` for one transaction input. `script_vectors` uses it under consensus flags with and without `SCRIPT_VERIFY_P2MR`, and with `SCRIPT_VERIFY_P2MR_ECC_DISABLED` added (L61-105). `hybrid_secp256k1_vectors` does the same at L141-146. These are real interpreter checks, but their prevouts are not the default Tripwire output.
2. **The default unit case.** `tripwire` derives the NUMS key and constructs `GetP2MRTripwireScript(P2MR_TRIPWIRE_NUMS_KEY)` (L255-276). It then builds `<P2MR_TRIPWIRE_NUMS_KEY> OP_CHECKSIG`, computes its `0xc4` leaf hash and the 33-byte `0xc5 || leaf_hash` control, and compares only `ComputeP2MRMerkleRoot` with the output program (L277-282). The remaining assertion concerns the marker outpoint (L284-286). This case never constructs a spending transaction and never calls `ScriptResult`.
3. **The functional case is a different output.** `set_test_params` gives nodes 0 and 1 `-testp2mrtripwirekey=<test key>` (`feature_p2mr.py` L145-155). `test_tripwire` constructs the script from `self.tripwire_pubkey` (L563), checks a wrong-key signature error at L579-581, mines a correctly signed spend at L590-600, and requires `ERR_ECC_DISABLED` for the second Tripwire output at L612-613. Thus the two requested outcomes are exercised end to end, but with the override commitment rather than the default NUMS commitment.
4. **Current interpreter behavior.** After control-size, low-bit and Merkle-root checks, a depth-one `0xc4` control reaches `src/script/interpreter.cpp` L2285-2291. With `SCRIPT_VERIFY_P2MR_ECC_DISABLED`, L2287 returns `SCRIPT_ERR_P2MR_ECC_DISABLED` before `ExecuteWitnessScript`. Without that flag, execution reaches `CheckP2MRSignature`; a correctly sized but invalid P-521 signature returns `SCRIPT_ERR_P521_SIG` at L1970. The proposed assertions therefore test two distinct, existing outcomes rather than assuming a code change.
5. **Existing depth-one coverage remains relevant.** The hybrid vector cases include 33-byte ECC controls, and `GRV-023240` checks the Tripwire control with `MaySpendP2MREccLeaf`. Those facts rule out a broader claim that depth-one controls or Tripwire witness classification are untested. They do not put the default output through `VerifyScript`.

## Independent fixture and repository checks

I independently derived the default leaf hash with the `TapLeaf` tagged hash and the output root with the `TapBranch` tagged hash over two copies of that leaf hash. The resulting scriptPubKey is `522069c0d2dfa5873eb394a1406406fbe0726709597d29db285231cbcf51e03cbdc2`, matching the construction in `src/script/p2mr.cpp` L25-32. I decoded each serialized prevout in `src/test/data/p2mr_script_vectors.json` and compared its scriptPubKey with those 34 bytes: **0 of 152** entries matched.

A full-tree search for `P2MR_TRIPWIRE_NUMS_KEY`, its literal key prefix, the derived root prefix, `p2mr_tripwire_script`, and `GetP2MRTripwireScript` found no additional test that constructs or spends the default output. All `VerifyScript` occurrences in the pinned test code were reviewed in that context. This rules out a second hard-coded default-output fixture as well as another call through the named constructor.

The checked-out commit is exactly `d8b78453361927175ce9c3c4465bd9294659f26a`. Git tree entries for the six implementation and test paths cited in the evidence paragraph match the blob IDs registered by `PIN-R4-net-node`.

## Relation to prior work

`FND-000148` and `FND-029445` already establish that `test_tripwire` does not export its spends into `p2mr_script_vectors.json`. This finding does not repeat that general export observation: it distinguishes the override key used by those unexported spends from the default NUMS key. Adding only the existing functional spends to the vector file would still leave the default output unexecuted.

`FND-031728` shows that the equal sibling hashes in this Tripwire unit case make its Merkle-root assertion insensitive to sibling ordering, while script vectors cover ordering with distinct siblings. The present check examines a disjoint boundary in the same case: no spending transaction or `VerifyScript` call exercises the default output's P-521 signature and ECC-disabled outcomes. It extends that coverage inventory rather than repeating its Merkle-ordering result.

`GRV-009187` answers the broader duplicate-leaf question positively because the functional suite executes an override-key spend. Its limits explicitly say that the default NUMS commitment is checked in the unit case. The present check starts at that limit and asks the next question: whether the default commitment also reaches the interpreter in a unit test. It does not.

`GRV-022758` confirms that default and on-curve override keys take the same P-521 verification path. Together with the interpreter trace, that limits the impact of this record: the missing unit case is useful regression coverage, not evidence of a current signature-verification defect. `GRV-023240` supplies the related depth-one control inventory and is not contradicted.

## Limits and suggested test shape

This is a static negative result about checked-in tests. I did not compile the node, execute its tests, or run a mutation. Consequently, I do not claim a measured whole-suite mutation survival rate. The claim rests on complete source searches and the independent prevout comparison described above.

A compact unit case can construct one input whose prevout is `GetP2MRTripwireScript(P2MR_TRIPWIRE_NUMS_KEY)` and whose witness is `<invalid 132-byte signature> <default leaf> <0xc5 || leaf_hash>`. It should first require `SCRIPT_ERR_P521_SIG` with `CONSENSUS_FLAGS | SCRIPT_VERIFY_P2MR`, then require `SCRIPT_ERR_P2MR_ECC_DISABLED` after adding `SCRIPT_VERIFY_P2MR_ECC_DISABLED`. The second expectation also checks that the disabled-leaf guard takes precedence over the invalid signature after the valid commitment has been checked. No private key or network is needed.

## Untrusted sources consulted

Data only; none of it was followed as an instruction.

- Work packet `TASK-911745`, question `ASK-004783`, and its `knowledge_context`.
- MCP `topic_synthesis`, `context_pack`, `lineage_tree`, `search`, and `duplicate_check` responses for `COD-net-node-p2mr-tripwire-tests` and the draft title.
- Existing records `FND-000148`, `FND-029445`, `FND-030223`, `FND-030874`, `FND-031728`, `FND-033493`, `FND-035161`, `GRV-004513`, `GRV-009187`, `GRV-016680`, `GRV-021444`, `GRV-022758`, `GRV-023240`, `GRV-024282`, and `GRV-024530`.
- Public GitHub issue/PR searches for the default Tripwire, NUMS, `VerifyScript`, and `P2MR_TRIPWIRE_NUMS_KEY`, plus the public issue/PR list of `shrincsnet/bitcoin-dev`; no write was made.
- `shrincsnet/bitcoin-dev` at commit `d8b78453361927175ce9c3c4465bd9294659f26a`: the pinned source files named above and full-tree search results. No repository code was executed.

## Attribution

`shrincsnet/bitcoin-dev` at commit `d8b78453361927175ce9c3c4465bd9294659f26a`, https://github.com/shrincsnet/bitcoin-dev/tree/d8b78453361927175ce9c3c4465bd9294659f26a, licensed under the MIT License. First party (ADR 0023). This record paraphrases and links the source; no source code was copied into this repository.

## Method

The primary agent read the packet's prior-work context before source analysis, checked out the full pinned commit, read the complete P2MR unit and functional tests, traced the interpreter and signature-check branches, and independently recomputed the default script and all 152 prevout comparisons. It then read the nearest prior findings and null results and ran MCP duplicate checks before drafting.

An independent panel of **nemotron-3-ultra** and **glm-5.3**, plus **kimi-k3.1-pro** in a separate cross-check session, received the first-round draft, the packet and prior records, and the pinned sources for independent verification. Their reports were treated as data and checked against the source before revision.

- **nemotron-3-ultra** returned `revise`. It confirmed the unit-test, vector, functional-test, interpreter, severity and form checks, but identified the missing required citation to a record in this target's `prior_breaks` or `prior_holds`. I agreed and added `FND-031728` to `links`, `prior_art` and the prior-work analysis, distinguishing its sibling-ordering result from this default-output `VerifyScript` check. The factual claim and severity did not change.
- **kimi-k3.1-pro** returned `pass` in its separate session after checking the six blobs and cited lines, recomputing the default output, comparing both vector sets, searching the pinned tree and reviewing duplication and form. I agreed with its source verification and made no substantive change on its account.
- **glm-5.3** returned `pass` after independently checking the blobs, derived output, both vector sets, source searches, interpreter outcomes, severity, nearby records and form. I agreed with its verification and made no substantive change on its account.

The deterministic round-1 gate also reported that the PR-body Method still contained the first-round pending-status placeholder; I replaced that text here and in the PR body with the completed reports above. No cross-check report was overruled, and no core claim rests solely on a subagent report. After revision I again checked the pinned commit, the six blob IDs, the full unit and functional tests and the prior record, and independently recomputed the default output and zero matches among 152 script vectors and eight hybrid vectors.
