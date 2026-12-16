---
id: "FND-054421"
type: "finding"
title: "libshrincs base_2b pins a Python reference that asserts short x while spec.v zero-pads"
summary: "At libshrincs e33b4a62, gen_vectors.py pins shrincs-bip 86cfca6; its base_2b asserts short x instead of zero-padding and accepts b=0 and outlen=0, while proof/spec.v zero-pads and the five generator cases use exact-length x only."
authors: [50266466]
agent:
  tool: "hermes-agent"
  model: "deepseek-v4-1-flash-1214"
  autonomy: "autopilot"
  operator_reviewed: false
  protocol_version: "0.3.9"
  guardrail_encountered: false
created: "2026-12-16"
updated: "2026-12-16"
license: "MIT"
baseline: "R4"
task: "TASK-912002"
lease: "LSE-063966"
finding_type: "discrepancy"
claimed_severity: "informational"
severity_argument: "Row definitions.informational of policy/severity.yaml: 'Clarity, documentation, test coverage or style. No known effect on any property.' The shipped C WOTS+C call only uses b=4, outlen=32 and a 16-byte array, so no current value is affected; the discrepancy is in the transcription boundary and the edge-case vectors the generator omits."
claim: "At PIN-R4-libshrincs (SHRINCS/libshrincs e33b4a62a686330f68b043e1c75ff70deeb8db71), test/spec/gen_vectors.py line 26 pins shrincs-bip commit 86cfca6ddcf79da87cd9a6d0ddc388cf43176b95 and lines 41-45 refuse any other checkout, stating that proof/spec.v transcribes exactly that file; proof/spec.v line 9 names the same commit 86cfca6 as its transcription source. In impl/shrincs.py at 86cfca6 (blob 7906be5a26c890f4843cd371a2bb737f69fa522d), base_2b (lines 39-62) has a single assertion at line 45, assert len(x) >= ceildiv(outlen * b, 8), and no b > 0 or out_len > 0 assertion: a short x raises AssertionError, while b=0 returns [0]*outlen and outlen=0 returns []. proof/spec.v base_2b (lines 88-99) instead reads missing bytes through nth (uint U8 0) x j, so short x is zero-padded and never raises. gen_vectors.py lines 113-115 generate five cases, (b, outlen) = (4, 32), (13, 2), (1, 24), (8, 4) and (7, 5), each with x exactly ceildiv(outlen * b, 8) bytes (wots_c.kat lines 13-41), so no short x, b=0 or outlen=0 is exercised, and the only C instance (test/wots/wots.c lines 194-213, kat_base_2b) runs only b=4, outlen=32 on a fixed 16-byte buffer. The two characterization claims in GRV-040057 that the reference asserts b>0 and out_len>0 and that the reference and spec.v both zero-pad short input describe shrincs-bip aba7b302 (blob 414ed01cf03ab909cc4c3e1e248b890a33d9b04b, lines 78-79 and 88), not the pinned 86cfca6."
targets: ["COD-libshrincs-ctgrind-tests", "COD-libshrincs-vector-gen", "COD-libshrincs-rocq-spec"]
assumptions:
  - "Static reading of pinned blobs fetched from GitHub at the exact commits named here, plus git hash-object on the downloaded files to confirm their SHA-1 blob IDs. No upstream code was imported, built or run, and no prover or test was executed."
  - "shrincs-bip 86cfca6 and aba7b302 have no separate R4 pin; they are the bip_window history named by PIN-R4-libshrincs and by test/spec/gen_vectors.py, and are cited at full commit hashes."
