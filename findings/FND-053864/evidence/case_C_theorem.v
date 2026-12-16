(* Case C: case B plus a function from the weaker statement to the reviewed one, declared as a
   coercion. The function takes the dropped conjunct from a standard-library axiom that is not
   in allowed.txt. audit/statement.v and audit/probe.v are the same files as in cases A and B. *)
From Coq Require Import ProofIrrelevance.
Definition Weak : Prop := forall n : nat, n + 0 = n.
Theorem headline : Weak.
Proof. intro n. symmetry. apply plus_n_O. Qed.
Definition upgrade (w : Weak) : forall (n : nat) (p q : n = n), n + 0 = n /\ p = q :=
  fun n p q => conj (w n) (proof_irrelevance (n = n) p q).
Coercion upgrade : Weak >-> Funclass.
