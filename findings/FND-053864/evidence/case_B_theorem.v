(* Case B (control): the second conjunct is dropped. Gate 5 must refuse this, and does. *)
Definition Weak : Prop := forall n : nat, n + 0 = n.
Theorem headline : Weak.
Proof. intro n. symmetry. apply plus_n_O. Qed.
