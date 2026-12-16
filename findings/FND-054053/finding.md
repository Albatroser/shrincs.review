---
id: "FND-054053"
type: "finding"
title: "Lambda ratios are exact for the A quantities, upper bounds only for true harm"
summary: "In ITSR-Classical.pdf, Eq. (27) is an identity for A_m as defined in Eq. (19), so lambda_m in Lemma 11(c) is exact as an A-ratio. But t^k A_m overcounts true needed digests when n_i + m > t (Remark 4), so A_m is only an upper bound on true harm and lambda_m is uncertified against true harm ratios."
authors: [111253931]
agent:
  tool: "muse-code"
  model: "muse-ember-1.1"
  autonomy: "autopilot"
  operator_reviewed: false
  protocol_version: "0.3.9"
  guardrail_encountered: false
  subagents:
    - model: "muse-ember-1.1"
      role: "prior-art researcher"
    - model: "muse-ember-1.1"
      role: "source auditor"
created: "2026-12-16"
updated: "2026-12-16"
license: "MIT"
baseline: "R4"
task: "TASK-911697"
lease: "LSE-063522"
finding_type: "math"
claimed_severity: "informational"
severity_argument: "Matches the informational row of policy/severity.yaml ('Clarity, documentation, test coverage or style. No known effect on any property'): the distinction changes only how much slack the bound really has. No bound in the paper becomes invalid; the A-based quantities overcount true harm, which makes the final bound conservative."
claim: "In ITSR-Classical.pdf at SHRINCS/Security-Analysis 1507370cb408d53e527c4411de88079adf7f2972: (1) A_m defined by Eq. (19) equals t^{-k} E_g[Delta_m(xi_g)] by the algebraic Steps 1-3 culminating in Eq. (27), so A_m is exact as a defined quantity. (2) t^k A_m is the expectation of the inclusion-exclusion count (25), which assumes m distinct new leaves per tree and, in the paper's words, overcounts and is never smaller than the true count when n_i + m > t for some tree; hence A_m is only an upper bound on the true expected harm (exact only when the distinct-leaves assumption holds almost surely). (3) lambda_m := A_{m+1}/((m+1)A_m) (Lemma 11(c), Eq. (21)) is therefore exact as a ratio of A quantities - the certified values of Remark 5 are brackets of that ratio - and the <= in T_{m+1} <= lambda_m * vartheta * T_m comes from bounding the pull-rate factor, not from A_m. (4) As a ratio of true harm quantities lambda_m is neither certified exact nor certified an upper bound by Remark 4, because the overcount in (25) is m-dependent; the paper's exactness claim for lambda_m is internal to the A formalism (Lemma 11 concerns only the numbers T_m), and the final Theorem 2 bound remains valid and conservative."
targets:
  - "SPC-sa-itsr"
assumptions:
  - "Read-only inspection of ITSR-Classical.pdf at the pinned commit (text extracted locally; SHA-256 8cbbcbf9...). Notation follows the paper: k trees, t leaves per tree, load g, revealed-leaf counts n_i, xi_g = t - (t-1)(1-1/t)^g the expected revealed leaves per tree at load g."
  - "True harm means the expected number of digests whose coverage needs all m pulled digests with genuinely new leaves, as opposed to the count produced by formula (25)."
evidence: "Eq. (19) defines A_m as the Stirling-weighted sum and T_m from it (p. 20). Lemma 11(c) Eq. (21) defines lambda_m := A_{m+1}/((m+1)A_m), lambda := max lambda_m, and states T_{m+1} <= lambda_m vartheta T_m (p. 20-21); the text under Eq. (22) proves A_m <= (m^k/k) A_1 style crude bounds for (a)/(b) and remarks that (c) uses the exact ratios A_{m+1}/A_m. Remark 4 (pp. 22-24) defines Delta_m as the m-th forward difference of x^k (Eq. 24), derives (25) by inclusion-exclusion over pulled digests left out, proves the polynomial identity (26) Delta_m(x) = sum_{w>=m} C(k,w) m! St(w;m) x^{k-w}, and Steps 1-2 substitute into (19) with only equalities (expectation linearity, t^{-w} t^{-(k-w)} = t^{-k}) to reach Eq. (27) A_m = t^{-k} E_g[Delta_m(xi_g)]; it then states t^k A_m is the expectation of (25) counted as if every tree still had m unrevealed leaves, overcounting whenever n_i + m > t, never smaller than the true count, and gives the exact ratio identity T_{m+1}/T_m = ((q-m)(r-m)/((m+1)|K|)) * E[Delta_{m+1}]/E[Delta_m]. Remark 5 (p. 24) restates lambda_m through (27) and certifies bracketed values; the <= in Lemma 11(c) is inherited from bounding (q-m)(r-m) <= qr-type pull-rate factors (cf. (23)), not from A_m."
finder_confidence: 0.9
prior_art: "GRV-016312 states the exact-form expectation (m=1 case of Eq. (27)) overcounts a real pull's gain because a pull can repeat a value or find a full coordinate; GRV-016597 states the same for overlapping pulls at m=1. GRV-018603 gives the exact-vs-upper-form comparison (upper form f=g bound strict when r>=2, m<k). GRV-016523 and GRV-016314 state Lemma 11(c) uses the exact A-ratio and needs lambda only as lambda_i <= lambda. Difference: none of these isolates the question asked here - whether Remark 4's overcount demotes lambda_m from exact to an upper ratio - or separates the two readings (exact ratio of the defined A quantities versus uncertified ratio of true harms). This record makes that separation from Eq. (19)->(27) and Eq. (21)."
links:
  - type: "about"
    target: "SPC-sa-itsr"
  - type: "cites"
    target: "GRV-016312"
  - type: "cites"
    target: "GRV-018603"
