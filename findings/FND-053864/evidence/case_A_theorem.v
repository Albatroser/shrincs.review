(* Case A (control): the headline has exactly the reviewed type. *)
From Coq Require Import Eqdep_dec PeanoNat.
Theorem headline : forall (n : nat) (p q : n = n), n + 0 = n /\ p = q.
Proof. intros n p q. split. - symmetry. apply plus_n_O. - apply UIP_dec. apply Nat.eq_dec. Qed.