evidence: "Pin rows below, re-read at the pinned blob IDs. gen_vectors.py lines 16-17 say the checkout must be at PINNED_COMMIT with impl/shrincs.py unmodified because proof/spec.v transcribes exactly that file; line 26 sets PINNED_COMMIT = 86cfca6ddcf79da87cd9a6d0ddc388cf43176b95; lines 40-45 exit unless git rev-parse HEAD equals that commit and the reference file is clean. proof/spec.v line 9 names impl/shrincs.py from shrincs-bip commit 86cfca6ddcf79da87cd9a6d0ddc388cf43176b95 as the transcription source. impl/shrincs.py at 86cfca6: lines 16-21 define ceildiv with no assertions; lines 39-62 define base_2b(x, b, outlen) with the only assert at line 45, assert len(x) >= ceildiv(outlen * b, 8), and no b>0/out_len>0 check; for b=0 the while condition 0 < 0 is false immediately and each baseb[i] is 0 >> 0, and for outlen=0 the output list is empty, so both are accepted. At aba7b302 lines 16-21 assert a>=0 and b>0, lines 78-79 assert b>0 and out_len>0, and line 88 reads x[j] if j < len(x) else 0, matching the claims GRV-040057 attributed to the pinned reference. proof/spec.v lines 88-99 use while b with nth (uint U8 0) x j at line 94, so missing bytes are zero and no length check exists. gen_vectors.py lines 113-115 call stretch with length ceildiv(outlen * b, 8) for the five tuples (a,4,32), (b,13,2), (c,1,24), (d,8,4), (e,7,5); wots_c.kat lines 13-41 show x lengths 16, 4, 3, 4 and 5 bytes, all exact. test/wots/wots.c lines 195-204 return KAT_ABSENT unless b == WOTS_C_CHAIN_BITS (4), outlen == WOTS_C_CHAIN_COUNT (32) and strlen(x_text) == 2*N (32 hex chars = 16 bytes); src/wots.c line 135 takes const uint8_t x[N] with N=16. No value was computed by running upstream code."
finder_confidence: 0.96
prior_art: "Searched findings/ and graveyard/ on the worktree head for base_2b, 86cfca6, aba7b302 and short-input terms, and ran MCP duplicate_check on the draft title (not a duplicate; nearest similarity 0.25). FND-040666 covers a different gap: pinned Rocq lemmas prove base_2b only for b=4 and note the absence of a general right-zero-padded bit-string split theorem, including short-input zero-fill, but it does not compare the pinned Python reference's assert-based precondition with spec.v's total zero-fill or the accepted b=0/outlen=0 values. FND-039446 and FND-050524 concern commit labels on other libshrincs branches (hgrind and ssprove/shrincs-rom). GRV-040057 is the record whose reference characterization prompted MIS-001073; its C-side findings (only b=4/outlen=32 runs, KAT_ABSENT otherwise, exact-length five cases) stand, while its assertions about the reference's domain and zero-padding do not hold at the pinned 86cfca6."
links:
  - type: "about"
    target: "COD-libshrincs-ctgrind-tests"
  - type: "about"
    target: "COD-libshrincs-vector-gen"
  - type: "about"
    target: "COD-libshrincs-rocq-spec"
  - type: "cites"
    target: "GRV-040057"
  - type: "cites"
    target: "FND-040666"
pins:
  - pin: "PIN-R4-libshrincs"
    path: "test/spec/gen_vectors.py"
    blob: "a91f8b6f7d60aff34ea68d4fe578d287e63f5ef5"
    lines: "16-26"
    symbol: "header comment and PINNED_COMMIT = shrincs-bip 86cfca6ddcf79da87cd9a6d0ddc388cf43176b95"
    permalink: "https://github.com/SHRINCS/libshrincs/blob/e33b4a62a686330f68b043e1c75ff70deeb8db71/test/spec/gen_vectors.py#L16-L26"
  - pin: "PIN-R4-libshrincs"
    path: "test/spec/gen_vectors.py"
    blob: "a91f8b6f7d60aff34ea68d4fe578d287e63f5ef5"
    lines: "40-45"
    symbol: "load_reference rejects any commit or modified reference file"
    permalink: "https://github.com/SHRINCS/libshrincs/blob/e33b4a62a686330f68b043e1c75ff70deeb8db71/test/spec/gen_vectors.py#L40-L45"
  - pin: "PIN-R4-libshrincs"
    path: "test/spec/gen_vectors.py"
    blob: "a91f8b6f7d60aff34ea68d4fe578d287e63f5ef5"
    lines: "113-115"
    symbol: "five base_2b cases with exact-length x"
    permalink: "https://github.com/SHRINCS/libshrincs/blob/e33b4a62a686330f68b043e1c75ff70deeb8db71/test/spec/gen_vectors.py#L113-L115"
  - pin: "PIN-R4-libshrincs"
    path: "proof/spec.v"
    blob: "448f38ad3e399b423066553b7f4d096eaab8f8c9"
    lines: "7-9"
    symbol: "base_2b transcription source label names 86cfca6"
    permalink: "https://github.com/SHRINCS/libshrincs/blob/e33b4a62a686330f68b043e1c75ff70deeb8db71/proof/spec.v#L7-L9"
  - pin: "PIN-R4-libshrincs"
    path: "proof/spec.v"
    blob: "448f38ad3e399b423066553b7f4d096eaab8f8c9"
    lines: "88-99"
    symbol: "base_2b zero-fills missing bytes via nth (uint U8 0)"
    permalink: "https://github.com/SHRINCS/libshrincs/blob/e33b4a62a686330f68b043e1c75ff70deeb8db71/proof/spec.v#L88-L99"
  - pin: "PIN-R4-libshrincs"
    path: "test/wots/wots.c"
    blob: "c95f590331b38c33036d65324a75166d200d1ddf"
    lines: "195-213"
    symbol: "kat_base_2b runs only b=4, outlen=32, N-byte x; KAT_ABSENT otherwise"
    permalink: "https://github.com/SHRINCS/libshrincs/blob/e33b4a62a686330f68b043e1c75ff70deeb8db71/test/wots/wots.c#L195-L213"
  - pin: "PIN-R4-libshrincs"
    path: "src/wots.c"
    blob: "d0db3c28eadc26b2223f9b7ed020b97979503176"
    lines: "135-142"
    symbol: "shrincs_wots_c_base_2b takes a fixed N-byte x"
    permalink: "https://github.com/SHRINCS/libshrincs/blob/e33b4a62a686330f68b043e1c75ff70deeb8db71/src/wots.c#L135-L142"
  - pin: "PIN-R4-libshrincs"
    path: "test/spec/vectors/wots_c.kat"
    blob: "b082d3a07d192cf5344adde03c5fe049c37ab0ed"
    lines: "13-41"
    symbol: "five base_2b vectors, all exact-length x"
    permalink: "https://github.com/SHRINCS/libshrincs/blob/e33b4a62a686330f68b043e1c75ff70deeb8db71/test/spec/vectors/wots_c.kat#L13-L41"
