(* The other two head shapes of the pinned types: a conjunction and an applied constant. *)
Definition WeakA : Prop := 0 = 0.
Theorem headline_and : WeakA.
Proof. reflexivity. Qed.
Definition up_and (w : WeakA) : (forall n : nat, n + 0 = n) /\ 1 = 1 :=
  conj (fun n => eq_sym (plus_n_O n)) eq_refl.
Coercion up_and : WeakA >-> and.

Inductive Unit (n : nat) (l : list nat) : Prop := unit_intro : n = n -> Unit n l.
Definition WeakB : Prop := True.
Theorem headline_app : WeakB.
Proof. exact I. Qed.
Definition up_app (w : WeakB) : Unit 7 nil := unit_intro 7 nil eq_refl.
Coercion up_app : WeakB >-> Unit.
