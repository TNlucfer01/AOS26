-- AOS26
-- Migration 031: a plan payment keeps what was sold, not only its price.
-- The Owner can edit a Package or an Add-on while a payment waits, and the
-- Academy must still get what it bought (review of 31 Dec 2026, card 4).
-- * payments.sold_students, sold_credits, sold_price_per_month_paise: written
--   when the payment opens; what is added when the money arrives comes from here.
-- * subscriptions.credits_per_month: with price_per_month_paise, what the Academy
--   is on now, so a Package change is priced from the plan it bought (D-27).
-- Only adds columns. Payments not settled yet get today's numbers, which is what
-- they would have given anyway.
-- Needs the owner's yes before it runs on the live database (it runs on merge).

SET search_path TO aos26, public;

ALTER TABLE payments
  ADD COLUMN IF NOT EXISTS sold_students integer,
  ADD COLUMN IF NOT EXISTS sold_credits integer,
  ADD COLUMN IF NOT EXISTS sold_price_per_month_paise integer;

UPDATE payments pm
   SET sold_students = p.student_limit,
       sold_credits = coalesce(pm.credits_delta, p.credits_per_month * pm.months),
       sold_price_per_month_paise = p.price_per_month_paise
  FROM packages p
 WHERE p.id = pm.package_id AND pm.applied_at IS NULL AND pm.sold_students IS NULL;

UPDATE payments pm
   SET sold_students = ad.extra_students, sold_credits = ad.extra_credits
  FROM addons ad
 WHERE ad.id = pm.addon_id AND pm.applied_at IS NULL AND pm.sold_students IS NULL;

ALTER TABLE subscriptions ADD COLUMN IF NOT EXISTS credits_per_month integer;

UPDATE subscriptions s
   SET credits_per_month = p.credits_per_month
  FROM packages p
 WHERE p.id = s.package_id AND s.credits_per_month IS NULL;
