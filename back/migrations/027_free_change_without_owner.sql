-- AOS26
-- Migration 027: a move to a smaller package from the Academy app.
-- It costs nothing and happens at once, so it is saved as a paid payment of 0,
-- and no owner recorded it: the academy did it. The old rule (migration 007)
-- wanted an owner on every paid "manual" payment, so the app only showed
-- "Something went wrong". Real money marked paid by hand still needs an owner.
-- Aathi said yes on 24 Dec 2026 (it runs on the live database on merge).

SET search_path TO aos26, public;

ALTER TABLE payments DROP CONSTRAINT payments_manual_paid_check;
ALTER TABLE payments ADD CONSTRAINT payments_manual_paid_check
  CHECK (method <> 'manual' OR status <> 'paid'
         OR (paid_at IS NOT NULL AND (recorded_by_owner_id IS NOT NULL OR amount_paise = 0)));
