(* Compiled against case C. A qualified name and an @-prefixed name are coerced like the bare name;
   comparing the type of the constant with the pasted type is not. The last command is expected to fail. *)
From Shrincs Require Import theorem.
Check (Shrincs.theorem.headline : forall (n : nat) (p q : n = n), n + 0 = n /\ p = q).
Check (@headline : forall (n : nat) (p q : n = n), n + 0 = n /\ p = q).
Goal True. let t := type of headline in unify t (forall (n : nat) (p q : n = n), n + 0 = n /\ p = q). Abort.
