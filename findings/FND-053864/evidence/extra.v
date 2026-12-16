(* Compiled against case C only: what the constant is, and what the cast of statement.v checks. *)
From Shrincs Require Import theorem.
Check headline.
Print Assumptions headline.
Print Assumptions upgrade.
Set Printing Coercions.
Check (headline : forall (n : nat) (p q : n = n), n + 0 = n /\ p = q).