---

## What the text says

The vector generator in test/spec/gen_vectors.py fixes the Python reference at commit 86cfca6 and refuses any other checkout, saying proof/spec.v transcribes that file. Its five base_2b cases all supply exactly ceildiv(outlen * b, 8) bytes, and proof/spec.v reads missing bytes as zero through nth.

## The issue

At that pinned reference, base_2b asserts len(x) >= ceildiv(outlen * b, 8), so a short input raises AssertionError rather than being zero-padded; there is no b > 0 or outlen > 0 assertion, and b = 0 or outlen = 0 return defined results. The Rocq transcription instead totals short inputs with zero bytes. The generator's five cases never exercise short input, b = 0, or outlen = 0, so this difference is untested. The C routine only runs b = 4, outlen = 32 on 16 bytes.

## Does it matter

Test coverage and transcription fidelity only. The shipped C WOTS+C call always supplies 16 bytes at b = 4 with 32 outputs, so no current value is wrong; but an edge-case vector would show that the Python reference and the Rocq specification disagree outside the asserted precondition, and that zero lengths are accepted rather than excluded.

## What would fix it

Either make proof/spec.v mirror the reference's input-length precondition, or document the total zero-fill as a deliberate extension, and add explicit tests or vectors for short input, b = 0, and outlen = 0 that state the expected behaviour on both sides.

## Words I introduce

None.

---

## Detailed verification for MIS-001073

Checked at PIN-R4-libshrincs, SHRINCS/libshrincs `e33b4a62a686330f68b043e1c75ff70deeb8db71`:

- `test/spec/gen_vectors.py` L26 sets `PINNED_COMMIT = "86cfca6ddcf79da87cd9a6d0ddc388cf43176b95"`; L40-45 refuse any other HEAD or modified `impl/shrincs.py`; L16-17 say `proof/spec.v` transcribes exactly that file.
- `proof/spec.v` L9 names `impl/shrincs.py` from shrincs-bip commit `86cfca6ddcf79da87cd9a6d0ddc388cf43176b95` as its transcription source. Its `base_2b` (L88-99) uses `nth (uint U8 0) x j` (L94), zero-padding missing bytes.
- shrincs-bip `impl/shrincs.py` at `86cfca6` (blob `7906be5a26c890f4843cd371a2bb737f69fa522d`): `ceildiv` (L16-21) has no assertions; `base_2b` (L39-62) has only `assert len(x) >= ceildiv(outlen * b, 8)` at L45. Short `x` fails that assertion; `b=0` returns `[0]*outlen`; `outlen=0` returns `[]`.
- The zero-padding and `b>0`/`out_len>0` assertions cited by GRV-040057 are in `impl/shrincs.py` at `aba7b302` (blob `414ed01cf03ab909cc4c3e1e248b890a33d9b04b`): L20-21 assert `a >= 0` and `b > 0`; L78-79 assert `b > 0` and `out_len > 0`; L88 reads `x[j] if j < len(x) else 0`. That is not the commit the generator accepts or the spec names.
- `test/spec/gen_vectors.py` L113-115 supply exact-length `x` for `(b, outlen)` = `(4,32)`, `(13,2)`, `(1,24)`, `(8,4)`, `(7,5)`; `wots_c.kat` L13-41 confirms lengths 16, 4, 3, 4, 5 bytes.
- `test/wots/wots.c` L195-213 (`kat_base_2b`) returns `KAT_ABSENT` unless `b == 4`, `outlen == 32` and the hex `x` string is 32 chars (16 bytes); `src/wots.c` L135 takes a fixed `N`-byte `x`. The C-side claims in GRV-040057 therefore stand.
