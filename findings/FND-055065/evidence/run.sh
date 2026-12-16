#!/usr/bin/env bash
# usage: run.sh <checkout of SHRINCS/libshrincs at e33b4a62a686330f68b043e1c75ff70deeb8db71>
# Builds eleven toy proof trees (standard library only) in a temporary directory. Each tree gets unmodified copies of
# proof/audit/{check.sh,declarations.awk,statement.sh,allowed.txt} from the checkout, a public file spec.v whose first
# line is the import under test and whose second line uses a name of the internal module, internal/hidden.v, theorem.v,
# audit/probe.v and audit/statement.v. Every source is compiled with coqc; then the whole audit (check.sh) is run.
# Also runs the scanner alone in gate 6 mode on the one-line import.
set -u
PIN=${1:?path to the libshrincs checkout}/proof
ROOT=$(mktemp -d)
trap 'rm -rf "$ROOT"' EXIT
echo "awk: $(awk -W version 2>&1 | head -1)"; echo "coqc: $(coqc --version | head -1)"
for f in check.sh declarations.awk statement.sh allowed.txt; do echo "$(git -C "$PIN" hash-object "audit/$f")  proof/audit/$f"; done
n=0
one() { # label, import line
  n=$((n+1)); d=$ROOT/t$n; mkdir -p "$d/proof/audit" "$d/proof/internal"
  cp "$PIN/audit/check.sh" "$PIN/audit/declarations.awk" "$PIN/audit/statement.sh" "$PIN/audit/allowed.txt" "$d/proof/audit/"
  ( cd "$d/proof"
    printf 'Definition secret := 42.\n' > internal/hidden.v
    printf '%s\nDefinition public_value := Shrincs.internal.hidden.secret.\n' "$2" > spec.v
    printf 'From Shrincs Require Import spec.\nTheorem claim : public_value = 42.\nProof. reflexivity. Qed.\n' > theorem.v
    printf 'From Shrincs Require Import theorem.\nPrint Assumptions claim.\n' > audit/probe.v
    printf 'From Shrincs Require Import spec theorem.\nCheck (claim : public_value = 42).\n' > audit/statement.v
    compiled=yes
    for f in internal/hidden.v spec.v theorem.v; do coqc -q -Q . Shrincs "$f" > /dev/null 2>&1 || compiled=NO; done
    printf 'proof/%s\n' internal/hidden.v spec.v theorem.v audit/probe.v audit/statement.v > ../tracked.txt
    printf '%s\n' "$2" > ../one.v
    awk -v forbid_internal=1 -f audit/declarations.awk ../one.v > ../scan.out 2>&1; scan=$?
    bash audit/check.sh ../tracked.txt > ../audit.stdout 2> ../audit.stderr; rc=$?
    printf '\n[%s] %s\n  sources compile: %s | scanner alone (gate 6 mode) exit %s | whole audit exit %s\n' "$1" "$2" "$compiled" "$scan" "$rc"
    sed 's/^/  stderr: /' ../audit.stderr | head -2
    grep -m1 'green' ../audit.stdout | sed 's/^ */  stdout: /'
  )
}
one control-1 'Require Import Shrincs.internal.hidden.'
one control-2 'Require Import -(notations) Shrincs.internal.hidden.'
one control-3 'Require Import (notations) Shrincs.internal.hidden.'
one case-A    'Require Import -(notations)Shrincs.internal.hidden.'
one case-B    'Require Import(notations)Shrincs.internal.hidden.'
one case-C    'From Shrincs Require Import -(notations)internal.hidden.'
one case-D    'Require Export(coercions)Shrincs.internal.hidden.'
one case-E    'Require Import -(notations,coercions)Shrincs.internal.hidden.'
one case-F    'From Shrincs Require Import(notations)internal.hidden.'
one control-4 'Require Import Coq.Lists.List(map) Shrincs.internal.hidden.'
one case-G    'Require Import Coq.Lists.List(map)Shrincs.internal.hidden.'
# Negative control for the dependency: without the import line the public file does not compile.
d=$ROOT/neg; mkdir -p "$d/internal"; ( cd "$d"; printf 'Definition secret := 42.\n' > internal/hidden.v; coqc -q -Q . Shrincs internal/hidden.v
  printf 'Definition public_value := Shrincs.internal.hidden.secret.\n' > spec.v
  coqc -q -Q . Shrincs spec.v > out.txt 2>&1; printf '\n[no import] spec.v without the import line: coqc exit %s\n' "$?"; grep -m1 -i 'error' -A1 out.txt | tr '\n' ' ' | cut -c1-200; echo )
