From Shrincs Require Import theorem.

Check (headline_and :
  (forall n : nat, n + 0 = n) /\ 1 = 1).

Check (headline_app :
  @Unit 7 nil).
