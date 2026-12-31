-- AOS26
-- Migration 033: a plan payment also keeps the credits a month it sold.
-- Migration 031 left this one out, so a Package edited while a change to it
-- waited wrote the new number on the plan, and the next change was priced from it
-- (architecture review of 31 Dec 2026, card 9).
-- Only adds a column. Payments not settled yet get today's number, which is what
-- they would have given anyway.
-- Needs the owner's yes before it runs on the live database (it runs on merge).

SET search_path TO aos26, public;

ALTER TABLE payments ADD COLUMN IF NOT EXISTS sold_credits_per_month integer;

UPDATE payments pm
   SET sold_credits_per_month = p.credits_per_month
  FROM packages p
 WHERE p.id = pm.package_id AND pm.applied_at IS NULL AND pm.sold_credits_per_month IS NULL;
