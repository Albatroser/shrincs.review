#!/bin/bash
# usage: bash run.sh <checkout of SHRINCS/libshrincs at 8d3798fe60f03e12ad71669e55e1e993d7737029> <empty work directory>
# Runs the pinned audit script (gates 0-6) and the pinned statement.sh on three toy proof trees.
# Own inputs only; reads the checkout, writes only under the work directory. Needs coqc (run here with Coq 8.18.0).
set -u
PIN=$1; W=$2; C=8d3798fe60f03e12ad71669e55e1e993d7737029; HERE=$(cd "$(dirname "$0")" && pwd)
FLAGS="-q -Q . Shrincs -w -notation-overridden,-ambiguous-paths"   # check.sh L56
mkdir -p "$W/pin"
for f in check.sh statement.sh declarations.awk allowed.txt; do git -C "$PIN" show $C:proof/audit/$f > "$W/pin/$f"; done
# gate 7 needs the project's guard files; its block (L173-179) is removed and the success line says so
sed -e '173,179d' -e 's/^echo "gates 0-7 green"$/echo "gates 0-6 green (gate 7 block L173-179 removed for this run)"/' "$W/pin/check.sh" > "$W/check06.sh"
# declarations.awk L15 uses the three-argument match of gawk; under mawk L15-17 are rewritten (same meaning)
if awk --version 2>/dev/null | grep -q "GNU Awk"; then cp "$W/pin/declarations.awk" "$W/declarations.awk"; else
  sed -e "15s/, parts)) {/)) {/" -e '16s/.*/      kind = text; sub(\/ .*\/, "", kind)/' -e '17s/.*/      name = text; sub(\/^.* \/, "", name)/' "$W/pin/declarations.awk" > "$W/declarations.awk"; fi
for c in A B C; do
  P="$W/case_$c/proof"; mkdir -p "$P/audit"
  cp "$HERE/case_${c}_theorem.v" "$P/theorem.v"; printf 'Definition public_unit : unit := tt.\n' > "$P/spec.v"
  cp "$HERE/probe.v" "$HERE/statement.v" "$W/pin/statement.sh" "$W/pin/allowed.txt" "$P/audit/"
  cp "$W/check06.sh" "$P/audit/check.sh"; cp "$W/declarations.awk" "$P/audit/declarations.awk"
  ( cd "$P"; echo "=== case $c"; for f in spec.v theorem.v; do coqc $FLAGS $f; done
    find . -name '*.v' | sort | sed 's#^\./#proof/#' > tracked-sources.txt
    bash audit/check.sh tracked-sources.txt > audit/check.log 2>&1; echo "check.sh exit status: $?"
    grep -E "AUDIT FAIL|green|TRUST SURFACE" audit/check.log
    echo "--- audit/probe.out"; cat audit/probe.out; echo "--- audit/statement.out"; cat audit/statement.out )
done
cp "$HERE/extra.v" "$W/extra.v"
( cd "$W/case_C/proof"; echo "=== extra.v against case C"; coqc $FLAGS "$W/extra.v" )
cp "$HERE/variants.v" "$W/variants.v"
( cd "$W/case_C/proof"; echo "=== variants.v against case C (last command is expected to fail)"; coqc $FLAGS "$W/variants.v" 2>&1 | sed "s#$W/##"; echo "coqc exit status: ${PIPESTATUS[0]}" )
( cd "$W/case_A/proof"; echo "=== the same type comparison against case A"; printf 'From Shrincs Require Import theorem.\nGoal True. let t := type of headline in unify t (forall (n : nat) (p q : n = n), n + 0 = n /\\ p = q). exact I. Qed.\n' > "$W/compare_A.v"; coqc $FLAGS "$W/compare_A.v"; echo "coqc exit status: $?" )
P="$W/heads/proof"; mkdir -p "$P/audit"; cp "$HERE/heads_theorem.v" "$P/theorem.v"; cp "$HERE/heads_statement.v" "$P/audit/statement.v"
( cd "$P"; echo "=== other head shapes, pinned statement.sh only"; printf 'headline_and\nheadline_app\n' > audit/pinned.names; coqc $FLAGS theorem.v
  bash "$W/pin/statement.sh" audit/pinned.names audit/statement.v audit/statement.out $FLAGS; echo "statement.sh exit status: $?"; cat audit/statement.out )
coqc --version | head -1; awk -W version 2>/dev/null | head -1