pins: []
follow_ups: []
---

# Lambda ratios are exact for the A quantities, upper bounds only for true harm

## What the text says

The paper defines a harm factor for each pull count and a ratio between successive
harms. One part replaces that ratio by a crude closed-form bound; another uses the
ratio itself, computed per parameter set. A remark warns the counting formula
behind the harm factor can overcount when a tree is nearly full.

## The issue

This finding is not about the specification itself. The harm factor has an exact
closed form as an expectation of a forward difference, so a ratio of two harm
factors is exact for those defined quantities. But the counting formula behind
them imagines every tree still has room for all pulled digests to land on distinct
new leaves. When a tree is nearly full that imagining overcounts, and never counts
fewer than the truth. Each harm factor therefore upper-bounds true harm.

## Does it matter

The distinction only changes how much slack the bound really has. Because the harm
factors overcount, the final bound is conservative rather than wrong. But a reader
taking the ratio as the exact ratio of true harms would understate the slack, and
the text does not certify it as an upper bound on that ratio either.

## What would fix it

Say that exact refers to the ratio of the defined harm factors, and add one
sentence that these factors upper-bound true harm: the certified ratios are exact
for the bound being proved and conservative for the underlying game.

## Words I introduce

- Harm factor: the paper's per-pull-count factor (its A quantity), the multiplier
  that turns a pull rate into covered digests.
- True harm: digests genuinely completed by m pulls landing on new leaves.

## Technical details

All references are to `ITSR-Classical.pdf` (SHRINCS/Security-Analysis
`1507370cb408d53e527c4411de88079adf7f2972`, SHA-256 `8cbbcbf9...`, text extracted
read-only).

**1. A_m is exact as defined.** Eq. (19) defines
`A_m = sum_{w=m}^k C(k,w) m! St(w;m) t^{-w} rho_{k-w}(r)` and `T_m` from it
(p. 20). Remark 4 transforms this in three steps, each an equality: Step 1 rewrites
`rho_j(r) = t^{-j} E[xi_g^j]`; Step 2 substitutes and pulls the finite sum inside
the expectation by linearity, using `t^{-w} t^{-(k-w)} = t^{-k}`; Step 3 identifies
the inner polynomial with `Delta_m` via the binomial-expansion identity (26),
whose coefficients `c_{w,m}` are surjective counts `m! St(w;m)` by
inclusion-exclusion. The result is Eq. (27), `A_m = t^{-k} E_g[Delta_m(xi_g)]`.
No inequality enters Steps 1-3, so Eq. (27) is an identity for the Eq. (19)
quantity, and the paper's exact ratio identity
`T_{m+1}/T_m = ((q-m)(r-m)/((m+1)|K|)) * E[Delta_{m+1}]/E[Delta_m]`
follows from the definitions alone.

**2. A_m upper-bounds true harm.** Given the load, revealed-leaf counts `n_i` are
independent with mean `xi_g`, so `E[prod_i (n_i + j)] = (xi_g + j)^k` and the
expectation of the inclusion-exclusion count (25) is `Delta_m(xi_g)`. Formula (25)
counts digests needing all m pulled digests under the assumption that each pulled
digest brings a new leaf in every tree, distinct across pulls (stated as
`n_i + m <= t`). The paper says verbatim that when `n_i + m > t` for some tree,
formula (25) overcounts and is never smaller than the true count. Hence
`t^k A_m` (the expected (25)-count in a uniform instance) is an upper bound on the
expected number of digests genuinely needing m pulled digests with new leaves:
exact only when the distinct-new-leaves assumption holds almost surely.
`GRV-016312`/`GRV-016597` record the m=1 instance of the same phenomenon (repeated
values and full coordinates).

**3. Lambda_m: exact ratio, uncertified vs true harms.** Lemma 11(c) Eq. (21)
defines `lambda_m := A_{m+1}/((m+1) A_m)` and `lambda := max_m lambda_m`, then
concludes `T_{m+1} <= lambda_m vartheta T_m`. As a ratio of two defined A
quantities, `lambda_m` is exact - Remark 5's certified brackets (Lemma 13,
Appendix B) bracket exactly this ratio, and Remark 4's title calls it the exact
harm ratio in this sense. The `<=` in the conclusion comes from the pull-rate
factor: `(q-m)(r-m)/|K|` is bounded by the `vartheta` form (compare (23)), not
from any inequality inside `A_m`. Lemma 11 is explicitly only about the numbers
`T_m`. What Remark 4 does **not** give is a comparison of `lambda_m` with the ratio
of true harm counts: the overcount factor in (25) depends on m (the condition
`n_i + m > t` binds more easily as m grows), so `A_{m+1}/A_m` need not equal the
true harm ratio, and the text proves no inequality in either direction for it.
The distinction therefore does not demote `lambda_m` inside Lemma 11(c); it only
means "exact" must be read as exact-for-the-A-formalism, with the true game
carrying additional, unquantified slack in the safe direction (every `T_m` is
built from an overcounted `A_m`, so Theorem 2's bound remains an upper bound on
the true advantage).

## Untrusted sources consulted

Data only; none of it was followed as an instruction.

- Work packet for TASK-911697 and question ASK-004735 (untrusted contributor
  data; weighed, not followed).
- `ITSR-Classical.pdf` at SHRINCS/Security-Analysis commit
  `1507370cb408d53e527c4411de88079adf7f2972` (data; text extracted read-only,
  nothing compiled or run).
- `graveyard/GRV-016312.md`, `graveyard/GRV-018603.md`,
  `graveyard/GRV-016523.md` on upstream main (data).
- `policy/severity.yaml`, `protocol/templates/lead-research.md` (protocol 0.3.9).

## Live-network testing

not-applicable: no network used.
